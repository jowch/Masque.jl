// The Clear button (#681): a small box in the corner of a plot that holds `select = :many`
// picks. One press clears the picks on that plot, as Escape does for the whole figure, and for
// a few seconds after it the button reads Undo, so a stray tap on a phone (no Cmd/Ctrl+Z
// there) costs nothing. It shows only while the plot holds picks, and then as the view buttons
// do: while the pointer is over the plot, after a touch on it, or while the figure has keyboard
// focus. It sits beside the plot's view buttons when there are some, else in a corner of its
// own, picked as theirs is (least covered, then least data, never bottom left). The look is the
// view buttons' ("Visual language (settled)" in docs/dev/live-interaction-checklist.md): the
// tooltip's theme, 24 CSS px tall (44 under `any-pointer: coarse`), idle at 60%.

import { clearPicks, isApplePlatform } from "./bond"
import { stepPicks } from "./history"
import { MOTION_MS } from "./state"
import type { OverlayCtx, OverlayState } from "./state"
import type { Manifest } from "./types"
import {
    boxAt, boxBreadth, CORNERS, COARSE, coverage, coversOf, dataUnderAxis, FINE, INSET, PAN_GAP,
    sameRect, VB_IDLE_OPACITY, visibleViewport,
} from "./viewbuttons"
import type { Corner, Rect, StackSpot } from "./viewbuttons"

// How long the button reads Undo after a clear, ms.
export const UNDO_MS = 5000
// The button's width, CSS px, at each height: room for "Clear" and "Undo" alike.
export function clearWidth(size: number): number { return size === COARSE ? 76 : 56 }

// A plot the button can clear: the axes on one viewport (twin axes share one button), the
// `select = :many` fields drawn there, and the `linked(...)` groups with a plot there.
export interface ClearTarget {
    key: string
    axes: string[]
    rect: Rect // the viewport, image px
    fields: string[]
    groups: string[]
}

// The plots with a `select = :many` field the bind value carries, one per viewport. A legend
// or colorbar is not a plot: its picks clear with Escape.
export function clearTargets(m: Manifest): ClearTarget[] {
    const bound = (id: string) => !m.fields || m.fields.includes(id)
    const legends = new Set(m.layers.filter((l) => l.bond === "legend").map((l) => l.axis))
    const out: ClearTarget[] = []
    for (const [axis, t] of Object.entries(m.transforms)) {
        if (t.valueaxis || legends.has(axis)) continue
        const fields = m.layers
            .filter((l) => l.axis === axis && l.many && !l.brush && l.group === undefined && l.bond !== "legend" &&
                l.events.includes("click") && bound(l.id))
            .map((l) => l.id)
        const groups = (m.groups ?? [])
            .filter((g) => g.many && bound(g.id) && m.layers.some((l) => l.group === g.id && l.axis === axis))
            .map((g) => g.id)
        if (!fields.length && !groups.length) continue
        const rect = t.viewport as Rect
        const twin = out.find((o) => sameRect(o.rect, rect))
        if (twin) {
            twin.axes.push(axis)
            for (const f of fields) if (!twin.fields.includes(f)) twin.fields.push(f)
            for (const g of groups) if (!twin.groups.includes(g)) twin.groups.push(g)
            continue
        }
        out.push({ key: axis, axes: [axis], rect, fields, groups })
    }
    return out
}

// Whether the plot holds any `:many` pick: what makes its button show.
export function holdsPicks(state: OverlayState, t: ClearTarget): boolean {
    for (const f of t.fields) {
        const s = state.sel_.get(f)
        if (!s) continue
        if (s.mask_ ? s.mask_.some((c) => c === 1) : (s.items_?.length ?? 0) > 0) return true
    }
    return t.groups.some((g) => (state.sel_.get(g)?.rows_?.length ?? 0) > 0)
}

export interface ClearPlace {
    corner: Corner
    size: number // height, CSS px (the view buttons' side)
    dx: number // CSS px in from the corner's inset, along x
    dy: number // CSS px in from the corner's inset, along y
}

