# Constructors

The tables below list every built-in interactable with its signature,
what its field in the `@bind` value holds after a click or release, and
the guide that shows it in use. For what each event holds, see [What the `@bind` value holds](@ref).

Most constructors take the axis first, then keywords. These are the
ones most of them share:

| Keyword | What it sets |
|---|---|
| `id` | the name of its field in the `@bind` value, which its events also report as `pick.layer` |
| `payloads` | your data for each mark, as a vector or a `DataFrame` with one entry per mark; without it, each mark reports its `index` and coordinates, and with it, your fields come with the coordinates |
| `tooltip` | a `masque"..."` template, or `false` for none; see [Tooltips](@ref) |
| `select = :many` | makes the field a vector of selected marks instead of one; see [Select several marks](@ref) |

`payloads` and `tooltip` are for constructors of marks. `select = :many`
works on points, bars, polygons, segments, lines, text, regions,
`AxisInteractable` and `LegendInteractable`, and not yet on heatmap,
image and surface cells.

## What `masque(fig)` builds

`masque(fig)` makes an interactable for every plot it knows on each
axis, plus every `Colorbar` and `Legend`, and skips any other plot with
a warning. [Plots `masque(fig)` makes interactive](@ref) lists the plots it
knows, and [`interactables(fig)`](@ref interactables) returns the same
list.

Each layer's id is its plot type in lowercase, such as `:scatter` or
`:lines`, with `_2`, `_3` added when a type repeats. Three are
shortened: `heatmap!` and `image!` are `:cells`, `barplot!` is `:bars`,
and `linesegments!` is `:segments`. That id names the plot's field in
the `@bind` value, as in `sel.scatter`, and `pick.layer` reports it.

## Add to what `masque(fig)` builds

`masque(fig)` doesn't add axis readouts, thresholds, boxes, panning, or
slices. To use one, pass it after the figure, and the plots keep their
hover and click:

```julia
@bind sel masque(fig, AxisInteractable(ax), ViewInteractable(ax))
```

To change one plot, such as giving it a tooltip template, `payloads`,
or a different layer name (`label`), pass `interactables(plot; ...)`
with the keywords you want. It replaces that plot's layer and keeps
its id:

```julia
s = scatter!(ax, xs, ys)
@bind sel masque(
    fig,
    interactables(
        s;
        tooltip = masque"$(name)",
        payloads = df,
    ),
)
```

An interactable whose `id` matches a default layer's id also replaces
that layer. Two of one kind on their default id are numbered the way
plots are, in the order you pass them, so a pan on each of two axes is
`:view` and `:view_2`:

```julia
@bind sel masque(fig, ViewInteractable(ax1), ViewInteractable(ax2))
```

Two layers with an id you chose, such as two `id = :pan`, raise an
error.

Arguments add to the defaults, so a plot you don't list keeps its
hover. To overlay only what you pass, add `auto = false`. Here a
contour over an image keeps its hover and gains a pan, and the image
gets none:

```julia
image!(ax, z)
c = contour!(ax, z)
@bind sel masque(fig, interactables(c), ViewInteractable(ax); auto = false)
```

`interactables(c)` works on a plot like `contour!` that Masque builds
from the lines it draws, and gives the same layer, `:lines`.

A recipe of your own gets layers from the plots it draws. To give it
its own, define a method of [`interactables`](@ref) for its type; see
[Your own plot types](@ref).

## Marks

