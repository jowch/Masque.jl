import { axisPoint, findBin, hitTestAt, innermostView, layerPoint, lineReadout, matrixLimits, resolvePayload, slopScale } from "./geometry"
import { drawHover, renderSelection } from "./highlight"
import { onMove, hideTip, hideViewReadout, showViewReadout, setTipText, setTipVisible, tipOffset, placeTip, setDragHoverChrome, setMarkAccent, updateLinkForHit } from "./hover"
import { hideCross } from "./cross"
import { cellRange, elementPicks, legendEdit, linePointHit, linkedIndices, manyHits, picksPoints, selectionFor, SELECTED_KINDS } from "./selection"
import { emptyMask, encodeMask, maskCount, maskHit, setBlock } from "./gridmask"
import { hasRegions, regionCells, regionOf, setRegionsOf } from "./regions"
import { clickRows, groupEnvelope, groupOf, groupSelection, legendEntryHeld, rowOf, rowsOfMarks } from "./linked"
import type { GridMask, MaskEnvelope } from "./gridmask"
import { layoutImagePx, touchReach, cancelPendingMove, cancelPendingDrag } from "./state"
import type { Drag, FieldPick, FieldSelection, OverlayCtx, OverlayState } from "./state"
import * as thresholdDrag from "./drag/threshold"
import * as roiDrag from "./drag/roi"
import * as spanDrag from "./drag/span"
import * as viewDrag from "./drag/view"
import * as marquee from "./drag/marquee"
import { isIdentity, panTo, unmapPoint } from "./photo"
import type { AxisTransform, GridGeometry, Hit, HitLayer, Limits3, Manifest, ThresholdGeometry, ViewGeometry } from "./types"

// setPointerCapture throws InvalidPointerId if the UA doesn't consider this pointerId active
// (observed live in Chromium for a synthetic/non-primary pointerId — real touch/pen input can
// hit the same path). An uncaught throw here would abort onDown before `e.preventDefault()`,
// so swallow it: the drag still proceeds on `drag`/"grabbing" state alone, just without the
// "events keep targeting `surface` even off-element" guarantee capture would otherwise add.
function tryCapture(surface: HTMLElement, pointerId: number): void {
    try {
        surface.setPointerCapture(pointerId)
    } catch {
        /* not capturable — drag proceeds uncaptured */
    }
}

export function shownViewTransform(ctx: OverlayCtx, id: string, fallback: AxisTransform): AxisTransform {
    const layer = ctx.manifest_.layers.find((l) => l.id === id)
    return layer ? ctx.manifest_.transforms[layer.axis] ?? fallback : fallback
}

// Returns whether a live wheel-idle timer was cleared. That timer is the only
// settle:true a notch has, so the caller owes a settle of the current photo.
export function clearWheelTimer(state: OverlayState): boolean {
    if (state.wheelTimer_ === null) return false
    clearTimeout(state.wheelTimer_)
    state.wheelTimer_ = null
    return true
}

// One photograph previews one view's pan or zoom at a time. Until that view's frame lands, a
// pan or zoom on another view would start from the first view's matrix and jump, so it waits
// (#559: an inset is grabbed right after its parent is panned).
export function photoHeldByOther(state: OverlayState, id: string): boolean {
    return state.photoViewId_ !== null && state.photoViewId_ !== id && !isIdentity(state.photo_)
}

function armPan(ctx: OverlayCtx, state: OverlayState, e: PointerEvent, viewId: string): void {
    const drag = state.drag_
    if (!drag || drag.kind !== "view" || drag.g_.mode !== "pan") return
    if (clearWheelTimer(state)) drag.settleOwed_ = true
    state.photoViewId_ = viewId
    // The base is untransformed, so this sample is a layout point. The anchor panTo
    // holds is the content pixel under that point.
    const layout = layoutImagePx(ctx.base_, ctx.manifest_, e.clientX, e.clientY)
    state.photoAnchor_ = unmapPoint(state.photo_, layout)
}

// An Axis3 pan's limits are where the next zoom or pan starts (#321).
function rememberSlide(state: OverlayState, d: Extract<Drag, { kind: "view" }>, input: Record<string, unknown>): void {
    if (d.base_ && Array.isArray(input.limits)) viewDrag.rememberView3(state, d.id_, d.base_, input.limits as Limits3)
}

function viewNeedsSettle(d: Extract<Drag, { kind: "view" }>): boolean {
    return d.lastInput_ !== undefined || d.settleOwed_ === true
}

export function settleCurrentPan(ctx: OverlayCtx, state: OverlayState, d: Extract<Drag, { kind: "view" }>): void {
    const lim = matrixLimits(shownViewTransform(ctx, d.id_, d.t_), state.photo_)
    if (lim) ctx.gesture_.settle({ id: d.id_, ...lim, settle: true, s: state.photo_.s, tx: state.photo_.tx, ty: state.photo_.ty })
}

// Takes the drag explicitly rather than reading `state.drag_` — onUp/onCancel null that out
// before this can run (see the reentrancy note there), so a stale read here would apply to a
// gesture that's already been discarded.
// `content(axis)` is the point on that axis's pixels under the pointer: the layout point
// carried back through the frame the live photograph moves the axis by (#391).
function pointerSpace(ctx: OverlayCtx, state: OverlayState, e: MouseEvent): {
    layout: { x: number; y: number }; content: (axis: string) => { x: number; y: number }
} {
    const layout = layoutImagePx(ctx.base_, ctx.manifest_, e.clientX, e.clientY)
    return { layout, content: (axis) => axisPoint(ctx.manifest_, state.photo_, state.photoViewId_, axis, layout) }
}

// The axis a marquee, threshold, span or ROI drag draws on.
function dragAxis(ctx: OverlayCtx, d: Exclude<Drag, { kind: "view" }>): string {
    if (d.kind === "marquee") return d.axis_
    return ctx.manifest_.layers.find((l) => l.id === d.id_)?.axis ?? ""
}

// A control moving under `onchange` redraws the figure as it goes, unless it was built with
// `update_while_dragging = false`. The bond still changes only on release.
function liveDrag(ctx: OverlayCtx, id: string): boolean {
    if (ctx.manifest_.onchange !== true) return false
    const g = ctx.manifest_.layers.find((l) => l.id === id)?.geometry as { settleOnly?: true } | undefined
    return g?.settleOnly !== true
}

function requestState(ctx: OverlayCtx, fields: Record<string, unknown>): void {
    ctx.gesture_.request({ onchange: true, state: { ...ctx.value_(), ...fields }, settle: false })
}

