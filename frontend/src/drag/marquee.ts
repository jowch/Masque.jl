import { SVG_NS, renderSelection } from "../highlight"
import { applyGridMarquee } from "../bond"
import { maskCount } from "../gridmask"
import { indicesInBox, manyHits, pickKey, picksInBox } from "../selection"
import { groupEnvelope, groupOf, groupSelection, rowsOfMarks } from "../linked"
import { clampX, clampY, MARQUEE_MIN_CSS } from "../state"
import type { Drag, FieldPick, FieldSelection, OverlayCtx, OverlayState } from "../state"
import type { HitLayer, LinkGroup } from "../types"

// --- marquee: drag a box over a plot to pick the marks inside (#335) ---
// It edits the picks of every `select = :many` field on that axis, the way a click does, and
// holds no value of its own. The box is drawn with the ROI outline recipe and is gone on release.

type Marquee = Extract<Drag, { kind: "marquee" }>
export type MarqueeMode = "add" | "subtract"

// What a box does with these keys held: Alt (Option on a Mac) takes out what it covers,
// Cmd (on a Mac) or Ctrl (elsewhere) adds, even from a selected mark, and with neither the
// press decides (`plain`). Alt wins when both are held (#684).
export function modeFor(plain: MarqueeMode, keys: { alt: boolean; toggle: boolean }): MarqueeMode {
    if (keys.alt) return "subtract"
    if (keys.toggle) return "add"
    return plain
}

// The minus badge's radius, CSS px. It sits on the corner the box started from, which the
// pointer never covers.
export const BADGE_CSS = 6

// The plot a marquee pressed among `axes` (axesAt's list) draws in: the innermost one, so a box
// started in an inset stays in the inset. Null when there is none.
export function marqueeAxis(ctx: OverlayCtx, axes: string[]): string | null {
    const area = (id: string) => { const v = ctx.manifest_.transforms[id].viewport; return v[2] * v[3] }
    return axes.reduce<string | null>((best, id) => best === null || area(id) < area(best) ? id : best, null)
}

// The fields a marquee on `axis` edits: the `many` fields of the bind drawn there or on a twin
// that shares its plot area. A box's target is the box's alone, so it is left out.
export function marqueeTargets(ctx: OverlayCtx, axis: string): HitLayer[] {
    const fields = ctx.manifest_.fields
    const tfs = ctx.manifest_.transforms
    const vp = tfs[axis].viewport
    const same = (id: string | undefined) => id !== undefined && tfs[id] !== undefined && !tfs[id].valueaxis &&
        tfs[id].viewport.every((v, k) => v === vp[k])
    // A linked plot is edited through its group, which holds many when the plot can't.
    const many = (l: HitLayer) => l.group !== undefined ? groupOf(ctx.manifest_, l)?.many === true : l.many === true
    return ctx.manifest_.layers.filter((l) =>
        same(l.axis) && many(l) && !l.brush && l.events.includes("click") &&
        (!fields || fields.includes(l.group ?? l.id)),
    )
}

// The groups among a marquee's targets, each once.
function targetGroups(ctx: OverlayCtx, targets: HitLayer[]): LinkGroup[] {
    const out: LinkGroup[] = []
    for (const t of targets) {
        const g = groupOf(ctx.manifest_, t)
        if (g && !out.includes(g)) out.push(g)
    }
    return out
}

// `plain` is the box's mode with no key held; `mode` its mode with the keys held at the press.
export function begin(
    state: OverlayState, axis: string, targets: HitLayer[], plain: MarqueeMode, mode: MarqueeMode,
    x: number, y: number, client: { x: number; y: number }, pointerId: number,
): Drag {
    const before = new Map<string, FieldSelection | undefined>()
    for (const t of targets) {
        const id = t.group ?? t.id
        before.set(id, state.sel_.get(id) ?? (t.group !== undefined ? { hits_: [], source_: null, rows_: [] } : undefined))
    }
    return {
        kind: "marquee", axis_: axis, targets_: targets, mode_: mode, plain_: plain, x0_: x, y0_: y, cx0_: client.x, cy0_: client.y,
        box_: { x, y, w: 0, h: 0 }, rect_: null, badge_: null, at_: { ...client }, before_: before, pointerId_: pointerId,
    }
}