| Constructor | Signature | Its field holds | Guide |
|---|---|---|---|
| [`PointInteractable`](@ref) | `(ax, points; radius, radius3d, id=:points)` or `(ax, p::Scatter)` | [`ElementEvent`](@ref): `index`, `x`, `y`[, `z`] | [Getting started](@ref), [What each mark returns](@ref) |
| [`SegmentInteractable`](@ref) | `(ax, vertices; mode=:polyline, unit=:segment, tol=6, id=:segments)` | [`ElementEvent`](@ref): `segment_index`, or `index` with `unit = :line` | [What each mark returns](@ref) |
| [`RectInteractable`](@ref) | `(ax, rects; clamp_to_viewport=false, id=:rects)` or `(ax, p::BarPlot)` | [`ElementEvent`](@ref): `index`; bars give `x` (their category; `y` when horizontal), `low`, `high`, `value` | [What each mark returns](@ref) |
| [`GridInteractable`](@ref) | `(ax, xedges, yedges, values; id=:cells)` or `(ax, p::Union{Heatmap,Image})` | [`GridCellEvent`](@ref): `i`, `j`, `value`; with `select = :many`, a [`GridSelection`](@ref) | [Heatmaps and images](@ref) |
| [`SurfaceInteractable`](@ref) | `(ax, x, y, z; value, id=:surface)` or `(ax, p::Surface)` | [`GridCellEvent`](@ref): `i`, `j`, `value` (the point's `z`) | [Supported plots and axes](@ref) |
| [`PolygonInteractable`](@ref) | `(ax, rings; holes=nothing, id=:polygons)` or `(ax, p::Poly)` | [`ElementEvent`](@ref): `index` | [What each mark returns](@ref) |
| [`TextInteractable`](@ref) | `(ax, p::Text; id=:text)` | [`ElementEvent`](@ref): `text`, `index`, `x`, `y` | [What each mark returns](@ref) |

For a scatter, pass the plot, so the highlight matches the drawn
marker. If you pass positions instead and Masque can't find a scatter
with those positions, pass `radius` in pixels. On an `Axis3`,
`radius3d` gives each point's size in data units.

For segments, `mode = :pairs` treats the vertices as separate pairs
instead of one path, and `unit = :line` makes the whole path one mark.
`tol` is how far from the line, in pixels, a mouse hover still counts.

On a touch screen a finger picks the nearest point or line within 16
pixels of it, so a tap between marks still lands on one. Pass
`touch_radius` to a point or line layer, or to
[`interactables`](@ref), to change that reach for one plot, and
`touch` to [`masque`](@ref) to change it for the whole figure.

`holes` gives each polygon its hole rings, so hovering inside a hole
does not reach that polygon. `clamp_to_viewport = true` trims a
rectangle that reaches past the axis edge.

## Fields each plot reports

When you pass a plot object, the constructor reads its geometry from
the plot. The table lists the fields each plot type reports when you
don't pass `payloads`, and the id `masque(fig)` gives it.

| Plot | Constructor | Default fields | id |
|---|---|---|---|
| [`Scatter`](plots/scatter.md) | `PointInteractable` | `index`, `x`, `y`[, `z`] | `:scatter` |
| [`MeshScatter`](plots/meshscatter.md) | `PointInteractable` | `index`, `x`, `y`[, `z`] | `:meshscatter` |
| [`Lines`](plots/lines.md) / [`Stairs`](plots/stairs.md) | `SegmentInteractable` | `index` (the whole line is one mark); a click, once the line is named in `bind`, picks its nearest data point: `index`, `line`, `x`, `y` | `:lines` / `:stairs` |
| [`Series`](plots/series.md) | `SegmentInteractable` | `index`; `label` when the series has one; a click, once named in `bind`, picks a data point as for `Lines` | `:series` |
| [`LineSegments`](plots/linesegments.md) | `SegmentInteractable` | `segment_index`, `x1`, `y1`, `x2`, `y2` (the segment's two ends; `z1`, `z2` on an `Axis3`) | `:segments` |
| [`Errorbars`](plots/errorbars.md) | `SegmentInteractable` | `segment_index`, `x`, `y`, `low`, `high` (the bar's two ends) | `:errorbars` |
| [`Rangebars`](plots/rangebars.md) | `SegmentInteractable` | `segment_index`, `x` (`y` for `direction = :x`), `low`, `high` | `:rangebars` |
| [`HLines`](plots/hlines.md) / [`VLines`](plots/hlines.md) | `SegmentInteractable` | `segment_index`, `y` / `x` | `:hlines` / `:vlines` |
| [`ABLines`](plots/ablines.md) | `SegmentInteractable` | `segment_index`, `intercept`, `slope` | `:segments` |
| [`Wireframe`](plots/wireframe.md) | `SegmentInteractable` | `segment_index`, `x1`, `y1`, `z1`, `x2`, `y2`, `z2` (the edge's two ends) | `:wireframe` |
| [`Arrows3D`](plots/arrows3d.md) | `SegmentInteractable` | `index`, `x`, `y`, `z`, `u`, `v`, `w` | `:arrows3d` |
| [`Arrows2D`](plots/arrows2d.md) | `SegmentInteractable` | `index`, `x`, `y`, `u`, `v` | `:arrows2d` |
| [`BarPlot`](plots/barplot.md) | `RectInteractable` | `x` (`y` when `direction = :x`), `low`, `high`, `value` | `:bars` |
| [`Hist`](plots/hist.md) | `RectInteractable` | `value`, `low`, `high` | `:hist` |
| [`Waterfall`](plots/waterfall.md) | `RectInteractable` | `x`, `low`, `high`, `value` | `:waterfall` |
| [`CrossBar`](plots/crossbar.md) | `RectInteractable` | `midpoint`, `low`, `high` | `:crossbar` |
| [`HSpan`](plots/hspan.md) / [`VSpan`](plots/hspan.md) | `RectInteractable` | `low`, `high` | `:hspan` / `:vspan` |
| [`Spy`](plots/spy.md) | `RectInteractable` | `index`, `i`, `j` (the entry's row and column in the matrix), `value` | `:spy` |
| [`Heatmap`](plots/heatmap.md) / [`Image`](plots/heatmap.md) | `GridInteractable` | `i`, `j`, `value`, plus the cell's own `payloads` | `:cells` |
| [`Surface`](plots/surface.md) | `SurfaceInteractable` | `i`, `j`, `x`, `y`, `z`; `value` when `color` is a separate matrix | `:surface` |
| [`Poly`](plots/poly.md) / [`Band`](plots/band.md) / [`Density`](plots/density.md) | `PolygonInteractable` | `index` | `:poly`, `:band`, … |
| [`Voronoiplot`](plots/voronoiplot.md) | `PolygonInteractable` | `index`, `x`, `y` (the cell's site); `value` when the cells are coloured by values | `:voronoiplot` |
| [`Contourf`](plots/contourf.md) | `PolygonInteractable` | `low`, `high` | `:contourf` |
| [`Violin`](plots/violin.md) | `PolygonInteractable` | `x` (`y` when horizontal) | `:violin` |
| [`Hexbin`](plots/hexbin.md) | `PolygonInteractable` | `x`, `y`, `count` | `:hexbin` |
| [`Text`](plots/text.md) | `TextInteractable` | `text`, `index`, `x`, `y` | `:text` |
| [`Stem`](plots/stem.md) | `interactables(p)` | points, and stems as a second layer | `stem.points`, `stem.stems` |
| [`ScatterLines`](plots/scatterlines.md) | `interactables(p)` | points, and the line as a second layer that only shows its tooltip | `scatterlines.points`, `scatterlines.line` |
| [`BoxPlot`](plots/boxplot.md) | `interactables(p)` | boxes with `x` (`y` when horizontal), `q1`, `median`, `q3`; whiskers with `x`, `low`, `high`; outliers with `index`, `x`, `y`, `row` | `boxplot.box`, `boxplot.whiskers`, `boxplot.outliers` |
| [`Annotation`](plots/annotation.md) | `interactables(p)` | the text's fields | `:annotation` |

## Axes, legends, and draggable tools

| Constructor | Signature | Its field holds | Guide |
|---|---|---|---|
| [`AxisInteractable`](@ref) | `(ax; id=:axis)` | [`AxisEvent`](@ref): `x`, `y` | [Read coordinates](@ref) |
| [`ColorbarInteractable`](@ref) | `(cb; id=:colorbar)` | [`ColorbarEvent`](@ref): `value` | [Read coordinates](@ref) |
| [`ThresholdInteractable`](@ref) | `(ax; orientation=:horizontal, value=nothing, id=:threshold)` | [`ThresholdEvent`](@ref): `value`, starting at `value`, or mid-axis without one | [Read coordinates](@ref) |
| [`SpanInteractable`](@ref) | `(ax; span, orientation=:vertical, id=:span)` | [`SpanEvent`](@ref): `lo`, `hi`, starting at `span` | [Drag a band](@ref) |
| [`LegendInteractable`](@ref) | `(leg; targets=nothing, tooltip=nothing, id=:legend)` | [`LegendEvent`](@ref): `label`, `group`, `targets` | [Legend](@ref) |
| [`ROIInteractable`](@ref) | `(ax; bounds=nothing, selects=nothing, id=:roi)` | [`BoundsEvent`](@ref), starting at `bounds`, or the middle half of the axis without them; with `selects`, the target's field holds the marks or cells inside | [Brush a region](@ref) |
| [`ViewInteractable`](@ref) | `(ax; wheel=:modifier, controls=:hover, id=:view)` | no field | [Pan, zoom and orbit](@ref) |
| [`SliceInteractable`](@ref) | `(plots)`, `(ax, plots)`, or `(ax; series, orientation=:vertical, crosshair=true, covers, tooltip)` | no field; hover only | [Slice across series](@ref) |

A threshold's `value`, a band's `span` and a box's `bounds` also accept
the event they produce, so one widget can set where another starts. Without `targets`, a
legend links each entry to the layers its plots have in the same
`masque` call.

[Supported plots and axes](@ref) lists which of these work on which
axes.

## Custom shapes and types

| Constructor | Signature | Its field holds | Guide |
|---|---|---|---|
| [`RegionInteractable`](@ref) | `(ax, regions; payloads, id=:region)` | [`ElementEvent`](@ref), in one field per kind of shape | [Custom shapes](@ref) |
| [`FunctionInteractable`](@ref) | `(f; events=(:click, :hover))` | [`ElementEvent`](@ref), by default | [Custom shapes](@ref) |

To return an event type of your own, subtype
[`AbstractInteractable`](@ref). See [Return your own type from a click](@ref).

Full docstrings for every exported name are on the [API](@ref) page.