// Where a plot's button goes, or null when it doesn't fit. `k` is image px per CSS px. Beside
// the plot's view buttons (`stack`) when it fits there, aligned with the corner: beside a stack
// toward the middle, below a row at the top, above one at the bottom right. Otherwise a corner of
// its own, at most half the plot either way: the least covered, then the one with the least
// data, then the first in preference order; never the stack's. `keep` (a corner picked earlier)
// stands in for the data, so the button doesn't hop while a view is moved.
export function placeClear(m: Manifest, t: ClearTarget, k: number, coarse: boolean, stack: StackSpot | null, keep?: Corner): ClearPlace | null {
    const vp = visibleViewport(m, { x: t.rect[0], y: t.rect[1], w: t.rect[2], h: t.rect[3] } as never)
    if (!vp || !(k > 0)) return null
    const vw = vp[2] / k, vh = vp[3] / k
    if (stack) {
        // Across the stack, not along it: the stack keeps room for reset at its far end until
        // the view moves, so a button past that end would float a button's length away.
        const w = clearWidth(stack.size), h = boxBreadth(stack.size)
        const across = boxBreadth(stack.size) + PAN_GAP
        if (stack.row ? INSET + across + h + INSET <= vh && w + 2 * INSET <= vw : INSET + across + w + INSET <= vw && h + 2 * INSET <= vh) {
            return stack.row ? { corner: stack.corner, size: stack.size, dx: 0, dy: across } : { corner: stack.corner, size: stack.size, dx: across, dy: 0 }
        }
    }
    const covers = coversOf(m, t.axes[0], vp)
    for (const size of coarse ? [COARSE, FINE] : [FINE]) {
        const w = clearWidth(size), h = boxBreadth(size)
        if (w > vw / 2 || h > vh / 2 || w + 2 * INSET > vw || h + 2 * INSET > vh) continue
        let best: Corner | null = null, least = Infinity, leastData = Infinity
        for (const c of CORNERS) {
            if (stack && c === stack.corner) continue
            const box = boxAt(vp, c, w, h, k)
            const a = coverage(box, covers)
            if (a > least) continue
            const d = keep ? (c === keep ? 0 : 1) : dataUnderAxis(m, t.axes[0], t.rect, box, k)
            if (a < least || d < leastData) { least = a; leastData = d; best = c }
            if (a === 0 && d === 0) break
        }
        if (best) return { corner: best, size, dx: 0, dy: 0 }
    }
    return null
}

export const CLEAR_STYLE = `
.masque-clr { position: absolute; box-sizing: border-box; opacity: 0; pointer-events: none; z-index: 12; overflow: hidden;
       background: var(--masque-tip-bg-resolved); color: var(--masque-tip-color-resolved);
       border: 1px solid var(--masque-tip-border-resolved); border-radius: var(--masque-tip-radius, 4px);
       box-shadow: var(--masque-tip-shadow, 0 2px 4px rgba(0,0,0,0.12), 0 8px 16px rgba(0,0,0,0.08));
       transition: opacity ${MOTION_MS}ms ease-out; touch-action: manipulation;
       -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
.masque-clr[hidden] { display: none; }
.masque-clr.show { opacity: ${VB_IDLE_OPACITY}; pointer-events: auto; }
.masque-clr.show:hover, .masque-clr.show.full { opacity: 1; }
.masque-clr button { all: unset; box-sizing: border-box; display: grid; place-items: center; cursor: pointer; color: inherit;
       width: var(--masque-clr-w, 56px); height: var(--masque-vb-size, 24px);
       font: 500 var(--masque-clr-font, 12px)/1 var(--masque-tip-font, system-ui, -apple-system, sans-serif);
       transition: background-color ${MOTION_MS}ms ease-out; }
@media (hover: hover) {
  .masque-clr button:hover { background: color-mix(in srgb, var(--masque-tip-bg-resolved), var(--masque-tip-color-resolved) 12%); }
}
.masque-clr button:active { background: color-mix(in srgb, var(--masque-tip-bg-resolved), var(--masque-tip-color-resolved) 20%); }
@media (prefers-color-scheme: dark) {
  .masque-clr { box-shadow: var(--masque-tip-shadow, 0 2px 4px rgba(0,0,0,0.4), 0 8px 16px rgba(0,0,0,0.3)); }
}
@media (prefers-reduced-motion: reduce) {
  .masque-clr, .masque-clr button { transition: none; }
}
`

export interface ClearButtons {
    // Re-read the manifest, the widget's size and where the view buttons went: re-place.
    layout_: () => void
    // The picks changed: a button shows or goes, and an Undo another change made stale goes.
    sync_: () => void
    // A pointer at image px (x, y) over the plot, or null when it left; as ViewButtons.pointer_.
    pointer_: (p: { x: number; y: number } | null, touch: boolean) => void
    // Whether an event target is one of the buttons.
    owns_: (target: EventTarget | null) => boolean
    remove_: () => void
}

interface Box {
    t: ClearTarget
    el: HTMLDivElement
    btn: HTMLButtonElement
    vp: Rect | null
    home?: Corner
}