function applyDrag(ctx: OverlayCtx, state: OverlayState, d: Drag, e: PointerEvent): void {
    const space = pointerSpace(ctx, state, e)
    const layout = space.layout
    const content = d.kind === "view" ? layout : space.content(dragAxis(ctx, d))
    let text: string
    if (d.kind === "marquee") {
        // Alt or Cmd/Ctrl pressed or let go mid-drag switches the box between taking out and
        // adding (#684); the cursor's minus follows it.
        d.mode_ = marquee.modeFor(d.plain_, { alt: e.altKey, toggle: isToggleClick(e) })
        d.at_ = { x: e.clientX, y: e.clientY }
        ctx.surface_.classList.toggle("minus", d.mode_ === "subtract")
        const readout = marquee.move(ctx, state, d, content, { x: e.clientX, y: e.clientY })
        if (readout === null) return // still a click
        text = readout
    } else if (d.kind === "threshold") {
        text = thresholdDrag.move(d, content, ctx.tipDigits_, ctx.tipExplicit_)
        if (liveDrag(ctx, d.id_)) requestState(ctx, { [d.id_]: thresholdDrag.envelopeAt(d, content) })
    } else if (d.kind === "span") {
        text = spanDrag.move(d, content, ctx.tipDigits_, ctx.tipExplicit_)
        if (liveDrag(ctx, d.id_)) requestState(ctx, { [d.id_]: spanDrag.envelope(d) })
    } else if (d.kind === "view") {
        if (d.g_.mode === "orbit") {
            text = viewDrag.tip(d, layout, ctx.tipDigits_, ctx.tipExplicit_)
            if (Math.hypot(layout.x - d.x0_, layout.y - d.y0_) >= viewDrag.VIEW_MIN_PX) {
                const input = viewDrag.requestInput(d, layout, false)
                ctx.gesture_.request(input)
                d.lastInput_ = input
                rememberSlide(state, d, input)
            }
        } else {
            // Layout point. The base is not photographically transformed, so this is not
            // the content pixel — that is `photoAnchor_`, captured at pointerdown.
            const cur = layoutImagePx(ctx.base_, ctx.manifest_, e.clientX, e.clientY)
            const anchor = state.photoAnchor_ ?? unmapPoint(state.photo_, { x: d.x0_, y: d.y0_ })
            const next = panTo(anchor, cur, state.photo_.s)
            const lim = matrixLimits(shownViewTransform(ctx, d.id_, d.t_), next)
            text = lim ? viewDrag.limitsTip(lim, ctx.tipDigits_, d.t_, ctx.tipExplicit_) : viewDrag.tip(d, layout, ctx.tipDigits_, ctx.tipExplicit_)
            if (Math.hypot(cur.x - d.x0_, cur.y - d.y0_) >= viewDrag.VIEW_MIN_PX && lim) {
                state.photo_ = next
                ctx.photoPaint_(next)
                const input = { id: d.id_, ...lim, settle: false, s: next.s, tx: next.tx, ty: next.ty }
                ctx.gesture_.request(input)
                d.lastInput_ = input
            }
        }
    } else {
        text = roiDrag.move(ctx, state, d, content)
        if (liveDrag(ctx, d.id_)) requestState(ctx, roiDrag.fieldsNow(ctx, d))
    }
    if (d.kind === "view") {
        showViewReadout(ctx, state, text)
        return
    }
    setMarkAccent(ctx, null) // a drag readout is never a coloured element's tooltip
    setTipText(ctx, state, text)
    setTipVisible(ctx, true)
    const tp = tipOffset(ctx, e)
    placeTip(ctx, state, tp.x, tp.y)
}

// rAF-coalesce the drag path the same way hover's onMove coalesces hover: apply the first event
// of a burst immediately, then collapse any further events that land before the next frame into one.
function queueDrag(ctx: OverlayCtx, state: OverlayState, d: Drag, e: PointerEvent): void {
    if (state.pendingDrag_ !== null) { state.pendingDrag_ = e; return }
    applyDrag(ctx, state, d, e)
    if (typeof requestAnimationFrame !== "function") return
    state.pendingDrag_ = e
    state.dragRaf_ = requestAnimationFrame(() => {
        state.dragRaf_ = 0
        const last = state.pendingDrag_
        state.pendingDrag_ = null
        if (last && last !== e) applyDrag(ctx, state, d, last)
    })
}

// ctrl-click is a context menu on Apple platforms only.
export function isApplePlatform(): boolean {
    const nav = navigator as Navigator & { userAgentData?: { platform?: string } }
    const platform = nav.userAgentData?.platform
    if (platform) return platform === "macOS" || platform === "iOS"
    return /Mac|iPhone|iPad|iPod/.test(navigator.platform)
}

function isMacContextClick(e: { button: number; ctrlKey: boolean }): boolean {
    return e.button === 0 && e.ctrlKey && isApplePlatform()
}

// The modified click: Cmd on Apple platforms, where Ctrl-click is the context menu, and Ctrl
// elsewhere. On a `many` field it does what a plain click does; it adds a legend entry's marks
// to a linked `many` plot, and a modified click on empty space keeps a one-pick field's pick.
export function isToggleClick(e: { metaKey: boolean; ctrlKey: boolean }): boolean {
    return isApplePlatform() ? e.metaKey : e.ctrlKey
}

// The menu is hit-tested after pointerdown returns, or after pointerup on Windows.
// Restoring any sooner targets this surface again. WebKit hit-tests the menu a second time
// once the contextmenu event's dispatch returns, after its microtasks have run, so the
// restore waits for a task. The timer covers a press that never produces either event.
function passContextToBase(surface: HTMLElement, pointerId: number): void {
    surface.classList.add("passthrough")
    let restored = false
    let timer = 0
    const restore = () => {
        if (restored) return
        restored = true
        surface.classList.remove("passthrough")
        window.removeEventListener("contextmenu", onMenu, true)
        window.removeEventListener("pointerup", onPointerUp, true)
        window.removeEventListener("pointercancel", onPointerCancel, true)
        window.clearTimeout(timer)
    }
    const onMenu = () => { window.setTimeout(restore, 0) }
    const onPointerUp = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return
        window.setTimeout(restore, 0)
    }
    const onPointerCancel = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return
        restore()
    }
    window.addEventListener("contextmenu", onMenu, true)
    window.addEventListener("pointerup", onPointerUp, true)
    window.addEventListener("pointercancel", onPointerCancel, true)
    timer = window.setTimeout(restore, 1000)
}

// A plain marquee adds to the picks, or takes out what it covers when it starts on a mark or a
// grid cell that is already picked (as Cmd-drag does in Finder) (#358). Alt and Cmd/Ctrl
// override it (marquee.modeFor, #684). One mode covers every field the box edits, so marks and
// cells always agree.
function marqueeMode(manifest: Manifest, state: OverlayState, under: Hit | null, targets: HitLayer[], p: { x: number; y: number }): marquee.MarqueeMode {
    if (under === null || !targets.includes(under.layer)) return "add"
    const g = groupOf(manifest, under.layer)
    if (g) {
        const r = rowOf(g, under.layer, under.index)
        return r !== undefined && (state.sel_.get(g.id)?.rows_ ?? []).includes(r) ? "subtract" : "add"
    }
    const sel = state.sel_.get(under.layer.id)
    // On a line that takes points, the pick under the press is its nearest data point.
    const sample = picksPoints(under.layer) ? lineSample(manifest, under, p.x, p.y) : undefined
    const held = under.layer.kind === "grid" ?
        sel?.mask_?.[under.index] === 1 :
        (sel?.items_ ?? []).some((it) => it.index === under.index && it.sample === sample)
    return held ? "subtract" : "add"
}

