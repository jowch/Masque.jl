// Mirrors the Julia structs in src/interactables.jl / src/backend.jl; keep in sync.
export type Kind =
    | "circles"   // geometry: [cx,cy,r, …]
    | "polyline"  // geometry: [x,y, …]  (NaN = gap); segment i = (v[i], v[i+1])
    | "lines"     // geometry: number[][]  one [x,y,…] polyline per element (NaN = gap inside that line)
    | "segments"  // geometry: [x0,y0,x1,y1, …]  disjoint pairs
    | "rects"     // geometry: [cx,cy,w,h, …]
    | "grid"      // geometry: GridGeometry  (compact; edges not N rects)
    | "surface"   // geometry: SurfaceGeometry — a projected vertex grid, quads tried in `order`
    | "polygons"  // geometry: (number[] | number[][])[]  one ring, or [exterior, ...holes]; even-odd per element
    | "axis"      // geometry: null  — continuous, rides the axis transform
    | "threshold" // geometry: ThresholdGeometry — a draggable h/v line; value computed via AxisTransform on drag
    | "span"      // geometry: SpanGeometry — a band between two draggable h/v edges; (lo, hi) computed via AxisTransform
    | "roi"       // geometry: ROIGeometry — a draggable+resizable rect; bounds computed via AxisTransform
    | "view"      // geometry: ViewGeometry — drag-to-pan (2D) / drag-to-orbit (Axis3); commit on mouse-up
    | "slice"     // geometry: SliceGeometry — data-space series sampled at the cursor; not a hit target
    | "control"   // geometry: ControlGeometry — a Makie block drawn as an HTML control (controls.ts); not a hit target

export interface GridGeometry {
    xedges: number[]
    yedges: number[]
    ncols: number
    nrows: number
    values?: number[] // row-major: values[j*ncols + i]; the source matrix, when a cell is at least one screen pixel
    // One source value per screen pixel of the axis viewport, when cells are smaller.
    // Row-major over (sncols, snrows). NaN is a center that misses the grid (not a hit) or a
    // non-finite source cell (still a hit; the cell comes from the edges). Absent, with
    // `values` also absent, when the matrix is not real-valued.
    sample?: number[]
    sncols?: number
    snrows?: number
    sample_origin?: [number, number] // image px, top-left of sample (0, 0)
    sample_span?: [number, number]   // image px width, height of the sampled viewport
    sample_px?: number                // image px per sample; the last bin may be shorter
    // Each cell's region id (`regions=`, #359) as runs over the row-major cells, flat pairs
    // [id, n, ...]; 0 is a cell in no region. Absent on a grid without regions.
    regions?: number[]
}

// A 3D surface's shipped points (a strided subset of the source grid on a dense surface).
// Point (a, b) is entry k = a + b*ni of every per-point array. Quad q = a + b*(ni-1) has
// corners (a, b), (a+1, b), (a, b+1), (a+1, b+1). `suspended` alone (no arrays) is an in-drag
// frame that left the geometry out: no hit area and no highlight until the release frame.
export interface SurfaceGeometry {
    suspended?: true
    ni: number
    nj: number
    i: number[]     // 0-based source row of each shipped row: length ni
    j: number[]     // 0-based source column of each shipped column: length nj
    xy: number[]    // image px, interleaved per point; NaN = a point not drawn
    order: number[] // quads front to back; quads with a corner not drawn are left out
    x: number[]     // data x: length ni (a vector grid) or ni*nj (a matrix grid)
    y: number[]     // data y: length nj or ni*nj
    z: number[]     // ni*nj
    value?: number[] // ni*nj, the colour matrix when it is separate from z
    // PolarAxis only: the shown region, image px. [cx, cy, rin, rout] is the annulus around the
    // polar origin; a sector adds [phi0, span], the counterclockwise screen angle of its first
    // edge and its signed width. The axis masks the rest, so it is not hit.
    clip?: number[]
}

export interface ThresholdGeometry {
    orientation: "h" | "v"
    pos: number            // image-px coordinate of the line (y if "h", x if "v")
    span: [number, number] // image-px extent along the axis viewport
    settleOnly?: true      // `update_while_dragging = false`: `onchange` runs on release only
}

export interface SpanGeometry {
    orientation: "h" | "v" // "h": constant-y edges, a y interval; "v": constant-x edges
    lo: number             // image-px position of the edge at the band's lower value (y if "h", x if "v")
    hi: number             // the edge at its upper value; on a y axis or a vertical colorbar, above `lo`
    span: [number, number] // image-px extent of both edges, across the axis viewport or the bar
    settleOnly?: true      // `update_while_dragging = false`: `onchange` runs on release only
}

