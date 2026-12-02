# 3. The interactable seam — `AbstractInteractable`

Every interactable — built-in or user-authored — implements one contract. The framework never
special-cases built-ins; `PointInteractable` is the first public implementation.

```julia
abstract type AbstractInteractable end

# REQUIRED: compact, image-px hit geometry. Usually one layer; composites (ScatterLines) return more.
hitlayers(i::AbstractInteractable, ctx::InteractionContext)::Vector{HitLayer}

# OPTIONAL (defaulted; non-exported — extend as `Masque.<name>`):
validate(::AbstractInteractable, ::InteractionContext)::Union{Nothing,String} = nothing   # fail loud
events(::AbstractInteractable)::Tuple = (:click, :hover)   # which events the overlay wires
# per-LAYER tooltip: nothing → auto-table, Markup → template, false → suppress. Built-ins set it
# from the `tooltip` constructor kwarg. See §10 Tooltips.
tooltip_spec(::AbstractInteractable) = nothing
# hoverstyle is per-LAYER too — the manifest ships one `style` per layer, not per element.
# stroke=nothing (default) omits "stroke" from the manifest; the overlay then draws its own
# split highlight — a color-dodge fill (brightens) plus a two-tone halo (#1f1f1f between
# #fafafa bands on a light figure, swapped on a dark one; not blended into the mark). `colors` does not feed the
# highlight, only the tooltip accent. An explicit stroke is used verbatim (no blend, one element).
hoverstyle(::AbstractInteractable)::NamedTuple = (; stroke=nothing, width=2)
# logical-px hit slack for :segments/:polyline/:lines; nothing omits the manifest field
hit_tol(::AbstractInteractable) = nothing
```

`AbstractSelector <: AbstractInteractable` subtypes (today `ROIInteractable`) additionally
implement `selects(i)` (the target layer id or `nothing`) and `compatible_kinds(i)` (the target
`HitLayer.kind`s the selector accepts; an unlisted kind is a build-time `ArgumentError`).

**`validate` is per-capability, not a global scale gate.** Element interactables
(Point/Segment/Rect/Polygon/Text) are projected **in Julia** via `Makie.project`, so they impose
**no axis-scale restriction** — they work on any scale Makie can project (linear, log, symlog, …).
Only the types that rely on **client-side** pixel→data inversion — `AxisInteractable`,
`ColorbarInteractable`, `ThresholdInteractable`, `ROIInteractable`, `SliceInteractable`, and
`ViewInteractable`'s 2-D pan — restrict to the scales the JS `invert` implements
(`_JS_INVERTIBLE`: identity, log10, log; categorical rides the shipped category map where the type
supports it). The same `validate` methods refuse `Axis3` (`is3d`), where inversion is undefined;
`ViewInteractable` accepts it as an orbit. On `PolarAxis` (`ispolar`) only `AxisInteractable`
inverts, through the shipped polar frame; `ThresholdInteractable`, `ROIInteractable`,
`SliceInteractable`, and `ViewInteractable` refuse it, because a straight screen line or rectangle
is not a polar shape ([§2](02-backends.md)). Default `validate` stays permissive.

## `HitLayer` — the serialized unit (per interactable, per kind)

The unit is a **layer**, not a single element, because two surfaces need compact *geometry*
that a flat per-element list can't give: a 1000×1000 **heatmap grid** (ship edges, not 10⁶ rects) and
a **polyline** (ship vertices once, hit-test segments in JS). A layer is one geometry *kind* plus the
data to resolve a hit to an element index and its payload.

> **The grid is compact in geometry.** The edges are O(source cells along one side). The values
> follow the screen: the full source matrix when a cell is at least one screen pixel, and one
> source value per screen pixel of the axis viewport when cells are smaller ([§8](08-scaling.md)).
> On either branch a matrix that is not real-valued ships edges only. A 2000²–4000²
> `heatmap!`/`image!` does not ship the source matrix.