// Start a pan of `viewLayer` from layout px `at`, whatever drag the press would otherwise
// start: Shift+drag, a middle-button drag (#642), or a press on the corner pan handle (#644).
// On an Axis3 it pans the limits instead of orbiting (#321). The pointer is captured by the
// surface, so the rest of the drag runs through onMove and onUp as any view drag does.
export function beginPan(ctx: OverlayCtx, state: OverlayState, e: PointerEvent, viewLayer: HitLayer, at: { x: number; y: number }, handle = false): boolean {
    e.preventDefault()
    if (state.drag_) return false
    const g = viewLayer.geometry as ViewGeometry
    if (g.mode === "pan" && photoHeldByOther(state, viewLayer.id)) return false
    const base = g.mode === "orbit" && g.limits ? viewDrag.view3Base(state, viewLayer.id, g.limits) : undefined
    state.drag_ = viewDrag.begin(viewLayer.id, g, ctx.manifest_.transforms[viewLayer.axis], at.x, at.y, e.pointerId, true, base)
    if (handle && state.drag_.kind === "view") state.drag_.handle_ = true
    if (g.mode === "pan") armPan(ctx, state, e, viewLayer.id)
    hideCross(ctx, state)
    ctx.surface_.classList.add("grabbing")
    tryCapture(ctx.surface_, e.pointerId)
    return true
}

// Where a box pressed at layout px `layout` draws and what it edits: the innermost plot under
// it with a `many` field, and the mark under the press. Null where a press draws no box: off
// every such plot, or on a legend inside the axis, where a press is a press on the legend.
function marqueeAt(
    ctx: OverlayCtx, state: OverlayState, layout: { x: number; y: number }, slop: number,
): { axis: string; targets: HitLayer[]; under: Hit | null } | null {
    const axis = marquee.marqueeAxis(ctx, axesAt(ctx, layout.x, layout.y))
    const targets = axis === null ? [] : marquee.marqueeTargets(ctx, axis)
    if (axis === null || !targets.length) return null
    const under = hitTestAt(ctx.manifest_, layout.x, layout.y, state.photo_, "click", state.photoViewId_, slop)
    if (under?.layer.links) return null
    return { axis, targets, under }
}

// The cursor shows a minus while Alt is held where an Alt-drag would draw a box, and while a
// box takes marks out (#684). `e` carries the keys and the pointer's client position; null
// is a pointer off the figure.
export function syncMinusCursor(ctx: OverlayCtx, state: OverlayState, e: { clientX: number; clientY: number; altKey: boolean } | null): void {
    const d = state.drag_
    if (d?.kind === "marquee") return // applyDrag keeps it in step with the box
    let on = false
    if (e !== null && e.altKey && d === null) {
        const layout = layoutImagePx(ctx.base_, ctx.manifest_, e.clientX, e.clientY)
        const slop = slopScale(ctx.manifest_, ctx.base_.getBoundingClientRect().width)
        const hit = hitTestAt(ctx.manifest_, layout.x, layout.y, state.photo_, "drag", state.photoViewId_, slop)
        on = (!hit || hit.layer.kind === "view") && marqueeAt(ctx, state, layout, slop) !== null
    }
    ctx.surface_.classList.toggle("minus", on)
}

// Alt or Cmd/Ctrl pressed or let go while a box is drawn, with the pointer still: the box
// switches between adding and taking out at once (#684). Returns whether a box took the key.
export function rekeyMarquee(ctx: OverlayCtx, state: OverlayState, e: KeyboardEvent): boolean {
    const d = state.drag_
    if (d?.kind !== "marquee") return false
    // A move still waiting for its frame carries the old keys: apply its position now instead.
    const last = state.pendingDrag_
    const at = last ? { x: last.clientX, y: last.clientY } : d.at_
    cancelPendingDrag(state)
    const ev = { clientX: at.x, clientY: at.y, altKey: e.altKey, metaKey: e.metaKey, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey, pointerId: d.pointerId_ }
    applyDrag(ctx, state, d, ev as unknown as PointerEvent)
    return true
}