export interface ROIGeometry {
    x: number      // image-px rect, top-left origin
    y: number
    w: number
    h: number
    handle: number // hit half-size, image px; the painted grip is HANDLE_CSS in drag/roi.ts
    settleOnly?: true // `update_while_dragging = false`: `onchange` runs on release only
}

// One option of a radio or checkbox group (#592): its row and its button's box, image px.
export interface ChoiceOption {
    x: number
    y: number
    w: number
    h: number
    label: string
    box: [number, number, number, number]
}

// A Makie block drawn as an HTML control. `value` is the block's state as the wire carries it:
// a 0-based index (slider, menu; -1 for a menu with nothing chosen), a pair of them (interval
// slider), a Bool (toggle, checkbox), a click count (button), the stored text (text box;
// null before any), a radio group's 0-based index (-1 for none), or one Bool per option of a
// checkbox group.
export interface ControlGeometry {
    control: "slider" | "intervalslider" | "toggle" | "checkbox" | "menu" | "slidergrid" | "button" | "textbox" | "radiogroup" | "checkboxgroup"
    x: number // the block's box, image px, top-left origin
    y: number
    w: number
    h: number
    value: number | number[] | boolean | boolean[] | (number | number[])[] | string | null
    n?: number              // slider and menu: how many values
    horizontal?: boolean    // slider: false for a vertical one
    range?: [number, number] // slider over a numeric range: start and step, for the read-out value
    labels?: string[]       // menu options, or the slider's values when the range isn't numeric
    color?: string          // the block's accent colour: a slider's knob, a toggle's knob, a checked box
    fill?: string           // a slider's filled stretch, an active toggle's frame
    off?: string            // the empty bar, an inactive toggle's frame, a closed menu's box
    settleOnly?: true       // `update_while_dragging = false`: `onchange` runs on release only
    // Toggle, as Makie draws it; points are image px from the box's top-left corner.
    theta?: number          // the track's turn, radians counterclockwise (0 horizontal, π/2 vertical)
    track?: [number, number, number, number] // the track's start-end centre (x, y), its length and thickness
    knobOff?: [number, number] // the knob's centre when off, and when on
    knobOn?: [number, number]
    knob?: number           // the knob's diameter
    duration?: number       // seconds the knob takes to slide
    // Checkbox, as Makie draws it; lengths are image px. `color` and `off` fill the box when
    // checked and unchecked.
    size?: number           // the square's side, centred in the box
    radius?: number         // its corner radius
    stroke?: number         // its outline width
    strokeOn?: string
    strokeOff?: string
    markOn?: string         // the checkmark's colour when checked, and under the pointer when not
    markOff?: string
    markSize?: number       // the checkmark's size; its path is in units of it, y up
    mark?: string           // an SVG path; absent, a plain tick
    markChar?: string       // a character drawn as the checkmark instead of a path
    // SliderGrid: each slider, in image px like the grid's own box, with its value label.
    // `name` is the slider's own label, read to screen readers.
    sliders?: (ControlGeometry & { name?: string; valueLabel?: ValueLabel })[]
    // RadioGroup and CheckboxGroup (#592): the buttons' look, as a checkbox's (every button
    // shares it), and each option's row (its button and label, image px like the group's box),
    // its button's box and its label's text.
    button?: Partial<ControlGeometry>
    options?: ChoiceOption[]
    // Menu, as Makie draws it: its box colour in `off`, the text colour in `text`, and the
    // option list that opens under or over it; lengths are image px.
    text?: string           // the text colour
    prompt?: string         // shown before a choice
    fontsize?: number       // image px
    font?: ControlFont      // menu, button, text box: the font Makie draws the text in
    padding?: number        // image px from the box's left edge to the text
    cell?: number           // an option's height in the open list
    cellColors?: [string, string, string, string] // under the pointer, the chosen one, the odd and the even options
    optionText?: [string, string] // the text of the option under the pointer, and of the chosen one
    direction?: "up" | "down" // the list opens this way; absent, down unless there is more room above
    arrow?: { path: string; flip: string; size: number; inset: number; color: string } // Makie's triangle, closed and open; `inset` from the right edge to its centre
    search?: string         // `searchable`: typing in the open menu filters the options; the empty box's placeholder
    // Button: a rounded box filling the block's box, its label in the middle; `radius`,
    // `stroke` and `fontsize` above. Colours at rest, under the pointer, and pressed.
    caption?: string
    strokeColor?: string
    colors?: string[]       // button: 3, text box: 4
    textColors?: [string, string, string]
    // Text box: `colors` and `borders` at rest, under the pointer, typing, and typing invalid
    // text; `radius`, `stroke`, `fontsize` and `text` above.
    placeholder?: string
    pad?: [number, number, number, number] // image px: left, right, bottom, top
    borders?: [string, string, string, string]
    placeholderColor?: string
    cursor?: string
    resetOnBlur?: true      // leaving the box puts back the stored text
    keepFocus?: true        // Enter stores the text and leaves the box focused
    check?: { pattern: string; flags: string } // the text must match all of it; absent, any text
    allowed?: string        // the printable ASCII characters the box takes; absent, any
}

