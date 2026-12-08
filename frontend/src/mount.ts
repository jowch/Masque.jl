import { SVG_NS, renderSelection, clearHiImmediate, clearLinkImmediate } from "./highlight"
import { hitLayerByIndex, keptPicks, linePointHit, picksPoints, sameValue, surfaceSelection } from "./selection"
import { emptyMask, maskHit } from "./gridmask"
import { touchDown, touchMove, touchUp, touchCancel, keepOnLeave, unpinOnScroll, onTouchMove, onContextMenu, disposeTouch } from "./touch"
import { applyMove, onLeave, hideTip, hideViewReadout, showViewReadout, syncFocusTip, replaceTip } from "./hover"
import { buildCross, hideCross } from "./cross"
import { surfaceTouchAction, touchViews, TOUCH_PAIR_ID, TWO_FINGER_HINT } from "./touchviews"
import { isApplePlatform, photoHeldByOther, onDown, onUp, onCancel, onLostCapture, onClick, onDoubleClick, onPointerMove, rekeyMarquee, syncMinusCursor } from "./bond"
import { buildFocusable, computeLayerStarts, focusTo, handleKeydown } from "./keyboard"
import { buildDragStops } from "./dragkeys"
import { fieldSelection, recordPicks } from "./history"
import { groupById, groupEnvelope, groupSelection } from "./linked"
import type { DragStops } from "./dragkeys"
import * as thresholdDrag from "./drag/threshold"
import * as roiDrag from "./drag/roi"
import * as spanDrag from "./drag/span"
import { limitsTip } from "./drag/view"
import * as viewDrag from "./drag/view"
import { createGestureChannel } from "./gesture"
import { buildControls, CONTROLS_STYLE } from "./controls"
import { buildViewButtons, VIEW_BUTTONS_STYLE } from "./viewbuttons"
import { buildClearButtons, CLEAR_STYLE } from "./clearbutton"
import type { ClearButtons } from "./clearbutton"
import type { ViewButtons } from "./viewbuttons"
import { DEFAULT_SIGDIGITS } from "./template"
import type { GestureChannel } from "./gesture"
import type { FrameResponse, RenderFrame } from "./gesture"
import { isLightBackground } from "./color"
import { createFade } from "./fade"
import { createOverlayState, cancelPendingMove, cancelPendingDrag, layoutImagePx, oneHome, MOTION_MS, NOTE_MS } from "./state"
import type { HiGroups, HiSet, OverlayCtx } from "./state"
import type { Hit, HitLayer, Limits3, Manifest, ThresholdGeometry, ViewGeometry } from "./types"
import { dequantize } from "./wire"
import { axisFrame, innermostView, layoutSpaceLayer, markAt3, matrixLimits, previewWindows, slopScale } from "./geometry"
import { IDENTITY, isIdentity, mapPoint, residual, unmapPoint, wheelScale, zoomAt, WHEEL_HINT_MS, WHEEL_IDLE_MS } from "./photo"
import type { PhotoMatrix } from "./photo"

// Keys held for a Cmd/Ctrl/Shift/Alt-click; pressing one is not keyboard use.
const MODIFIER_KEYS = new Set(["Shift", "Control", "Alt", "Meta"])

// Single source for the two highlight tint strengths (mount.ts's STYLE reads both; the e2e
// drivers assert these exact computed fillOpacity values) — hover tints lightly, selection more
// strongly, so the two states stay visually distinct in the same derived colour.
const HOVER_FILL_OPACITY = 0.18
const SELECTED_FILL_OPACITY = 0.35
// How much of a plot's unpicked marks still shows once it holds picks (fade.ts).
const UNPICKED_OPACITY = 0.2
// What a preview (a legend entry's or a line's hover) leaves of the marks it fades: more than a pick.
const PREVIEW_OPACITY = 0.35

// Fill/edge split highlight (highlight.ts's makeHiElement, the default for every layer without
// an explicit hoverstyle stroke). The fill BRIGHTENS (color-dodge, source #141414 — measured
// across a 10-colour palette as the only candidate that never rotated hue >8° and never dimmed
// a mark). The edge is the halo (highlight.ts's haloOf), not blended into the mark: an ink core
// between two bands of the opposite tone, Pluto's off-black (hsl 0 0% 12%) and off-white
// (hsl 0 0% 98%), ink on a light plot area and swapped on a dark one, so it shows against any
// colour (3.97:1 at worst). Hover and selected differ by the core's width. Control chrome (ROI
// outline, threshold) uses the chrome grey; ROI grips are a white square with a 1px chrome
// stroke (.masque-handle). One source here; mount() below picks light vs dark from the
// figure's own background and writes it onto the shadow host.
const HI_STYLE = {
    // `cross` is a step quieter than `chrome` (the selection edge). Light moves toward white,
    // dark moves toward black by the same amount, so the hairline is not the same ink as a
    // selected mark.
    light: { chrome: "#7a7a7a", fillSrc: "#141414", cross: "#b0b0b0", ink: "#1f1f1f", casing: "#fafafa" },
    dark: { chrome: "#c8c8c8", fillSrc: "#141414", cross: "#929292", ink: "#fafafa", casing: "#1f1f1f" },
}

// The minus cursor (#684): a crosshair, dark on a light casing so it shows on any figure, with
// a minus badge at its lower right. Hotspot at the cross's centre.
const MINUS_CURSOR = `url("data:image/svg+xml,${encodeURIComponent(
    "<svg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24'>" +
    "<path d='M11.5 2v19M2 11.5h19' stroke='#fff' stroke-width='3'/>" +
    "<path d='M11.5 2v19M2 11.5h19' stroke='#000'/>" +
    "<circle cx='18.5' cy='18.5' r='5' fill='#fff' stroke='#000'/>" +
    "<path d='M16 18.5h5' stroke='#000' stroke-width='1.5'/></svg>",
)}")`