export function onDown(ctx: OverlayCtx, state: OverlayState, e: PointerEvent): void {
    // A drag is already in progress (e.g. a second concurrent touch) — refuse to let a new
    // pointer overwrite the first one's `drag` and pointer capture mid-gesture.
    if (state.drag_) return
    cancelPendingMove(state)
    state.justDragged_ = false
    // A middle-button drag pans the view under it, as Shift+drag does (#642). Any other button
    // but the main one leaves the press to the browser; preventDefault here would suppress the
    // native menu.
    const middle = e.button === 1 && !isMacContextClick(e)
    if ((e.button !== 0 && !middle) || isMacContextClick(e)) {
        if (e.button === 2 || isMacContextClick(e)) passContextToBase(ctx.surface_, e.pointerId)
        return
    }
    // A middle press off every view is the browser's (autoscroll, paste): no focus moved.
    if (middle) {
        const at = layoutImagePx(ctx.base_, ctx.manifest_, e.clientX, e.clientY)
        if (!innermostView(ctx.manifest_, at.x, at.y)) return
    }
    // A press focuses the surface, so Escape and the arrows work after a click (#380). The
    // browser would do this itself, but the preventDefault calls below (marquee, pan, drags)
    // cancel it. preventScroll: a click on a plot half off-screen must not jump the page.
    // Chromium counts a focus() from script as keyboard focus and draws the focus outline,
    // so pointer-focus hides it until a key is pressed (mount.ts).
    ctx.surface_.classList.add("pointer-focus")
    ctx.surface_.focus({ preventScroll: true })
    const { layout, content } = pointerSpace(ctx, state, e)
    const slop = slopScale(ctx.manifest_, ctx.base_.getBoundingClientRect().width)
    // Shift+drag and a middle-button drag force view (arbitration vs box-select / ROI /
    // threshold).
    if (e.shiftKey || middle) {
        // The innermost view under the press, as for a plain drag (#559).
        const viewLayer = innermostView(ctx.manifest_, layout.x, layout.y)
        if (viewLayer) {
            beginPan(ctx, state, e, viewLayer, layout)
            return
        }
    }
    // A finger grabs a handle by its larger grab area (#530).
    const finger = touchReach(ctx.base_, ctx.manifest_, e.pointerType)
    const hit = hitTestAt(ctx.manifest_, layout.x, layout.y, state.photo_, "drag", state.photoViewId_, slop, finger)
    // A marquee: a drag on a plot with no view, or Cmd/Ctrl+drag or Alt-drag on any plot, where
    // a field holds several picks (#682). Cmd/Ctrl adds, Alt takes out (#684). A threshold line
    // or an ROI box under the press still takes the drag. Ctrl on a Mac never gets here: it is
    // the context click.
    if (!hit || (hit.layer.kind === "view" && (isToggleClick(e) || e.altKey))) {
        const at = marqueeAt(ctx, state, layout, slop)
        if (at !== null) {
            const p = content(at.axis)
            const plain = marqueeMode(ctx.manifest_, state, at.under, at.targets, p)
            const mode = marquee.modeFor(plain, { alt: e.altKey, toggle: isToggleClick(e) })
            state.drag_ = marquee.begin(state, at.axis, at.targets, plain, mode, p.x, p.y, { x: e.clientX, y: e.clientY }, e.pointerId)
            tryCapture(ctx.surface_, e.pointerId)
            e.preventDefault()
            return
        }
    }
    if (!hit) return
    if (hit.layer.kind === "threshold") {
        const line = ctx.thresholdLines_.get(hit.layer.id)
        if (!line) return
        state.drag_ = thresholdDrag.begin(hit.layer.id, line, hit.layer.geometry as ThresholdGeometry, ctx.manifest_.transforms[hit.layer.axis], e.pointerId)
    } else if (hit.layer.kind === "span" && hit.spanPart_) {
        const band = ctx.spanBands_.get(hit.layer.id)
        if (!band) return
        // Inside the band a mark under the press keeps its click; the band moves from
        // anywhere else inside it.
        if (hit.spanPart_.move) {
            const under = hitTestAt(ctx.manifest_, layout.x, layout.y, state.photo_, "click", state.photoViewId_, slop)
            if (under && SELECTED_KINDS.has(under.layer.kind)) return
        }
        const p = content(hit.layer.axis)
        state.drag_ = spanDrag.begin(hit.layer.id, band, hit.spanPart_, band.g_.orientation === "h" ? p.y : p.x, e.pointerId)
    } else if (hit.layer.kind === "roi" && hit.roiPart_) {
        const box = ctx.roiBoxes_.get(hit.layer.id)
        if (!box) return
        const p = content(hit.layer.axis)
        if (hit.roiPart_.move) {
            state.drag_ = roiDrag.begin(hit.layer.id, box, { move: true }, p.x - box.g_.x, p.y - box.g_.y, e.pointerId)
        } else if (hit.roiPart_.edge) {
            const edge = hit.roiPart_.edge
            // ax/ay carry the ONE fixed opposite edge for this drag (the other axis is untouched
            // by move()'s edge branch) — same "precompute the fixed reference point" convention
            // as the corner branch below, just one axis at a time.
            const ax = edge === "w" ? box.g_.x + box.g_.w : edge === "e" ? box.g_.x : p.x
            const ay = edge === "n" ? box.g_.y + box.g_.h : edge === "s" ? box.g_.y : p.y
            state.drag_ = roiDrag.begin(hit.layer.id, box, { edge }, ax, ay, e.pointerId)
        } else {
            const k = hit.roiPart_.corner as number
            const c = [[box.g_.x, box.g_.y], [box.g_.x + box.g_.w, box.g_.y], [box.g_.x + box.g_.w, box.g_.y + box.g_.h], [box.g_.x, box.g_.y + box.g_.h]]
            const opp = c[(k + 2) % 4]
            state.drag_ = roiDrag.begin(hit.layer.id, box, { corner: k }, opp[0], opp[1], e.pointerId)
        }
    } else if (hit.layer.kind === "view") {
        // One finger scrolls the page past a view; two move it (touchviews.ts, #537).
        if (finger) return
        const g = hit.layer.geometry as ViewGeometry
        if (g.mode === "pan" && photoHeldByOther(state, hit.layer.id)) { e.preventDefault(); return }
        state.drag_ = viewDrag.begin(hit.layer.id, g, ctx.manifest_.transforms[hit.layer.axis], layout.x, layout.y, e.pointerId)
        if (g.mode === "pan") armPan(ctx, state, e, hit.layer.id)
    } else return
    hideCross(ctx, state)
    ctx.surface_.classList.add("grabbing")
    tryCapture(ctx.surface_, e.pointerId)
    e.preventDefault()
}

export function onUp(ctx: OverlayCtx, state: OverlayState, e: PointerEvent): void {
    cancelPendingMove(state)
    state.lastUp_ = e.button === 0 ? { x: e.clientX, y: e.clientY, type_: e.pointerType } : null
    const d = state.drag_
    // Ignore a pointer that isn't the one that owns this drag (e.g. a second touch lifting
    // first) — without this, any pointer's up committed and ended whichever drag happened
    // to be in flight, at that pointer's own coordinates.
    if (!d || e.pointerId !== d.pointerId_) return
    cancelPendingDrag(state)
    // Claim (null out) `drag` BEFORE releasing capture: releasePointerCapture can synchronously
    // dispatch lostpointercapture (spec leaves the exact timing to "process pending pointer
    // capture", which runs between dispatches — implementation-dependent), and onLostCapture
    // also nulls `drag`. Reading `state.drag_` after that point would see null (or a new drag, if
    // one had already started) instead of the gesture this event belongs to — so everything
    // below operates on the locally-claimed `d`, never `state.drag_`.
    state.drag_ = null
    if (ctx.surface_.hasPointerCapture(e.pointerId)) ctx.surface_.releasePointerCapture(e.pointerId)
    if (d.kind === "marquee") {
        applyDrag(ctx, state, d, e)
        // A press that never became a drag is a click, which onClick handles.
        state.justDragged_ = marquee.active(d)
        if (state.justDragged_) ctx.commit_(marquee.end(ctx, state, d))
        else ctx.surface_.classList.remove("minus") // the next move puts it back if Alt is held
        hideTip(ctx, state)
        return
    }
    // Apply the release event's own position synchronously — a coalesced rAF frame may have
    // been dropped, and the commit below reads mutated drag state, not e, so the final visual
    // (and the value it derives from) must come from this event.
    applyDrag(ctx, state, d, e)
    const { layout, content } = pointerSpace(ctx, state, e)
    if (d.kind === "threshold") {
        ctx.commit_({ [d.id_]: thresholdDrag.end(d, content(dragAxis(ctx, d))) })
    } else if (d.kind === "span") {
        // A press that never moved the band leaves the field as it was.
        if (d.moved_) ctx.commit_({ [d.id_]: spanDrag.envelope(d) })
    } else if (d.kind === "view") {
        // §12.3: a view gesture commits nothing — no bond write, no "input" event.
        // Settle is gated on whether a request actually went out during this drag
        // (`lastInput_`), NOT on the release point's own distance from x0/y0 (round-1 review,
        // finding #2): a drag that went out past VIEW_MIN_PX and drifted back near the start
        // before release still sent ppu=1 frames and owes the ppu restore, even though this
        // release point alone reads as a micro-drag. The payload itself still uses the fresh
        // release position, not the (possibly stale) last in-drag one.
        if (d.g_.mode === "pan") {
            if (viewNeedsSettle(d)) settleCurrentPan(ctx, state, d)
        } else if (d.lastInput_ !== undefined) {
            const input = viewDrag.requestInput(d, layout, true)
            ctx.gesture_.settle(input)
            rememberSlide(state, d, input)
        }
        state.photoAnchor_ = null
    } else {
        ctx.commit_(roiDrag.end(ctx, state, d))
    }
    hideTip(ctx, state); hideViewReadout(ctx); ctx.surface_.classList.remove("grabbing"); setDragHoverChrome(ctx, state, null)
    if (d.kind === "view") {
        const dist = Math.hypot(layout.x - d.x0_, layout.y - d.y0_)
        // The pointer is captured to the surface, so the click after a press on the pan handle lands
        // here: counting it as a drag keeps it (and a double-click) off the plot.
        state.justDragged_ = d.handle_ === true || dist >= viewDrag.VIEW_MIN_PX
    } else {
        state.justDragged_ = true
    }
}