// The label beside a grid's slider that shows its value: its box (image px), text size and
// colour, and the text for each value (`labels`), or for each (lo, hi) pair of an interval
// slider with lo ≤ hi, row-major (`pairs`). Without text for a value, the browser writes it.
export interface ValueLabel {
    x: number
    y: number
    w: number
    h: number
    fontsize: number
    font?: ControlFont
    color: string
    labels?: string[]
    pairs?: string[]
}

// The font Makie draws a control's text in (#476), mirroring Julia's `_control_font`: its family
// name, its weight and style when not 400 and normal, and, for one of Makie's own fonts, where
// the file is online (`src`, tried in order) and the installed copy's `sha384` hash.
export interface ControlFont {
    family: string
    weight?: number
    style?: "italic"
    src?: string[]
    integrity?: string
}

export interface SliceSeries {
    id: string
    label?: string
    color?: string
    xy: number[] // data space, interleaved (probe, value); NaN starts a new run
}

export interface SliceGeometry {
    orientation: "v" | "h" // which data coordinate is the probe, and which single hair is drawn
    crosshair?: boolean    // true draws that one hair; false or absent draws none
    covers: string[]       // layer ids whose hover this slice replaces
    series: SliceSeries[]
}

// A linked axis, its preview window (`clip`, `fill`, as on ViewGeometry) and, per shared
// dimension, `[p, q, r]`: one data value's image px on the pan axis (`p`) and on this axis
// (`q`), and the ratio of this axis's px per data unit to the pan axis's (`r`).
export interface ViewLink {
    axis: string // the linked axis's transform id
    clip: [number, number, number, number]
    fill?: string
    x?: [number, number, number]
    y?: [number, number, number]
}

export interface ViewGeometry {
    x: number      // axis viewport bbox, image px
    y: number
    w: number
    h: number
    mode: "pan" | "orbit"
    // pan only: the viewport inset past the spine stroke, image px (#171). The photographic
    // preview clips its sliding copy to this, so no axis edge slides with the data.
    clip?: [number, number, number, number]
    // pan only: the empty plot's colour (CSS), painted behind the sliding copy (#171).
    fill?: string
    // pan only: axes tied to this one by Makie's `linkaxes!` (#363), whose data slides too.
    links?: ViewLink[]
    // What a wheel over the axis does (#526). "modifier": Ctrl/Cmd+wheel zooms, and so does a
    // trackpad pinch (Ctrl+wheel in Chrome and Firefox, gesture events in Safari, #541); a plain
    // wheel scrolls the page and shows a hint. "always": any wheel or pinch zooms. "none":
    // neither zooms. Absent means "modifier", the Julia default.
    wheel?: "modifier" | "always" | "none"
    azimuth?: number    // radians; orbit only (current Axis3 camera)
    elevation?: number  // radians; orbit only
    // orbit only (#321): the Axis3 limits [xmin, xmax, ymin, ymax, zmin, zmax] this frame
    // drew, and the data step that moves the picture one image px right (`panx`) or down
    // (`pany`) at those limits.
    limits?: Limits3
    panx?: [number, number, number]
    pany?: [number, number, number]
    // orbit only (#641): where the center of `limits` lands, in image px. Pointer zoom anchors there.
    center?: [number, number]
    // The view, or an axis linked to it, is away from where it started (#524), so a reset has
    // somewhere to go. Left out when it is at home.
    moved?: boolean
    // The corner buttons (#525): `ViewInteractable(ax; controls)`. Left out for `:hover`, the default.
    controls?: "always" | "none"
}

export type Limits3 = [number, number, number, number, number, number]