```julia
struct HitLayer
    id       :: Symbol            # stable key for this layer (links to events/style)
    kind     :: Symbol            # :circles | :polyline | :lines | :segments | :rects | :grid | :surface | :polygons | :axis
                                  #   | :threshold | :roi | :view | :slice | :control
    geometry :: Any               # compact, image-px; layout keyed by `kind` (see below)
    payloads :: Vector{Any}       # element index -> JSON-serializable payload (the linkage key)
    axis     :: Symbol            # which AxisTransform applies (for data-coord tooltips / inversion)
    events   :: Tuple             # copied from the interactable
    label    :: Union{Nothing,String}  # optional screen-reader announcement prefix (keyboard nav, §11)
    colors   :: Any                # optional per-element tooltip accent (§10.4)
    links    :: Union{Nothing,Vector{Vector{Symbol}}}  # optional per-element cross-layer highlight (LegendInteractable)
end
```

Geometry layout by `kind` (all coords image-px, top-left origin):

| kind | geometry | JS hit-test | element index |
|---|---|---|---|
| `:circles` | `Float32[cx,cy,r, …]`, optional `ellipses` (`[sxx,sxy,syy, …]`, image px², a sphere's drawn outline) | inside a drawn ellipse, else distance ≤ r, else ≤ r + the overlay's fixed `HIT_TOL`; each pass top element first | triple index |
| `:polyline` | `Float32[x,y, …]` (NaN = gap) | nearest segment, dist ≤ tol | segment i = (v[i],v[i+1]) |
| `:lines` | `Vector{Real}[]` paths, one flat `[x,y,…]` per element (NaN = a gap inside that path) | nearest edge of any path, dist ≤ tol | path index — one element per plotted line |
| `:segments` | `Float32[x0,y0,x1,y1, …]` | nearest of disjoint pairs | pair index |
| `:rects` | `Float32[cx,cy,w,h, …]` | a bar's value label (`labels`, drawn on top), then point-in-rect, top element first, else the nearest rect within `tol` of its edge | quad index |
| `:grid` | `(xedges, yedges, ncols, nrows)` plus `values[]` **or** `sample` (screen pixels; [§8](08-scaling.md)) | source bin, or the screen pixel then the cell at its center | `j*ncols+i` |
| `:surface` | a projected vertex grid: `ni`, `nj`, source `i`/`j` per shipped row/column, `xy` (image px, row-major, NaN = not drawn), `order` (quads front to back), data `x`/`y`/`z`[/`value`] arrays; on a `PolarAxis` that masks past its limits, `clip` (the shown annulus `[cx,cy,rin,rout]` in image px, plus `[phi0,span]` on a sector) | quads in `order`, point-in-quad as two triangles; the first hit answers with its corner nearest the pointer that `clip` shows; a pointer outside `clip` misses | `b*ni+a`, the shipped point |
| `:polygons` | one flat ring per element, or a list of rings when that element has holes (exterior, then each hole) | even-odd across that element's rings, last element first, else the nearest element within `tol` of a ring | element index |
| `:axis` | `nothing` (unbounded, `AxisInteractable`) or `Real[x,y,w,h]` bbox (bounded, `ColorbarInteractable`) | absent geometry = always-hit; bbox present = point-in-bbox; invert pixel via `AxisTransform` | `-1` (continuous); `valueaxis ≠ nothing` → 1-D `(; value)` |

`linewidth` is a per-layer manifest field on every `:segments`/`:polyline`/`:lines` layer: the
plot's drawn line width (the widest of a per-element vector) in image px, or Makie's default 1.5
logical px for a layer built from bare vertices. The overlay's fade covers and keeps a line at
that width, and a line's halo sits just outside it.

`labels` is an optional `:rects` field, `Float32[cx,cy,w,h, …]` in image px with one box per
element: the value labels `bar_labels` draws on a BarPlot, Hist or Waterfall (#698). A point in
a label's box is a hit on that label's bar, with the bar's highlight; the label is not an
element of its own, so the bond and payloads are those of the bars. Labels are tried before the
bars, since they are drawn over them: a stacked segment's label printed over the segment above
answers as its own segment, by the same top-drawn rule as every overlap. Each box is cut to the
axis viewport, as Makie clips the label, and a label wholly outside it ships `NaN`s.

`tol` (the hit-test slack above) is an optional per-layer manifest field, `"tol"` (image px),
present only when `hit_tol(i) !== nothing`. `SegmentInteractable` sets it from its `tol`
keyword, scaled like `radius`; absent, the overlay falls back to its own fixed `SEG_TOL`.
`RectInteractable` and `PolygonInteractable` built from a plot set it to half the plot's
`strokewidth`, so the drawn outline responds; absent, they reach no further than their edge.
A point inside an element still wins over another element's outline. `:circles` has no
`tol`: a scatter's outline is part of its `radius` (half of `strokewidth` on Cairo, which
centers the outline on the marker's edge, and all of it on WebGL, which paints it outside).
`:circles` and the other kinds' manifests are untouched by this field.

A finger reaches further than a mouse (#528). On a `pointerType === "touch"` event,
`hitTestAt` walks the layers in the same order but asks each `:circles`, `:lines`, `:polyline`
and `:segments` layer for its nearest element and how far the finger is from its drawn edge (a
circle's rim, or half the line's `linewidth` from the path). The nearest of those within the
finger's reach wins, not the first layer whose slack covers the point, so a far mark drawn on
top can't take a tap from a nearer one; equally near elements fall back to the top-drawn rule.
Every other kind is hit inside its shape only (a `:rects` or `:polygons` layer's `tol` is the
mouse's), and the first such hit ends the walk: an exact hit beats a near one, so a point or
line drawn over it (earlier in the manifest) takes the tap only when the finger is on it. A
readout that answers anywhere in its axis (an `:axis` layer with no bbox, a threshold, a span,
an ROI, a view) is a miss's fallback instead: a point or line within reach takes the tap first.
Strokes the finger is on all count 0; the nearest centreline breaks that tie, as for a mouse. The reach is CSS px on screen: per layer `"touch"` (from
`touch_radius`, CSS px, not scaled like `tol`), else the manifest's `"touch": {radius}` (from
`masque(...; touch)`), else 16. The overlay converts it with the live image-px-per-CSS-px ratio
and the live zoom. `"touch": false` gives a finger the mouse's rule. Both fields are sent only
when set.

`points` (optional, `:lines`) is one flat `[x1, y1, x2, y2, …]` per element:
the line's own data samples, which the hover readout snaps to ([§10](10-tooltips.md)). The
geometry is rounded to image pixels and a stairs path adds corners between samples, so the
samples cannot be recovered from it. Numbers ship as Float32. On a date or categorical axis a
coordinate ships as the text a scatter's default payload holds. `step` (`"pre"`, `"post"` or
`"center"`, from a `stairs` plot) says which sample each drawn corner belongs to. Placement
(`translate!`, …) moves the path but not the samples.

On an `Axis3` a pixel is a ray, so the readout cannot invert the cursor: a `:lines` layer there
also ships `zpoints`, one flat `[z1, z2, …]` per element (#502). Drawn vertex `k` is sample `k`,
as on 2D, until a zoom's limits cut the path ([§12](12-gesture-channel.md)): the cut adds
vertices where the path leaves the box. Then `drawn` (one entry per element, `null` for a
path drawn whole) says what each drawn vertex is: `2k` for sample `k`, `2k + 1` for a cut on
the edge from sample `k`, `-1` for a gap. A line with a `step`, or whose samples aren't its
path's vertices, ships no samples on an `Axis3`.

Where elements of one `:circles`, `:rects` or `:polygons` layer overlap, the one drawn on top
answers (#331, #340). With no `order`, that is the last one listed, since both backends paint a
plot's elements in list order. `order` (optional, `:circles` and `:rects`) lists 0-based element
indices top first, and an element left out is not drawn; Julia ships it on an `Axis3` where the
backend draws by depth (a meshscatter on both backends, a scatter or text on WebGL), nearest
first with depth ties to the later element. `ellipses` (optional, `:circles`) is three numbers
per element, the outline `M·Mᵀ` of a sphere whose semi-axes project to the columns of `M`; it
is shipped for every `radius3d` layer, since an axis that stretches a sphere into an ellipse
leaves its hit circle (the long radius) reaching into the sphere behind.

`label` (optional, per-layer, `String`) is the layer's name, which keyboard navigation
announces before the position ([§11](11-keyboard.md)): "wild type, element 3 of 10: …".
Positional constructors default it to `nothing`. A constructor that takes a plot, and
`_construct` for every plot `masque(fig)` builds, default it to the plot's own Makie `label`
when that label is non-empty plain text (`_plot_label`); empty, LaTeX and rich-text labels
give `nothing`. An explicit `label`, including `nothing`, wins. It is omitted from the
manifest entirely when unset (same idiom as `selects`/`tol` above) — see `perf-findings.md`
for the measured per-layer wire cost.

This is a **closed set of seven data geometry kinds**
(`:circles/:polyline/:lines/:segments/:rects/:grid/:polygons`)
plus the `:axis` continuous channel. `:lines` is the whole-path form of a polyline: the pointer
still has to land within `tol` of an edge, but the element is the path, and a `NaN` gap stays
inside that path. Every retained Makie surface projects to one of them; text labels
(`TextInteractable`) ride plain `:rects`.

The three drag kinds — `:view`, `:threshold`, `:roi` — sit outside this set. They are
*control* geometry: one draggable region apiece, no elements, an empty `payloads`. The closed-set
claim covers data geometry projected from a Makie surface. `:slice` sits outside hit testing
too: `hitLayer` returns null. The layer carries data-space series for the client to sample,
not a region. Its `crosshair` and `orientation` fields tell the overlay whether to draw
one hair, and which arm. A plot with no slice draws none.

## Built-in interactables

Thirteen built-in types, plus the two custom-interaction types of [§4](04-custom-interactions.md)
(`RegionInteractable`, `FunctionInteractable`). Roughly one type per hit primitive, with the
exceptions noted inline: `:axis` is shared by two, `LegendInteractable` and `TextInteractable`
reuse `:rects`, and the three drags each own a kind no other type produces. The "Makie surfaces"
column is what `interactables(fig)` (`src/introspect.jl`) extracts; the user-facing version of
this table is `docs/src/support.md`.

| Type | kind(s) | Makie surfaces | payload |
|---|---|---|---|
| `PointInteractable` | `:circles` | Scatter, MeshScatter (3-D), Stem·pts, ScatterLines·pts | `(; index, x, y)`, plus `z` when the point has three coordinates (Scatter on `Axis3`, MeshScatter) |
| `SegmentInteractable` | `:polyline` \| `:lines` \| `:segments` | Lines, Stairs, Series, ScatterLines·line (`:lines`, one element per path); an explicit `mode=:polyline` vertex list stays `:polyline` (per edge); LineSegments, Errorbars, Rangebars, HLines, VLines, Stem·stems, Wireframe, Arrows3D, Arrows2D (`:pairs` → `:segments`) | `:lines` `(; index)` (a series adds `label` when Makie set one); `:polyline` / `:segments` `(; segment_index)`, which a plot object extends with what it marks (#619): LineSegments, Wireframe and Stem·stems `x1, y1, x2, y2` (and `z1, z2` on an Axis3), Errorbars `x, y, low, high`, Rangebars `x` (or `y`), `low, high`, HLines `y`, VLines `x`, ABLines `intercept, slope`; Arrows3D `(; index, x, y, z, u, v, w)`; Arrows2D `(; index, x, y, u, v)` |
| `RectInteractable` | `:rects` | BarPlot, Hist, Waterfall, CrossBar, HSpan, VSpan, Spy, BoxPlot (un-notched) | BarPlot/Waterfall `(; low, high, value)`; Hist `(; value, low, high)`; CrossBar `(; midpoint, low, high)`; HSpan/VSpan `(; low, high)`; BoxPlot `(; q1, median, q3)`; Spy `(; index)` |
| `GridInteractable` | `:grid` | Heatmap, Image | optional, one per cell, row-major like `values[]` (#290); the client resolves `(; i, j, value)`, and a click commits a `GridCellEvent` carrying that cell's payload |
| `SurfaceInteractable` | `:surface` | Surface on `Axis3` (a `Wireframe` of the same grid is decoration, [§7](07-scope.md)) or on `PolarAxis` (a polar heatmap, #514) | no per-point payload objects: the client builds `(; i, j, x, y, z[, value])` from the geometry's arrays, merges optional per-point `payloads` on top (payload wins), and a click commits a `GridCellEvent` with `value = z[i, j]` (#259) |
| `PolygonInteractable` | `:polygons` | Poly, Band, Density, Contourf, Violin, Voronoiplot, BoxPlot (notched) | Band/Density/Voronoiplot `(; index)`; Contourf `(; low, high)`; Violin `(; x)` |
| `AxisInteractable` | `:axis` (unbounded) | the Axis area itself (linear + log) — declared | `(; x, y)` inverted client-side |
| `ColorbarInteractable` | `:axis` (bounded bbox) | Colorbar — auto-extracted from `fig.content` | `(; value)` inverted client-side via `AxisTransform.valueaxis` |
| `LegendInteractable` | `:rects` | Legend — auto-extracted from `fig.content` | `(; label, group, targets)` — `targets` also ships as `HitLayer.links` |
| `TextInteractable` | `:rects` | Text, Annotation (via `_descendant(p, Makie.Text)`) — data-space only | `(; text, index, x, y)` |
| `ViewInteractable` | `:view` | the Axis/Axis3 view itself — declared, never auto-extracted | none — commits nothing ([§12](12-gesture-channel.md) §12.3); in-drag frames stream over the gesture channel instead (`:cairo` PNG, `:webgl` serialized scene) |
| `ThresholdInteractable` | `:threshold` | a draggable horizontal/vertical line on an Axis — declared | a `ThresholdEvent`: `value`, plus `category` on a categorical dimension (#192) |
| `ROIInteractable` | `:roi` | a draggable box on an Axis — declared; an `AbstractSelector` | a `BoundsEvent` (`xmin`, `xmax`, `ymin`, `ymax`), or a `Vector{ElementEvent}` of enclosed elements (`GridWindowEvent` on a grid) when `selects=` is set ([§5](05-bond-value.md)) |
| `BlockControl` | `:control` (not a hit target; the browser draws an HTML `<input>`/`<select>` over the box) | a named `Slider`, `IntervalSlider`, `Toggle`, `Checkbox`, `Menu`, `SliderGrid`, `Button`, `Textbox`, or Masque's own `RadioGroup`/`CheckboxGroup` (Makie `@Block`s in `src/choices.jl`, #592) — built by `masque` from the block, never auto-extracted (an unnamed block in the figure is an error) | the block's plain value. The wire carries a 0-based index (-1 for none), a pair of them, a Bool, or a Bool per option of a checkbox group; Julia maps it through the block's `range`/`options`. Bond stamp `"control"`, role `:control`. The block's own plots are hidden while the picture renders (`_with_blocks_hidden`), and under `onchange` the block takes the state's value before the author's function runs (`_sync_controls!`) |
| `SliceInteractable` | `:slice` (not a hit target) | declared 1-D series on an Axis, or Lines, Stairs, Series, Band, Density — declared, never auto-extracted | none — hover samples client-side; the live tooltip is the probe coordinate plus one field per series id. Bond stamp `"none"` |

Layer ids are the plot kind (`:scatter`, `:lines`, `:cells`, `:bars`, `:poly`, …, `:colorbar`,
`:legend`), suffixed `_2`, `_3`, … when a kind repeats. A plot or interactable with several
layers names them as its parts, `head.part` (`stem.points` + `stem.stems`, `scatterlines.points` +
`scatterlines.line`, `region.circles` + `region.rects`); a user recipe names its parts by returning
a `NamedTuple` from `interactables(ax, p)`, and nested `NamedTuple`s nest deeper. The wire keeps the
flat string `"stem.stems"`; `bond_from_js` nests the value (`_nest`), and an event's `layer` reads
the head while `part` reads the rest of the path. On `Axis3` only Scatter/Lines/LineSegments/MeshScatter/
Wireframe/Arrows3D/ScatterLines extract; on `PolarAxis` only Scatter/Lines/LineSegments/ScatterLines/Series.
Other kinds on those axes are skipped with a warning.

**Default order.** `interactables(fig)` lists each axis's plot layers in reverse drawing order
(the plot created last on an axis first), then colorbars, then legends. `build_manifest` then
stable-sorts legend layers first and `:view` layers last (`src/render.jl`), keeping this order
for everything else. Manifest order is hit precedence, so the mark Makie draws on top wins the
pointer: a graph's nodes over its edges, a
`scatter!` over the `lines!` it marks. Ids are still numbered in drawing order (`:lines` before
`:lines_2`), and a plot that builds several layers keeps their own order (a `stem!`'s points
before its stems). Insertion order stands in for drawing order; a plot moved with
`translate!` in z is not re-sorted.

**Composing a call.** `masque(fig, xs...)` starts from `interactables(fig)` and applies each
argument to it (`_assemble`, `src/compose.jl`). `interactables(plot; kwargs...)` is a request
resolved once the figure is known: it rebuilds that plot's default layers with the kwargs, under
the same ids and in the same position. Any other interactable whose `id` equals a default's
replaces it in place; the rest are appended after the defaults, in argument order, and that
order is hit precedence. Two layers with one id raise `ArgumentError`, and legends with no
explicit `targets=` are relinked to the call's layers. `auto = false` starts from an empty list
instead, so only the arguments are overlaid. A recipe supplies its own defaults by defining
`Masque.interactables(ax, p::MyPlot; id, kwargs...)`, which the walk uses instead of the
recipe's children.

**Unknown recipes: the child walk.** A plot type with no branch of its own is not skipped
outright. `interactables(fig)` walks its `plots` children and installs each child it knows,
stopping at the first known one so a mark becomes one layer (`rainclouds!` yields `:violin`,
`:scatter`, and the box plot's own parts `boxplot.box`, `boxplot.whiskers`, `boxplot.outliers`,
not also the violin's `:poly`). So `arc!` and `contour!` become `:lines`,
`ablines!` becomes `:segments`, and `pie!` becomes `:poly`, under the child's layer id. Invisible
children (`triplot!`'s ghost edges) are not layers, an empty construct (`qqplot!` with
`qqline = :none`) takes no id, and `_walk_refuses` turns down two kinds of child: a `Scatter`
whose `markerspace` is not `:pixel` (a data-space marker, which a pixel radius cannot
describe; `hexbin!` avoids it with its own constructor) and a plot whose `space` is not `:data` (`bracket!`'s pixel-space `Series`).
Only a parent that yields nothing warns, and the warning names that parent.

`SegmentInteractable` carries `mode ∈ {:polyline,:pairs}`: same JS test, different Julia
extractor. A grid is its own type, `GridInteractable`, so `bondtype` dispatches on the type
(`GridCellEvent`) instead of branching on a field. The three drags are
declared against an axis rather than extracted from a plot, they are the only types whose
*declared* `events` is `(:drag,)` (`RegionInteractable`/`LegendInteractable`/`FunctionInteractable`
take a caller-supplied `events`, so an instance can carry it too). `ThresholdInteractable`/
`ROIInteractable` (which commit) have their release payload computed in the browser and converted
Julia-side rather than looked up in the manifest (`_computed_payload`, [§5](05-bond-value.md));
`ViewInteractable` never reaches that path at all, since it never commits. `:view` layers sort
last in the manifest so an ordinary drag wins over the catch-all pan/orbit gesture
([§6](06-composition.md), tension 2), and what
happens during any of these drags — as opposed to on release — is [§12](12-gesture-channel.md)'s contract.

**Text labels as click-to-pick buttons.** `TextInteractable` geometry comes from Makie's own
`Makie.string_boundingboxes(p)` — scene-local pixel space, y-up, bottom-left origin — converted
*directly* to image px (the same ×scaling + y-flip as `project`, but no `project` call: the boxes
are already pixel-space, not data-space, so there is nothing to project). A rotated label still
yields exactly one `:rects` box, expanded to stay axis-aligned (a looser hit target, not a new
geometry kind). The payload's `text`/`index` are the string and its 1-based per-label index;
`x`/`y` are the DATA-space anchor (`positions`), not the pixel box — consistent with `PointInteractable`'s
`(; index, x, y)` shape. `masque(fig)` auto-detects `text!` directly and `annotation!` by reaching
through to its child `Makie.Text` plot (`_descendant`); only **data-space** text is auto-detected
(`space === :data`) — pixel/relative-space text (decorative overlays) is skipped with a warning, not
silently dropped. `TextLabel` (a `Makie.Block`, not a plot) is **not** covered — it needs the
figure-block walk `ColorbarInteractable` uses, not the plot-scene walk; see `roadmap.md`.

**Legend entries and `links`.** `LegendInteractable` turns a `Makie.Legend` block's entries into
`:rects` hit regions, auto-extracted by the same figure-block walk as `ColorbarInteractable`. Each
entry's pixel row is recovered by walking `leg.grid` (GridLayoutBase) for the 2-column shade `Box`
Makie's own click-to-toggle hit-tests (`makie_compat.jl`'s `_legend_entries`/`_legend_bbox`); the
entry↔plot link comes from `Makie.get_plots` on the entry's elements, the same linkage Makie's
built-in legend interaction uses. This is why `HitLayer` has its one cross-layer field, `links` —
one id-list per element, naming other layers to highlight together with the hovered/selected one
(serialized as `"links"`, an array of string-id arrays). Each spec is a layer id (every element of
that layer) or `id:k` pinning element `k` (1-based); auto-extracted `series!` legend entries use
the pin so each swatch lights one trace of the parent `:lines` layer. `build_manifest` validates
every `links` spec against the manifest's own layers: an unknown id or an out-of-range `k` is
always a build-time `ArgumentError`; a target whose `kind` cannot be highlighted (not in
`_SELECTED_KINDS`, [§5](05-bond-value.md)'s `selected=` list) is an `ArgumentError` for an explicit
`targets=` but is warned and dropped for an auto-resolved (plotmap-derived) one, since an
unlinkable plot in the same legend (a heatmap) is a normal shape. Custom legends
(`LineElement`/`MarkerElement`/`PolyElement` built without `plots=`) resolve to empty links —
still hittable, no highlight — unless the caller passes `targets=`. Legend layers sort first in the
manifest ([§6](06-composition.md), tension 2).

**Slice and crosshair.** A hairline is opt-in: `masque(fig)` does not draw one, and neither does
an axis readout, a grid cell, or empty axis interior. `SliceInteractable` is not a hit target. It
samples attached 1-D series in data space (piecewise linear, then `projectAxis`) and, when
`crosshair=true` (the default), draws the one arm named by `orientation` on `svg.masque-plain`.
`crosshair=false` keeps the filled dots and the sample tooltip and draws no hair. The tooltip is
the tracked series while the pointer is over a covered layer or empty axis interior inside the
support; a marker that is not covered keeps its own. Series vertices ship as Float64, not integer
pixels.

**Bar payload schema.** All `:rects`-list bar/span surfaces (BarPlot, Waterfall,
Hist, CrossBar, HSpan, VSpan) use a shared semantic payload — `InteractionEvent.index` carries the element index, so payloads contain only
domain values (no redundant `index` field). **Span viewport-clamp:** HSpan/VSpan hit-rects are
clipped to the owning axis's pixel viewport so a span cannot bleed into a neighboring axis in a
multi-axis figure. **Uniform payload-length validation:** `SegmentInteractable`,
`RectInteractable`, and `PolygonInteractable` all call `_check_payloads` at construction;
a `payloads=` vector of the wrong length throws `ArgumentError` immediately (fail-loud, same
guarantee as `PointInteractable` / `RegionInteractable`).

**Polygon payload schema.** The six auto-extracted polygon surfaces each carry a
surface-specific semantic payload. Band, Density, and Voronoiplot use `(; index)` — the element
index is already carried by `InteractionEvent.index`, so the payload holds only the domain key.
Contourf carries `(; low, high)` — the data-value bounds of the filled contour level, read from
Makie's computed level range. Violin carries `(; x)` — the category position. BoxPlot is three
parts (#686): `box`, auto-extracted as `:rects` (un-notched) / `:polygons` (notched) with
`(; x, q1, median, q3)` drawn from Makie's computed-stats node; `whiskers`, one `:lines` element
per whisker (its cap joined across a NaN gap) with `(; x, low, high)` read off Makie's whisker
`LineSegments` (eight points per box); and `outliers`, the `Scatter` child with `(; index, x, y,
row)`, `row` from Makie's `outlier_indices`. **Principle:** hit geometry comes from rendered shapes
(the actual plotted polygons or rects after Makie lays them out); payload values come from
Makie's computed values (not the raw input data).

**Declaration is the contract; plot-introspection is sugar on top of it.** Every interactable has
an explicit, data-space constructor (`PointInteractable(ax, points; payloads)`) — the contract every
subtype implements. `src/introspect.jl` adds one introspection constructor per supported Makie plot
type (`PointInteractable(ax, p::Makie.Scatter)`, `RectInteractable(ax, p::Makie.BarPlot)`), extracting
geometry and payload from the live plot object and delegating to the same explicit constructor — the
same struct, not a different code path. `PointInteractable(ax, p::Makie.Scatter)` is the usual
call: it derives the circle radius from the marker's drawn extent. The points constructor does
the same lookup when `radius` is omitted and exactly one `Scatter` on `ax` has those positions
(a recipe child counts). No match, or more than one, assumes Makie's default `:circle` at the
theme `markersize` instead of a fixed radius of 9.

**Composites emit multiple layers.** `ScatterLines` → one `:circles` layer + one `:lines` layer,
hit-tested points-first (within marker radius) then the whole line. This is the model for any composite recipe.

