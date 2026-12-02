// Corner view buttons (#525): zoom in, zoom out and reset in a small box inside the corner of
// each axis that has a view. The look is settled ("Visual language (settled)" in
// docs/dev/live-interaction-checklist.md): a joined stack in the tooltip's theme, 24 CSS px
// buttons (44 under `any-pointer: coarse`), 8 px from the viewport corner. Shown while the
// pointer is over the axis, while the view's keyboard stop has focus, and after a touch on the
// axis; always with `controls = :always`; never with `:none`. Reset joins the stack only once
// the view has moved (`state.viewMoved_`, #524). A press goes over the gesture channel as one
// settled request, like a released key, and never reaches the plot's own click handling.
//
// An Axis3 view also gets the pan handle (#644): a round box of its own beside the stack, on the
// side away from the corner. A press on it and a drag pan the view, as Shift+drag does; a click
// alone does nothing. It is the one way to pan with a finger, so when space runs out zoom out
// drops first, then zoom in, then reset, and the handle last.

import { beginPan, resetView } from "./bond"
import { hitLayer, innermostView, layoutSpaceLayer, matrixLimits, polygonRings, SEG_TOL } from "./geometry"
import { hideTip } from "./hover"
import { unmapPoint, wheelScale, zoomAt, ZOOM_NOTCH } from "./photo"
import * as viewDrag from "./drag/view"
import { layoutImagePx, MOTION_MS } from "./state"
import type { OverlayCtx, OverlayState } from "./state"
import type { HitLayer, Manifest, ViewGeometry } from "./types"

export const INSET = 8 // CSS px from the viewport corner, as .masque-note
export const FINE = 24 // button side, CSS px
export const COARSE = 44 // button side under any-pointer: coarse
const BUTTONS = 3

// Preference order. Bottom-left is never a candidate: it holds the .masque-note stack (#537).
export type Corner = "tr" | "tl" | "br"
export const CORNERS: readonly Corner[] = ["tr", "tl", "br"]

export type ButtonKey = "in" | "out" | "reset"
const ALL_BUTTONS: readonly ButtonKey[] = ["in", "out", "reset"]
// What an Axis3 corner keeps as space runs out (#644): zoom out goes first, the handle last.
const PAN_SETS: readonly (readonly ButtonKey[])[] = [ALL_BUTTONS, ["in", "reset"], ["reset"], []]
export const PAN_GAP = 4 // CSS px between the stack and the pan handle

export interface Placement {
    corner: Corner
    row: boolean // the buttons side by side: the axis is too short for the stack
    size: number // button side, CSS px
    buttons: readonly ButtonKey[] // the stack's buttons; reset among them shows once the view moved
    pan: boolean // the pan handle beside the stack (Axis3 views, #644)
}

export type Rect = [number, number, number, number] // x, y, w, h

// The box's long side and short side, CSS px: the buttons and the 1 px border. The 1 px divider
// between buttons sits inside each button (border-box), so it adds nothing. Sized for all three
// buttons, so reset joining never moves the box.
export function boxLength(size: number, n = BUTTONS): number { return n > 0 ? n * size + 2 : 0 }
export function boxBreadth(size: number): number { return size + 2 }
// The stack and the pan handle together along the long side, CSS px.
export function cornerLength(size: number, n: number, pan: boolean): number {
    if (!pan) return boxLength(size, n)
    return n > 0 ? boxLength(size, n) + PAN_GAP + boxBreadth(size) : boxBreadth(size)
}

function intersect(a: Rect, b: Rect): Rect | null {
    const x0 = Math.max(a[0], b[0]), y0 = Math.max(a[1], b[1])
    const x1 = Math.min(a[0] + a[2], b[0] + b[2]), y1 = Math.min(a[1] + a[3], b[1] + b[3])
    return x1 > x0 && y1 > y0 ? [x0, y0, x1 - x0, y1 - y0] : null
}

function contains(outer: Rect, inner: Rect, slack = 1): boolean {
    return outer[0] <= inner[0] + slack && outer[1] <= inner[1] + slack &&
        outer[0] + outer[2] >= inner[0] + inner[2] - slack && outer[1] + outer[3] >= inner[1] + inner[3] - slack
}

export function sameRect(a: Rect, b: Rect, slack = 1): boolean {
    return a.every((v, i) => Math.abs(v - b[i]) <= slack)
}