// pointercancel: the interaction was aborted out from under us (browser-initiated gesture
// takeover, stylus leaving range, etc.) — unlike pointerup this is not a commit, just a clean
// reset so drag can't stay non-null with the cursor stuck in "grabbing". None of the three kinds
// roll back their visual state on cancel (the box/line intentionally stays put), so there's no
// per-kind cancel hook to call into here.
export function onCancel(ctx: OverlayCtx, state: OverlayState, e: PointerEvent): void {
    // Same pointerId gate as onUp — a non-owning pointer's cancel must not touch a drag it
    // didn't start.
    if (!state.drag_ || e.pointerId !== state.drag_.pointerId_) return
    const d = state.drag_ // claim before nulling, same reentrancy hazard onUp documents
    cancelPendingDrag(state)
    state.drag_ = null // claim before releasePointerCapture, same reentrancy hazard as onUp
    if (ctx.surface_.hasPointerCapture(e.pointerId)) ctx.surface_.releasePointerCapture(e.pointerId)
    ctx.surface_.classList.remove("grabbing"); setDragHoverChrome(ctx, state, null)
    hideTip(ctx, state)
    hideViewReadout(ctx)
    if (d.kind === "marquee") { marquee.cancel(ctx, state, d); return }
    // §12.5 (round-1 review, finding #2): a cancelled gesture is not a commit, but if it already
    // sent an in-drag (ppu=1) request it still owes the ppu restore — nothing else ever
    // re-renders this static widget, so skipping settle here strands it at low resolution
    // permanently. Unlike onUp this isn't a release in the commit sense, but the cancel event's
    // own position is the best available stand-in for "where the camera actually is now."
    if (d.kind === "view" && viewNeedsSettle(d)) {
        if (d.g_.mode === "pan") {
            // A micro press never moved the photo. Only a drag that already sent a frame
            // re-reads the pointer, and that read is the layout point.
            if (d.lastInput_ !== undefined) {
                const cur = layoutImagePx(ctx.base_, ctx.manifest_, e.clientX, e.clientY)
                const anchor = state.photoAnchor_ ?? unmapPoint(state.photo_, { x: d.x0_, y: d.y0_ })
                state.photo_ = panTo(anchor, cur, state.photo_.s)
                ctx.photoPaint_(state.photo_)
            }
            settleCurrentPan(ctx, state, d)
        } else if (d.lastInput_ !== undefined) {
            const p = layoutImagePx(ctx.base_, ctx.manifest_, e.clientX, e.clientY)
            const input = viewDrag.requestInput(d, p, true)
            ctx.gesture_.settle(input)
            rememberSlide(state, d, input)
        }
    }
    if (d.kind === "view") state.photoAnchor_ = null
}

// lostpointercapture fires after any capture release, including the explicit ones in onUp/
// onCancel above (where drag is already null by the time this runs — a no-op then). It's the
// safety net for capture being taken away some other way while a drag is still in progress.
export function onLostCapture(ctx: OverlayCtx, state: OverlayState): void {
    cancelPendingDrag(state)
    if (!state.drag_) return
    const d = state.drag_ // claim before nulling, same reentrancy hazard onUp documents
    ctx.surface_.classList.remove("grabbing"); setDragHoverChrome(ctx, state, null)
    hideTip(ctx, state)
    hideViewReadout(ctx)
    state.drag_ = null
    if (d.kind === "marquee") { marquee.cancel(ctx, state, d); return }
    // Same §12.5 obligation as onCancel — but this handler gets no event/position at all, so the
    // last camera a request actually carried is the only thing available to resettle with.
    if (d.kind === "view" && viewNeedsSettle(d)) {
        if (d.g_.mode === "pan") {
            settleCurrentPan(ctx, state, d)
        } else if (d.lastInput_ !== undefined) {
            ctx.gesture_.settle({ ...d.lastInput_, settle: true })
        }
    }
    if (d.kind === "view") state.photoAnchor_ = null
}

// Escape during a marquee drops the box and puts the picks back, as a pointercancel does, and
// swallows the click its release would send. Returns whether there was a marquee to drop.
export function abortMarquee(ctx: OverlayCtx, state: OverlayState): boolean {
    const d = state.drag_
    if (d?.kind !== "marquee") return false
    cancelPendingDrag(state)
    state.drag_ = null // claim before releasePointerCapture, same reentrancy hazard as onUp
    if (ctx.surface_.hasPointerCapture(d.pointerId_)) ctx.surface_.releasePointerCapture(d.pointerId_)
    hideTip(ctx, state)
    marquee.cancel(ctx, state, d)
    state.justDragged_ = true // onDown resets it at the next press
    return true
}

// The click→bond commit, factored out of onClick so keyboard.ts's Enter/Space can dispatch the
// identical bond value for a keyboard-focused hit — same highlight draw, same payload
// resolution, same "input" event.
export function commitClick(ctx: OverlayCtx, state: OverlayState, hit: Hit, px: number, py: number, toggle = false): void {
    if (hit.layer.group !== undefined) { commitGroupClick(ctx, state, hit); return }
    if (hit.layer.many) { commitManyClick(ctx, state, hit, px, py); return }
    // A line picks the data point nearest the click, the one hover reads out. A click with no
    // sample to name (the nearest one is off screen) commits nothing, and returns before
    // drawHover: the pointer is already over the line, so its hover outline is already drawn.
    let sample: number | undefined
    let point: Hit | null = null
    if (picksPoints(hit.layer)) {
        sample = lineSample(ctx.manifest_, hit, px, py)
        point = sample === undefined ? null : linePointHit(ctx.manifest_, hit.layer, hit.index, sample)
        if (!point) return
    }
    // Must precede drawHi so its already-selected guard sees the new selKeys_ entry. `null`
    // means this click isn't a selection gesture at all (e.g. an :axis hit) — leave the
    // selection untouched rather than clearing it.
    const next = point ? [point] : selectionFor(hit, ctx.manifest_)
    // A second click on the element that made the field's pick takes it back: the highlight
    // clears and the field returns to `null`, its value before any click. Other fields keep theirs.
    const field = hit.layer.id
    // A legend outside the bind value keeps no selection of its own: its plots' fields hold
    // the picks, and its entry counts as picked while they hold every mark it names, so undo,
    // Escape or a mark taken out never leave it stale.
    const own = !ctx.manifest_.fields || ctx.manifest_.fields.includes(field)
    const src = state.sel_.get(field)?.source_ ?? null
    const off = next !== null && (own ? src !== null && src.index === hit.index && src.sample === sample : legendEntryHeld(ctx.manifest_, state.sel_, hit.layer, hit.index))
    const source = sample === undefined ? { layer: field, index: hit.index } : { layer: field, index: hit.index, sample }
    const linked = legendPicks(ctx, state, hit, next !== null && !off, toggle)
    if (next !== null) {
        if (own) state.sel_.set(field, off ? { hits_: [], source_: null } : { hits_: next, source_: source })
        renderSelection(ctx, state)
    }
    drawHover(ctx, state, hit)
    // Keep keyboard focus in sync with the mouse, but ONLY once keyboard nav is already
    // engaged (state.focusIdx_ !== null) — gating on that, not just "click landed on a
    // focus-list element", matters for a PURE mouse user: setting state.focusHit_ unconditionally
    // regressed the locked hover-fade recipe, because restoreFocus's later redraw
    // (hover.ts:restoreFocus -> highlight.ts:drawHi) is a no-op when hiKey_ already matches —
    // so a click, then a miss, would leave the ring never fading at all for someone who never
    // touched the keyboard. Gated this way: arrowing to element A then mouse-clicking element B
    // still resyncs focusHit_ to B (so a later miss doesn't wrongly restore A's stale ring), but
    // clicking B with no prior keyboard focus leaves focusHit_ null and the plain hover-fade
    // path (clearHi) runs exactly as before this feature existed.
    syncFocus(ctx, state, hit)
    // No `payload` for an element kind: Julia already reconstructs it from the manifest
    // (`_bond_payload`), so uploading it here is dead weight the receiver discards (#109).
    // `resolvePayload` still resolves it for hover.ts's tooltip templates, which need it for
    // every kind including element ones — only the wire value skips it.
    let value: { layer: string; index: number; sample?: number; payload?: unknown } | null = null
    if (!off) {
        value = { ...source }
        if (!SELECTED_KINDS.has(hit.layer.kind)) value.payload = resolvePayload(hit, ctx.manifest_, px, py)
    }
    ctx.commit_({ ...linked, [field]: value })
}