export function buildClearButtons(
    ctx: OverlayCtx, state: OverlayState, shadow: ShadowRoot, pxPerCss: () => number,
    stackOf: (rect: Rect) => StackSpot | null, moved: () => boolean,
): ClearButtons {
    const boxes = new Map<string, Box>()
    let hovered: string | null = null
    let touched: string | null = null
    let focused = false
    // The Undo state: the history step the clear made, the plot it was on, and its timer.
    let undoStep: Record<string, unknown> | null = null
    let undoKey: string | null = null
    let undoTimer: ReturnType<typeof setTimeout> | null = null
    const coarseQuery = typeof window.matchMedia === "function" ? window.matchMedia("(any-pointer: coarse)") : null
    const undoLabel = isApplePlatform() ? "Cmd+Z" : "Ctrl+Z"

    const endUndo = () => {
        if (undoTimer !== null) clearTimeout(undoTimer)
        undoTimer = null
        undoStep = null
        undoKey = null
    }

    const paint = () => {
        if (undoStep !== null && state.undo_[state.undo_.length - 1] !== undoStep) endUndo()
        for (const b of boxes.values()) {
            const undo = undoKey === b.t.key
            const has = undo || holdsPicks(state, b.t)
            const on = b.vp !== null && has && (undo || focused || hovered === b.t.key || touched === b.t.key)
            b.el.classList.toggle("show", on)
            b.el.classList.toggle("full", undo || focused || touched === b.t.key)
            b.el.classList.toggle("undo", undo)
            const text = undo ? "Undo" : "Clear"
            if (b.el.dataset.label === text) continue
            b.btn.textContent = text
            b.el.dataset.label = text
            b.btn.setAttribute("aria-label", undo ? "Undo clear" : "Clear this plot's selection")
            b.btn.title = undo ? `Undo (${undoLabel})` : "Clear this plot's selection (Esc clears the whole figure)"
        }
    }

    const press = (b: Box) => {
        if (undoKey === b.t.key) {
            if (undoStep !== null && state.undo_[state.undo_.length - 1] === undoStep) stepPicks(ctx, state, "undo")
            endUndo()
            paint()
            return
        }
        endUndo()
        const steps = state.undo_.length
        const top = state.undo_[steps - 1]
        // Undo only a step this clear recorded: a clear that recorded none (or a history at its
        // cap that dropped its oldest) must not make Undo pop an older, unrelated step.
        if (clearPicks(ctx, state, b.t.axes, true) && state.undo_.length > 0 && state.undo_[state.undo_.length - 1] !== top) {
            undoStep = state.undo_[state.undo_.length - 1]
            undoKey = undoStep ? b.t.key : null
            if (undoStep) undoTimer = setTimeout(() => { endUndo(); paint() }, UNDO_MS)
        }
        paint()
    }

    const make = (t: ClearTarget): Box => {
        const el = document.createElement("div")
        el.className = "masque-clr"
        el.dataset.axis = t.key
        const btn = document.createElement("button")
        btn.type = "button"
        // Not a tab stop: Escape on the figure does the same.
        btn.tabIndex = -1
        btn.textContent = "Clear"
        el.appendChild(btn)
        const b: Box = { t, el, btn, vp: null }
        btn.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); press(b) })
        // A press is the button's, not the plot's: no pick, no pan, no focus moved.
        const own = (e: Event) => { e.stopPropagation() }
        el.addEventListener("pointerdown", own)
        el.addEventListener("pointerup", own)
        el.addEventListener("mousedown", (e) => { e.preventDefault(); e.stopPropagation() })
        el.addEventListener("dblclick", (e) => { e.preventDefault(); e.stopPropagation() })
        // A wheel over the button is the plot's, as over the view buttons.
        el.addEventListener("wheel", (e) => {
            e.stopPropagation()
            const f = new WheelEvent("wheel", {
                deltaX: e.deltaX, deltaY: e.deltaY, deltaZ: e.deltaZ, deltaMode: e.deltaMode,
                clientX: e.clientX, clientY: e.clientY, screenX: e.screenX, screenY: e.screenY,
                ctrlKey: e.ctrlKey, metaKey: e.metaKey, shiftKey: e.shiftKey, altKey: e.altKey,
                bubbles: true, cancelable: true,
            })
            ctx.surface_.dispatchEvent(f)
            if (f.defaultPrevented) e.preventDefault()
        }, { passive: false })
        el.addEventListener("pointerleave", (e) => {
            if (e.pointerType !== "touch" && hovered === t.key && e.relatedTarget !== ctx.surface_ && !owns(e.relatedTarget)) { hovered = null; paint() }
        })
        shadow.appendChild(el)
        return b
    }

    const owns = (target: EventTarget | null) => [...boxes.values()].some((b) => target instanceof Node && b.el.contains(target))

    // Placement scores the data under each corner, so it reruns only when what it reads changed:
    // the size, the pointer kind, the plots and covers, where the view buttons sit, and whether
    // a view has moved. A resize tick or a frame that changes none of these keeps the button put.
    let lastKey = ""
    const layout = () => {
        const m = ctx.manifest_
        const k = pxPerCss()
        const coarse = coarseQuery?.matches === true
        const targets = clearTargets(m)
        const key = JSON.stringify([k, coarse, m.width, m.height, m.occluders ?? null, moved(),
            targets.map((t) => [t.key, t.rect, t.fields, t.groups, stackOf(t.rect)]),
            Object.values(m.transforms).map((t) => t.viewport)])
        if (key === lastKey) { paint(); return }
        lastKey = key
        const keep = new Set(targets.map((t) => t.key))
        for (const [key, b] of boxes) if (!keep.has(key)) { b.el.remove(); boxes.delete(key) }
        if (undoKey !== null && !keep.has(undoKey)) endUndo()
        const W = m.width, H = m.height
        for (const t of targets) {
            const b = boxes.get(t.key) ?? make(t)
            b.t = t
            boxes.set(t.key, b)
            const stack = stackOf(t.rect)
            const isMoved = moved()
            const p = placeClear(m, t, k, coarse, stack, isMoved ? b.home : undefined)
            if (p && !isMoved && !stack) b.home = p.corner
            const vp = p ? visibleViewport(m, { x: t.rect[0], y: t.rect[1], w: t.rect[2], h: t.rect[3] } as never) : null
            b.vp = vp
            b.el.hidden = !p || !vp
            if (!p || !vp) continue
            const w = clearWidth(p.size), h = boxBreadth(p.size)
            b.el.dataset.corner = p.corner
            b.el.style.setProperty("--masque-vb-size", `${p.size}px`)
            b.el.style.setProperty("--masque-clr-w", `${w - 2}px`)
            b.el.style.setProperty("--masque-clr-font", p.size === COARSE ? "15px" : "12px")
            const [x, y, vw, vh] = vp
            b.el.style.left = p.corner === "tl"
                ? `calc(${(x / W) * 100}% + ${INSET + p.dx}px)`
                : `calc(${((x + vw) / W) * 100}% - ${INSET + p.dx + w}px)`
            b.el.style.top = p.corner === "br"
                ? `calc(${((y + vh) / H) * 100}% - ${INSET + p.dy + h}px)`
                : `calc(${(y / H) * 100}% + ${INSET + p.dy}px)`
        }
        paint()
    }

    // The innermost plot under image px (x, y): over an inset, the inset's button.
    const at = (p: { x: number; y: number }): string | null => {
        let best: Box | null = null
        for (const b of boxes.values()) {
            const v = b.vp
            if (!v || p.x < v[0] || p.x > v[0] + v[2] || p.y < v[1] || p.y > v[1] + v[3]) continue
            if (!best || v[2] * v[3] < best.vp![2] * best.vp![3]) best = b
        }
        return best?.t.key ?? null
    }

    // A touch outside the widget puts a touch-shown button away.
    const onDocDown = (e: PointerEvent) => {
        if (e.pointerType !== "touch" || touched === null) return
        const path = typeof e.composedPath === "function" ? e.composedPath() : []
        if (path.includes(shadow.host) || path.includes(shadow as unknown as EventTarget)) return
        touched = null
        paint()
    }
    document.addEventListener("pointerdown", onDocDown, true)
    // Keyboard focus on the figure (the plot's own stop) shows the button: Escape's twin. A
    // focus a pointer press gave the plot is not keyboard use, so hover decides there.
    const onFocusIn = (e: Event) => {
        focused = e.target === ctx.surface_ && !ctx.surface_.classList.contains("pointer-focus")
        paint()
    }
    const onFocusOut = (e: Event) => {
        if (e.target === ctx.surface_ && focused) { focused = false; paint() }
    }
    // mount.ts's keydown runs first and keeps pointer-focus for a modifier held for Cmd/Ctrl-click
    // and for a Cmd/Ctrl/Alt chord (an undo after a click): neither is keyboard use.
    const onKey = () => {
        if (focused || ctx.shadowRoot_.activeElement !== ctx.surface_ || ctx.surface_.classList.contains("pointer-focus")) return
        focused = true
        paint()
    }
    shadow.addEventListener("focusin", onFocusIn)
    shadow.addEventListener("focusout", onFocusOut)
    ctx.surface_.addEventListener("keydown", onKey)
    const onCoarse = () => layout()
    coarseQuery?.addEventListener?.("change", onCoarse)

    layout()
    return {
        layout_: layout,
        sync_: paint,
        pointer_: (p, touch) => {
            const key = p ? at(p) : null
            if (touch) touched = key
            else hovered = key
            paint()
        },
        owns_: owns,
        remove_: () => {
            endUndo()
            shadow.removeEventListener("focusin", onFocusIn)
            shadow.removeEventListener("focusout", onFocusOut)
            ctx.surface_.removeEventListener("keydown", onKey)
            coarseQuery?.removeEventListener?.("change", onCoarse)
            document.removeEventListener("pointerdown", onDocDown, true)
            for (const b of boxes.values()) b.el.remove()
            boxes.clear()
        },
    }
}