// The part of a view's viewport that is on the picture (columns wider than the figure push
// part of an axis off it), image px.
export function visibleViewport(m: Manifest, g: ViewGeometry): Rect | null {
    return intersect([g.x, g.y, g.w, g.h], [0, 0, m.width, m.height])
}

// What covers the corners of `own`, image px: a legend or other opaque box Makie draws over the
// plots (`occluders`), and any other axis or colorbar box overlapping it. An inset covers its
// parent's corner; the parent, which holds the inset whole, does not cover the inset's. A twin
// axis on the same viewport is the same cell, not a cover (it shares one stack).
export function coversOf(m: Manifest, axis: string, own: Rect): Rect[] {
    const out: Rect[] = [...(m.occluders ?? [])]
    for (const [id, t] of Object.entries(m.transforms)) {
        if (id === axis) continue
        const v = t.viewport as Rect
        if (!intersect(v, own) || contains(v, own)) continue
        out.push(v)
    }
    return out
}

export function coverage(box: Rect, covers: Rect[]): number {
    let a = 0
    for (const c of covers) {
        const i = intersect(box, c)
        if (i) a += i[2] * i[3]
    }
    return a
}

// The box's rect at `corner` of `vp`, image px, for a box `w` × `h` CSS px.
export function boxAt(vp: Rect, corner: Corner, w: number, h: number, k: number): Rect {
    const [x, y, vw, vh] = vp
    const bw = w * k, bh = h * k, inset = INSET * k
    const left = corner === "tl" ? x + inset : x + vw - inset - bw
    const top = corner === "br" ? y + vh - inset - bh : y + inset
    return [left, top, bw, bh]
}

// How much of the axis's data a box at `box` would sit on: the share of sample points across
// it, every few CSS px, that land on a mark of this axis (or a twin on the same viewport), as
// the hover test sees marks. A layer that answers everywhere (a heatmap filling the axis, a
// brush) costs every corner the same, so it changes nothing. Views, legends and colorbars are
// not data. A plot left out of the overlay is invisible here.
const DATA_STEP = 4 // CSS px between samples
const CIRCLE_TOL = 4 // geometry.ts HIT_TOL: a circle's reach past its radius
export function dataUnder(m: Manifest, view: HitLayer, box: Rect, k: number): number {
    const g = view.geometry as ViewGeometry
    return dataUnderAxis(m, view.axis, [g.x, g.y, g.w, g.h], box, k)
}

// `dataUnder` for the axis `axis` whose viewport is `own`, image px.
export function dataUnderAxis(m: Manifest, axis: string, own: Rect, box: Rect, k: number): number {
    // Each layer cropped to the elements that can reach the box first, one pass each, so the
    // samples test a handful of elements, not the whole plot (200 000 points would otherwise
    // cost a full scan per sample).
    const layers = m.layers
        .filter((l) => !layoutSpaceLayer(l) && (l.axis === axis ||
            (m.transforms[l.axis] && sameRect(m.transforms[l.axis].viewport as Rect, own))))
        .map((l) => cropLayer(l, box))
        .filter((l): l is HitLayer => l !== null)
    if (!layers.length) return 0
    const step = DATA_STEP * k
    const nx = Math.max(2, Math.round(box[2] / step) + 1), ny = Math.max(2, Math.round(box[3] / step) + 1)
    let on = 0
    for (let i = 0; i < nx; i++) {
        for (let j = 0; j < ny; j++) {
            const px = box[0] + (box[2] * i) / (nx - 1), py = box[1] + (box[3] * j) / (ny - 1)
            if (layers.some((l) => hitLayer(l, px, py, m.transforms[l.axis]) !== null)) on++
        }
    }
    return on / (nx * ny)
}

