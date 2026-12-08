import type { GridMask } from "./gridmask"
import type { Anchor, TouchReach } from "./geometry"
import type { CrossEls } from "./cross"
import type { Fade } from "./fade"
import type { GestureChannel } from "./gesture"
import { IDENTITY, type PhotoMatrix } from "./photo"
import type { AxisTransform, FocusRef, Hit, HitLayer, Limits3, Manifest, SpanGeometry, ThresholdGeometry, ViewGeometry } from "./types"

// A value that changes as the pointer moves (an axis readout, a slice sample, a drag label):
// fixed significant figures, trailing zeros kept, so the label does not change width with
// every move. A per-element tooltip value uses template.ts's fmtNum, which trims them.
export const fmt = (v: unknown, digits = 4): string => (typeof v === "number" ? v.toPrecision(digits) : String(v))

// How long an `onchange` error note stays up.
export const NOTE_MS = 4000
export const MOTION_MS = 100 // 80–120 ms window; prefers-reduced-motion disables below
export const VIEW_MIN_PX = 3 // image-px; ignore accidental micro-drags
// CSS px a press must move before it is a marquee rather than a click: a missed box clears the
// picks, so it gets the OS drag threshold, not VIEW_MIN_PX (1.5 CSS px at a 2x image).
export const MARQUEE_MIN_CSS = 4

export const clampX = (t: AxisTransform, x: number): number => Math.max(t.viewport[0], Math.min(t.viewport[0] + t.viewport[2], x))
export const clampY = (t: AxisTransform, y: number): number => Math.max(t.viewport[1], Math.min(t.viewport[1] + t.viewport[3], y))

export const prefersReducedMotion = (): boolean =>
    typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches

// A picked point on a line is keyed apart from the line, so hovering that line still outlines it.
// A grid cell in a region is keyed by the region, so moving within it keeps one highlight.
export const hitKey = (h: Hit): string =>
    h.region_ !== undefined ? `${h.layer.id}:r${h.region_}` :
    h.sample_ === undefined ? `${h.layer.id}:${h.index}` : `${h.layer.id}:${h.index}@${h.sample_}`

// Image-px scale comes from manifest.width, not the element's intrinsic size, so a
// <canvas> needs no sizer shim.
export const imgPx = (base: HTMLElement, manifest: Manifest, e: MouseEvent): { x: number; y: number } => {
    const r = base.getBoundingClientRect()
    const s = manifest.width / r.width // image-px per CSS-px (manifest renderWidth ÷ live rect; never the base's intrinsic size)
    return { x: (e.clientX - r.left) * s, y: (e.clientY - r.top) * s }
}

// A finger's hit test for an event from a touch (`pointerType`), with the image px per CSS px
// of the base's layout box (the width layoutImagePx measures in); null for a mouse or a pen,
// which keep the tight rule (geometry.ts's hitTestAt).
export function touchReach(base: HTMLElement, manifest: Manifest, pointerType: string | undefined): TouchReach | null {
    if (pointerType !== "touch") return null
    const w = base.offsetWidth > 0 ? base.offsetWidth : base.getBoundingClientRect().width
    return { pxPerCss_: w > 0 ? manifest.width / w : manifest.scaling }
}

// Image pixel under the cursor in the base's border box. `offsetWidth` cancels, so a
// photographic CSS transform on that element would make this the content pixel. The base
// stays untransformed — the matrix is on the data copy — so this is the layout point a
// pan wants as `cur`. Wheel zoom and the grabbed pan anchor want the content pixel,
// `unmapPoint(photo, layoutImagePx(...))`. A zero `offsetWidth` (happy-dom, or not laid
// out yet) falls back to the border box.
export function layoutImagePx(base: HTMLElement, manifest: Manifest, clientX: number, clientY: number): { x: number; y: number } {
    const r = base.getBoundingClientRect()
    const boxW = base.offsetWidth > 0 ? base.offsetWidth : r.width
    const boxH = base.offsetHeight > 0 ? base.offsetHeight : r.height
    if (!(r.width > 0) || !(boxW > 0) || !(r.height > 0) || !(boxH > 0)) return { x: 0, y: 0 }
    // Same product as imgPx when the border box is the layout box. Dividing by
    // offsetWidth and multiplying back is a no-op that drifts a ulp.
    if (boxW === r.width && boxH === r.height) {
        return {
            x: (clientX - r.left) * (manifest.width / r.width),
            y: (clientY - r.top) * (manifest.height / r.height),
        }
    }
    const lx = (clientX - r.left) / r.width * boxW
    const ly = (clientY - r.top) / r.height * boxH
    return { x: lx / boxW * manifest.width, y: ly / boxH * manifest.height }
}