function picksOf(sel: FieldSelection | undefined): FieldPick[] {
    return sel?.items_ ?? []
}

// What field `t` holds with the box where it is now.
function nextPicks(ctx: OverlayCtx, d: Marquee, t: HitLayer): FieldPick[] {
    const inside = picksInBox(ctx.manifest_, t, d.box_)
    const held = picksOf(d.before_.get(t.id))
    const ins = new Set(inside.map(pickKey))
    if (d.mode_ === "subtract") return held.filter((it) => !ins.has(pickKey(it)))
    const have = new Set(held.map(pickKey))
    return [...held, ...inside.filter((it) => !have.has(pickKey(it)))]
}

function setPicks(ctx: OverlayCtx, state: OverlayState, t: HitLayer, items: FieldPick[]): void {
    state.sel_.set(t.id, { hits_: manyHits(ctx.manifest_, items), source_: null, items_: items })
}

// What group `g` holds with the box where it is now: its rows at the press, with the rows of
// every mark of its plots in the box added, or taken out.
function nextRows(d: Marquee, g: LinkGroup): number[] {
    const inside: number[] = []
    for (const t of d.targets_) {
        if (t.group !== g.id) continue
        for (const r of rowsOfMarks(g, t, indicesInBox(t, d.box_))) if (!inside.includes(r)) inside.push(r)
    }
    const held = d.before_.get(g.id)?.rows_ ?? []
    const ins = new Set(inside)
    if (d.mode_ === "subtract") return held.filter((r) => !ins.has(r))
    return [...held, ...inside.filter((r) => !held.includes(r))]
}

// A press that hasn't moved MARQUEE_MIN_CSS yet is still a click.
export function active(d: Marquee): boolean {
    return d.rect_ !== null
}

// Moves the box's free corner to `p` (content px, clamped to the plot area) and shows what a
// release would pick. `client` is the pointer in client px. Returns the readout, or null while
// the press is still a click.
export function move(
    ctx: OverlayCtx, state: OverlayState, d: Marquee, p: { x: number; y: number }, client: { x: number; y: number },
): string | null {
    const t = ctx.manifest_.transforms[d.axis_] // marqueeAxis took the axis from these
    const cx = clampX(t, p.x), cy = clampY(t, p.y)
    if (d.rect_ === null) {
        if (Math.hypot(client.x - d.cx0_, client.y - d.cy0_) < MARQUEE_MIN_CSS) return null
        const rect = document.createElementNS(SVG_NS, "rect")
        rect.classList.add("masque-hi", "masque-roi", "masque-marquee")
        rect.setAttribute("vector-effect", "non-scaling-stroke")
        ctx.chromeAt_(d.axis_).appendChild(rect)
        d.rect_ = rect
    }
    const x0 = clampX(t, d.x0_), y0 = clampY(t, d.y0_)
    d.box_ = { x: Math.min(x0, cx), y: Math.min(y0, cy), w: Math.abs(cx - x0), h: Math.abs(cy - y0) }
    d.rect_.setAttribute("x", String(d.box_.x)); d.rect_.setAttribute("y", String(d.box_.y))
    d.rect_.setAttribute("width", String(d.box_.w)); d.rect_.setAttribute("height", String(d.box_.h))
    syncBadge(ctx, d, x0, y0)
    let n = 0
    for (const g of targetGroups(ctx, d.targets_)) {
        const rows = nextRows(d, g)
        state.sel_.set(g.id, groupSelection(ctx.manifest_, g, rows))
        n += rows.length
    }
    for (const tl of d.targets_) {
        if (tl.group !== undefined) continue
        if (tl.kind === "grid") {
            // A grid's cells are a mask: recomputed from the press-time mask on every move.
            applyGridMarquee(ctx, state, tl, d.box_, d.mode_, d.before_.get(tl.id))
            const mask = state.sel_.get(tl.id)?.mask_
            if (mask) n += maskCount(mask)
            continue
        }
        const items = nextPicks(ctx, d, tl)
        setPicks(ctx, state, tl, items)
        n += items.length
    }
    renderSelection(ctx, state)
    return `${n} selected`
}