// `layer` with only the elements whose reach meets `box`, or null when none does. Only for
// asking whether a point hits anything: element indices, draw order and sphere outlines are
// dropped (a circle's hit reaches past its sphere's outline, so this only grows the hit).
// Paths become disjoint segments. Kinds with no list to crop pass through whole.
export function cropLayer(layer: HitLayer, box: Rect): HitLayer | null {
    const [bx, by, bw, bh] = box
    const meets = (x0: number, y0: number, x1: number, y1: number, pad: number) =>
        Math.max(x0, x1) + pad >= bx && Math.min(x0, x1) - pad <= bx + bw &&
        Math.max(y0, y1) + pad >= by && Math.min(y0, y1) - pad <= by + bh
    const g = layer.geometry
    const base = { ...layer, order: undefined, ellipses: undefined }
    const segs = (out: number[], v: number[], pad: number) => {
        for (let i = 0; i + 3 < v.length; i += 2) {
            const x0 = v[i], y0 = v[i + 1], x1 = v[i + 2], y1 = v[i + 3]
            if (Number.isNaN(x0) || Number.isNaN(x1)) continue
            if (meets(x0, y0, x1, y1, pad)) out.push(x0, y0, x1, y1)
        }
    }
    switch (layer.kind) {
        case "circles": {
            const a = g as number[], out: number[] = []
            for (let i = 0; i < a.length; i += 3) {
                if (meets(a[i], a[i + 1], a[i], a[i + 1], a[i + 2] + CIRCLE_TOL + 1)) out.push(a[i], a[i + 1], a[i + 2])
            }
            return out.length ? { ...base, geometry: out as never } : null
        }
        case "rects": {
            // A bar's value label (#698) stays paired with its bar: an element is kept when
            // either meets `box`, and its label box goes with it.
            const a = g as number[], out: number[] = [], pad = (layer.tol ?? 0) + 1
            const lb = layer.labels, outL: number[] = []
            const boxMeets = (v: number[], i: number, p: number) =>
                !Number.isNaN(v[i]) && meets(v[i] - v[i + 2] / 2, v[i + 1] - v[i + 3] / 2, v[i] + v[i + 2] / 2, v[i + 1] + v[i + 3] / 2, p)
            for (let i = 0; i < a.length; i += 4) {
                if (!boxMeets(a, i, pad) && !(lb && boxMeets(lb, i, 1))) continue
                out.push(a[i], a[i + 1], a[i + 2], a[i + 3])
                if (lb) outL.push(lb[i], lb[i + 1], lb[i + 2], lb[i + 3])
            }
            return out.length ? { ...base, geometry: out as never, labels: lb ? outL : undefined } : null
        }
        case "segments": {
            const a = g as number[], out: number[] = [], pad = (layer.tol ?? SEG_TOL) + 1
            for (let i = 0; i < a.length; i += 4) if (meets(a[i], a[i + 1], a[i + 2], a[i + 3], pad)) out.push(a[i], a[i + 1], a[i + 2], a[i + 3])
            return out.length ? { ...base, geometry: out as never } : null
        }
        case "polyline":
        case "lines": {
            const out: number[] = [], pad = (layer.tol ?? SEG_TOL) + 1
            const paths = layer.kind === "polyline" ? [g as number[]] : (g as number[][])
            for (const v of paths) segs(out, v, pad)
            return out.length ? { ...base, kind: "segments", tol: layer.tol ?? SEG_TOL, geometry: out as never } : null
        }
        case "polygons": {
            const elems = g as (number[] | number[][])[], pad = (layer.tol ?? 0) + 1
            const out = elems.filter((e) => polygonRings(e).some((r) => {
                let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
                for (let i = 0; i + 1 < r.length; i += 2) {
                    x0 = Math.min(x0, r[i]); x1 = Math.max(x1, r[i]); y0 = Math.min(y0, r[i + 1]); y1 = Math.max(y1, r[i + 1])
                }
                return x0 <= x1 && meets(x0, y0, x1, y1, pad)
            }))
            return out.length ? { ...base, geometry: out as never } : null
        }
        default:
            return layer
    }
}

// Where a view's buttons go, or null when they don't fit. `k` is image px per CSS px. The box
// may take at most half the axis along its long side: a stack at most half the height, else a
// row at most half the width, and its short side plus both insets must fit across. On a coarse
// pointer the 44 px size is tried first, then 24 px. The corner is the one least covered by a
// legend or another axis; of those equally covered, the one with the least data under it
// (`dataUnder`); of those, the first in preference order. `keep` (a corner chosen earlier, at
// the view's home) stands in for the data once the view has moved, so panning never sends the
// box to another corner.
export function placeButtons(m: Manifest, layer: HitLayer, k: number, coarse: boolean, keep?: Corner): Placement | null {
    const g = layer.geometry as ViewGeometry
    const vp = visibleViewport(m, g)
    if (!vp || !(k > 0)) return null
    const vw = vp[2] / k, vh = vp[3] / k
    const covers = coversOf(m, layer.axis, vp)
    const pan = g.mode === "orbit"
    for (const size of coarse ? [COARSE, FINE] : [FINE]) {
        for (const buttons of pan ? PAN_SETS : [ALL_BUTTONS]) {
            const len = cornerLength(size, buttons.length, pan), br = boxBreadth(size)
            const fitsStack = len <= vh / 2 && br + 2 * INSET <= vw
            const fitsRow = !fitsStack && len <= vw / 2 && br + 2 * INSET <= vh
            if (!fitsStack && !fitsRow) continue
            const [w, h] = fitsStack ? [br, len] : [len, br]
            let best: Corner = CORNERS[0], least = Infinity, leastData = Infinity
            for (const c of CORNERS) {
                const box = boxAt(vp, c, w, h, k)
                const a = coverage(box, covers)
                if (a > least) continue
                const d = keep ? (c === keep ? 0 : 1) : dataUnder(m, layer, box, k)
                if (a < least || d < leastData) { least = a; leastData = d; best = c }
                if (a === 0 && d === 0) break
            }
            return { corner: best, row: fitsRow, size, buttons, pan }
        }
    }
    return null
}