// A legend click is also a tool on the plots its entry stands for. The entry's own field decides
// the gesture once, so the legend and its plots never disagree: an entry the click turns on
// gives each linked plot whose field holds several picks the entry's marks (Cmd/Ctrl, or an
// entry whose own field holds several picks, adds them), and an entry it turns off takes them
// out (`legendEdit`). Returns the fields it changed.
function legendPicks(ctx: OverlayCtx, state: OverlayState, hit: Hit, on: boolean, toggle: boolean): Record<string, unknown> {
    const out: Record<string, unknown> = {}
    if (!hit.layer.links?.length) return out
    const fields = ctx.manifest_.fields
    // A linked plot's marks stand for rows of its group, edited once for all its plots.
    const groupRows = new Map<string, number[]>()
    for (const [layer, picked] of linkedIndices(ctx.manifest_, hit.layer, hit.index)) {
        const g = groupOf(ctx.manifest_, layer)
        if (g) {
            if (!g.many || !layer.events.includes("click")) continue
            const rows = groupRows.get(g.id) ?? []
            for (const r of rowsOfMarks(g, layer, picked)) if (!rows.includes(r)) rows.push(r)
            groupRows.set(g.id, rows)
            continue
        }
        if (!layer.many || layer.brush || !layer.events.includes("click")) continue
        if (fields && !fields.includes(layer.id)) continue
        const items = legendEdit(state.sel_.get(layer.id)?.items_ ?? [], elementPicks(ctx.manifest_, layer, picked), on, toggle)
        state.sel_.set(layer.id, { hits_: manyHits(ctx.manifest_, items), source_: null, items_: items })
        out[layer.id] = { items }
    }
    for (const [id, picked] of groupRows) {
        const g = ctx.manifest_.groups!.find((x) => x.id === id)!
        if (fields && !fields.includes(id)) continue
        const cur = state.sel_.get(id)?.rows_ ?? []
        const want = new Set(picked)
        const rows = !on ? cur.filter((r) => !want.has(r)) : !toggle ? picked : [...cur, ...picked.filter((r) => !cur.includes(r))]
        state.sel_.set(id, groupSelection(ctx.manifest_, g, rows))
        out[id] = groupEnvelope(g, rows)
    }
    return out
}

// A click on a linked plot's mark edits its group's rows (linked.ts's clickRows): the mark's
// row joins or leaves the group's selection, and every plot of the group shows it.
function commitGroupClick(ctx: OverlayCtx, state: OverlayState, hit: Hit): void {
    const g = groupOf(ctx.manifest_, hit.layer)
    const row = g ? rowOf(g, hit.layer, hit.index) : undefined
    if (!g || row === undefined) return
    const rows = clickRows(g, state.sel_.get(g.id)?.rows_ ?? [], row)
    state.sel_.set(g.id, groupSelection(ctx.manifest_, g, rows))
    renderSelection(ctx, state)
    drawHover(ctx, state, hit)
    updateLinkForHit(ctx, state, hit)
    syncFocus(ctx, state, hit)
    ctx.commit_({ [g.id]: groupEnvelope(g, rows) })
}

function syncFocus(ctx: OverlayCtx, state: OverlayState, hit: Hit): void {
    if (state.focusIdx_ === null) return
    // A click on a non-focus-list kind (e.g. :grid/:axis) while keyboard focus was already
    // on some other element must leave that focus alone, not clear it.
    const idx = ctx.focusable_.findIndex((r) => r.layer_ === hit.layer && r.index_ === hit.index)
    if (idx >= 0) {
        state.focusIdx_ = idx
        state.focusHit_ = hit
        state.focusTipHtml_ = null
        state.focusTipCss_ = null
    }
}

// The data point a click on line `hit` names: the one its readout shows, else the nearest.
function lineSample(manifest: Manifest, hit: Hit, px: number, py: number): number | undefined {
    return (hit.pt_ ?? lineReadout(hit.layer, hit.index, px, py, manifest.transforms[hit.layer.axis]))?.[0]
}

// A click on a `many` field adds the mark, or takes it out when it is held, with or without
// Cmd/Ctrl, so a stray click never throws the other picks away (#358). An axis spot is never
// "held": each click is a new spot.
function commitManyClick(ctx: OverlayCtx, state: OverlayState, hit: Hit, px: number, py: number): void {
    if (hit.layer.kind === "grid") { commitGridClick(ctx, state, hit); return }
    const field = hit.layer.id
    const items = state.sel_.get(field)?.items_ ?? []
    const element = SELECTED_KINDS.has(hit.layer.kind)
    // On a line, each pick is a point on it, as a single pick is.
    const sample = picksPoints(hit.layer) ? lineSample(ctx.manifest_, hit, px, py) : undefined
    if (picksPoints(hit.layer) && (sample === undefined || !linePointHit(ctx.manifest_, hit.layer, hit.index, sample))) return
    const at = element ? items.findIndex((it) => it.index === hit.index && it.sample === sample) : -1
    const pick: FieldPick = sample !== undefined ? { layer: field, index: hit.index, sample } :
        element ? { layer: field, index: hit.index } : { layer: field, index: hit.index, payload: resolvePayload(hit, ctx.manifest_, px, py) }
    const next = at >= 0 ? items.filter((_, k) => k !== at) : [...items, pick]
    const linked = legendPicks(ctx, state, hit, next.some((it) => it.index === hit.index), true)
    state.sel_.set(field, { hits_: manyHits(ctx.manifest_, next), source_: null, items_: next })
    renderSelection(ctx, state)
    drawHover(ctx, state, hit)
    syncFocus(ctx, state, hit)
    ctx.commit_({ ...linked, [field]: { items: next } })
}