// Anchor (image px, from geometry.ts's anchorFor) → css px, for the tooltip placement math —
// shared by the pointer (hover.ts) and keyboard (keyboard.ts) paths so both convert identically.
// One getBoundingClientRect() per call — this runs on every hover-path mousemove for the
// mark-anchored kinds, same rAF-throttled budget as imgPx's own per-move read.
export const cssAnchor = (base: HTMLElement, manifest: Manifest, a: Anchor): Anchor => {
    const r = base.getBoundingClientRect()
    const s = manifest.width / r.width
    return { x: a.x / s, y: a.y / s, top: a.top / s }
}

// ROIBox/Drag/OverlayCtx/OverlayState/FocusRef are frontend-only interaction state — they
// never reach Julia, Pluto, or the DOM as object shapes (only individual field *values* do,
// copied out into the `@bind` payload by bond.ts/drag/*.ts). Every field below therefore
// takes the trailing-underscore convention esbuild's `mangleProps: /_$/` shortens in the
// bundle (see frontend-delivery.md's Bundle row). The `kind` discriminant is deliberately
// left unmangled: `.kind` is also how HitLayer's own boundary discriminant is spelled, and
// keeping the two textually identical avoids having to thread that distinction through every
// `.kind` read in bond.ts/hover.ts for a saving of a few bytes.
// The overlay's three coordinate-identical top-level <svg>s (mount.ts), in DOM/paint order:
// masque-fill (mix-blend-mode: color-dodge, brightens — FILL-only shapes), masque-edge (no
// blend — STROKE-only chrome grey), masque-plain (no blend — ROI rect/handles, threshold
// lines, explicit-hoverstyle highlights, the selected-open-geometry ring). The fill svg is its
// own element because mix-blend-mode has to live on the svg ELEMENT (Firefox won't blend
// nested SVG content). The edge svg stays a sibling so the stroke paints above that fill.
// Each svg has its own g.hi/g.sel; highlight.ts's drawHi/drawSelection/clearHi/clearSel take
// one of these per hi/sel role and route each element into whichever side(s) makeHiElement picked.
export interface HiGroups {
    fill_: SVGGElement
    edge_: SVGGElement
    plain_: SVGGElement
}

// One role's groups (g.hi, g.sel, or g.link) on every axis (#368). Each axis has its own home in
// each svg, so a live photograph moves and clips one axis's marks without touching another's.
// `at_` makes an axis's home on first use; `all_` is every home made so far. Screen-fixed
// chrome has one home whatever the axis (`oneHome`).
export interface HiSet {
    at_(axis: string): HiGroups
    all_(): HiGroups[]
}

export function oneHome(groups: HiGroups): HiSet {
    return { at_: () => groups, all_: () => [groups] }
}

// A :span band (drag/span.ts): its fades outside, its two edges and their grips, in the order
// [lo, hi] where there are two. `k_` is image px per CSS px, which sizes the grips.
export interface SpanBand {
    g_: SpanGeometry
    t_: AxisTransform
    dims_: [SVGRectElement, SVGRectElement]
    lines_: [SVGLineElement, SVGLineElement]
    grips_: [SVGRectElement, SVGRectElement]
    k_: number
}

