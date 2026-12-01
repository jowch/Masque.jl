# Brush a region

Drag a box across a plot and release it. Your notebook gets what the box
covers: the points inside it, a block of heatmap cells, or the box's own
coordinates. Cells that use the value respond when you release the box,
not while you drag it.

The box on this page stays on the plot after you release it, and the
reader can move and resize it. To let the reader select marks by
dragging a box that goes away once it has selected them, you don't need
this page: pass the plot with `select = :many`, as
[Select several marks](@ref) shows.

Drag the box over the stations below:

```@raw html
<div class="masque-embed-wrap">
<iframe id="masque-roi-table" data-masque-embed="roi_table" data-masque-segment="figure" title="Stations scatter with a box. Drag the box to pick the stations inside." style="width:100%;--masque-h:900px;border:0;background:transparent;overflow:hidden;" scrolling="no" loading="lazy"></iframe>
</div>
```

```@eval
Main.masque_fallback("roi_table"; segment = "figure")
```

When you release the box, a cell that uses `picks` responds. This one
lists the stations inside:

```@raw html
<div class="masque-embed-wrap">
<iframe id="masque-roi-table-rows" data-masque-embed="roi_table" data-masque-segment="table" title="A table of the stations inside the box above." style="width:100%;--masque-h:420px;border:0;background:transparent;overflow:hidden;" scrolling="no" loading="lazy"></iframe>
</div>
```

```@eval
Main.masque_fallback("roi_table"; segment = "table")
```

## Select the points inside a box

An [`ROIInteractable`](@ref) adds the box, and `selects` names the plot
whose points it collects. To give each point its row of data, pass the
scatter to [`interactables`](@ref) with `payloads`, and pass both to the
same `masque` call, as the figure cell above does. `bounds` is where the
box starts, as `(xmin, xmax, ymin, ymax)` in data coordinates. Leave it
out, and the box starts in the middle of the axis, half its width and
half its height.

`bind = s` makes `picks` the scatter's field: the points inside the box,
as one [`ElementEvent`](@ref) per point, holding that point's payload
fields, such as `name` and `group`. It starts with the points inside
`bounds`, highlighted, and each release replaces it with the points
inside the box then. A box with no points inside gives an empty list.

Use `picks` to index your data: `samples[picks]` is the rows of
`samples` inside the box.

If your rows are a `DataFrame`, pass it as `payloads`, with one row per
point in the order you plotted them:

```julia
pts = interactables(s; payloads = df)
```

Then `df[picks, :]` is the rows inside the box.
[Use selections in other cells](@ref) shows what else the points can
index, and how to show a table while the box is empty.

Only the box sets `picks`: hovering a point still shows its tooltip, but
clicking it does not change `picks`. Without `bind`, the value is a
named tuple with a field for the scatter and one for the box, which
holds a [`BoundsEvent`](@ref) with where the box sits:

```julia
@bind sel masque(fig, pts, roi)
```

Here `sel.scatter` is the points inside and `sel.roi` is the box. Other
plots in the figure keep their own fields and still take clicks.

## Brush heatmap cells

Name a heatmap or image in `selects` instead, and the box returns
one [`GridWindowEvent`](@ref) for the block of cells it covers.
[Brush a block of cells](@ref) shows how to read it.

## Read the box's bounds

Leave out `selects`, and the box's field holds only the box: a
[`BoundsEvent`](@ref) with `xmin`, `xmax`, `ymin`, and `ymax`. It starts
at `bounds`, so `box.xmin` works before the first drag. Use this when
the region is what you want, such as a time window, a crop, or a range
to fit over. To have the value be the box itself, pass it as `bind`:

```julia
box = ROIInteractable(ax; bounds = (2.0, 5.0, 0.0, 1.0))
@bind window masque(fig, box; bind = box)
```

To start one widget's box where another's was released, pass that
widget's `BoundsEvent` as `bounds`.

## Move and resize the box

Drag inside the box to move it, or drag a corner to resize it in both
directions. Dragging the middle of an edge moves only that edge, and
the pointer changes shape to show which one you are on. If the axis
also has a [`ViewInteractable`](@ref), a plain drag moves the box and
Shift+drag pans the plot. To use the keyboard, press Tab until the
box has focus: the arrow keys move it, Alt with an arrow grows the side
that arrow points to, and Alt+Shift with an arrow shrinks it. See
[Keyboard and screen readers](@ref) for the rest.

## Plots a box can select

`selects` can name a plot of points, such as a scatter, or a heatmap or
image. A plot that draws both lines and points, such as `scatterlines`,
gives the box its points. `selects` also takes a layer id, such as the
`id` you gave [`interactables`](@ref), and that layer must be in the
same `masque` call. One widget can hold several boxes, each with its own
field, along with thresholds and plots you click. The plot a box selects
from takes no clicks, since the box sets its field. The box needs a 2D
`Axis`; see
[Supported plots and axes](@ref) for which axes and scales.

For larger examples, [Summarize the points in a box](@ref) counts and
averages two groups of points inside the box, and
[Measure a region of an image](@ref) measures the pixels under it.