// The same gesture on a `many` grid, cell by cell: a click flips the cell. A cell in a region
// (`regions=`) stands for the whole region.
function commitGridClick(ctx: OverlayCtx, state: OverlayState, hit: Hit): void {
    const mask = gridMaskOf(state, hit.layer)
    const id = regionOf(hit.layer, hit.index)
    const cells = id === 0 ? [hit.index] : regionCells(hit.layer, id)
    const held = mask[hit.index] === 1
    for (const k of cells) mask[k] = held ? 0 : 1
    setGridMask(ctx, state, hit.layer, mask)
    drawHover(ctx, state, hit)
}

// A copy of the grid field's mask, to edit and hand to setGridMask.
function gridMaskOf(state: OverlayState, layer: HitLayer): GridMask {
    const cur = state.sel_.get(layer.id)?.mask_
    return cur && cur.length === emptyMask(layer).length ? cur.slice() : emptyMask(layer)
}

function setGridMask(ctx: OverlayCtx, state: OverlayState, layer: HitLayer, mask: GridMask): void {
    ctx.commit_({ [layer.id]: showGridMask(ctx, state, layer, mask) })
}

// Holds and draws `mask` as the grid field's selection, and returns its envelope.
function showGridMask(ctx: OverlayCtx, state: OverlayState, layer: HitLayer, mask: GridMask): MaskEnvelope {
    const hit = maskHit(layer, mask)
    state.sel_.set(layer.id, { hits_: hit ? [hit] : [], source_: null, mask_: mask })
    renderSelection(ctx, state)
    return encodeMask(layer, mask)
}

// A marquee over a `many` grid, `box` in the layer's image px (as computeSelection takes it).
// `mode` is the marquee's, one for every field, as it stands now (Alt or Cmd/Ctrl can change it
// mid-drag, #684): "add" adds the cells the box overlaps, "subtract" (Alt, or a plain press on
// a held pick, as in Finder) takes them out. `before` is
// the field's selection at the press. Each call starts again from `before` and never reads the
// live mask, so the marquee calls it on every move to preview and once more on release; cancel
// restores `before` itself. A box that misses the grid leaves `before` as it was. Redraws the
// selection and returns the field's new envelope; the caller commits it with the release's
// other fields, so one release sends one value.
export function applyGridMarquee(
    ctx: OverlayCtx, state: OverlayState, layer: HitLayer,
    box: { x: number; y: number; w: number; h: number }, mode: "add" | "subtract", before: FieldSelection | undefined,
): MaskEnvelope {
    const base = before?.mask_
    const from = base && base.length === emptyMask(layer).length ? base.slice() : emptyMask(layer)
    return showGridMask(ctx, state, layer, gridMarqueeMask(layer, from, box, mode))
}

// applyGridMarquee's new mask, written into `mask` (the gesture's base) and returned.
export function gridMarqueeMask(
    layer: HitLayer, mask: GridMask, box: { x: number; y: number; w: number; h: number }, mode: "add" | "subtract",
): GridMask {
    const gg = layer.geometry as GridGeometry
    const ci = cellRange(gg.xedges, box.x, box.x + box.w), cj = cellRange(gg.yedges, box.y, box.y + box.h)
    if (!ci || !cj) return mask
    if (!hasRegions(layer)) {
        setBlock(mask, gg.ncols, ci[0], ci[1], cj[0], cj[1], mode !== "subtract")
        return mask
    }
    // With regions, the box takes every region it touches, whole.
    const touched: number[] = []
    for (let j = cj[0]; j <= cj[1]; j++) for (let i = ci[0]; i <= ci[1]; i++) touched.push(j * gg.ncols + i)
    setRegionsOf(layer, mask, touched, mode !== "subtract")
    return mask
}

// Whether the field holds the cell under image px `pt`: a marquee pressed there subtracts.
export function gridCellHeld(state: OverlayState, layer: HitLayer, pt: { x: number; y: number }): boolean {
    const k = gridCellAt(layer.geometry as GridGeometry, pt.x, pt.y)
    return k !== null && state.sel_.get(layer.id)?.mask_?.[k] === 1
}

// The row-major index of the cell under image px (x, y), or null off the grid.
function gridCellAt(gg: GridGeometry, x: number, y: number): number | null {
    const i = findBin(gg.xedges, x), j = findBin(gg.yedges, y)
    return i < 0 || j < 0 ? null : j * gg.ncols + i
}

// Clears the picks of every click field on `axes` (every axis when it is null), leaving the
// controls and a box's target alone, and the `many` fields too unless `many` is set. A field
// that already holds nothing sends nothing. Returns whether any field had picks to clear.
export function clearPicks(ctx: OverlayCtx, state: OverlayState, axes: string[] | null, many: boolean): boolean {
    const cur = ctx.value_()
    const updates: Record<string, unknown> = {}
    for (const layer of ctx.manifest_.layers) {
        if (layer.brush || !layer.events.includes("click") || !(layer.id in cur)) continue
        if (axes !== null && !axes.includes(layer.axis)) continue
        if (layer.many && !many) continue
        const v = cur[layer.id] as { items?: unknown[]; runs?: unknown[]; bits?: string } | null
        if (v === null || v === undefined) continue
        if (layer.many && layer.kind === "grid") {
            const mask = state.sel_.get(layer.id)?.mask_
            if (!mask || maskCount(mask) === 0) continue
            state.sel_.set(layer.id, { hits_: [], source_: null, mask_: emptyMask(layer) })
            updates[layer.id] = { runs: [] }
            continue
        }
        if (layer.many && !v.items?.length) continue
        state.sel_.set(layer.id, layer.many ? { hits_: [], source_: null, items_: [] } : { hits_: [], source_: null })
        updates[layer.id] = layer.many ? { items: [] } : null
    }
    // A group clears where any of its plots is, as its highlight is on all of them.
    for (const g of ctx.manifest_.groups ?? []) {
        if (!(g.id in cur) || (g.many && !many)) continue
        if (axes !== null && !ctx.manifest_.layers.some((l) => l.group === g.id && axes.includes(l.axis))) continue
        if (!(state.sel_.get(g.id)?.rows_ ?? []).length) continue
        state.sel_.set(g.id, groupSelection(ctx.manifest_, g, []))
        updates[g.id] = groupEnvelope(g, [])
    }
    if (Object.keys(updates).length === 0) return false
    renderSelection(ctx, state)
    ctx.commit_(updates)
    return true
}