export interface ROIBox {
    rect_: SVGRectElement
    handles_: SVGRectElement[]
    g_: { x: number; y: number; w: number; h: number }
    draw_: number // painted half-size, image px — a fixed CSS-px grip scaled by the live display
    t_: AxisTransform
    target_?: HitLayer
}

// Every variant carries the pointerId that started it — onPointerMove/onUp/onCancel gate on
// this so a second concurrent pointer (e.g. two-finger touch, now let through by
// touch-action:none) can move/release/cancel without hijacking an in-flight drag it didn't
// start. onDown's `if (drag) return` only stops a second pointerDOWN; without this field the
// second pointer's move/up/cancel still routed into the first pointer's drag.
export type Drag =
    | { kind: "threshold"; id_: string; line_: SVGLineElement; tg_: ThresholdGeometry; t_: AxisTransform; pointerId_: number }
    // `at_` is the press along the drag, `lo0_`/`hi0_` the edges then: a move shifts both by
    // the pointer's travel from the press.
    | { kind: "span"; id_: string; band_: SpanBand; mode_: "lo" | "hi" | "move"; at_: number; lo0_: number; hi0_: number; pointerId_: number; moved_?: boolean }
    | {
        kind: "roi"; id_: string; box_: ROIBox
        mode_: { corner: number } | { edge: "n" | "s" | "w" | "e" } | { move: true }
        ax_: number; ay_: number; target_?: HitLayer; pointerId_: number
    }
    | {
        kind: "view"; id_: string; g_: ViewGeometry; t_: AxisTransform; x0_: number; y0_: number; pointerId_: number
        // Axis3 Shift+drag (#321): pan the limits instead of orbiting, starting from `base_`.
        slide_?: boolean
        // A press on the pan handle (#644): its click and double-click are the handle's, never the plot's.
        handle_?: boolean
        base_?: Limits3
        // The last gesture-channel request payload actually sent for this drag — `undefined`
        // until the first one past VIEW_MIN_PX. bond.ts's terminal handlers
        // (onUp/onCancel/onLostCapture) settle when this is set, not from the release point's
        // distance: a drag that went out past VIEW_MIN_PX and back below it before release
        // still owes a settle (ppu=1 was sent at least once and has to be restored).
        lastInput_?: Record<string, unknown>
        // A pan pointerdown cleared a live wheel-idle timer. That timer was the only
        // settle:true for the notch. A press that never passes VIEW_MIN_PX leaves
        // `lastInput_` unset, so the terminal handlers settle the current photo from this
        // flag instead. A wheel whose timer already fired does not set it. A drag that
        // also sets `lastInput_` settles once.
        settleOwed_?: boolean
    }
    | {
        // A marquee (drag/marquee.ts) on `axis_`, editing the picks of `targets_`. `box_` is in
        // content px; `rect_` is null until the press moves MARQUEE_MIN_CSS from (`cx0_`, `cy0_`),
        // the press in client px, so a click with a little jitter stays a click at any zoom.
        // `before_` is each target's selection at the press, which a cancel puts back.
        // `plain_` is what the box does with no key held (the press rule, #358); `mode_` is what
        // it does now, which Alt (removes) and Cmd/Ctrl (adds) change mid-drag (#684).
        // `at_` is the pointer's last client position, so a key alone can redraw the box.
        kind: "marquee"; axis_: string; targets_: HitLayer[]; mode_: "add" | "subtract"; plain_: "add" | "subtract"
        x0_: number; y0_: number; cx0_: number; cy0_: number; box_: { x: number; y: number; w: number; h: number }
        rect_: SVGRectElement | null; badge_: SVGGElement | null; at_: { x: number; y: number }
        before_: Map<string, FieldSelection | undefined>; pointerId_: number
    }