// The views that get a stack: each view not set to `:none`, one per viewport. Twin axes on one
// cell share the first one's, which is the view the wheel and a drag there drive.
export function viewsWithButtons(m: Manifest): HitLayer[] {
    const out: HitLayer[] = []
    for (const l of m.layers) {
        if (l.kind !== "view" || !l.events.includes("drag")) continue
        const g = l.geometry as ViewGeometry
        const r: Rect = [g.x, g.y, g.w, g.h]
        // The first view on a viewport owns it, even with `controls = :none`.
        const taken = m.layers.some((o) => o !== l && o.kind === "view" && m.layers.indexOf(o) < m.layers.indexOf(l) &&
            sameRect(r, [(o.geometry as ViewGeometry).x, (o.geometry as ViewGeometry).y, (o.geometry as ViewGeometry).w, (o.geometry as ViewGeometry).h]))
        if (taken || g.controls === "none") continue
        out.push(l)
    }
    return out
}

// One zoom step about the viewport centre: the step of `+` and `-` on the view's keyboard stop.
// Settled at once, as a released key is. `dir` is +1 in, -1 out.
export function zoomStep(ctx: OverlayCtx, state: OverlayState, id: string, dir: 1 | -1): void {
    const l = ctx.manifest_.layers.find((x) => x.id === id && x.kind === "view")
    if (!l || state.drag_) return
    const g = l.geometry as ViewGeometry
    const t = ctx.manifest_.transforms[l.axis]
    const k = wheelScale(-dir * ZOOM_NOTCH, 0)
    if (state.wheelTimer_ !== null) { clearTimeout(state.wheelTimer_); state.wheelTimer_ = null }
    hideTip(ctx, state)
    if (g.mode === "orbit") {
        if (!g.limits) return
        const lim = viewDrag.zoom3(state, id, g.limits, k)
        void ctx.gesture_.settle({ id, limits: lim, settle: true })
        return
    }
    if (!t || !(g.w > 0) || !(g.h > 0)) return
    state.photoViewId_ = id
    const m = state.photo_
    const next = zoomAt(m, unmapPoint(m, { x: g.x + g.w / 2, y: g.y + g.h / 2 }), k)
    const lim = matrixLimits(t, next)
    if (!lim) return
    state.photo_ = next
    ctx.photoPaint_(next)
    void ctx.gesture_.settle({ id, ...lim, settle: true, s: next.s, tx: next.tx, ty: next.ty })
}

const ICONS = {
    in: '<path d="M12 6v12M6 12h12"/>',
    out: '<path d="M6 12h12"/>',
    reset: '<path d="M5.5 9.5A7 7 0 1 1 5 13.5"/><path d="M5 5v4.5h4.5"/>',
    pan: '<path d="M8 13V6.5a1.5 1.5 0 0 1 3 0V12"/><path d="M11 11.5V5a1.5 1.5 0 0 1 3 0v6.5"/><path d="M14 11.5V6.5a1.5 1.5 0 0 1 3 0V14"/><path d="M8 12.5l-1.3-1.4a1.5 1.5 0 0 0-2.3 1.9L8 18a4.5 4.5 0 0 0 3.7 2h1.8A4.5 4.5 0 0 0 18 15.5V9.5a1.5 1.5 0 0 1 3 0"/>',
}
const LABELS = { in: "Zoom in", out: "Zoom out", reset: "Reset view", pan: "Drag to pan" }
const PAN_TITLE = "Drag to pan (or Shift+drag)"
// The box's opacity while the pointer is on the plot but not on the box: quiet over the data,
// with the icon still about 4:1 against its own box on a white backdrop (3:1 is the floor for a
// control). The pointer on the box, a touch or the keyboard stop brings it to full.
export const VB_IDLE_OPACITY = 0.6