// The plot axes under image px (x, y): every axis whose plot area holds the point, so twin
// axes and an inset's parent all count. A colorbar's readout is a hit, not a plot area, and a
// click inside a legend's box, even on its padding, is on the legend, so it finds none.
function axesAt(ctx: OverlayCtx, x: number, y: number): string[] {
    const legends = new Set(ctx.manifest_.layers.filter((l) => l.bond === "legend").map((l) => l.axis))
    const inside = (t: { viewport: [number, number, number, number] }) => {
        const [vx, vy, vw, vh] = t.viewport
        return x >= vx && x <= vx + vw && y >= vy && y <= vy + vh
    }
    const out: string[] = []
    for (const [id, t] of Object.entries(ctx.manifest_.transforms)) {
        if (!inside(t)) continue
        if (legends.has(id)) return []
        if (!t.valueaxis) out.push(id)
    }
    return out
}

// Where a click landed. Chromium cuts a click's clientX/Y to whole px, while the pointer
// events hover reads keep the fraction, so a click off its pointerup would commit up to a px
// from where hover reads (#448): a readout from the value its tooltip shows, and an edge of a
// mark from the side it is on (#673). The pointerup this click follows keeps it.
// Its pointer type comes from that pointerup too: not every browser's click says it.
function clickPoint(state: OverlayState, e: MouseEvent): { x: number, y: number, type_: string } {
    const up = state.lastUp_
    state.lastUp_ = null
    if (up && Math.abs(up.x - e.clientX) < 1 && Math.abs(up.y - e.clientY) < 1) return up
    return { x: e.clientX, y: e.clientY, type_: (e as PointerEvent).pointerType ?? up?.type_ ?? "mouse" }
}

export function onClick(ctx: OverlayCtx, state: OverlayState, e: MouseEvent): void {
    const at = clickPoint(state, e)
    if (state.justDragged_) { state.justDragged_ = false; state.plainClicks_ = 0; return }
    // Chromium still dispatches click after a Mac ctrl-click.
    if (isMacContextClick(e)) return
    state.plainClicks_ += 1
    const layout = layoutImagePx(ctx.base_, ctx.manifest_, at.x, at.y)
    const slop = slopScale(ctx.manifest_, ctx.base_.getBoundingClientRect().width)
    // A finger picks the nearest mark within its reach (#528).
    const touch = touchReach(ctx.base_, ctx.manifest_, at.type_)
    const hit = hitTestAt(ctx.manifest_, layout.x, layout.y, state.photo_, "click", state.photoViewId_, slop, touch)
    if (!hit) {
        // A click on an empty part of a plot clears the one-pick fields there; a `many` field
        // keeps its picks, since a near miss among many small marks is the likeliest slip and
        // Escape clears them (#384). A mark that only shows a tooltip isn't empty space, and a
        // Cmd/Ctrl-click that misses keeps the picks, as a modified miss does in a file browser.
        if (isToggleClick(e)) return
        if (hitTestAt(ctx.manifest_, layout.x, layout.y, state.photo_, "hover", state.photoViewId_, slop, touch)) return
        // A click inside an opaque legend that takes no clicks is on the legend too (#472).
        if (ctx.manifest_.occluders?.some(([bx, by, bw, bh]) => layout.x >= bx && layout.x <= bx + bw && layout.y >= by && layout.y <= by + bh)) return
        const axes = axesAt(ctx, layout.x, layout.y)
        if (axes.length > 0) clearPicks(ctx, state, axes, false)
        return
    }
    const sample = layerPoint(ctx.manifest_, state.photo_, state.photoViewId_, hit.layer, layout)
    commitClick(ctx, state, hit, sample.x, sample.y, isToggleClick(e))
}

// A double-click on a view's plot, away from anything a click picks, puts the view back where
// it started (#524). On a mark the two clicks are already two picks, and on a line, a box or a
// legend they are that control's. An axis or colorbar readout and a mark that only shows a
// tooltip pick nothing a reset would undo, so they don't stand in its way. The first click has
// already cleared a one-pick field there, as any click on empty space does (#384): waiting to
// see whether a second click comes would slow every pick.
export function onDoubleClick(ctx: OverlayCtx, state: OverlayState, e: MouseEvent): void {
    if (state.drag_ || state.plainClicks_ < 2 || isToggleClick(e)) return
    const m = ctx.manifest_
    const p = layoutImagePx(ctx.base_, m, e.clientX, e.clientY)
    const slop = slopScale(m, ctx.base_.getBoundingClientRect().width)
    const under = hitTestAt(m, p.x, p.y, state.photo_, "drag", state.photoViewId_, slop)
    if (under?.layer.kind !== "view") return
    const picked = hitTestAt(m, p.x, p.y, state.photo_, "click", state.photoViewId_, slop)
    if (picked && picked.layer.kind !== "axis") return
    if (m.occluders?.some(([bx, by, bw, bh]) => p.x >= bx && p.x <= bx + bw && p.y >= by && p.y <= by + bh)) return
    if (resetView(ctx, state, under.layer.id)) { e.preventDefault(); e.stopPropagation() }
}

// The views a reset of `id` puts back with it: itself, and each view on an axis tied to its
// own by `linkaxes!` (either way round). Panels tied by `linkcameras!` are not listed in the
// manifest; the reset's frame says where they are.
function viewsResetWith(m: Manifest, id: string): string[] {
    const own = m.layers.find((l) => l.id === id && l.kind === "view")
    if (!own) return []
    const linksOf = (g: ViewGeometry) => (g.links ?? []).map((k) => k.axis)
    const ownLinks = linksOf(own.geometry as ViewGeometry)
    return m.layers.filter((l) => l.kind === "view" &&
        (l === own || ownLinks.includes(l.axis) || linksOf(l.geometry as ViewGeometry).includes(own.axis))).map((l) => l.id)
}

// Put the view `id` back where it started (#524): one request on the gesture channel, settled
// at full resolution, with no bond write (§12.3). Julia holds where it started. The double-click,
// the `0` key and the corner reset button (#525) all come here. False when the view has not
// moved, so there is nothing to send.
export function resetView(ctx: OverlayCtx, state: OverlayState, id: string): boolean {
    if (state.drag_ || !state.viewMoved_.has(id)) return false
    // A wheel's idle settle still to come would undo the reset.
    if (state.wheelTimer_ !== null) { clearTimeout(state.wheelTimer_); state.wheelTimer_ = null }
    hideTip(ctx, state)
    for (const v of viewsResetWith(ctx.manifest_, id)) state.viewMoved_.delete(v)
    // An Axis3 zoom or pan starts from the frame on screen again, not from the last ones asked for.
    state.view3Last_ = null
    void ctx.gesture_.settle({ id, reset: true, settle: true })
    return true
}

// Single entry point for pointermove: while a drag owns the pointer, route to the
// rAF-coalesced drag path; otherwise it's hover. Pointer capture (set in onDown) keeps these
// events targeted at `surface` even once the pointer leaves its bounds or the viewport.
export function onPointerMove(ctx: OverlayCtx, state: OverlayState, e: PointerEvent): void {
    if (state.drag_) {
        // A second pointer's move (e.g. two-finger touch, now let through by touch-action:none)
        // must not steer a drag it didn't start — ignore it outright rather than falling through
        // to hover, which would fight the "grabbing" cursor and hi/tip state mid-drag.
        if (e.pointerId !== state.drag_.pointerId_) return
        queueDrag(ctx, state, state.drag_, e)
    } else onMove(ctx, state, e)
}