// Construction-time DOM/manifest refs, built once by mount.ts and threaded read-mostly through
// hover/drag/bond as `ctx`. Distinct from OverlayState, which is the mutable interaction state.
export interface OverlayCtx {
    manifest_: Manifest
    // Significant figures for a tooltip number with no format spec. Read once from the mount
    // manifest: a pan frame's manifest (mount.ts's revealFrame) does not carry it.
    tipDigits_: number
    tipExplicit_: boolean // the user set tooltip_sigdigits: it outranks an axis format's precision (#510)
    host_: HTMLElement
    base_: HTMLElement
    surface_: HTMLElement
    tip_: HTMLElement
    // The live limits readout of a moving view (pan, zoom, orbit, any input), at the figure's
    // bottom-left corner instead of following the pointer, so it is never under a finger.
    readout_: HTMLElement
    hiGroup_: HiSet
    selGroup_: HiSet
    // Legend, colorbar, and axis rings. Siblings of the photograph clip, so a live matrix
    // neither slides nor clips them. Linked data marks stay in linkGroup_.
    hiFixed_: HiSet
    selFixed_: HiSet
    linkGroup_: HiSet // transient legend-linked highlights (g.link), z-ordered between sel and hi
    // The closed-mark selected look (fade.ts): picks keep their colour, the rest of their plot fades.
    fade_: Fade
    thresholdLines_: Map<string, SVGLineElement>
    roiBoxes_: Map<string, ROIBox>
    spanBands_: Map<string, SpanBand>
    // svg.masque-plain's chrome group for an axis, which moves with that axis's pixels (#391):
    // its ROI boxes, threshold lines, marquee and slice readout dots
    chromeAt_: (axis: string) => SVGGElement
    shadowRoot_: ShadowRoot // for `shadowRoot.activeElement === surface` focus gating (keyboard.ts)
    focusable_: FocusRef[] // flat, manifest-order list of element-indexed hits — keyboard.ts's nav domain
    layerStarts_: number[] // computeLayerStarts(focusable), cached once — PageUp/PageDown's layer-jump index
    liveRegion_: HTMLElement // visually-hidden aria-live="polite" announcer (NOT the tooltip)
    cross_: CrossEls // slice hair on svg.masque-plain; sample dots in the photo group; opacity tracks crossOn_
    // `manifest_`/`thresholdLines_`/`roiBoxes_`/`focusable_`/`layerStarts_` above are
    // reassigned in place when a frame swaps in a new manifest (mount.ts's applyFrame) —
    // the one exception to "construction-time, read-mostly".
    gesture_: GestureChannel
    // Paints the photographic matrix onto the base and the overlay groups. Mount owns the DOM.
    photoPaint_: (m: PhotoMatrix) => void
    // Commits a gesture: sets these fields of the bond value, keeps the others, and sends the
    // whole value. A key that is not a field (a layer the `bind` left out) is dropped, and a
    // commit that leaves no field changes nothing. `host_.value` itself is an accessor
    // (mount.ts): a write through it is Pluto restoring the kernel's value, which redraws the
    // selection. With `onchange` the fields are the widget's state: every one is sent to Julia
    // over the gesture channel, and only `bind`'s reach the bond. `quiet` skips that send (a
    // frame's own clearing of picks). A commit that changes picks is a step for undo
    // (history.ts); `step` marks an undo or redo itself, which is not recorded again.
    commit_: (fields: Record<string, unknown>, quiet?: boolean, step?: boolean) => void
    // The state now: every field's envelope.
    value_: () => Record<string, unknown>
}

export interface TouchState {
    // The surface's client position when a tap left its tooltip up. A scroll that moves the
    // plot away from it takes the tooltip down.
    pin_: { left: number; top: number } | null
    hold_: { id: number; x: number; y: number; timer: ReturnType<typeof setTimeout> } | null
    // Where and when (event timeStamp) the current touch went down.
    start_: { id: number; x: number; y: number; t: number } | null
    scrub_: boolean
    last_: PointerEvent | null
}

export function createTouchState(): TouchState {
    return { pin_: null, hold_: null, start_: null, scrub_: false, last_: null }
}