export interface AxisTransform {
    xlims: [number, number]
    ylims: [number, number]
    xscale: string // "identity" | "log10" | "log" | …
    yscale: string
    viewport: [number, number, number, number] // x,y,w,h image px, top-left origin
    xreversed: boolean
    yreversed: boolean
    xcats?: string[] | null // categorical tick labels, if any
    ycats?: string[] | null
    valueaxis?: "x" | "y" | null // 1-D colorbar readout: which axis carries the value; absent/null = 2-D {x,y}
    is3d?: boolean // lims are degenerate; Julia validate() rejects inversion consumers on is3d, so invertAxis is never reached with one
    ispolar?: boolean // lims are the viewport's Cartesian window; `polar` turns that point into (θ, r)
    polar?: PolarFrame | null // PolarAxis only; mirrors Julia's PolarFrame (src/backend.jl)
    fill?: string // the empty plot area's colour, when it is not the figure's `background`
    // How a tooltip prints a coordinate on each dimension, read from the axis's tick settings
    // (Julia `_coord_format`, src/backend.jl). Absent: the plain number.
    xfmt?: CoordFormat
    yfmt?: CoordFormat
    zfmt?: CoordFormat
}

// One axis dimension's display format (#510). Display only: the `@bind` value keeps the raw number.
export interface CoordFormat {
    scale?: number   // multiply before printing: 180/π for degrees, 100 for %, 1/π for π units
    prefix?: string  // "$"
    suffix?: string  // " mV", "°", "π", "%"
    group?: boolean  // thousands separators
    exp?: boolean    // scientific notation
    spec?: string    // d3-format spec from the precision a Makie format string states
    label?: string   // the table key in place of x/y/z: "θ" or "r" on a PolarAxis, else the axis label ("Time (s)")
    html?: string    // a `rich(...)` axis label as markup Julia escaped: shown for the key in place of `label`
    tex?: string     // a LaTeX axis label's source (with its `$` delimiters), typeset by the page's MathJax (tex.ts)
    ticks?: [number, string][] // hand-placed (values, labels) ticks: a value exactly on one prints its label (#606)
}

// The resolved Makie.Polar fields of one PolarAxis. invertAxis maps a pixel to the Cartesian
// point (x, y) over the transform's lims, then θ = mod(direction·atan2(y, x) − theta_0, branch)
// and r = hypot(x, y) + r0, swapped when theta_as_x is false.
export interface PolarFrame {
    theta_as_x: boolean
    direction: number // +1 or -1
    theta_0: number   // radians
    r0: number        // the radius drawn at the origin
    branch: [number, number] // the 2π-wide interval θ is folded into
}

export interface LayerStyle {
    stroke?: string
    width: number
}

export type TemplateSegment = string | { f: string; spec?: string }

// A :lines readout: [0-based sample index, x, y], and z on an Axis3.
export type Readout = [number, number | string, number | string] | [number, number | string, number | string, number | string]