const STYLE = `
:host { position: absolute; left: 0; top: 0; width: 100%; height: 100%; pointer-events: none; }
.surface { position: absolute; inset: 0; cursor: crosshair; pointer-events: auto; -webkit-touch-callout: none; -webkit-user-select: none; user-select: none; }
.surface.passthrough { pointer-events: none; }
.surface.hot { cursor: pointer; }
.surface.grab { cursor: grab; }
.surface.grabbing { cursor: grabbing; }
.surface.cur-nwse { cursor: nwse-resize; }
.surface.cur-nesw { cursor: nesw-resize; }
.surface.cur-ns { cursor: ns-resize; }
.surface.cur-ew { cursor: ew-resize; }
.surface.cur-move { cursor: move; }
/* Alt held where a drag draws a box, or a box that takes marks out (#684): the crosshair with a
   minus beside it. Last, so it wins over pointer and grab. */
.surface.minus { cursor: ${MINUS_CURSOR} 11 11, crosshair; }
.masque-marquee-minus { stroke: var(--masque-hi-stroke, var(--masque-chrome)); stroke-width: 1.5; stroke-linecap: round; }
.masque-threshold-line { stroke-width: var(--masque-line-w, 2); }
.masque-threshold-line.hovered { stroke-width: calc(var(--masque-line-w, 2) * 1.75); }
/* A band's outside (drag/span.ts) fades toward the plot area's colour, inline as fill, at the
   preview fade's strength, so the band reads as the part left showing. */
.masque-span-dim { stroke: none; fill-opacity: calc(1 - var(--masque-preview-opacity, ${PREVIEW_OPACITY})); }
.masque-cross { opacity: 0; transition: opacity ${MOTION_MS}ms ease-out; }
.masque-cross.is-on { opacity: 1; }
/* Halo first (figure background, wider), hairline on top at 80%. The fringe only shows where
   the line crosses a mark; on the empty axis it matches the background. The halo is 1.5px,
   half the earlier 3px, so the guide stays a hairline. */
.masque-cross-halo { stroke: var(--masque-fig-bg, #ffffff); stroke-width: var(--masque-cross-halo-width, 1.5); }
.masque-cross-hair { stroke: var(--masque-cross, #b0b0b0); stroke-width: var(--masque-cross-width, 1); stroke-opacity: var(--masque-cross-opacity, 0.8); }
.masque-cross circle { fill: var(--masque-cross, #b0b0b0); stroke: var(--masque-fig-bg, #ffffff); stroke-width: 1; }
/* Keyboard focus shows exactly one indicator (#168). Until a mark ring is drawn (kbd-ring, set
   by keyboard.ts's focusTo) — right after Tab, and always on a widget with nothing to arrow
   through (grid, axis, threshold, ROI, view, slice) — the surface draws an inset chrome outline
   in place of the user-agent rectangle. Once the ring is up it is the indicator and the outline
   goes. An outline, not a box-shadow, so forced colours still paint it, in Highlight. A press
   focuses the surface from script (#380), which Chromium counts as :focus-visible, so a click
   would draw the outline too; pointer-focus (set by bond.ts's onDown, cleared on a key that is
   not a Cmd/Ctrl chord, or on focusout) keeps it off until a key is pressed. */
.surface:focus-visible:not(.kbd-ring) { outline: 2px solid var(--masque-chrome, Highlight); outline-offset: -2px; }
.surface.kbd-ring:focus-visible { outline: none; }
.surface.pointer-focus:focus-visible { outline: none; }
/* Drag-layer tab stops (#169): invisible boxes over the line, the box, or the viewport. They
   take keys only, never the pointer. The focus outline is the stop's whole indicator: outside
   the line and the box, inset on the viewport like the surface's. */
.drag-stop { position: absolute; box-sizing: border-box; pointer-events: none; }
.drag-stop:focus { outline: none; }
.drag-stop:focus-visible { outline: 2px solid var(--masque-chrome, Highlight); outline-offset: 3px; }
.drag-stop-view:focus-visible { outline-offset: -2px; }
@media (forced-colors: active) {
  .surface:focus-visible:not(.kbd-ring) { outline-color: Highlight; }
  .drag-stop:focus-visible { outline-color: Highlight; }
}
svg.masque-fill, svg.masque-edge, svg.masque-plain { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden;
       clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
.masque-enter { animation: masque-in ${MOTION_MS}ms ease-out; }
.masque-leave { animation: masque-out ${MOTION_MS}ms ease-in forwards; }
@keyframes masque-in { from { opacity: 0 } to { opacity: 1 } }
@keyframes masque-out { from { opacity: 1 } to { opacity: 0 } }
/* --masque-fig-bg (set by mount.ts from the manifest's "background" field) is the figure's own
   background colour — the tooltip theme follows IT, not just the OS prefers-color-scheme, so a
   dark Makie figure in a light Pluto page still gets a dark tooltip. Registering the property
   makes it interpolable/animatable and, more importantly, gives lch(from …) below a typed
   <color> to read "l" off — an unregistered custom property is a plain token stream, which
   relative-color syntax cannot decompose. 49.44 is the lch lightness of middle grey (#808080);
   calc(infinity) collapses the clamp() to its 12 (dark) or 100 (light) endpoint on either side
   of it, so the derived surface is always a flat near-white or near-black grey (chroma/hue 0),
   never a tint of the figure's own hue — the mark accent (added by tooltip_* / colors, not
   here) is the only place the figure's actual colour is allowed to show through. The trailing
   / 1 forces full opacity: omitting the alpha component of lch(from …) inherits the ORIGIN
   colour's own alpha, and masque() always forces the figure's background opaque before building
   the manifest, but a caller building the manifest directly (build_manifest's background
   kwarg, not through masque()) isn't guaranteed to. */
@property --masque-fig-bg { syntax: "<color>"; inherits: true; initial-value: #ffffff; }
:host {
  --masque-tip-bg-resolved: var(--masque-tip-bg, lch(from var(--masque-fig-bg) clamp(12, calc((l - 49.44) * infinity), 100) 0 0 / 1));
  --masque-tip-color-resolved: var(--masque-tip-color, lch(from var(--masque-fig-bg) clamp(12, calc((49.44 - l) * infinity), 100) 0 0 / 1));
  --masque-tip-border-resolved: var(--masque-tip-border, color-mix(in lch, var(--masque-tip-bg-resolved), var(--masque-tip-color-resolved) 20%));
}
/* Browsers without CSS relative colour syntax (no lch(from …)/calc(infinity)) fall back to
   exactly today's behaviour: a static light theme, OS prefers-color-scheme for dark — the
   figure's own background plays no part. */
@supports not (color: lch(from red calc(l * infinity) 0 0)) {
  :host {
    --masque-tip-bg-resolved: var(--masque-tip-bg, #ffffff);
    --masque-tip-color-resolved: var(--masque-tip-color, #1a1a1a);
    --masque-tip-border-resolved: var(--masque-tip-border, rgba(0,0,0,0.1));
  }
  @media (prefers-color-scheme: dark) {
    :host {
      --masque-tip-bg-resolved: var(--masque-tip-bg, #1e1e1e);
      --masque-tip-color-resolved: var(--masque-tip-color, #e8e8e8);
      --masque-tip-border-resolved: var(--masque-tip-border, rgba(255,255,255,0.15));
    }
  }
}
/* Highlight ink. --masque-ink is tooltip text: near-black on light figures, near-white on dark
   ones (the tooltip colour, which already carries that lightness clamp off --masque-fig-bg).
   --masque-chrome is the control/highlight stroke (set at mount: #7a7a7a light, #c8c8c8 dark).
   An explicit per-layer hoverstyle stroke from Julia arrives inline as --masque-hi-stroke and
   is used verbatim (highlight.ts's unblended path, drawn into svg.masque-plain).
   Every other highlight (the default) is TWO bare shapes of identical geometry: a fill-only
   shape in svg.masque-fill and a stroke-only shape in svg.masque-edge. The fill svg carries
   color-dodge — Firefox only honours mix-blend-mode on a top-level svg, not nested SVG content,
   so the blend lives on that svg, not a per-shape wrapper. The edge svg does not blend: the
   stroke is its own colour, painted above the dodge fill. Browsers without mix-blend-mode draw
   the fill as chrome at 0.18 opacity; the edge stroke stays the flat chrome grey. */
:host { --masque-ink: var(--masque-tip-color-resolved); }
.masque-hi { --masque-hi-c: var(--masque-hi-stroke, var(--masque-chrome)); stroke: var(--masque-hi-c); fill: none; }
.masque-hi.masque-hover { fill: var(--masque-hi-c); fill-opacity: var(--masque-hover-fill-opacity, ${HOVER_FILL_OPACITY}); }
.masque-hi.masque-wash { fill: var(--masque-hi-c); fill-opacity: var(--masque-selected-fill-opacity, ${SELECTED_FILL_OPACITY}); }
/* Chrome metrics. Each width and opacity is a custom property whose fallback is the locked
   recipe, so a property set on the shadow host (or by a notebook rule) changes that metric
   alone. Classes, not stroke-width attributes: an attribute would hide the property. A
   per-layer hoverstyle width arrives inline on the element (--masque-roi-width,
   --masque-line-w) and wins over the host's value for that layer. */
.masque-w-hover { stroke-width: var(--masque-hover-width, 1.5); }
.masque-w-selected { stroke-width: var(--masque-selected-width, 2); }
.masque-ring-inner { stroke-width: var(--masque-ring-width, 2); stroke-opacity: 1; }
.masque-ring-outer { stroke-width: var(--masque-ring-halo-width, 4); stroke-opacity: var(--masque-ring-halo-opacity, 0.25); }
.masque-roi { stroke-width: var(--masque-roi-width, 1); }
.masque-hi.masque-nostroke { stroke: none; }
/* Element-prefixed, not bare .masque-fillshape: the dodge fill must not leak onto plain-svg
   chrome. ROI grips are .masque-handle (white fill, chrome stroke), not .masque-hi. */
svg.masque-fill { mix-blend-mode: color-dodge; }
svg.masque-fill .masque-hi.masque-fillshape { fill: var(--masque-hi-fill); fill-opacity: 1; stroke: none; }
svg.masque-edge .masque-hi.masque-hover,
svg.masque-edge .masque-hi.masque-wash { stroke: var(--masque-halo-ink, var(--masque-chrome)); fill: none; }
/* The halo (highlight.ts's haloOf): an ink core between two casing bands, each band
   --masque-halo-u wide (one device pixel, at least half a CSS px; mount() tracks the screen's
   density). Hover's core is one band and a pick's two (overlaystyle hover_width and
   selected_width set it). Centred (mid) the strokes sit on the edge; inside an area (in, a
   clip) or outside a point (out, a mask) only half of each stroke shows, so they are twice as
   wide. A line's (line) sit outside its drawn width --masque-lw, image px, so they are sized in
   image px: --masque-k is image px per CSS px. */
.masque-halo { --masque-u: var(--masque-halo-u, 0.5px); }
.masque-halo-hover { --masque-core: var(--masque-hover-width, var(--masque-u)); }
.masque-halo-selected { --masque-core: var(--masque-selected-width, calc(2 * var(--masque-u))); }
/* A picked line or point on one takes overlaystyle ring_width, which once sized its ring. */
.masque-halo-line.masque-halo-selected, .masque-halo-out.masque-halo-selected { --masque-core: var(--masque-ring-width, var(--masque-selected-width, calc(2 * var(--masque-u)))); }
.masque-halo .masque-halo-case { stroke: var(--masque-halo-case, #fafafa); fill: none; vector-effect: non-scaling-stroke; }
.masque-halo-mid .masque-halo-outer { stroke-width: calc(var(--masque-core) + 2 * var(--masque-u)); }
.masque-halo-mid .masque-hi { stroke-width: var(--masque-core); }
.masque-halo-in .masque-halo-outer, .masque-halo-out .masque-halo-outer { stroke-width: calc(2 * var(--masque-core) + 4 * var(--masque-u)); }
.masque-halo-in .masque-hi, .masque-halo-out .masque-hi { stroke-width: calc(2 * var(--masque-core) + 2 * var(--masque-u)); }
.masque-halo-in .masque-halo-inner, .masque-halo-out .masque-halo-inner { stroke-width: calc(2 * var(--masque-u)); }
.masque-halo-line .masque-halo-case { vector-effect: none; stroke-linecap: round; stroke-linejoin: round; }
.masque-halo-line .masque-hi { stroke-linecap: round; stroke-linejoin: round; }
.masque-halo-line .masque-halo-outer { stroke-width: calc(var(--masque-lw) * 1px + (2 * var(--masque-core) + 4 * var(--masque-u)) * var(--masque-k, 2)); }
.masque-halo-line .masque-hi { stroke-width: calc(var(--masque-lw) * 1px + (2 * var(--masque-core) + 2 * var(--masque-u)) * var(--masque-k, 2)); }
.masque-halo-line .masque-halo-inner { stroke-width: calc(var(--masque-lw) * 1px + 2 * var(--masque-u) * var(--masque-k, 2)); }
.masque-handle { fill: var(--masque-handle-fill, #ffffff); stroke: var(--masque-hi-stroke, var(--masque-chrome)); stroke-width: var(--masque-handle-width, 1); vector-effect: non-scaling-stroke; }
@supports not (mix-blend-mode: color-dodge) {
  svg.masque-fill .masque-hi.masque-fillshape { fill: var(--masque-chrome); fill-opacity: var(--masque-noblend-fill-opacity, 0.18); }
}
/* Safari paints a blend mode over a WebGL canvas without blending it, which turned the dodge
   fill's dark source into a black mark (#589). There a faint white lifts the mark instead
   (measured on one mid blue: rgb(0,103,169) to rgb(24,115,172), near the dodge's lift). */
:host(.masque-noblend) svg.masque-fill { mix-blend-mode: normal; }
:host(.masque-noblend) svg.masque-fill .masque-hi.masque-fillshape { fill: #ffffff; fill-opacity: var(--masque-noblend-lift, 0.1); }
/* The closed-mark selected look (fade.ts): the dim canvas covers a plot's unpicked marks in the
   plot area's colour, and its opacity leaves --masque-unpicked-opacity of them showing. */
.masque-fades, .masque-fade { position: absolute; inset: 0; pointer-events: none; }
.masque-fade canvas { position: absolute; left: 0; top: 0; width: 100%; height: 100%; transform-origin: 0 0; }
.masque-fade canvas.masque-dim { opacity: calc(1 - var(--masque-unpicked-opacity, ${UNPICKED_OPACITY})); }
/* A preview (a legend entry's or a line's hover) on an axis holding no picks leaves more showing. */
.masque-fade.masque-preview canvas.masque-dim { opacity: calc(1 - var(--masque-preview-opacity, ${PREVIEW_OPACITY})); }
.masque-tip { position: absolute; opacity: 0; pointer-events: none; z-index: 10;
       padding: var(--masque-tip-padding, 8px 12px); border-radius: var(--masque-tip-radius, 4px);
       background: var(--masque-tip-bg-resolved); color: var(--masque-tip-color-resolved);
       border: 1px solid var(--masque-tip-border-resolved);
       border-left: var(--masque-mark-border, 1px solid var(--masque-tip-border-resolved));
       box-shadow: var(--masque-tip-shadow, 0 2px 4px rgba(0,0,0,0.12), 0 8px 16px rgba(0,0,0,0.08));
       font: var(--masque-tip-font-size, 11px)/1.4 var(--masque-tip-font, system-ui, -apple-system, sans-serif);
       max-width: var(--masque-tip-maxwidth, 320px); white-space: normal;
       transition: opacity ${MOTION_MS}ms ease-out; }
.masque-tip.show { opacity: 1; }
/* hover.ts's openTip: in the top layer the box is placed in window px. Undo the UA popover
   box (centred by inset/margin, scrolling, clipping the caret) so it lays out as before. */
.masque-tip[popover] { position: fixed; inset: auto; margin: 0; overflow: visible; }
/* left's containing block is .masque-tip's PADDING box (absolute-position offsets are measured
   from the padding edge, CSS 2.1 §10.1), 1px inside its own 1px border — and the 5px transparent
   left/right borders below put the visible apex at the horizontal CENTRE of this element's own
   box, 5px right of its left edge. --masque-caret-x (geometry.ts's caretX, or the pointer for
   hover.ts's placeTip) is "px from the tooltip's OUTER left edge to the anchor" — landing the
   apex exactly there needs both offsets backed out: -1 (border) -5 (this element's own
   half-width) = -6. The 14px fallback (hover.ts's CARET_INSET) covers placeAnchored's zero-size
   path, which removes the property; placeTip always sets it.
   The -1 above assumed the default 1px border-left; the 3px accent border (hover.ts's setMarkAccent, --masque-mark-border)
   pushes the padding box 2px further right, so the extra width beyond the baked-in 1px
   (--masque-mark-border-w, set alongside the accent) is backed out too. */
.masque-tip::before { content: ""; position: absolute; top: -5px;
       left: calc(var(--masque-caret-x, 14px) - 6px - var(--masque-mark-border-w, 1px) + 1px);
       border: 5px solid transparent; border-top: none; border-bottom-color: var(--masque-tip-bg-resolved);
       display: var(--masque-tip-caret, block); }
.masque-tip.flip-y::before { top: auto; bottom: -5px; border-bottom: none;
       border-top: 5px solid var(--masque-tip-bg-resolved); }
/* The figure's bottom-left corner (#526): the note over the readout of a moving view. A
   column, so a readout that wraps (an Axis3's three ranges on a narrow figure) pushes the note
   up instead of under it. The view buttons (#525) never use this corner. */
.masque-corner { position: absolute; left: 8px; bottom: 8px; display: flex; flex-direction: column;
       align-items: flex-start; gap: 4px; max-width: calc(100% - 32px); pointer-events: none; z-index: 11; }
.masque-note, .masque-readout { padding: 4px 8px; border-radius: var(--masque-tip-radius, 4px);
       background: var(--masque-tip-bg-resolved); color: var(--masque-tip-color-resolved);
       border: 1px solid var(--masque-tip-border-resolved);
       font: var(--masque-tip-font-size, 11px)/1.4 var(--masque-tip-font, system-ui, -apple-system, sans-serif); }
/* An \`onchange\` error (the last picture stays, and this says why), or a hint such as the wheel's. */
.masque-note { opacity: 0; transition: opacity ${MOTION_MS}ms ease-out; }
.masque-note:empty { display: none; }
.masque-note.show { opacity: 1; }
/* A moving view's readout: shown and hidden at once, as the readout it replaces followed the
   pointer without a fade. */
.masque-readout { display: none; font-variant-numeric: tabular-nums; }
.masque-readout.show { display: block; }
.masque-tip-row { display: flex; gap: 8px; justify-content: space-between; }
.masque-tip-key { color: var(--masque-tip-accent, #6b7280); }
.masque-tip-val { font-variant-numeric: tabular-nums; }
.masque-tip-num { white-space: nowrap; flex-shrink: 0; }
/* A rich axis label's scripts (Julia's _rich_html) keep the row's height; subsup stacks its pair. */
.masque-tip-key sup, .masque-tip-key sub { line-height: 0; }
.masque-subsup { display: inline-flex; flex-direction: column; vertical-align: middle; font-size: 0.75em; line-height: 1; }
.masque-subsup sup, .masque-subsup sub { font-size: 1em; vertical-align: baseline; }
@media (prefers-color-scheme: dark) {
  .masque-tip { box-shadow: var(--masque-tip-shadow, 0 2px 4px rgba(0,0,0,0.4), 0 8px 16px rgba(0,0,0,0.3)); }
}
@media (prefers-reduced-motion: reduce) {
  .masque-enter, .masque-leave { animation: none; }
  .masque-tip, .masque-cross, .masque-note { transition: none; }
}
`