export interface OverlayState {
    drag_: Drag | null
    justDragged_: boolean
    // The last primary pointerup, in client px. Chromium rounds a click's clientX/Y to whole
    // px but not a pointer event's, so onClick reads this to commit the value hover showed (#448).
    lastUp_: { x: number, y: number, type_: string } | null
    // Hover chrome still in g.hi, live or mid-leave. Null once those nodes are gone.
    // drawSelection reads it to drop a ring whose key just entered the selection (#97).
    hiKey_: string | null
    // The selected hits g.sel draws. A closed mark's pick is drawn by fade.ts instead and is not
    // here, so hovering it still draws the hover chrome.
    selKeys_: Set<string>
    // The selection, one entry per field (a layer id), drawn together. Seeded at mount from the
    // manifest's `initial` value. Written by two gestures, each REPLACING its own field's entry
    // and leaving the others: a click whose hit kind participates in the selection model
    // (selection.ts's `selectionFor` returns non-null — an element-indexed kind, :grid, or a
    // legend link, which may itself resolve to `[]`), and a selects-ROI move/release, which
    // writes its target's entry. A click on a kind that does NOT participate (:axis/:threshold/
    // :roi/:view — `selectionFor` returns `null`) leaves its entry untouched. `source_` is the
    // element whose click wrote the entry: clicking it again clears the field and sends `null`,
    // the toggle off. Null for a box's selection, which no single click owns.
    sel_: Map<string, FieldSelection>
    hiLeaveTimer_: ReturnType<typeof setTimeout> | null
    // g.link (legend-linked highlight): keyed by hitKey() of the SOURCE element (the hovered/
    // focused legend entry), not any one target hit — one source can fan out to many target
    // hits across several layers, all drawn/cleared together. Same fade convention as hi/sel.
    linkKey_: string | null
    linkLeaveTimer_: ReturnType<typeof setTimeout> | null
    tipFlipTimer_: ReturnType<typeof setTimeout> | null
    pendingMove_: MouseEvent | null
    moveRaf_: number
    pendingDrag_: PointerEvent | null
    dragRaf_: number
    tipHtml_: string
    tipW_: number
    tipH_: number
    tipSized_: boolean
    surfaceW_: number
    surfaceH_: number
    surfaceSized_: boolean
    // hover.ts's last placeTip/placeAnchored call, re-run by replaceTip on scroll and resize.
    tipPlace_: (() => void) | null
    // Keyboard focus (keyboard.ts). focusIdx indexes OverlayCtx.focusable; focusHit/focusTipHtml/
    // focusTipCss are hover.ts's cache to redraw the ring/tooltip after a pointer miss clears
    // g.hi — see restoreFocus in hover.ts — without hover.ts importing keyboard.ts (no cycle).
    focusIdx_: number | null
    focusHit_: Hit | null
    focusTipHtml_: string | null
    focusTipCss_: Anchor | null
    announceTimer_: ReturnType<typeof setTimeout> | null
    // The threshold line or span edge drawn thicker for drag-hover feedback; cleared on any
    // miss (hover.ts's setDragHoverChrome) so it can never point at a line no longer under the cursor.
    hoveredLine_: SVGLineElement | null
    // True while both masque-cross groups have .is-on. Toggled only when the cross appears or
    // disappears, so a move inside the viewport does not restart the opacity fade.
    crossOn_: boolean
    // Photographic pan/zoom of the frame on screen (#85). Image pixels of that frame.
    // `photoAnchor_` is the grabbed point during a 2D pan; null when the pointer is up.
    // `photoViewId_` is the pan view whose viewport stays fixed while the data inside it slides.
    photo_: PhotoMatrix
    photoAnchor_: { x: number; y: number } | null
    photoViewId_: string | null
    wheelTimer_: ReturnType<typeof setTimeout> | null
    // The view a wheel gesture zooms, kept while `wheelTimer_` is live: a zoom that drifts
    // across an inset's edge stays on the view it started on (#559).
    wheelViewId_: string | null
    // A keyboard pan or orbit (dragkeys.ts) is between its first keydown and its keyup settle.
    // A frame that lands meanwhile keeps the readout, as it does for a pointer pan or a wheel.
    keyView_: boolean
    // Axis3 limits per view id (#321): the last ones a zoom or pan asked for, which a frame's
    // geometry can trail, and the ones at mount, which bound the zoom.
    view3_: Map<string, { limits?: Limits3; home: Limits3 }>
    // The view id that made the latest Axis3 zoom or pan request. Another id's remembered
    // limits are stale once `linkcameras!(...; limits = true)` lets this one move them (#362).
    view3Last_: string | null
    // Views away from where they started (#524). A frame's `moved` adds a view; a request
    // that moves one adds it at once; a settle frame at home or a reset takes it out. A reset is
    // sent only for a view in here.
    viewMoved_: Set<string>
    // Plain clicks since the last one that ended a drag. A double-click resets a view only when
    // both its clicks were plain: two quick pan strokes are not a reset.
    plainClicks_: number
    // Undo and redo for picks (history.ts): each step is the pick fields one commit changed,
    // as they were before it. Newest last.
    undo_: Record<string, unknown>[]
    redo_: Record<string, unknown>[]
    // A finger's tap and hold (touch.ts, #529).
    touch_: TouchState
}