export const VIEW_BUTTONS_STYLE = `
:is(.masque-vb, .masque-vbp) { position: absolute; display: flex; flex-direction: column; box-sizing: border-box;
       opacity: 0; pointer-events: none; z-index: 12; overflow: hidden;
       background: var(--masque-tip-bg-resolved); color: var(--masque-tip-color-resolved);
       border: 1px solid var(--masque-tip-border-resolved); border-radius: var(--masque-tip-radius, 4px);
       box-shadow: var(--masque-tip-shadow, 0 2px 4px rgba(0,0,0,0.12), 0 8px 16px rgba(0,0,0,0.08));
       transition: opacity ${MOTION_MS}ms ease-out; }
:is(.masque-vb, .masque-vbp) { touch-action: manipulation; }
:is(.masque-vb, .masque-vbp).row { flex-direction: row; }
:is(.masque-vb, .masque-vbp)[hidden] { display: none; }
:is(.masque-vb, .masque-vbp).show { opacity: ${VB_IDLE_OPACITY}; pointer-events: auto; }
:is(.masque-vb, .masque-vbp).show:hover, :is(.masque-vb, .masque-vbp).show.full { opacity: 1; }
:is(.masque-vb, .masque-vbp) button { all: unset; box-sizing: border-box; width: var(--masque-vb-size, 24px); height: var(--masque-vb-size, 24px);
       display: grid; place-items: center; cursor: pointer; color: inherit;
       transition: background-color ${MOTION_MS}ms ease-out; }
@media (hover: hover) {
  :is(.masque-vb, .masque-vbp) button:hover { background: color-mix(in srgb, var(--masque-tip-bg-resolved), var(--masque-tip-color-resolved) 12%); }
}
:is(.masque-vb, .masque-vbp) button:active { background: color-mix(in srgb, var(--masque-tip-bg-resolved), var(--masque-tip-color-resolved) 20%); }
:is(.masque-vb, .masque-vbp) button + button { border-top: 1px solid var(--masque-tip-border-resolved); }
:is(.masque-vb, .masque-vbp).row button + button { border-top: none; border-left: 1px solid var(--masque-tip-border-resolved); }
:is(.masque-vb, .masque-vbp) button svg { width: var(--masque-vb-icon, 14px); height: var(--masque-vb-icon, 14px); pointer-events: none; }
:is(.masque-vb, .masque-vbp) .masque-vb-reset { display: none; }
:is(.masque-vb, .masque-vbp) button.dropped { display: none !important; }
/* Only reset is left, and it hasn't joined: the box holds its place, empty and unseen. */
:is(.masque-vb, .masque-vbp).bare:not(.moved) { visibility: hidden; }
/* The pan handle (#644): a round box of its own; a press and a drag pan the view. */
.masque-vbp { border-radius: 999px; }
.masque-vbp button { cursor: grab; touch-action: none; }
.masque-vbp.held button { cursor: grabbing; background: color-mix(in srgb, var(--masque-tip-bg-resolved), var(--masque-tip-color-resolved) 20%); }
:is(.masque-vb, .masque-vbp).moved .masque-vb-reset { display: grid; animation: masque-vb-join ${MOTION_MS}ms ease-out; }
@keyframes masque-vb-join { from { opacity: 0; } to { opacity: 1; } }
@media (prefers-color-scheme: dark) {
  :is(.masque-vb, .masque-vbp) { box-shadow: var(--masque-tip-shadow, 0 2px 4px rgba(0,0,0,0.4), 0 8px 16px rgba(0,0,0,0.3)); }
}
@media (prefers-reduced-motion: reduce) {
  :is(.masque-vb, .masque-vbp), :is(.masque-vb, .masque-vbp) button { transition: none; }
  :is(.masque-vb, .masque-vbp).moved .masque-vb-reset { animation: none; }
}
`

export interface ViewButtons {
    // Re-read the manifest and the widget's size: re-place every box. Cheap when nothing changed.
    layout_: () => void
    // Which views have moved: reset joins or leaves.
    sync_: () => void
    // A pointer at image px (x, y) over the plot, or null when it left. `touch` keeps the box
    // up after the finger lifts, until a touch lands elsewhere.
    pointer_: (p: { x: number; y: number } | null, touch: boolean) => void
    // Whether an event target is one of the boxes (a pointer leaving the plot onto a box).
    owns_: (target: EventTarget | null) => boolean
    // The channel is dead (a static export, a kernel gone): the buttons go.
    dead_: () => void
    // Where the stack sits on the plot whose viewport is `rect` (image px), for the Clear
    // button to sit beside (clearbutton.ts): its corner, whether it is a row, its button side
    // and how far it reaches from the corner along its long side, pan handle included, CSS px.
    // Null when that plot shows no stack.
    stack_: (rect: Rect) => StackSpot | null
    remove_: () => void
}