// Safari's GestureEvent (#541), which the DOM typings leave out: `scale` is cumulative since
// gesturestart, 1 at the start.
interface SafariGestureEvent extends UIEvent {
    readonly scale: number
    readonly clientX: number
    readonly clientY: number
}

interface Mounted {
    cleanup: () => void
}

// Names shared with the WebGL shim (a separate bundle). No trailing underscore: esbuild
// mangles those, and the two bundles are built apart.
interface WebGLHost extends HTMLElement {
    masqueRetargetBase?: (next: HTMLElement) => void
    masqueFlushPending?: () => void
    masquePendingFrame?: { input: Record<string, unknown>; r: FrameResponse } | null
    masqueRequestLive?: () => void
    masqueDetach?: () => void
    masqueDead?: boolean
    masqueWantsLive?: boolean
}

/**
 * Mount the interaction overlay.
 * @param scriptEl  the cell's <script> (its parent is the light-DOM host containing the <img>/<canvas> base)
 * @param manifest  hit-region manifest (from published_to_js or inlined JSON)
 * @param invalidation  Pluto's cleanup promise (resolves on cell re-render)
 * @param requestFrame  per-frame callback, or null when this widget has none
 */
export function mount(scriptEl: HTMLElement, manifest: Manifest, invalidation?: Promise<unknown>, requestFrame?: RenderFrame | null): Mounted {
    dequantize(manifest)
    const hostEl = scriptEl.parentElement as WebGLHost | null
    // Image-px scale comes from manifest.width, not the element's intrinsic size, so a
    // <canvas> needs no sizer shim. The host is assumed to hold exactly one base element.
    // `let`: the WebGL scheduler swaps the canvas for a snapshot <img> (and back) and
    // retargets this binding. Hover math reads `ctx.base_`, which tracks it.
    const found = hostEl?.querySelector("img, canvas") as HTMLElement | null
    const noop: Mounted = { cleanup: () => {} }
    if (!hostEl || !found) return noop
    const host: WebGLHost = hostEl
    let base: HTMLElement = found

    // The @bind target is the host element. Seed the same value Julia's `mount_envelope`
    // reads, the manifest's `initial` (one envelope per field), or Pluto's mount-time read
    // overwrites `initial_value`. Every field is a key, `null` until something is picked.
    const fields = manifest.fields ?? []
    const hostValue: Record<string, unknown> = {}
    for (const f of fields) hostValue[f] = manifest.initial?.[f] ?? null
    // With \`onchange\` every field above is state, and the bond carries only \`bind\`'s. The
    // full state lives here; \`host.value\` is its bind part.
    const bindKeys = manifest.bind ?? null
    const toBond = (v: Record<string, unknown>): Record<string, unknown> => {
        if (!bindKeys) return v
        const out: Record<string, unknown> = {}
        for (const k of bindKeys) out[k] = v[k] ?? null
        return out
    }
    let stateValue: Record<string, unknown> = { ...hostValue }
    const currentState = (): Record<string, unknown> => {
        const v = (host as unknown as { value: unknown }).value
        return v && typeof v === "object" ? { ...stateValue, ...(v as Record<string, unknown>) } : stateValue
    }

    const shadowHost = document.createElement("div")
    const shadow = shadowHost.attachShadow({ mode: "open" })
    const style = document.createElement("style")
    style.textContent = STYLE + CONTROLS_STYLE + VIEW_BUTTONS_STYLE + CLEAR_STYLE

    // Three coordinate-identical top-level <svg>s. The fill svg carries color-dodge (Firefox
    // only honours mix-blend-mode on a top-level svg). The edge svg paints the flat chrome
    // stroke above that fill and does not blend. svg.masque-plain (ROI, threshold,
    // explicit-stroke highlights, the selected-open ring) paints over both.
    const makeOverlaySvg = (cls: string): SVGSVGElement => {
        const s = document.createElementNS(SVG_NS, "svg")
        s.setAttribute("viewBox", `0 0 ${manifest.width} ${manifest.height}`)
        s.setAttribute("preserveAspectRatio", "none")
        s.classList.add(cls)
        return s
    }
    const makeGroup = (parent: SVGElement, cls: string): SVGGElement => {
        const g = document.createElementNS(SVG_NS, "g")
        g.setAttribute("class", cls)
        parent.appendChild(g)
        return g
    }
    const fillSvg = makeOverlaySvg("masque-fill")
    const edgeSvg = makeOverlaySvg("masque-edge")
    const plainSvg = makeOverlaySvg("masque-plain")
    // Data-mark highlights live in one home per (svg, role, axis):
    // g.masque-clip[data-axis] > g.masque-photo > g.sel|g.link|g.hi. A live photograph sets each
    // axis's inner transform and outer clip (`paintAxis`), so a linked axis's ring slides with
    // its own data and an unlinked axis's stays put (#368). Every axis's g.sel comes before any
    // g.link, and every g.link before any g.hi, in each svg, so g.hi always paints over
    // g.link/g.sel whichever svg(s) any of the three lands in. Last come g.chrome: ROI boxes,
    // threshold lines, the marquee and the slice readout dots, in svg.masque-plain's home of
    // the axis they belong to, so they move with that axis's pixels (#391). A comment marks
    // where each role's homes end, so a home made later still lands in order. The tooltip is
    // in none of them.
    const overlaySvgs = [fillSvg, edgeSvg, plainSvg]
    const svgKinds = ["fill", "edge", "plain"]
    const roles = ["sel", "link", "hi", "chrome"] as const
    const roleEnds = overlaySvgs.map((svg) => roles.map((r) => svg.appendChild(document.createComment(r))))
    // Every axis home made so far, with its clip and photo groups per svg, for `paintAxis`.
    const axisHomes = new Map<string, { clips: Array<[SVGGElement, string]>; photos: SVGGElement[] }>()
    let paintAxis: (axis: string, m?: PhotoMatrix) => void = () => {}
    // The photo groups of the highlight homes (not g.chrome: Masque's own tools stay on top),
    // each with its svg's kind. Each leaves out the boxes Makie draws over the plots, a legend,
    // as the picture hides the marks under them (#437). The clip sits in the photo group's own
    // space, so a live photograph moves it with the marks, as it moves the legend's pixels.
    const occludable: Array<[SVGGElement, string]> = []
    let occluded = false
    const occlude = (g: SVGGElement, kind: string) => {
        if (occluded) g.setAttribute("clip-path", `url(#masque-occluders-${kind})`)
        else g.removeAttribute("clip-path")
    }
    const paintOccluders = (m: Manifest) => {
        const boxes = m.occluders ?? []
        occluded = boxes.length > 0
        overlaySvgs.forEach((svg, i) => {
            const id = `masque-occluders-${svgKinds[i]}`
            let cp = svg.querySelector(`#${id}`) as SVGClipPathElement | null
            if (!boxes.length) { cp?.remove(); return }
            if (!cp) {
                cp = document.createElementNS(SVG_NS, "clipPath")
                cp.id = id
                cp.appendChild(document.createElementNS(SVG_NS, "path"))
                svg.insertBefore(cp, svg.firstChild)
            }
            // Everything a photograph can move a mark to, less each box: even-odd cuts them out.
            const W = m.width, H = m.height
            const d = [`M${-10 * W} ${-10 * H}h${21 * W}v${21 * H}h${-21 * W}z`, ...boxes.map(([x, y, w, h]) => `M${x} ${y}h${w}v${h}h${-w}z`)]
            const path = cp.firstElementChild as SVGPathElement
            path.setAttribute("d", d.join(""))
            path.setAttribute("clip-rule", "evenodd")
        })
        for (const [g, kind] of occludable) occlude(g, kind)
    }
    paintOccluders(manifest)
    const homeSet = (role: (typeof roles)[number]): HiSet => {
        const made = new Map<string, HiGroups>()
        return {
            at_(axis) {
                let groups = made.get(axis)
                if (groups) return groups
                let home = axisHomes.get(axis)
                if (!home) {
                    home = { clips: [], photos: [] }
                    axisHomes.set(axis, home)
                }
                const n = [...axisHomes.keys()].indexOf(axis)
                const leaves = overlaySvgs.map((svg, i) => {
                    const clip = document.createElementNS(SVG_NS, "g")
                    clip.setAttribute("class", "masque-clip")
                    clip.dataset.axis = axis
                    svg.insertBefore(clip, roleEnds[i][roles.indexOf(role)])
                    const photo = makeGroup(clip, "masque-photo")
                    if (role !== "chrome") {
                        occludable.push([photo, svgKinds[i]])
                        occlude(photo, svgKinds[i])
                    }
                    home.clips.push([clip, `masque-clip-${svgKinds[i]}-${n}`])
                    home.photos.push(photo)
                    return makeGroup(photo, role)
                })
                groups = { fill_: leaves[0], edge_: leaves[1], plain_: leaves[2] }
                made.set(axis, groups)
                paintAxis(axis)
                return groups
            },
            all_: () => [...made.values()],
        }
    }
    const selGroup = homeSet("sel")
    const linkGroup = homeSet("link")
    const hiGroup = homeSet("hi")
    const chromeGroup = homeSet("chrome")
    const chromeAt = (axis: string): SVGGElement => chromeGroup.at_(axis).plain_
    // Every axis with data marks gets its homes now, in manifest order, so the DOM does not
    // depend on which mark was picked first. An axis a later frame brings is made on first use.
    for (const l of manifest.layers) {
        if (layoutSpaceLayer(l)) continue
        for (const set of [selGroup, linkGroup, hiGroup, chromeGroup]) set.at_(l.axis)
    }
    // Screen-fixed chrome paints above the clip and is not transformed. A legend or colorbar
    // ring outside the axis viewport would otherwise vanish for the whole preview.
    const fillFixed = makeGroup(fillSvg, "masque-fixed")
    const edgeFixed = makeGroup(edgeSvg, "masque-fixed")
    const plainFixed = makeGroup(plainSvg, "masque-fixed")
    const selFixed = oneHome({ fill_: makeGroup(fillFixed, "sel"), edge_: makeGroup(edgeFixed, "sel"), plain_: makeGroup(plainFixed, "sel") })
    const hiFixed = oneHome({ fill_: makeGroup(fillFixed, "hi"), edge_: makeGroup(edgeFixed, "hi"), plain_: makeGroup(plainFixed, "hi") })
    const surface = document.createElement("div")
    surface.className = "surface"
    // touch-action: a plot with a drag layer (threshold / band / ROI / view) lets a finger scroll
    // the page (pan-x pan-y) but not pinch-zoom or double-tap-zoom it; touchviews.ts takes a
    // touch back where there is something to move (#530, #537). A hover/click-only plot keeps
    // the browser's own. A `select = :many` field alone doesn't count: on a touch screen a finger
    // drag there scrolls the page (the browser cancels the marquee), so the marquee is a mouse
    // and pen gesture. This has to be decided up front, not toggled per-pointerdown: UAs resolve
    // touch-action at the touch's first contact, so setting it later has no effect on the
    // gesture already in flight.
    const touchAction = surfaceTouchAction(manifest)
    if (touchAction) surface.style.touchAction = touchAction
    const tip = document.createElement("div")
    tip.className = "masque-tip"
    tip.setAttribute("role", "tooltip")
    tip.setAttribute("aria-hidden", "true")
    // The top layer lets the box spill past the figure (hover.ts's openTip); without the
    // Popover API it stays inside the figure.
    if (typeof tip.showPopover === "function") tip.setAttribute("popover", "manual")

    // Keyboard nav needs the surface to be a real focus stop; role="application" (over the
    // safer "group") because NVDA/JAWS's default browse mode intercepts arrow keys before a
    // "group" ever sees them — "application" tells the AT this widget owns its own key
    // handling. aria-label is generic (there's no per-plot title in the manifest to draw one
    // from); aria-describedby points at a static, non-live usage hint (below) — the two must
    // share this shadow root, since ARIA idrefs don't cross shadow boundaries.
    surface.setAttribute("tabindex", "0")
    surface.setAttribute("role", "application")
    surface.setAttribute("aria-label", "Interactive plot")
    surface.setAttribute("aria-describedby", "masque-kbd-hint")

    const kbdHint = document.createElement("div")
    kbdHint.id = "masque-kbd-hint"
    kbdHint.className = "sr-only"
    kbdHint.textContent = "Use arrow keys to move between elements, Page Up or Page Down to jump between layers, " +
        `Enter to select, ${isApplePlatform() ? "Command" : "Control"} Z to undo, Escape to clear or leave.`

    // aria-live="polite", not the tooltip: aria-hidden toggling on the tooltip isn't an
    // announcement path for assistive tech, only a visibility one. Created empty and populated
    // later (keyboard.ts's focusTo, debounced) — a region created and filled in the same tick
    // often doesn't announce.
    const liveRegion = document.createElement("div")
    liveRegion.className = "sr-only"
    liveRegion.setAttribute("aria-live", "polite")
    liveRegion.setAttribute("aria-atomic", "true")

    const corner = document.createElement("div")
    corner.className = "masque-corner"
    const readout = document.createElement("div")
    readout.className = "masque-readout"
    readout.setAttribute("aria-hidden", "true") // the keys announce their readout themselves
    const note = document.createElement("div")
    note.className = "masque-note"
    note.setAttribute("role", "status")
    let noteTimer: ReturnType<typeof setTimeout> | null = null
    let noteKind: "error" | "hint" | null = null
    // The same error again (a drag that keeps failing) keeps the note up without announcing
    // it again. The text goes once the note has faded, so a screen reader doesn't find it later.
    // An error always wins; a hint (the wheel's, #537's touch one) replaces a hint but never
    // covers an error, and isn't announced: it repeats as a reader scrolls past each view.
    const showNote = (text: string, kind: "error" | "hint" = "error", ms = NOTE_MS) => {
        if (kind === "hint" && noteKind === "error" && note.classList.contains("show")) return
        noteKind = kind
        if (kind === "hint") note.setAttribute("aria-hidden", "true")
        else note.removeAttribute("aria-hidden")
        if (note.textContent !== text) note.textContent = text
        note.classList.add("show")
        if (noteTimer !== null) clearTimeout(noteTimer)
        noteTimer = setTimeout(() => {
            note.classList.remove("show")
            noteTimer = setTimeout(() => { noteTimer = null; noteKind = null; note.textContent = "" }, MOTION_MS)
        }, ms)
    }

    // The closed-mark selected look's canvases (fade.ts), one pair per axis, under every svg so
    // the hover fill dodges over them.
    corner.append(note, readout)

    const fadeRoot = document.createElement("div")
    fadeRoot.className = "masque-fades"
    shadow.append(style, fadeRoot, fillSvg, edgeSvg, plainSvg, surface, tip, kbdHint, liveRegion, corner)
    // Named Makie blocks, drawn as HTML over the empty boxes Julia left for them. A release
    // commits like any field; a slider moving under `onchange` redraws as it goes.
    const controls = buildControls(shadow, manifest, {
        commit_: (id, env) => ctx.commit_({ [id]: env }),
        live_: (id, env) => {
            if (ctx.manifest_.onchange === true) ctx.gesture_.request({ onchange: true, state: { ...ctx.value_(), [id]: env }, settle: false })
        },
        adopt_: (id, env) => ctx.commit_({ [id]: env }, true),
        digits_: manifest.tipDigits ?? DEFAULT_SIGDIGITS,
    })
    host.appendChild(shadowHost)
    // --masque-fig-bg drives the CSS-only tooltip theme (mount.ts's STYLE, lch(from …)); set
    // before tipStyle below so an explicit tooltipstyle bg/color (--masque-tip-bg/
    // --masque-tip-color) still wins outright — they're independent custom properties consumed
    // together via nested var() fallbacks, not a write-order race.
    if (manifest.background) shadowHost.style.setProperty("--masque-fig-bg", manifest.background)
    if (manifest.tipStyle) for (const [k, v] of Object.entries(manifest.tipStyle)) shadowHost.style.setProperty(k, v)
    // Chrome grey + dodge-fill source, from the same manifest.background the tooltip theme
    // reads — see isLightBackground above. The fill source is the same on both rows.
    const hiStyle = isLightBackground(manifest.background) ? HI_STYLE.light : HI_STYLE.dark
    shadowHost.style.setProperty("--masque-chrome", hiStyle.chrome)
    shadowHost.style.setProperty("--masque-hi-fill", hiStyle.fillSrc)
    shadowHost.style.setProperty("--masque-cross", hiStyle.cross)
    shadowHost.style.setProperty("--masque-halo-case", hiStyle.casing)
    // overlaystyle from Julia: written after the derived greys so a colour key wins over them.
    // Per-layer hoverstyle values sit inline on their own elements and still win there. Its
    // `color` (--masque-chrome) is the halo's core too.
    if (manifest.overlayStyle) for (const [k, v] of Object.entries(manifest.overlayStyle)) shadowHost.style.setProperty(k, v)
    shadowHost.style.setProperty("--masque-halo-ink", manifest.overlayStyle?.["--masque-chrome"] ?? hiStyle.ink)
    // The halo's band is one device pixel, at least half a CSS px. A zoom or a move to another
    // screen changes the density, which the media query for the current one reports.
    let dprQuery: MediaQueryList | null = null
    const trackDensity = (): void => {
        const d = window.devicePixelRatio || 1
        shadowHost.style.setProperty("--masque-halo-u", `${Math.max(1 / d, 0.5)}px`)
        dprQuery?.removeEventListener("change", trackDensity)
        dprQuery = typeof window.matchMedia === "function" ? window.matchMedia(`(resolution: ${d}dppx)`) : null
        dprQuery?.addEventListener?.("change", trackDensity)
    }
    trackDensity()
    // Safari's engine (on iOS, every browser's) does not blend over a <canvas> (#589). Every
    // Blink browser (desktop Edge and Opera too) names Chrome; iOS ones (CriOS, EdgiOS, FxiOS)
    // don't, and they run on WebKit. Desktop Firefox has no AppleWebKit.
    const ua = typeof navigator === "undefined" ? "" : navigator.userAgent
    const noCanvasBlend = /AppleWebKit/.test(ua) && !/Chrome|Chromium/.test(ua)
    const syncBlend = (): void => { shadowHost.classList.toggle("masque-noblend", noCanvasBlend && base instanceof HTMLCanvasElement) }
    syncBlend()

    // Threshold lines and ROI boxes move with their own axis's pixels. The hair stays on the
    // plain svg, after every home, so the first <line> in the shadow is still a threshold line.
    const thresholdLines = thresholdDrag.buildThresholdLines(manifest, chromeAt)
    const roiBoxes = roiDrag.buildROIBoxes(manifest, chromeAt, base)
    const spanBands = spanDrag.buildSpanBands(manifest, chromeAt, base)
    const cross = buildCross(plainSvg)
    const focusable = buildFocusable(manifest)
    const layerStarts = computeLayerStarts(focusable)

    // `applyFrame` is a hoisted function declaration (below) referencing `ctx`/`state` by
    // closure — it's never CALLED until a real round trip resolves, well after both are
    // initialized, so the forward reference here is safe despite the textual order.
    let lastFrameUrl: string | null = null
    let gestureFrameCount = 0
    let loadToken = 0
    // Bumps when the base pixels change, so the viewport copy is not redrawn on every pan sample.
    let frameGen = 0
    let paintPhoto: (m: PhotoMatrix) => void = () => {}
    // The drag-layer tab stops (dragkeys.ts), built once the ctx exists. They follow the
    // line, the box, and the photograph, so every repaint re-places them.
    let dragStops: DragStops | null = null
    // A frame that arrives while an ROI or threshold drag holds those nodes. Rebuilt when the drag ends.
    let pendingChrome: Manifest | null = null
    // Where the pointer last moved over the plot, so an \`onchange\` frame can redraw its hover.
    let lastMove: PointerEvent | null = null
    const onchangeSettle = (): Record<string, unknown> => ({ onchange: true, state: currentState(), settle: true })
    // The corner view buttons (#525), built once the ctx exists, on a live channel only.
    let viewButtons: ViewButtons | null = null
    let clearButtons: ClearButtons | null = null
    const rawChannel = createGestureChannel(requestFrame ?? null, applyFrame, () => { clearPhoto(); viewButtons?.dead_(); clearButtons?.layout_() })
    // A docs player answers `onchange` from frames it harvested at build time, where a live
    // kernel would (docs/pluto_html_export.jl). View gestures still have no kernel there.
    const replay = (window as unknown as { masqueReplayFrame?: RenderFrame }).masqueReplayFrame
    const replayChannel = replay && manifest.onchange ? createGestureChannel(replay, applyFrame, undefined, true) : null
    const route = (onchange: boolean): GestureChannel => (onchange && replayChannel) || rawChannel
    // A request's matrix is relative to the frame on screen when it was built. The channel runs
    // one round trip at a time, so a request can be built while an earlier one is still in
    // flight and land after that earlier frame has replaced the base (a wheel settle queued
    // behind its own preview, #165; a pan's coalesced position or pointer-up settle). Record
    // how many photo frames had landed when each request was built, and the matrix each landed
    // frame adopted, so `adoptPhoto` can re-express a late request against the current base.
    let photoFrames = 0
    const adoptedMatrices = new Map<number, PhotoMatrix>()
    const builtAt = new WeakMap<Record<string, unknown>, number>()
    // A pan, zoom or orbit request moves its view at once (#524); the frame confirms it.
    const noteMoved = (input: Record<string, unknown>) => {
        if (typeof input.id === "string" && input.reset !== true && input.onchange !== true) state.viewMoved_.add(input.id)
    }
    const channel: GestureChannel = {
        request(input) { builtAt.set(input, photoFrames); noteMoved(input); viewButtons?.sync_(); route(input.onchange === true).request(input) },
        settle(input, slot) {
            const ch = route(slot === "onchange")
            // A built-when-sent input is relative to the frame on screen when it is sent.
            if (typeof input === "function") return ch.settle(() => { const o = input(); builtAt.set(o, photoFrames); return o }, slot)
            builtAt.set(input, photoFrames)
            noteMoved(input)
            viewButtons?.sync_()
            return ch.settle(input, slot)
        },
        dispose() { rawChannel.dispose(); replayChannel?.dispose() },
        alive: () => rawChannel.alive(),
    }

    const fade = createFade({
        root_: fadeRoot,
        style_: shadowHost,
        manifest_: () => ctx.manifest_,
        frame_: (axis) => axisFrame(ctx.manifest_, state.photo_, state.photoViewId_, axis),
        cssScale_: () => {
            const w = ctx.base_.getBoundingClientRect().width
            return w > 0 ? ctx.manifest_.width / w : ctx.manifest_.scaling || 1
        },
    })
    const ctx: OverlayCtx = {
        manifest_: manifest, tipDigits_: manifest.tipDigits ?? DEFAULT_SIGDIGITS, tipExplicit_: manifest.tipDigits !== undefined, host_: host, base_: base, surface_: surface, tip_: tip, readout_: readout, hiGroup_: hiGroup, selGroup_: selGroup,
        hiFixed_: hiFixed, selFixed_: selFixed, linkGroup_: linkGroup, fade_: fade,
        thresholdLines_: thresholdLines, roiBoxes_: roiBoxes, spanBands_: spanBands, chromeAt_: chromeAt,
        shadowRoot_: shadow, focusable_: focusable, layerStarts_: layerStarts, liveRegion_: liveRegion,
        cross_: cross,
        gesture_: channel,
        photoPaint_: (m) => paintPhoto(m),
        // Through `host.value`, not into `bondValue`: a page may wrap the property after mount
        // (the docs player does, to swap its snapshots) and must see every commit. The value is
        // a fresh object each time, so Pluto sees a change.
        value_: currentState,
        commit_: (updates, quiet = false, step = false) => {
            const isField = new Set(ctx.manifest_.fields ?? fields)
            const kept = Object.entries(updates).filter(([k]) => isField.has(k))
            if (!kept.length) return
            const next: Record<string, unknown> = currentState()
            if (!step) recordPicks(ctx.manifest_, state, next, kept, quiet)
            for (const [k, v] of kept) next[k] = v
            stateValue = next
            const bond = toBond(next)
            // With \`onchange\`, a commit can change only fields the bind leaves out. The \`@bind\`
            // value is then the same, and the cells that read it have nothing new. Compared with
            // the value the host holds now, which a restore from Pluto may have changed.
            if (!manifest.onchange || !sameValue(bond, (host as unknown as { value: unknown }).value)) {
                committing = true
                try {
                    (host as unknown as { value: unknown }).value = bond
                } finally {
                    committing = false
                }
                host.dispatchEvent(new CustomEvent("input"))
            }
            // \`onchange\` sees every commit, bound or not. A \`quiet\` one (picks a frame cleared)
            // came from Julia and goes no further. The state is read when the round trip starts,
            // so a pick a frame cleared meanwhile is not sent back.
            if (manifest.onchange && !quiet) void channel.settle(onchangeSettle, "onchange")
            clearButtons?.sync_()
        },
    }
    const state = createOverlayState()
    viewDrag.seedView3Homes(state, manifest.layers)
    noteViewsMoved(manifest, false)
    // Each field starts highlighted at its `initial` value: a `selected=` pick, or what a box
    // over marks or cells holds at its starting bounds.
    const restoreSelection = (v: Record<string, unknown>) => {
        for (const f of fields) {
            if (!(f in v)) continue // a state field the bond doesn't carry keeps its own
            const sel = fieldSelection(ctx.manifest_, f, v[f])
            if (sel) state.sel_.set(f, sel)
        }
    }
    restoreSelection(hostValue)
    // The lines, bands and boxes were drawn at the manifest's starting geometry. A restored
    // value moves each to where the bond says it is (#576), and its keyboard stop with it.
    const restoreChrome = (v: Record<string, unknown>) => {
        const tr = ctx.manifest_.transforms
        let moved = false
        for (const layer of ctx.manifest_.layers) {
            if (!(layer.id in v)) continue
            const env = v[layer.id]
            if (layer.kind === "threshold") {
                const line = ctx.thresholdLines_.get(layer.id)
                if (line) moved = thresholdDrag.placeValue(line, layer.geometry as ThresholdGeometry, tr[layer.axis], env) || moved
            } else if (layer.kind === "span") {
                const band = ctx.spanBands_.get(layer.id)
                if (band) moved = spanDrag.placeValues(band, env) || moved
            } else if (layer.kind === "roi") {
                const box = ctx.roiBoxes_.get(layer.id)
                if (box) moved = roiDrag.placeBounds(box, env) || moved
            }
        }
        if (moved) dragStops?.sync_()
    }

    // `host.value` is the bond. Pluto writes it after mount: on a page reload it restores the
    // kernel's value, which can be a click made since the `selected=` seed. Until a gesture of
    // ours commits, a written value that differs from the current one redraws the selection,
    // so the highlight shows what `@bind` holds (#272). After that our own commits are newer,
    // so a late write of an older value must not undo a click. Pluto also re-writes an equal
    // value whenever any bond in the notebook changes; that is a no-op here.
    let bondValue: unknown = toBond(hostValue)
    let restoring = true
    let committing = false
    const getBond = () => bondValue
    // An accessor already on the host belongs to the page (the docs player's survives a
    // remount, since ours is taken down on cleanup), so writes go through it untouched.
    const theirs = Object.getOwnPropertyDescriptor(host, "value")?.set
    if (theirs) theirs.call(host, toBond(hostValue))
    else Object.defineProperty(host, "value", {
        configurable: true,
        enumerable: true,
        get: getBond,
        set: (v: unknown) => {
            if (committing) restoring = false
            else if (restoring && !sameValue(v, bondValue) && v && typeof v === "object") {
                restoreSelection(v as Record<string, unknown>)
                restoreChrome(v as Record<string, unknown>)
                for (const [f, env] of Object.entries(v as Record<string, unknown>)) controls.set_(f, env)
                renderSelection(ctx, state)
                stateValue = { ...stateValue, ...(v as Record<string, unknown>) }
                clearButtons?.sync_()
                // Julia drew the starting state; the picture follows the restored one.
                if (manifest.onchange) void channel.settle(onchangeSettle, "onchange")
            }
            bondValue = v
        },
    })

    type GestureCanvas = HTMLCanvasElement & {
        masqueReplaceScene?: (scene: unknown, pxPerUnit?: number, width?: number, height?: number) => void
        masqueFlushPending?: () => void
        masquePendingFrame?: { input: Record<string, unknown>; r: FrameResponse } | null
    }
    type PendingFrame = { input: Record<string, unknown>; r: FrameResponse }
    // The pending frame lives on the host. The canvas element is replaced on suspend/resume,
    // so a stash on the canvas would be thrown away with it. The canvas mirror exists so a
    // replacer installed on the current canvas can still see the same object.
    const mirrorPending = (pending: PendingFrame | null) => {
        if (base instanceof HTMLCanvasElement) (base as GestureCanvas).masquePendingFrame = pending
    }
    const takePending = (): PendingFrame | null => {
        const pending = host.masquePendingFrame ?? null
        host.masquePendingFrame = null
        mirrorPending(null)
        return pending
    }
    host.masqueFlushPending = () => {
        const pending = takePending()
        if (!pending) return
        applyFrame(pending.input, pending.r)
    }
    if (!host.masqueRequestLive) host.masqueRequestLive = () => { host.masqueWantsLive = true }
    if (base instanceof HTMLCanvasElement) {
        const canvas = base as GestureCanvas
        canvas.masqueFlushPending = () => { host.masqueFlushPending?.() }
    }

    function clearPhoto(): void {
        state.photo_ = IDENTITY
        state.photoAnchor_ = null
        paintPhoto(IDENTITY)
    }

    function chromeHeld(): boolean {
        const k = state.drag_?.kind
        return k === "roi" || k === "threshold" || k === "span"
    }

    function replaceDraggedChrome(man: Manifest): void {
        for (const line of ctx.thresholdLines_.values()) line.remove()
        for (const box of ctx.roiBoxes_.values()) {
            box.rect_.remove()
            for (const hdl of box.handles_) hdl.remove()
        }
        ctx.thresholdLines_ = thresholdDrag.buildThresholdLines(man, chromeAt)
        ctx.roiBoxes_ = roiDrag.buildROIBoxes(man, chromeAt, ctx.base_)
        for (const band of ctx.spanBands_.values()) spanDrag.removeSpanBand(band)
        ctx.spanBands_ = spanDrag.buildSpanBands(man, chromeAt, ctx.base_)
    }

    function flushPendingChrome(): void {
        if (!pendingChrome || chromeHeld()) return
        const man = pendingChrome
        pendingChrome = null
        replaceDraggedChrome(man)
    }

    function applyFrame(input: Record<string, unknown>, r: FrameResponse): void {
        // A wheel-settle timer can resolve after happy-dom tears the test environment down.
        // `instanceof HTMLCanvasElement` throws ReferenceError once that constructor is gone,
        // so a frame for a dead widget is dropped instead of applied.
        if (host.masqueDead || typeof HTMLCanvasElement !== "function") {
            channel.dispose()
            return
        }
        // \`onchange\` threw: the picture on screen is the last good one, and stays.
        if (typeof r.error === "string") {
            showNote(r.error)
            // The frame that would have hidden a settled gesture's readout isn't coming.
            if (state.drag_?.kind !== "view" && state.wheelTimer_ === null && !state.keyView_) hideViewReadout(ctx)
            ;(host as unknown as { dataset: DOMStringMap }).dataset.masqueOnchangeError = r.error
            return
        }
        delete (host as unknown as { dataset: DOMStringMap }).dataset.masqueOnchangeError
        // Picks Julia cleared go now, not when the picture has loaded: a settle queued behind
        // this frame reads the state as its round trip starts, which is before that.
        if (r.clear?.length && r.manifest) clearFields(r.manifest as Manifest, r.clear)
        const canvas = base instanceof HTMLCanvasElement ? base as GestureCanvas : null
        const live = canvas != null && typeof canvas.masqueReplaceScene === "function"
        if (r.scene != null && !live) {
            const pending = { input, r }
            host.masquePendingFrame = pending
            mirrorPending(pending)
            host.masqueRequestLive?.()
            return
        }
        if (base instanceof HTMLImageElement && r.png) {
            // `r.png` decodes off `with_js_link` as a plain (never Shared) ArrayBuffer-backed
            // Uint8Array, but its TS type is the generic `Uint8Array<ArrayBufferLike>` — narrower
            // than `BlobPart` wants; the cast reflects that decoded reality, not a bypass of it.
            const url = URL.createObjectURL(new Blob([r.png as Uint8Array<ArrayBuffer>], { type: "image/png" }))
            const prev = lastFrameUrl
            lastFrameUrl = url
            const img = base
            const token = ++loadToken
            const onload = () => {
                img.removeEventListener("load", onload)
                img.removeEventListener("error", onerror)
                if (token !== loadToken || host.masqueDead) return
                revealFrame(input, r)
            }
            const onerror = () => {
                img.removeEventListener("load", onload)
                img.removeEventListener("error", onerror)
                if (token !== loadToken || host.masqueDead) return
                clearPhoto()
            }
            img.addEventListener("load", onload)
            img.addEventListener("error", onerror)
            img.src = url
            if (prev) URL.revokeObjectURL(prev) // revoke the PREVIOUS url, not this one, mid-gesture
            // The previous pixels stay until load. Dropping the matrix here snaps them.
            return
        } else if (live && canvas && r.scene != null) {
            try {
                canvas.masqueReplaceScene?.(r.scene, r.pxPerUnit, r.width, r.height)
            } catch (e) {
                console.error("[masque] webgl gesture frame failed", e)
                clearPhoto()
                return
            }
            frameGen += 1
        }
        revealFrame(input, r)
    }

    function revealFrame(input: Record<string, unknown>, r: FrameResponse): void {
        const newManifest = r.manifest as Manifest | undefined
        if (!newManifest) return
        dequantize(newManifest)
        // A frame's manifest describes the new geometry only. The figure's colour and the
        // overlay and tooltip styles were set at mount; the fade and the outlines read them here.
        newManifest.background ??= ctx.manifest_.background
        newManifest.overlayStyle ??= ctx.manifest_.overlayStyle
        newManifest.tipStyle ??= ctx.manifest_.tipStyle
        newManifest.touch ??= ctx.manifest_.touch
        const onchangeFrame = input.onchange === true
        // An in-drag \`onchange\` frame trails the pointer by a round trip. Its lines and boxes
        // would pull the control back to where it was then, so the ones on screen stay, with
        // the geometry the drag writes to, until a settle frame redraws them from the state.
        const keepControls = onchangeFrame && input.settle !== true
        if (keepControls) {
            newManifest.layers = newManifest.layers.map((l) =>
                l.kind === "threshold" || l.kind === "span" || l.kind === "roi" ? ctx.manifest_.layers.find((o) => o.id === l.id && o.kind === l.kind) ?? l : l)
        }
        // An \`onchange\` frame comes from a click or a key, and the pointer or the keyboard is
        // still on the mark: the focus and the hover come back on the new picture.
        const focused = onchangeFrame && state.focusHit_ ? { id: state.focusHit_.layer.id, index: state.focusHit_.index } : null

        // Threshold lines / ROI boxes are built once, from the mount manifest, and never
        // patched in place elsewhere — a camera move invalidates every hit region on the same
        // axis (§12.4), so anything derived from the OLD manifest is torn down and rebuilt from
        // the new one rather than mutated.
        // An ROI or threshold drag still holds these nodes. Replacing them detaches the
        // gesture. The photograph and the stamp still land; the chrome waits for pointerup.
        if (keepControls) { /* the drag's own chrome stays */ }
        else if (chromeHeld()) pendingChrome = newManifest
        else {
            pendingChrome = null
            replaceDraggedChrome(newManifest)
        }
        // The figure was resized after display (#546): the picture has the new size, so the
        // overlay takes it too. Its scale stays image px per figure unit; only the box grows.
        if (newManifest.width !== ctx.manifest_.width || newManifest.height !== ctx.manifest_.height) {
            for (const s of overlaySvgs) s.setAttribute("viewBox", `0 0 ${newManifest.width} ${newManifest.height}`)
        }
        if (typeof r.displayWidth === "number" && r.displayWidth > 0) host.style.maxWidth = `${r.displayWidth}px`
        ctx.manifest_ = newManifest
        paintOccluders(newManifest)
        controls.update_(newManifest, onchangeFrame && input.state && typeof input.state === "object" ? input.state as Record<string, unknown> : null)
        // Drop a cross that described the previous frame. The hair stays on the plain svg;
        // the next readout puts the dots back over the chrome just rebuilt (`placeCrossDots`).
        hideCross(ctx, state)
        plainSvg.appendChild(ctx.cross_.g_)
        ctx.focusable_ = buildFocusable(newManifest)
        ctx.layerStarts_ = computeLayerStarts(ctx.focusable_)

        // §12.5: never leave the overlay live over a frame it no longer describes. A camera
        // move invalidates every hit region, so a hover ring (g.hi), a legend-linked highlight
        // (g.link), or a keyboard-focus ring drawn from the OLD geometry is exactly as stale as
        // the threshold/ROI DOM torn down above — a full remount used to wipe all of this for
        // free, and this reproduces that "nothing focused/hovered" baseline by hand (inlined,
        // not a call to keyboard.ts's focusTo(null), which fades g.hi/g.link out over
        // MOTION_MS — there is nothing valid to fade FROM here, the shape is simply gone, so
        // this clears immediately instead). Selection is the one piece of this state that
        // intentionally does NOT reset here — re-keyed above instead — because masque()'s own
        // `selected=` hydration promises it survives a rebuild; hover/focus carry no such
        // promise, and "no focus" is the same safe default a remount produced.
        state.focusIdx_ = null
        state.focusHit_ = null
        state.focusTipHtml_ = null
        state.focusTipCss_ = null
        ctx.surface_.classList.remove("kbd-ring")
        clearHiImmediate(state, ctx.hiGroup_, ctx.hiFixed_)
        clearLinkImmediate(state, ctx.linkGroup_)
        ctx.fade_.preview_(null, null, [])
        ctx.fade_.hover_(null, null, [])
        // A frame that lands mid-pan, mid-wheel, or mid-key would wipe the readout the gesture is
        // still showing. Pointer-up, the wheel idle timer, and the key's settle frame hide it.
        if (state.drag_?.kind !== "view" && state.wheelTimer_ === null && !state.keyView_) {
            hideTip(ctx, state)
            hideViewReadout(ctx)
        }

        // Re-key the LIVE selection against the new layer objects — do NOT re-derive it from
        // the mount manifest's `initial`, which is only the starting value (a frame's manifest
        // leaves it out); reading it here would resurrect that and silently drop every click
        // since (#102 tripwire #3, the #107 regression shape). `selKeys_` is already id-keyed and gets
        // rebuilt by `renderSelection` itself, so only `sel_` needs re-keying here.
        for (const [f, sel] of state.sel_) {
            // A group's rows stay; their marks are this frame's.
            const g = sel.rows_ ? groupById(newManifest, f) : undefined
            if (g) {
                state.sel_.set(f, groupSelection(newManifest, g, sel.rows_!.filter((r) => r < g.n)))
                continue
            }
            if (sel.mask_) {
                // A grid's mask outlines against the new frame's cell edges. A frame comes from a
                // view gesture, which never touches the bond (§12.3) and never changes the cell
                // count; a grid whose size did change draws nothing, and its next click replaces
                // the value (gridMaskOf starts that click from an empty mask).
                const layer = newManifest.layers.find((l) => l.id === f && l.kind === "grid")
                const hit = layer && sel.mask_.length === emptyMask(layer).length ? maskHit(layer, sel.mask_) : null
                state.sel_.set(f, { ...sel, hits_: hit ? [hit] : [] })
                continue
            }
            const nextSel: Hit[] = []
            for (const h of sel.hits_) {
                const layer = newManifest.layers.find((l) => l.id === h.layer.id)
                if (!layer) continue
                if (layer.kind === "surface") {
                    const kept = surfaceSelection(layer, h.index)
                    if (kept) nextSel.push(kept)
                    continue
                }
                if (h.sample_ !== undefined) {
                    const kept = picksPoints(layer) ? linePointHit(newManifest, layer, h.index, h.sample_) : null
                    if (kept) nextSel.push(kept)
                    continue
                }
                try {
                    nextSel.push({ layer, ...hitLayerByIndex(layer, h.index) })
                } catch {
                    /* index no longer valid against the new geometry — drop rather than throw mid-gesture */
                }
            }
            // A `many` field's picks follow its hits: one whose element is gone is dropped, so
            // the next toggle doesn't send its stale index.
            state.sel_.set(f, sel.items_ ? { ...sel, hits_: nextSel, items_: keptPicks(newManifest, sel.items_) } : { ...sel, hits_: nextSel })
        }
        renderSelection(ctx, state)
        noteViewsMoved(newManifest, input.settle === true)
        // A reset's frame is the starting view, drawn whole: no preview matrix is left over it.
        if (input.reset === true) {
            state.photo_ = IDENTITY
            state.photoAnchor_ = null
            paintPhoto(IDENTITY)
        } else adoptPhoto(input)
        dragStops?.sync_()
        viewButtons?.layout_(); clearButtons?.layout_()
        if (focused && !state.drag_) {
            const k = ctx.focusable_.findIndex((f) => f.layer_.id === focused.id && f.index_ === focused.index)
            if (k >= 0) focusTo(ctx, state, k)
        } else if (onchangeFrame && lastMove && !state.drag_) applyMove(ctx, state, lastMove)

        // A paired, atomic stamp — written in the SAME synchronous block as the swap above, not
        // sampled separately — so an observer (e2e's kind_sweep.mjs) can tell "a frame actually
        // landed" from "a frame was requested," and read the exact camera it landed at, without
        // relying on the bond (which §12.3 leaves untouched for a view gesture).
        const viewLayer = newManifest.layers.find((l) => l.id === input.id)
        const geom = viewLayer?.geometry as ViewGeometry | undefined
        // An Axis3 frame's limits decode as a typed array, which JSON writes as an object.
        const camera: Record<string, number | number[]> = geom?.mode === "orbit" || "azimuth" in input || "limits" in input
            ? { azimuth: geom?.azimuth ?? NaN, elevation: geom?.elevation ?? NaN, ...(geom?.limits ? { limits: Array.from(geom.limits) } : {}) }
            : (() => {
                const t = viewLayer ? newManifest.transforms[viewLayer.axis] : undefined
                const cam: Record<string, number | number[]> = { xmin: t?.xlims[0] ?? NaN, xmax: t?.xlims[1] ?? NaN, ymin: t?.ylims[0] ?? NaN, ymax: t?.ylims[1] ?? NaN }
                // Each linked axis's limits (#363), keyed `linked:<axis id>`, so a driver can see it moved too.
                for (const l of geom?.links ?? []) {
                    const lt = newManifest.transforms[l.axis]
                    if (lt) cam[`linked:${l.axis}`] = [lt.xlims[0], lt.xlims[1], lt.ylims[0], lt.ylims[1]]
                }
                return cam
            })()
        gestureFrameCount += 1
        ;(host as unknown as { dataset: DOMStringMap }).dataset.masqueGestureFrame = JSON.stringify({
            n: gestureFrameCount, settle: input.settle === true, ...(input.onchange ? { onchange: true } : {}),
            ...(input.reset ? { reset: true } : {}), ...camera,
        })
    }

    // Which views are away from where they started, from a manifest's `moved` (#524). A frame
    // can trail a request still in flight, so only a settle frame takes a view out.
    function noteViewsMoved(man: Manifest, settled: boolean): void {
        for (const l of man.layers) {
            if (l.kind !== "view") continue
            if ((l.geometry as ViewGeometry).moved) state.viewMoved_.add(l.id)
            else if (settled) state.viewMoved_.delete(l.id)
        }
    }

    // A plot \`onchange\` gave a different number of marks loses its picks (Julia names them).
    function clearFields(man: Manifest, ids: string[]): void {
        const updates: Record<string, unknown> = {}
        for (const f of ids) {
            const g = groupById(man, f)
            if (g) {
                state.sel_.delete(f)
                updates[f] = groupEnvelope(g, [])
                continue
            }
            const layer = man.layers.find((l) => l.id === f)
            if (!layer) continue
            state.sel_.delete(f)
            updates[f] = !layer.many ? null : layer.kind === "grid" ? { runs: [] } : { items: [] }
        }
        ctx.commit_(updates, true)
    }

    // The sent frame is the photograph now. Keep whatever the live matrix has moved since
    // that request, in the new frame's image pixels. Identity means the screen already
    // matches the new pixels, so the transform comes off in this same turn.
    function adoptPhoto(input: Record<string, unknown>): void {
        const s = input.s, tx = input.tx, ty = input.ty
        if (typeof s !== "number" || typeof tx !== "number" || typeof ty !== "number") return
        if (!(s > 0) || !Number.isFinite(s + tx + ty)) return
        let sent: PhotoMatrix = { s, tx, ty }
        // Re-express the request's matrix in the current base: each frame that landed after it
        // was built already applied that frame's own matrix.
        const built = builtAt.get(input) ?? photoFrames
        for (let k = built; k < photoFrames; k++) {
            const m = adoptedMatrices.get(k)
            if (m) sent = residual(m, sent)
        }
        adoptedMatrices.set(photoFrames, sent)
        adoptedMatrices.delete(photoFrames - 8) // only a few requests are ever outstanding
        photoFrames += 1
        if (state.photoAnchor_) state.photoAnchor_ = mapPoint(sent, state.photoAnchor_)
        const next = residual(sent, state.photo_)
        state.photo_ = isIdentity(next) || !Number.isFinite(next.s + next.tx + next.ty) ? IDENTITY : next
        paintPhoto(state.photo_)
    }

    // Pinned to the base (img/canvas), not the host: WGLMakie can size the <canvas>
    // differently from `.ip-host`, which left g.sel offset when the SVG was `inset:0` on the host.
    const syncOverlayToBase = () => {
        // getBoundingClientRect follows a CSS transform. Rewriting the overlay from that
        // rect while the photograph is scaled throws every non-anchor mark off the image.
        if (!isIdentity(state.photo_)) return
        const hr = host.getBoundingClientRect()
        const br = base.getBoundingClientRect()
        if (!(br.width > 0 && br.height > 0)) return
        shadowHost.style.left = `${br.left - hr.left}px`
        shadowHost.style.top = `${br.top - hr.top}px`
        shadowHost.style.width = `${br.width}px`
        shadowHost.style.height = `${br.height}px`
        shadowHost.style.setProperty("--masque-k", String(ctx.manifest_.width / br.width))
        roiDrag.syncHandleDraw(ctx.roiBoxes_, ctx.manifest_.width, br.width, ctx.manifest_.scaling)
        spanDrag.syncGripDraw(ctx.spanBands_, ctx.manifest_.width, br.width, ctx.manifest_.scaling)
        ctx.fade_.refresh_()
        state.surfaceSized_ = false
        replaceTip(ctx, state)
        viewButtons?.layout_(); clearButtons?.layout_()
    }
    // The axis frame (spines, ticks, labels) stays on the untransformed base. A copy of the
    // same pixels, clipped to the pan view's viewport, carries the matrix, so only the data
    // inside the axes slides. One window per axis whose data slides: the pan view's and each
    // axis linked to it (#363), stacked as `previewWindows` orders them.
    interface DataWindow { clip: HTMLDivElement; copy: HTMLImageElement | HTMLCanvasElement; gen: number }
    let windows: DataWindow[] = []
    // The chrome group's clip, and each axis's in each svg (`masque-clip-<svg>-<n>`).
    const setClip = (g: SVGGElement, cid: string, rect: [number, number, number, number] | null) => {
        if (!rect) { g.removeAttribute("clip-path"); return }
        const svg = g.ownerSVGElement
        if (!svg) return
        let cp = svg.querySelector(`#${cid}`) as SVGClipPathElement | null
        if (!cp) {
            cp = document.createElementNS(SVG_NS, "clipPath")
            cp.id = cid
            cp.appendChild(document.createElementNS(SVG_NS, "rect"))
            svg.insertBefore(cp, svg.firstChild)
        }
        const r = cp.firstElementChild as SVGRectElement
        r.setAttribute("x", String(rect[0]))
        r.setAttribute("y", String(rect[1]))
        r.setAttribute("width", String(rect[2]))
        r.setAttribute("height", String(rect[3]))
        g.setAttribute("clip-path", `url(#${cid})`)
    }
    paintAxis = (axis, m = state.photo_) => {
        const home = axisHomes.get(axis)
        if (!home) return
        const f = axisFrame(ctx.manifest_, m, state.photoViewId_, axis)
        const t = f ? `translate(${f.tx} ${f.ty}) scale(${f.sx === f.sy ? f.sx : `${f.sx} ${f.sy}`})` : null
        home.photos.forEach((g) => { if (t) g.setAttribute("transform", t); else g.removeAttribute("transform") })
        for (const [g, cid] of home.clips) setClip(g, cid, f ? f.clip : null)
        ctx.fade_.place_(axis, f)
    }
    const dropWindows = (keep: number) => {
        for (const w of windows.slice(keep)) w.clip.remove()
        windows = windows.slice(0, keep)
    }
    const makeWindow = (): DataWindow => {
        const clip = document.createElement("div")
        clip.style.position = "absolute"
        clip.style.overflow = "hidden"
        clip.style.pointerEvents = "none"
        const copy = ctx.base_ instanceof HTMLCanvasElement
            ? document.createElement("canvas")
            : document.createElement("img")
        if (copy instanceof HTMLImageElement) copy.alt = ""
        copy.style.position = "absolute"
        copy.style.transformOrigin = "0 0"
        copy.style.maxWidth = "none"
        clip.appendChild(copy)
        host.insertBefore(clip, shadowHost)
        return { clip, copy, gen: -1 }
    }
    paintPhoto = (m) => {
        paintMatrix(m)
        dragStops?.sync_()
    }
    const paintMatrix = (m: PhotoMatrix) => {
        const id = isIdentity(m)
        const w = ctx.manifest_.width
        const h = ctx.manifest_.height
        const br = ctx.base_.getBoundingClientRect()
        const hr = host.getBoundingClientRect()
        const ow = ctx.base_.offsetWidth > 0 ? ctx.base_.offsetWidth : br.width
        const oh = ctx.base_.offsetHeight > 0 ? ctx.base_.offsetHeight : br.height
        const sx = ow > 0 && w > 0 ? ow / w : 1
        const sy = oh > 0 && h > 0 ? oh / h : 1
        // The base itself never scales. A transform here moves the axis frame, and the next
        // frame draws that frame back where it was.
        ctx.base_.style.transform = ""
        ctx.base_.style.transformOrigin = ""
        for (const axis of axisHomes.keys()) paintAxis(axis, m)
        // Only data pixels slide (#171). Each copy is cropped to its clip rect, inside the spine
        // stroke, and the crop moves with it, so the chrome outside the axis box never enters
        // the window. The window, the same rect, is painted with the empty plot's colour, so
        // the strip the copy leaves shows no stale picture from underneath.
        const paintWindow = (
            win: DataWindow, rect: [number, number, number, number], fill: string | undefined,
            k: { sx: number; sy: number; tx: number; ty: number },
        ) => {
            const [cx, cy, cw, ch] = rect
            win.clip.style.left = `${br.left - hr.left + cx * sx}px`
            win.clip.style.top = `${br.top - hr.top + cy * sy}px`
            win.clip.style.width = `${cw * sx}px`
            win.clip.style.height = `${ch * sy}px`
            win.clip.style.background = fill ?? ""
            const copy = win.copy
            copy.style.left = `${-cx * sx}px`
            copy.style.top = `${-cy * sy}px`
            copy.style.width = `${ow}px`
            copy.style.height = `${oh}px`
            copy.style.setProperty(
                "clip-path",
                `inset(${cy * sy}px ${ow - (cx + cw) * sx}px ${oh - (cy + ch) * sy}px ${cx * sx}px)`,
            )
            copy.style.transform = k.sx === k.sy
                ? `translate(${k.tx * sx}px, ${k.ty * sy}px) scale(${k.sx})`
                : `translate(${k.tx * sx}px, ${k.ty * sy}px) scale(${k.sx}, ${k.sy})`
            if (copy instanceof HTMLImageElement && ctx.base_ instanceof HTMLImageElement) {
                if (copy.src !== ctx.base_.src) copy.src = ctx.base_.src
            } else if (copy instanceof HTMLCanvasElement && ctx.base_ instanceof HTMLCanvasElement && win.gen !== frameGen) {
                const bw = ctx.base_.width
                const bh = ctx.base_.height
                if (bw > 0 && bh > 0) {
                    copy.width = bw
                    copy.height = bh
                    copy.getContext("2d")?.drawImage(ctx.base_, 0, 0)
                    win.gen = frameGen
                }
            }
        }
        // Bottom first, as `axisFrame` reads them, so each mark moves with the pixels it sits on.
        const shown = id ? [] : previewWindows(ctx.manifest_, m, state.photoViewId_)
        dropWindows(shown.length)
        while (windows.length < shown.length) windows.push(makeWindow())
        shown.forEach((w, i) => {
            windows[i].clip.className = w.pan ? "masque-data-clip" : "masque-data-clip masque-link-clip"
            paintWindow(windows[i], w.clip, w.fill, w)
        })
        host.dataset.masquePhoto = id ? "" : `${m.s},${m.tx},${m.ty}`
        if (id) syncOverlayToBase()
        syncFocusTip(ctx, state)
    }
    syncOverlayToBase()
    const overlayRO = typeof ResizeObserver !== "undefined" ? new ResizeObserver(syncOverlayToBase) : null
    overlayRO?.observe(host)
    overlayRO?.observe(base)
    host.masqueRetargetBase = (next: HTMLElement) => {
        if (next === base) {
            syncOverlayToBase()
            return
        }
        mirrorPending(null)
        base.style.transform = ""
        base.style.transformOrigin = ""
        overlayRO?.unobserve(base)
        base = next
        syncBlend()
        ctx.base_ = next
        if (base instanceof HTMLCanvasElement) {
            const canvas = base as GestureCanvas
            canvas.masqueFlushPending = () => { host.masqueFlushPending?.() }
            canvas.masquePendingFrame = host.masquePendingFrame ?? null
        }
        overlayRO?.observe(base)
        paintPhoto(state.photo_)
    }
    window.addEventListener("resize", syncOverlayToBase)
    // Capture: the scroll that moves the figure can be any ancestor's, not just the window's.
    const onScroll = () => { if (!unpinOnScroll(ctx, state)) replaceTip(ctx, state) }
    window.addEventListener("scroll", onScroll, { capture: true, passive: true })
    let overlayFrames = 0
    const overlayTick = () => {
        syncOverlayToBase()
        if (++overlayFrames < 24) requestAnimationFrame(overlayTick)
    }
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(overlayTick)

    // Where a pointer is over the figure, for the corner view buttons (#525).
    const atButtons = (e: PointerEvent) => {
        const p = layoutImagePx(ctx.base_, ctx.manifest_, e.clientX, e.clientY)
        viewButtons?.pointer_(p, e.pointerType === "touch")
        clearButtons?.pointer_(p, e.pointerType === "touch")
    }
    const down = (e: PointerEvent) => { if (e.pointerType === "touch") atButtons(e); onDown(ctx, state, e); touchDown(ctx, state, e) }
    const move = (e: PointerEvent) => {
        lastMove = e
        if (e.pointerType !== "touch") atButtons(e)
        touchMove(ctx, state, e)
        onPointerMove(ctx, state, e)
        syncMinusCursor(ctx, state, e.pointerType === "touch" ? null : e)
    }
    // Alt or Cmd/Ctrl pressed or let go: a box being drawn switches between adding and taking
    // out, and the cursor over a plot shows the minus while Alt is held (#684). On the window,
    // since the pointer can be over the figure without the figure having focus.
    const modifierKey = (e: KeyboardEvent) => {
        if (e.key !== "Alt" && e.key !== "Meta" && e.key !== "Control") return
        // A held key repeats keydown on Windows and Linux; a repeat changes nothing.
        if (e.repeat) return
        if (rekeyMarquee(ctx, state, e)) {
            // Windows moves focus to the menu bar when Alt is let go; not mid-box.
            if (e.key === "Alt") e.preventDefault()
            return
        }
        syncMinusCursor(ctx, state, lastMove && lastMove.pointerType !== "touch" ? { clientX: lastMove.clientX, clientY: lastMove.clientY, altKey: e.altKey } : null)
    }
    const minusOff = () => syncMinusCursor(ctx, state, null)
    const releaseChrome = (kind: string | undefined) => {
        if ((kind === "roi" || kind === "threshold" || kind === "span") && !state.drag_) flushPendingChrome()
    }
    const up = (e: PointerEvent) => {
        const kind = state.drag_?.kind
        onUp(ctx, state, e)
        // A tap's tooltip stays up; an onchange frame re-shows it from here.
        if (touchUp(ctx, state, e)) lastMove = e
        releaseChrome(kind)
        dragStops?.sync_()
    }
    const cancel = (e: PointerEvent) => {
        const kind = state.drag_?.kind
        onCancel(ctx, state, e)
        touchCancel(state, e)
        releaseChrome(kind)
    }
    const leave = (e: PointerEvent) => {
        if (e.pointerType !== "touch" && !viewButtons?.owns_(e.relatedTarget) && !clearButtons?.owns_(e.relatedTarget)) {
            viewButtons?.pointer_(null, false)
            clearButtons?.pointer_(null, false)
        }
        // onLeave nulls an uncaptured drag. Capture the kind first or the deferred
        // ROI/threshold frame stays pending with the old nodes still on screen.
        const kind = state.drag_?.kind
        const keep = keepOnLeave(state, e)
        if (!keep) lastMove = null
        onLeave(ctx, state, keep)
        syncMinusCursor(ctx, state, null)
        releaseChrome(kind)
    }
    const lostCapture = () => {
        const kind = state.drag_?.kind
        onLostCapture(ctx, state)
        releaseChrome(kind)
    }
    const click = (e: MouseEvent) => onClick(ctx, state, e)
    const dblclick = (e: MouseEvent) => onDoubleClick(ctx, state, e)
    const touchmove = (e: TouchEvent) => onTouchMove(state, e)
    const contextmenu = (e: MouseEvent) => onContextMenu(state, e)
    const keydown = (e: KeyboardEvent) => {
        // A key shows where keys go (pointer-focus). Not a modifier held for Cmd/Ctrl-click, and
        // not a Cmd/Ctrl/Alt chord: undo after a click (#386) or a browser shortcut is not
        // keyboard navigation, so it leaves a mouse user's figure without the outline.
        if (!MODIFIER_KEYS.has(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) surface.classList.remove("pointer-focus")
        handleKeydown(ctx, state, e)
    }
    // DOM focus leaving the surface — Tab-away, a click landing elsewhere on the page, or the
    // notebook cell itself losing focus — must clear keyboard focus the same way Escape does.
    // Without this, focusIdx/focusHit/kbd-ring/the live region's last text all stay pinned to
    // whatever was last focused, and hover.ts's restoreFocus keeps re-drawing that stale ring
    // on every later pointer miss even though nothing is keyboard-focused anymore.
    const focusout = () => {
        surface.classList.remove("pointer-focus")
        focusTo(ctx, state, null)
    }

    // A plain wheel over a `wheel = :modifier` view says how to zoom, in the note at the
    // figure's corner, as maps do (#526). An `onchange` error the note is showing wins.
    const wheelHint = `${isApplePlatform() ? "Cmd" : "Ctrl"} + scroll to zoom`
    const showWheelHint = () => showNote(wheelHint, "hint", WHEEL_HINT_MS)

    // The view under a client point, and what its wheel policy is, or null off every view.
    const viewAt = (clientX: number, clientY: number) => {
        // The axis viewport is in layout pixels. The zoom anchor is the content pixel
        // under the cursor, or a second notch walks off it.
        const layout = layoutImagePx(ctx.base_, ctx.manifest_, clientX, clientY)
        // A new gesture zooms the innermost view under the pointer: an inset's own, not its
        // parent's (#559). Later notches keep that view, as a drag does, so a zoom that drifts
        // across the inset's edge doesn't hand the parent's photograph to the inset.
        // `zoomable` lets the wheel over an inset that can't zoom fall through to its parent.
        // A drag there still goes to the inset (yieldsToInnerView has no such filter); every
        // view Julia ships today has its transform or limits, so the two never differ.
        const zoomable = (l: HitLayer) => {
            const g = l.geometry as ViewGeometry
            return g.mode === "orbit" ? !!g.limits : !!ctx.manifest_.transforms[l.axis]
        }
        const live = state.wheelTimer_ !== null && state.wheelViewId_ !== null
            ? ctx.manifest_.layers.find((l) => l.id === state.wheelViewId_ && l.kind === "view" && zoomable(l))
            : undefined
        const layer = live ?? innermostView(ctx.manifest_, layout.x, layout.y, "drag", zoomable)
        if (!layer) return null
        const g = layer.geometry as ViewGeometry
        const wheel: NonNullable<ViewGeometry["wheel"]> = g.wheel ?? "modifier"
        // An Axis3 view's limits, on screen now.
        if (g.mode === "orbit") return { id: layer.id, axis: "", limits3: (g.limits ?? null) as Limits3 | null, wheel, layout, g, viewAxis: layer.axis }
        return { id: layer.id, axis: layer.axis, limits3: null as Limits3 | null, wheel, layout, g, viewAxis: layer.axis }
    }

    // Zoom a view by `k` (above 1 zooms in) about the point `viewAt` found, through the
    // photograph and the idle settle a wheel notch uses. A Safari pinch comes here too (#541).
    const zoomView = (hit: NonNullable<ReturnType<typeof viewAt>>, k: number) => {
        const { id, axis, limits3, layout, g, viewAxis } = hit
        if (!limits3 && photoHeldByOther(state, id)) return
        if (limits3) {
            const shown = limits3
            // Axis3 (#321): no photograph to scale. Each notch asks for limits scaled about
            // the data under the pointer (#641), at the depth of the mark there (#643); the
            // idle timer settles the last ones at full resolution. The mark is read off the
            // frame on screen each notch: zooming keeps it under the pointer, so a burst keeps
            // finding it.
            const slop = slopScale(ctx.manifest_, ctx.base_.getBoundingClientRect().width)
            const mark = markAt3(ctx.manifest_, viewAxis, layout.x, layout.y, state.photo_, state.photoViewId_, slop)
            const lim = viewDrag.zoom3(state, id, shown, k, { g, x: layout.x, y: layout.y, mark })
            ctx.gesture_.request({ id, limits: lim, settle: false })
            showViewReadout(ctx, state, viewDrag.limits3Tip(lim, ctx.tipDigits_, ctx.manifest_.transforms[axis], ctx.tipExplicit_))
            if (state.wheelTimer_ !== null) clearTimeout(state.wheelTimer_)
            const wheelId = id
            state.wheelViewId_ = id
            state.wheelTimer_ = setTimeout(() => {
                state.wheelTimer_ = null
                hideViewReadout(ctx)
                ctx.gesture_.settle({ id: wheelId, limits: viewDrag.view3Base(state, wheelId, shown), settle: true })
            }, WHEEL_IDLE_MS)
            return
        }
        state.photoViewId_ = id
        const local = unmapPoint(state.photo_, layout)
        const next = zoomAt(state.photo_, local, k)
        state.photo_ = next
        paintPhoto(next)
        const lim = matrixLimits(ctx.manifest_.transforms[axis], next)
        if (lim) {
            ctx.gesture_.request({ id, ...lim, settle: false, s: next.s, tx: next.tx, ty: next.ty })
            showViewReadout(ctx, state, limitsTip(lim, ctx.tipDigits_, ctx.manifest_.transforms[axis], ctx.tipExplicit_))
        }
        if (state.wheelTimer_ !== null) clearTimeout(state.wheelTimer_)
        const wheelId = id
        state.wheelViewId_ = id
        const wheelAxis = axis
        state.wheelTimer_ = setTimeout(() => {
            state.wheelTimer_ = null
            hideViewReadout(ctx)
            const layer = ctx.manifest_.layers.find((l) => l.id === wheelId)
            const shown = layer ? ctx.manifest_.transforms[layer.axis] : ctx.manifest_.transforms[wheelAxis]
            if (!shown) return
            const settled = matrixLimits(shown, state.photo_)
            if (settled) ctx.gesture_.settle({ id: wheelId, ...settled, settle: true, s: state.photo_.s, tx: state.photo_.tx, ty: state.photo_.ty })
        }, WHEEL_IDLE_MS)
    }

    // The scale of the Safari pinch in progress at its last change, or null when none is (#541).
    let pinchScale: number | null = null

    const onWheel = (e: WheelEvent) => {
        if (state.drag_) return
        const hit = viewAt(e.clientX, e.clientY)
        if (!hit) return
        // #526: a plain wheel scrolls the page unless the view asked for `wheel = :always`.
        // A trackpad pinch arrives as Ctrl+wheel in Chrome and Firefox, so it still zooms.
        if (hit.wheel === "none") return
        if (hit.wheel === "modifier" && !e.ctrlKey && !e.metaKey) {
            if (e.deltaY !== 0) showWheelHint() // a sideways scroll is no attempt to zoom
            return
        }
        e.preventDefault()
        // A Safari pinch already zooms through its gesture events; a wheel it sends alongside
        // must not zoom a second time.
        if (pinchScale !== null) return
        zoomView(hit, wheelScale(e.deltaY, e.deltaMode))
    }

    // #541: Safari sends a trackpad pinch as gesturestart / gesturechange / gestureend with a
    // cumulative `scale`, not as Ctrl+wheel. Over a view that takes the wheel (`:modifier` or
    // `:always`) each change zooms by the ratio to the last one, about the gesture's point,
    // and Safari does not zoom the page. `wheel = :none` leaves the pinch to Safari.
    //
    // iOS and iPadOS Safari fire the same events for a two-finger touch pinch. That one is a
    // touch gesture, and #537 owns touch, so a gesture that starts with fingers on the plot is
    // left alone. Touch events count the fingers: unlike pointers, the browser doesn't cancel
    // them when it takes the gesture over.
    let touchesDown = 0
    const countTouches = (e: TouchEvent) => {
        touchesDown = e.touches.length
    }
    const pinchView = (e: Event) => {
        const g = e as SafariGestureEvent
        if (state.drag_) return null
        const hit = viewAt(g.clientX, g.clientY)
        return hit && hit.wheel !== "none" ? hit : null
    }
    // A two-finger touch on a view is touchviews.ts's: iOS must not also zoom the page.
    const touchPair = () => state.drag_?.pointerId_ === TOUCH_PAIR_ID
    const onGestureStart = (e: Event) => {
        // A gesturestart always ends whatever pinch came before, even one whose gestureend
        // never arrived.
        pinchScale = null
        if (touchesDown > 0 && touchPair()) e.preventDefault()
        if (touchesDown > 0 || !pinchView(e)) return
        e.preventDefault()
        pinchScale = 1
    }
    const onGestureChange = (e: Event) => {
        if (touchesDown > 0 && touchPair()) e.preventDefault()
        if (pinchScale === null) return
        e.preventDefault()
        const scale = (e as SafariGestureEvent).scale
        if (!(scale > 0)) return
        const k = scale / pinchScale
        pinchScale = scale // off the view mid-pinch, the next change still zooms by its own step
        const hit = pinchView(e)
        if (hit && k !== 1) zoomView(hit, k)
    }
    const onGestureEnd = (e: Event) => {
        if (pinchScale === null) return
        e.preventDefault()
        pinchScale = null // the wheel's idle timer settles the last change
    }
    // A pinch whose gestureend was lost (the window lost focus mid-pinch) must not leave every
    // later Ctrl+wheel swallowed.
    const endPinch = () => {
        pinchScale = null
    }

    // One finger scrolls past a view and two move it; a finger on a handle holds the page still.
    const touchHint = () => showNote(TWO_FINGER_HINT, "hint", WHEEL_HINT_MS)
    const views = touchViews(ctx, state, touchHint)
    const viewsTouchStart = (e: TouchEvent) => views.start_(e)
    const viewsTouchMove = (e: TouchEvent) => views.move_(e)
    const viewsTouchEnd = (e: TouchEvent) => views.end_(e)
    const viewsTouchCancel = () => views.cancel_()
    const touchOn = touchAction !== ""
    if (touchOn) {
        surface.addEventListener("touchstart", viewsTouchStart, { passive: false })
        surface.addEventListener("touchmove", viewsTouchMove, { passive: false })
        surface.addEventListener("touchend", viewsTouchEnd)
        surface.addEventListener("touchcancel", viewsTouchEnd)
        window.addEventListener("blur", viewsTouchCancel)
    }
    surface.addEventListener("pointerdown", down)
    // A middle press that started a pan (#642) is no autoscroll: some browsers start it from
    // the mousedown, which a cancelled pointerdown doesn't always hold back.
    const middleDown = (e: MouseEvent) => {
        if (e.button === 1 && state.drag_?.kind === "view") e.preventDefault()
    }
    surface.addEventListener("mousedown", middleDown)
    surface.addEventListener("wheel", onWheel, { passive: false })
    surface.addEventListener("gesturestart", onGestureStart)
    surface.addEventListener("gesturechange", onGestureChange)
    surface.addEventListener("gestureend", onGestureEnd)
    surface.addEventListener("pointerdown", endPinch)
    window.addEventListener("blur", endPinch)
    for (const t of ["touchstart", "touchend", "touchcancel"] as const) surface.addEventListener(t, countTouches, { passive: true })
    surface.addEventListener("pointermove", move)
    window.addEventListener("keydown", modifierKey, true)
    window.addEventListener("keyup", modifierKey, true)
    window.addEventListener("blur", minusOff)
    surface.addEventListener("pointerup", up)
    surface.addEventListener("pointercancel", cancel)
    surface.addEventListener("pointerleave", leave)
    surface.addEventListener("lostpointercapture", lostCapture)
    surface.addEventListener("click", click)
    surface.addEventListener("dblclick", dblclick)
    surface.addEventListener("touchmove", touchmove, { passive: false })
    surface.addEventListener("contextmenu", contextmenu)
    surface.addEventListener("keydown", keydown)
    surface.addEventListener("focusout", focusout)
    // After the surface in the shadow root, so Tab reaches the plot first, then each drag layer.
    dragStops = buildDragStops(ctx, state, shadow)
    if (channel.alive()) viewButtons = buildViewButtons(ctx, state, shadow, () => {
        const w = ctx.base_.getBoundingClientRect().width
        return w > 0 ? ctx.manifest_.width / w : ctx.manifest_.scaling || 1
    })
    // After the view buttons, so it can sit beside them (#681). With no live channel too: picks
    // clear in the page alone, as Escape's do.
    clearButtons = buildClearButtons(ctx, state, shadow, () => {
        const w = ctx.base_.getBoundingClientRect().width
        return w > 0 ? ctx.manifest_.width / w : ctx.manifest_.scaling || 1
    }, (rect) => viewButtons?.stack_(rect) ?? null, () => state.viewMoved_.size > 0)

    // Drawn into g.sel, not g.hi: it must survive hovers (onMove clears g.hi on every miss)
    // and support multiple selected indices (drawHi keeps only the last).
    if (state.sel_.size) renderSelection(ctx, state)

    let cleaned = false
    const cleanup = () => {
        // Pluto invalidation and a test teardown can both call this. The second call must
        // not revoke the blob URL again or deliver a frame the first call already dropped.
        if (cleaned) return
        cleaned = true
        loadToken += 1
        controls.remove_()
        if (touchOn) {
            surface.removeEventListener("touchstart", viewsTouchStart)
            surface.removeEventListener("touchmove", viewsTouchMove)
            surface.removeEventListener("touchend", viewsTouchEnd)
            surface.removeEventListener("touchcancel", viewsTouchEnd)
            window.removeEventListener("blur", viewsTouchCancel)
            views.cancel_()
        }
        viewButtons?.remove_()
        clearButtons?.remove_()
        surface.removeEventListener("pointerdown", down)
        surface.removeEventListener("mousedown", middleDown)
        surface.removeEventListener("wheel", onWheel)
        surface.removeEventListener("gesturestart", onGestureStart)
        surface.removeEventListener("gesturechange", onGestureChange)
        surface.removeEventListener("gestureend", onGestureEnd)
        surface.removeEventListener("pointerdown", endPinch)
        window.removeEventListener("blur", endPinch)
        for (const t of ["touchstart", "touchend", "touchcancel"] as const) surface.removeEventListener(t, countTouches)
        surface.removeEventListener("pointermove", move)
        surface.removeEventListener("pointerup", up)
        surface.removeEventListener("pointercancel", cancel)
        surface.removeEventListener("pointerleave", leave)
        window.removeEventListener("keydown", modifierKey, true)
        window.removeEventListener("keyup", modifierKey, true)
        window.removeEventListener("blur", minusOff)
        surface.removeEventListener("lostpointercapture", lostCapture)
        surface.removeEventListener("click", click)
        surface.removeEventListener("dblclick", dblclick)
        surface.removeEventListener("touchmove", touchmove)
        surface.removeEventListener("contextmenu", contextmenu)
        disposeTouch(state)
        surface.removeEventListener("keydown", keydown)
        surface.removeEventListener("focusout", focusout)
        dragStops?.cleanup_()
        window.removeEventListener("resize", syncOverlayToBase)
        window.removeEventListener("scroll", onScroll, { capture: true })
        dprQuery?.removeEventListener?.("change", trackDensity)
        overlayRO?.disconnect()
        overlayFrames = 24
        cancelPendingMove(state)
        cancelPendingDrag(state)
        if (state.hiLeaveTimer_ != null) clearTimeout(state.hiLeaveTimer_)
        if (state.linkLeaveTimer_ != null) clearTimeout(state.linkLeaveTimer_)
        if (state.tipFlipTimer_ != null) clearTimeout(state.tipFlipTimer_)
        if (state.announceTimer_ != null) clearTimeout(state.announceTimer_)
        if (state.wheelTimer_ !== null) clearTimeout(state.wheelTimer_)
        state.wheelTimer_ = null
        state.photo_ = IDENTITY
        paintPhoto(IDENTITY)
        channel.dispose() // abandon anything in flight — a late response must not touch a dead DOM
        if (lastFrameUrl) URL.revokeObjectURL(lastFrameUrl)
        shadowHost.remove()
        // A plain property again, so a dead overlay no longer redraws on a write. A page that
        // wrapped it since keeps its own.
        if (Object.getOwnPropertyDescriptor(host, "value")?.get === getBond)
            Object.defineProperty(host, "value", { configurable: true, enumerable: true, writable: true, value: bondValue })
        host.masqueDead = true
        host.masqueDetach?.()
    }
    invalidation?.then(cleanup)
    return { cleanup }
}