export function createOverlayState(): OverlayState {
    return {
        drag_: null,
        justDragged_: false,
        lastUp_: null,
        hiKey_: null,
        selKeys_: new Set(),
        sel_: new Map(),
        hiLeaveTimer_: null,
        linkKey_: null,
        linkLeaveTimer_: null,
        tipFlipTimer_: null,
        pendingMove_: null,
        moveRaf_: 0,
        pendingDrag_: null,
        dragRaf_: 0,
        tipHtml_: "",
        tipW_: 0,
        tipH_: 0,
        tipSized_: false,
        surfaceW_: 0,
        surfaceH_: 0,
        surfaceSized_: false,
        tipPlace_: null,
        focusIdx_: null,
        focusHit_: null,
        focusTipHtml_: null,
        focusTipCss_: null,
        announceTimer_: null,
        hoveredLine_: null,
        crossOn_: false,
        photo_: IDENTITY,
        photoAnchor_: null,
        photoViewId_: null,
        wheelTimer_: null,
        wheelViewId_: null,
        keyView_: false,
        view3_: new Map(),
        view3Last_: null,
        viewMoved_: new Set(),
        plainClicks_: 0,
        undo_: [],
        redo_: [],
        touch_: createTouchState(),
    }
}

// One pick of a `many` field, as the wire carries it: an element, a point on a line (`sample`),
// or an axis spot with its payload.
export type FieldPick = { layer: string; index: number; sample?: number; payload?: unknown }
// `items_` is set on a `many` field: every pick it holds, in the order they were made. A `many`
// grid holds `mask_` instead (gridmask.ts), and `hits_` is its one outline hit.
// `rows_` is set on a `linked(...)` group's field (linked.ts): the rows it holds, in pick order.
export type FieldSelection = { hits_: Hit[]; source_: { layer: string; index: number; sample?: number } | null; items_?: FieldPick[]; mask_?: GridMask; rows_?: number[] }

// Every field's selected hits, in one list: what g.sel draws. A mark two fields both hold (a
// legend pick's series and a box's brush) is drawn once, or its wash would stack.
export function selectedHits(state: OverlayState): Hit[] {
    const out: Hit[] = []
    const seen = new Set<string>()
    for (const s of state.sel_.values()) {
        for (const h of s.hits_) {
            const k = hitKey(h)
            if (seen.has(k)) continue
            seen.add(k)
            out.push(h)
        }
    }
    return out
}

export function cancelPendingMove(state: OverlayState): void {
    if (state.moveRaf_) {
        cancelAnimationFrame(state.moveRaf_)
        state.moveRaf_ = 0
    }
    state.pendingMove_ = null
}

export function cancelPendingDrag(state: OverlayState): void {
    if (state.dragRaf_) {
        cancelAnimationFrame(state.dragRaf_)
        state.dragRaf_ = 0
    }
    state.pendingDrag_ = null
}