export interface StackSpot { corner: Corner; row: boolean; size: number; length: number }

interface Box {
    id: string
    rect: Rect // the view's viewport, image px
    place: Placement | null
    el: HTMLDivElement
    pan: HTMLDivElement // the pan handle's box; hidden on 2D views
    hasPan: boolean
    held: boolean // the handle is being dragged
    vp: [number, number, number, number] | null
    always: boolean
    home?: Corner // the corner picked at the view's home, kept while it is moved
}

export function buildViewButtons(ctx: OverlayCtx, state: OverlayState, shadow: ShadowRoot, pxPerCss: () => number): ViewButtons {
    const boxes = new Map<string, Box>()
    let hovered: string | null = null
    let touched: string | null = null
    let focused: string | null = null
    let dead = false
    let lastKey = ""
    const coarseQuery = typeof window.matchMedia === "function" ? window.matchMedia("(any-pointer: coarse)") : null

    const shown = (b: Box) => !dead && (b.always || b.id === hovered || b.id === touched || b.id === focused)
    const paint = () => {
        for (const b of boxes.values()) {
            const on = shown(b) && b.vp !== null
            // A finger has no hover and the keyboard stop means use: neither waits at the idle level.
            const full = b.id === touched || b.id === focused || b.held
            b.el.classList.toggle("show", on)
            b.el.classList.toggle("full", full)
            b.el.classList.toggle("moved", state.viewMoved_.has(b.id))
            b.pan.classList.toggle("show", on || b.held)
            b.pan.classList.toggle("full", full)
            b.pan.classList.toggle("held", b.held)
        }
    }

    const button = (key: keyof typeof ICONS): HTMLButtonElement => {
        const b = document.createElement("button")
        b.type = "button"
        b.className = `masque-vb-${key}`
        b.setAttribute("aria-label", LABELS[key])
        // Not tab stops: the view's own stop has +, -, 0 and Shift+arrows for these.
        b.tabIndex = -1
        b.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[key]}</svg>`
        return b
    }

    const make = (l: HitLayer): Box => {
        const el = document.createElement("div")
        el.className = "masque-vb"
        el.dataset.view = l.id
        el.setAttribute("role", "group")
        el.setAttribute("aria-label", "View controls")
        for (const key of ALL_BUTTONS) {
            const b = button(key)
            b.addEventListener("click", (e) => {
                e.preventDefault(); e.stopPropagation()
                if (key === "reset") resetView(ctx, state, l.id)
                else zoomStep(ctx, state, l.id, key === "in" ? 1 : -1)
                paint()
            })
            el.appendChild(b)
        }
        const pan = document.createElement("div")
        pan.className = "masque-vbp"
        pan.dataset.view = l.id
        pan.hidden = true
        const grip = button("pan")
        grip.title = PAN_TITLE
        pan.appendChild(grip)
        const g0 = l.geometry as ViewGeometry
        const box: Box = { id: l.id, rect: [g0.x, g0.y, g0.w, g0.h], place: null, el, pan, hasPan: false, held: false, vp: null, always: false }
        // A press on the handle pans the view from wherever the pointer goes, until it lifts.
        grip.addEventListener("pointerdown", (e) => {
            e.stopPropagation()
            const layer = ctx.manifest_.layers.find((x) => x.id === l.id && x.kind === "view")
            if (!layer || (e.pointerType === "mouse" && e.button !== 0)) return
            if (!beginPan(ctx, state, e, layer, layoutImagePx(ctx.base_, ctx.manifest_, e.clientX, e.clientY), true)) return
            hideTip(ctx, state)
            box.held = true
            paint()
            const id = e.pointerId
            const done = (ev: PointerEvent) => {
                if (ev.pointerId !== id) return
                window.removeEventListener("pointerup", done, true)
                window.removeEventListener("pointercancel", done, true)
                box.held = false
                paint()
            }
            window.addEventListener("pointerup", done, true)
            window.addEventListener("pointercancel", done, true)
        })
        grip.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation() })
        listen(el, l.id)
        listen(pan, l.id)
        shadow.appendChild(el)
        shadow.appendChild(pan)
        return box
    }

    // What both boxes do with the events that aren't their buttons'.
    const listen = (el: HTMLDivElement, id: string) => {
        // A press is the box's, not the plot's: no pick, no clear, no pan, no focus moved.
        const own = (e: Event) => { e.stopPropagation() }
        el.addEventListener("pointerdown", own)
        el.addEventListener("pointerup", own)
        el.addEventListener("mousedown", (e) => { e.preventDefault(); e.stopPropagation() })
        el.addEventListener("dblclick", (e) => { e.preventDefault(); e.stopPropagation() })
        // A wheel over the box is the plot's: the surface's handler decides (Ctrl/Cmd+wheel zooms,
        // a plain wheel scrolls the page), so the box leaves no dead spot in the plot.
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
            if (e.pointerType !== "touch" && hovered === id && !(e.relatedTarget === ctx.surface_) && !owns(e.relatedTarget)) { hovered = null; paint() }
        })
    }
    const owns = (target: EventTarget | null) =>
        [...boxes.values()].some((b) => target instanceof Node && (b.el.contains(target) || b.pan.contains(target)))

    const layout = () => {
        if (dead) return
        const m = ctx.manifest_
        const k = pxPerCss()
        const coarse = coarseQuery?.matches === true
        const views = viewsWithButtons(m)
        const key = JSON.stringify([k, coarse, m.width, m.height, m.occluders ?? null,
            views.map((l) => [l.id, (l.geometry as ViewGeometry).x, (l.geometry as ViewGeometry).y, (l.geometry as ViewGeometry).w, (l.geometry as ViewGeometry).h, (l.geometry as ViewGeometry).controls ?? ""]),
            Object.values(m.transforms).map((t) => t.viewport)])
        if (key === lastKey) { paint(); return }
        lastKey = key
        const keep = new Set(views.map((l) => l.id))
        for (const [id, b] of boxes) if (!keep.has(id)) { b.el.remove(); b.pan.remove(); boxes.delete(id) }
        for (const l of views) {
            const b = boxes.get(l.id) ?? make(l)
            boxes.set(l.id, b)
            const g = l.geometry as ViewGeometry
            b.always = g.controls === "always"
            // At home the data picks the corner; once the view has moved, the home pick holds.
            const moved = state.viewMoved_.has(l.id)
            const p = placeButtons(m, l, k, coarse, moved ? b.home : undefined)
            if (p && !moved) b.home = p.corner
            const vp = p ? visibleViewport(m, g) : null
            b.vp = vp
            b.rect = [g.x, g.y, g.w, g.h]
            b.place = p && vp && p.buttons.length + (p.pan ? 1 : 0) > 0 ? p : null
            b.hasPan = p?.pan === true
            b.el.hidden = !p || p.buttons.length === 0
            b.pan.hidden = !b.hasPan
            if (!p || !vp) continue
            b.el.classList.toggle("row", p.row)
            b.el.dataset.corner = p.corner
            b.pan.dataset.corner = p.corner
            for (const el of [b.el, b.pan]) {
                el.style.setProperty("--masque-vb-size", `${p.size}px`)
                el.style.setProperty("--masque-vb-icon", `${p.size === COARSE ? 24 : 14}px`)
            }
            for (const key of ALL_BUTTONS) b.el.querySelector(`.masque-vb-${key}`)?.classList.toggle("dropped", !p.buttons.includes(key))
            b.el.classList.toggle("bare", p.buttons.length === 1 && p.buttons[0] === "reset")
            // Percentages of the figure, so the box follows the widget's width without a re-place;
            // the inset is CSS px. Always placed by its top-left corner, where the box of all three
            // buttons starts: reset joins or leaves at the far end, and + and - never move under the
            // pointer. So a two-button row in `tr`/`br`, or a two-button `br` stack, sits one button
            // further in from the corner until reset joins.
            const W = m.width, H = m.height
            const [x, y, w, h] = vp
            const n = p.buttons.length
            const across = p.row ? boxLength(p.size, n) : boxBreadth(p.size)
            const down = p.row ? boxBreadth(p.size) : boxLength(p.size, n)
            b.el.style.left = p.corner === "tl"
                ? `calc(${(x / W) * 100}% + ${INSET}px)`
                : `calc(${((x + w) / W) * 100}% - ${INSET + across}px)`
            b.el.style.top = p.corner === "br"
                ? `calc(${((y + h) / H) * 100}% - ${INSET + down}px)`
                : `calc(${(y / H) * 100}% + ${INSET}px)`
            if (!p.pan) continue
            // The handle sits on the stack's inner side: below it in a top corner, above it at the
            // bottom right; in a row, toward the middle. With no stack it takes the corner itself.
            const br = boxBreadth(p.size)
            const gap = n > 0 ? PAN_GAP : 0
            const innerX = p.row ? across + gap : 0 // CSS px from the corner, along x
            const innerY = p.row ? 0 : down + gap
            b.pan.style.left = p.corner === "tl"
                ? `calc(${(x / W) * 100}% + ${INSET + innerX}px)`
                : `calc(${((x + w) / W) * 100}% - ${INSET + innerX + br}px)`
            b.pan.style.top = p.corner === "br"
                ? `calc(${((y + h) / H) * 100}% - ${INSET + innerY + br}px)`
                : `calc(${(y / H) * 100}% + ${INSET + innerY}px)`
        }
        paint()
    }

    // The box of the view the pointer would drag: the innermost one under it, so over an inset
    // the inset's buttons show, not its parent's (#559).
    const at = (p: { x: number; y: number }): string | null => {
        const l = innermostView(ctx.manifest_, p.x, p.y, "drag")
        const id = l ? owner(l.id) : null
        const v = id ? boxes.get(id)?.vp : null
        return v && p.x >= v[0] && p.x <= v[0] + v[2] && p.y >= v[1] && p.y <= v[1] + v[3] ? id : null
    }

    // The box a view shows: its own, or for a twin (same viewport) the first view's.
    const owner = (id: string): string | null => {
        if (boxes.has(id)) return id
        const m = ctx.manifest_
        const l = m.layers.find((x) => x.id === id && x.kind === "view")
        if (!l) return null
        const g = l.geometry as ViewGeometry
        for (const b of boxes.values()) {
            const o = m.layers.find((x) => x.id === b.id && x.kind === "view")
            const og = o?.geometry as ViewGeometry | undefined
            if (og && sameRect([g.x, g.y, g.w, g.h], [og.x, og.y, og.w, og.h])) return b.id
        }
        return null
    }

    // A touch outside the widget puts a touch-shown box away (one on the plot re-aims it).
    const onDocDown = (e: PointerEvent) => {
        if (e.pointerType !== "touch" || touched === null) return
        const path = typeof e.composedPath === "function" ? e.composedPath() : []
        if (path.includes(shadow.host) || path.includes(shadow as unknown as EventTarget)) return
        touched = null
        paint()
    }
    document.addEventListener("pointerdown", onDocDown, true)

    // The view's keyboard stop (dragkeys.ts): focus there shows its box.
    const onFocusIn = (e: Event) => {
        const t = e.target as HTMLElement | null
        const id = t?.classList?.contains("drag-stop") ? t.dataset.layer ?? null : null
        focused = id ? owner(id) : null
        paint()
    }
    const onFocusOut = (e: FocusEvent) => {
        const t = e.target as HTMLElement | null
        const id = t?.dataset?.layer
        if (id && owner(id) === focused) { focused = null; paint() }
    }
    shadow.addEventListener("focusin", onFocusIn)
    shadow.addEventListener("focusout", onFocusOut as EventListener)
    const onCoarse = () => layout()
    coarseQuery?.addEventListener?.("change", onCoarse)

    layout()
    return {
        layout_: layout,
        sync_: paint,
        pointer_: (p, touch) => {
            const id = p ? at(p) : null
            if (touch) touched = id
            else hovered = id
            paint()
        },
        owns_: owns,
        dead_: () => { dead = true; paint() },
        stack_: (rect) => {
            if (dead) return null
            for (const b of boxes.values()) {
                if (!b.place || !sameRect(b.rect, rect)) continue
                const p = b.place
                return { corner: p.corner, row: p.row, size: p.size, length: cornerLength(p.size, p.buttons.length, p.pan) }
            }
            return null
        },
        remove_: () => {
            shadow.removeEventListener("focusin", onFocusIn)
            shadow.removeEventListener("focusout", onFocusOut as EventListener)
            coarseQuery?.removeEventListener?.("change", onCoarse)
            document.removeEventListener("pointerdown", onDocDown, true)
            for (const b of boxes.values()) { b.el.remove(); b.pan.remove() }
            boxes.clear()
        },
    }
}