export interface HitLayer {
    id: string
    kind: Kind
    // A polygon element is a flat ring (number[]) or, when it has holes, a ring group (number[][]).
    geometry: number[] | Array<number[] | number[][]> | GridGeometry | SurfaceGeometry | ThresholdGeometry | SpanGeometry | ROIGeometry | ViewGeometry | SliceGeometry | ControlGeometry | null
    payloads: unknown[] // one per element; a :grid layer's are per cell, row-major like values; a :surface layer's per shipped point (empty for none)
    axis: string
    events: string[] // "click" | "hover" | "drag" | "change" (a control)
    style?: LayerStyle
    tol?: number // hit-test slack, image px: :segments/:polyline/:lines (absent → geometry.ts's SEG_TOL fallback); :rects/:polygons reach past the shape's edge (absent → none)
    // :circles/:segments/:polyline/:lines: how far a finger reaches to this layer's marks, CSS px
    // (`touch_radius`). Absent → the manifest's `touch` radius.
    touch?: number
    labels?: number[] // :rects: per element, its value label's box (cx, cy, w, h), image px; a hit there is that element (#698)
    q?: number // :circles: geometry arrives in 1/q image px (#588); mount divides it out and drops `q`
    linewidth?: number // :segments/:polyline/:lines: the drawn line width, image px (absent → Makie's default, 1.5 logical px); fade.ts covers a line with it
    template?: TemplateSegment[] // masque"..." parsed once per layer; $() fields fill from payloads[]
    tooltip?: false              // explicit suppress; absent + no template → auto name/value table
    // The payload fields Masque filled in that are measured along an axis, each with that axis
    // ({ x: "x", y: "y" }; a bar's { low: "y", high: "y", value: "y" }): they print in its CoordFormat.
    coords?: Record<string, "x" | "y" | "z">
    brush?: "elements" | "grid" // a `selects` box's target: its field holds what the box holds
    many?: true // a `select = :many` field: it holds { items: [...] }, and a click toggles one in or out
    group?: string // the `linked(...)` group this layer is a member of: its clicks edit the group's field
    hidden?: true // drawn with `visible = false`: it takes no hover and no clicks, and draws no picks or fade
    draw?: number // the plot's place in the backend's drawing order, larger on top; fade.ts reads which of two crossing marks is on top. Absent → the manifest's order (the plot drawn last first)
    // Bond stamp the Julia side reads back: element | legend | gridcell | axis | colorbar | threshold | span | bounds | control | none
    bond?: "element" | "legend" | "gridcell" | "axis" | "colorbar" | "threshold" | "span" | "bounds" | "control" | "none"
    selects?: string   // id of the target layer this ROI selects; absent → bounds-ROI (no multi-select)
    // Per-element linked highlight (e.g. a Legend entry): other layers this element
    // highlights with the selected recipe on hover/focus; [] or absent-per-element = no link.
    // Each id is a layer id (every element) or `id:k` pinning element k (Julia 1-based).
    // Julia guarantees every referenced layer exists and has a kind in SELECTED_KINDS, and
    // that a `:k` pin is in range.
    links?: string[][]
    label?: string     // the layer's name (by default the plot's Makie label), announced before the position; absent → no name
    // Per-element tooltip accent colour: one CSS colour string (uniform across the layer), or a
    // shared palette + one 0-based palette index per element (colormapped/categorical data).
    // Absent → no accent (unresolvable or not attempted for this plot kind).
    colors?: string | { palette: string[]; index: number[] }
    // :lines: per element, the data samples [x0, y0, x1, y1, …] that a hover readout snaps to.
    // Vertex k of the drawn path is sample k, except for a staircase (`step`), whose drawn path
    // adds a corner between samples, and a path cut by an Axis3's limits (`drawn`). A coordinate
    // on a categorical or date axis is its label or date text. Absent → no readout (a layer
    // built by hand).
    points?: (number | string)[][]
    step?: "pre" | "post" | "center"
    // :lines on an Axis3: per element, the z of each sample in `points`. Such a line reads out
    // and picks its points, as a 2D line does (#518).
    zpoints?: (number | string)[][]
    // :lines on a zoomed Axis3: per element, what each vertex of the drawn path is: 2k for sample
    // k, 2k + 1 for where the edge from sample k is cut by the limits, -1 for a gap. null (or
    // absent) for a path drawn whole.
    drawn?: (number[] | null)[]
    // :circles and :rects: 0-based element indices, top first, to hit-test in, so the element
    // drawn on top wins an overlap (points and text on an Axis3, ordered by depth where the
    // backend sorts or depth-tests them). An element left out is not drawn. Absent → the last
    // element listed is on top, the order both backends paint a layer in.
    order?: number[]
    // :circles: per element, the drawn outline as an ellipse [sxx, sxy, syy] (image px²): the
    // points p with (p - c)ᵀ S⁻¹ (p - c) ≤ 1 around the circle's centre c. A sphere's outline,
    // which its hit circle reaches past. Absent → the circles alone.
    ellipses?: number[]
    // :circles on an Axis3: per element, its data position [x0, y0, z0, x1, …], which a pointer
    // zoom keeps at the mark's depth (#643). Absent when the payloads' x, y and z (`coords`)
    // already hold it, or off an Axis3.
    xyz?: number[]
    // A field's envelope: a `selects` target's or a `many` field holds { items: [...] }; a
    // click or a box's bounds hold { layer, index, payload }.
}

// A `linked(...)` group (Julia's `_group_dict`): one field, the rows its members share.
// `rows` maps each member layer to its marks' 0-based rows; absent, a row is a mark's
// position. `key`/`keys` are what Julia reads the keys back from, unused here.
export interface LinkGroup {
    id: string
    members: string[]
    n: number // rows
    many?: true // holds { rows: [...] }; otherwise { row } or null
    rows?: Record<string, number[]>
    key?: string
    keys?: Record<string, unknown[]>
}