// The fields a release sets: each target's picks, for the ones the box changed.
export function end(ctx: OverlayCtx, state: OverlayState, d: Marquee): Record<string, unknown> {
    remove(d)
    ctx.surface_.classList.remove("minus")
    const out: Record<string, unknown> = {}
    for (const g of targetGroups(ctx, d.targets_)) {
        const rows = nextRows(d, g)
        state.sel_.set(g.id, groupSelection(ctx.manifest_, g, rows))
        const was = d.before_.get(g.id)?.rows_ ?? []
        if (was.length !== rows.length || was.some((r, k) => r !== rows[k])) out[g.id] = groupEnvelope(g, rows)
    }
    for (const t of d.targets_) {
        if (t.group !== undefined) continue
        if (t.kind === "grid") {
            const env = applyGridMarquee(ctx, state, t, d.box_, d.mode_, d.before_.get(t.id))
            if (!sameMask(d.before_.get(t.id), state.sel_.get(t.id))) out[t.id] = env
            continue
        }
        const items = nextPicks(ctx, d, t)
        setPicks(ctx, state, t, items)
        const was = picksOf(d.before_.get(t.id))
        const same = was.length === items.length && was.every((it, k) => pickKey(it) === pickKey(items[k]))
        if (!same) out[t.id] = { items }
    }
    renderSelection(ctx, state)
    return out
}

// An aborted marquee puts every target's picks back as they were.
export function cancel(ctx: OverlayCtx, state: OverlayState, d: Marquee): void {
    remove(d)
    ctx.surface_.classList.remove("minus")
    for (const [id, sel] of d.before_) {
        state.sel_.set(id, sel ?? { hits_: [], source_: null, items_: [] })
    }
    renderSelection(ctx, state)
}

// Whether two selections of a grid field hold the same cells (no mask = none).
function sameMask(a: FieldSelection | undefined, b: FieldSelection | undefined): boolean {
    const x = a?.mask_, y = b?.mask_
    const nx = x ? maskCount(x) : 0, ny = y ? maskCount(y) : 0
    if (nx === 0 || ny === 0) return nx === ny
    return x!.length === y!.length && x!.every((v, k) => v === y![k])
}

// A removing box shows a minus badge on the corner it started from (#684): a white disc with
// the box's outline and a minus in the same grey, sized in CSS px whatever the figure's scale.
function syncBadge(ctx: OverlayCtx, d: Marquee, x: number, y: number): void {
    if (d.mode_ !== "subtract") {
        d.badge_?.remove()
        d.badge_ = null
        return
    }
    const w = ctx.base_.getBoundingClientRect().width
    const k = w > 0 ? ctx.manifest_.width / w : ctx.manifest_.scaling || 1
    const r = BADGE_CSS * k, arm = 0.5 * r
    if (d.badge_ === null) {
        const g = document.createElementNS(SVG_NS, "g")
        g.classList.add("masque-marquee-badge")
        const disc = document.createElementNS(SVG_NS, "circle")
        disc.classList.add("masque-handle")
        const bar = document.createElementNS(SVG_NS, "line")
        bar.classList.add("masque-marquee-minus")
        bar.setAttribute("vector-effect", "non-scaling-stroke")
        g.append(disc, bar)
        ctx.chromeAt_(d.axis_).appendChild(g)
        d.badge_ = g
    }
    const [disc, bar] = d.badge_.children
    disc.setAttribute("cx", String(x)); disc.setAttribute("cy", String(y)); disc.setAttribute("r", String(r))
    bar.setAttribute("x1", String(x - arm)); bar.setAttribute("x2", String(x + arm))
    bar.setAttribute("y1", String(y)); bar.setAttribute("y2", String(y))
}

function remove(d: Marquee): void {
    d.rect_?.remove()
    d.rect_ = null
    d.badge_?.remove()
    d.badge_ = null
}
