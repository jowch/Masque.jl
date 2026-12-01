# Design and limitations

Masque works differently from other interactive plotting libraries in
a few places. Below is how Masque behaves and, where you might expect
something else, what to do instead.

## How Masque behaves

Tooltips and highlights respond in the browser without Julia, so they
are instant. The `@bind` value changes when you click a mark, release a
box or a threshold line, or move a control, and never on hover. To use a
mark in Julia, click it. See [How interactions work](@ref).

A click selects one mark of a plot and replaces that plot's previous
selection, and each plot in the figure keeps its own. To let the reader
select several marks, by clicking or by dragging a box over them, pass
the plot with `select = :many`; see [Select several marks](@ref). Ctrl-Z
(Cmd-Z on a Mac) takes back the last change.

Your figure stays as you created it. Highlights are drawn on top of the
image, so a click on its own cannot hide a series or recolor a mark. To
change the plots as the reader clicks, pass `onchange` (see
[Update the figure](@ref)). Or create a second figure in a cell that
uses the `@bind` value, as [Legend](@ref) does.

A pan or orbit stays where you left it until you press the reset button
in the plot's corner, double-click an empty part of the plot, or the
figure is created again. See [Pan, zoom and orbit](@ref).

Each widget knows only its own figure. To have a click in one plot
highlight the same observation in another, connect the two in Pluto
cells, as [Use selections in other cells](@ref) shows. Plots in one
figure can share a selection; see [Linked views](@ref).

## Overlapping marks

When two interactive plots overlap, the pointer reaches the one drawn on
top: on each axis, the plot you created last. Points drawn over a filled
shape, or a graph's nodes over its edges, respond when you hover them,
and the shape or edges respond everywhere else. Legend entries always
come first and pan or orbit always comes last. An interactable you pass
to `masque` for one of those plots takes that plot's place, and any
other comes after them. With `auto = false`, the order is the one you
pass them in.

A shape drawn over points covers them. Here the polygon is created
after the scatter, so with `masque(fig)` hovering a point shows the
polygon's tooltip, and you cannot click the point.

```julia
begin
    fig = Figure()
    ax = Axis(fig[1, 1])
    s = scatter!(ax, [1.0, 2.0], [1.0, 2.0]; markersize = 16)
    p = poly!(
        ax, Point2f[(0, 0), (3, 0), (3, 3), (0, 3)];
        color = (:gray, 0.3),
    )
    nothing
end
```

To reach the points, pass in your own list of the interactables you
want, with the scatter before the polygon, and add `auto = false` so
that `masque` uses your list in place of its own:

```julia
@bind sel masque(
    fig,
    [PointInteractable(ax, s), PolygonInteractable(ax, p)];
    auto = false,
)
```

Now each point responds when you hover or click it, and the polygon
still responds everywhere else. With `auto = false`, only the plots you
list are interactive, so include every plot you want to respond.

The same order applies on an `Axis3`: distance from the camera does
not decide which mark you reach. A mark on the far side of the scene
can be reached through a nearer mark created before it, and a nearer
mark can be blocked by a farther one created after it.

## Known limitations

- In a static HTML export, tooltips and highlights still work, but other
  cells do not respond to a click and the view does not pan or orbit. See
  [Static HTML export](@ref static-exports).
- The keyboard does not reach heatmap or image cells. See
  [Keyboard and screen readers](@ref accessibility-limitations).
- Some plot types are skipped on `Axis3` and `PolarAxis`, a `surface!`
  on a 2D `Axis` does not respond to the pointer, and `LScene` is not
  supported.
  [Supported plots and axes](@ref) has the full list.

If something behaves differently from what this page describes, see
[Troubleshooting](@ref).