export interface Manifest {
    width: number
    height: number
    scaling: number
    // The CSS width the figure is drawn for (`min(scene width, max_width)`). Hit slack is image
    // px at this width; shown narrower, geometry.ts's slopScale grows it to keep its on-screen
    // size (#527). Absent: slack stays in image px.
    cssWidth?: number
    layers: HitLayer[]
    transforms: Record<string, AxisTransform>
    tipStyle?: Record<string, string> // figure-level --masque-tip-* custom properties
    overlayStyle?: Record<string, string> // figure-level overlay chrome custom properties (overlaystyle)
    tipDigits?: number // tooltip_sigdigits; absent means the frontend default (4)
    // `masque(...; touch)`: a finger picks the nearest mark within `radius` CSS px (geometry.ts's
    // touch rule); `false` gives a finger the mouse's rule. Absent → radius TOUCH_RADIUS.
    touch?: { radius: number } | false
    background?: string // the figure's background colour (CSS string) — drives the tooltip's light/dark theme
    // Image-px boxes [x, y, w, h] Makie draws over the axes' plots (an opaque legend or `Box`). A data
    // mark's highlight and fade leave them out, as the picture hides the marks under them (#437),
    // and so does its hit test: the pointer there reaches only the legend and Masque's tools (#472).
    occluders?: Array<[number, number, number, number]>
    // The layer ids whose commits make the `@bind` value, one field each. Every other layer
    // takes no clicks. The browser sends `{field: envelope}` for all of them on every commit.
    fields?: string[]
    groups?: LinkGroup[] // the `linked(...)` fields among `fields`
    // True when `bind` named one object of one field: Julia unwraps that field's value. The
    // browser ignores it and sends `{field: envelope}` either way.
    bare?: boolean
    // `masque(...; onchange)`: `fields` are the state, every commit also goes to Julia over the
    // gesture channel, and only `bind`'s fields make the bond value.
    onchange?: true
    bind?: string[]
    // Every field's starting envelope (`null`: nothing picked yet). Only the mount manifest
    // carries it; a frame's manifest leaves it out.
    initial?: Record<string, unknown>
}

// `layer`/`index` are excluded from the trailing-underscore mangle convention (see
// frontend-delivery.md): they're read back out into the `@bind` payload's `layer`/`index`
// keys throughout bond.ts/drag/*.ts, and keeping the names identical there makes that
// pass-through visible at the call site. `geom_`/`grid_`/`axis_`/`roiPart_` never leave the
// frontend, so esbuild's `mangleProps: /_$/` shortens them in the bundle.
export interface Hit {
    layer: HitLayer
    index: number // -1 for axis (continuous)
    geom_?: unknown[] // shape descriptor for highlight drawing
    grid_?: [number, number, number?] // [i, j, value]; value absent only when neither values nor sample was sent. A :surface point: [source i, source j, z]
    pt_?: Readout // :lines readout: the sample nearest the cursor
    sample_?: number // a picked point on a :lines layer: 0-based sample on line `index`, drawn as a ring
    region_?: number // a grid cell's region id (regions.ts), when it is in one: the hit stands for the whole region
    axis_?: string // transform id, for continuous inversion
    roiPart_?: { corner?: number; edge?: "n" | "s" | "w" | "e"; move?: boolean } // which sub-part of an :roi a drag grabbed
    spanPart_?: { edge?: "lo" | "hi"; move?: boolean } // which part of a :span a drag grabbed
}

// One entry in keyboard.ts's flat, manifest-order nav list — element-indexed kinds only
// (circles/rects/polygons/segments/polyline/lines; grid/axis/threshold/roi/view excluded, see
// keyboard.ts's FOCUSABLE_KINDS for why). An element not on screen (selection.ts's
// isGapElement: a polyline's NaN-gap "segments", Julia's gap sentinel that geometry.ts's
// hitLayer already skips, or a mark a zoomed Axis3 clipped) never gets a FocusRef at all. `index_` is the raw hitLayerByIndex/geometry index (used to resolve the
// Hit); `ordinal_`/`layerTotal_` are the 1-based position/count among this layer's FOCUSABLE
// elements only, announced to the user ("element `ordinal_` of `layerTotal_`") — not the same
// as `index_`/layerNElements(layer) once a layer has any skipped gaps. FocusRef never crosses
// the Julia/DOM boundary, so every field takes the trailing-underscore mangle suffix.
export interface FocusRef {
    layer_: HitLayer
    index_: number
    ordinal_: number
    layerTotal_: number
}
