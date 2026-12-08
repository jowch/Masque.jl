# Upgrading

Each section lists what changed between two minor versions in a way your
notebook can notice, and what to write instead. Patch releases never
break a call. The
[changelog](https://github.com/jowch/Masque.jl/blob/main/CHANGELOG.md)
has every change.

## From 0.5 to 0.6

In Masque 0.6, a [`boxplot!`](plots/boxplot.md) responds on its
whiskers and outliers as well as its boxes, so it has three parts, each
under the plot's id in the `@bind` value, as a `stem!` has two. Read a
box click one level deeper, and name the part a list of payloads or a
tooltip template is for:

| 0.5 | 0.6 |
|---|---|
| `sel.boxplot.median` | `sel.boxplot.box.median`, and `sel.boxplot.outliers` beside it |
| `sel.boxplot === nothing`: no box picked | `sel.boxplot.box === nothing` (`sel.boxplot` itself is never `nothing` now) |
| `masque(fig; bind = b)`: `pick` is the box's event | `pick.box`, `pick.whiskers`, `pick.outliers` |
| `interactables(b; payloads = rows)` | `interactables(b; payloads = (box = rows,))` |
| `interactables(b; tooltip = masque"…$(median)…")` | `interactables(b; tooltip = (box = masque"…$(median)…",))`: a plain template now reaches the whiskers and outliers too, which have no `median` |
| a raincloud's box: `sel.boxplot`, `payloads = (boxplot = rows,)` | `sel.boxplot.box`, `payloads = (boxplot = (box = rows,),)` |
| a [`PointInteractable`](@ref) at the outliers' positions | not needed: hovering an outlier shows its value and its `row` |

On Julia 1.12 and later, the old reads fail with an error that says
where the field went. The exception is
`sel.boxplot === nothing`, which is now always `false`; check
`sel.boxplot.box` instead.

On a plot with `select = :many`, Alt-drag (Option-drag on a Mac) now
draws a box that takes marks out of the selection. To add with a box
where you used Alt, hold Cmd (on a Mac) or Ctrl (elsewhere), which now
adds even when the box starts on a selected mark:

| 0.5 | 0.6 |
|---|---|
| Alt-drag adds | Cmd-drag or Ctrl-drag adds; Alt-drag takes out |
| Cmd-drag or Ctrl-drag from a selected mark takes out | it adds; use Alt-drag to take out |

A box that takes marks out shows a minus before you let go. If you take
out marks by mistake, Cmd-Z or Ctrl-Z, or the Clear button's Undo, puts
them back. See [Select several marks](@ref).

## From 0.4 to 0.5

In Masque 0.5, a plot with a [`ViewInteractable`](@ref) no longer takes
the page's scroll. Scrolling over the plot scrolls the page instead of
zooming. To zoom, hold Ctrl (Cmd on a Mac) while scrolling; a trackpad
pinch zooms too. To zoom on a plain scroll as 0.4 did, pass
`wheel = :always`:

| 0.4 | 0.5 |
|---|---|
| `ViewInteractable(ax)`: scroll zooms | `ViewInteractable(ax)`: Ctrl+scroll zooms, scroll moves the page; `ViewInteractable(ax; wheel = :always)`: scroll zooms |
| scroll zoom turned off in Makie, the wheel zooms anyway | the wheel does not zoom; pass `wheel = :modifier` or `:always` to zoom |

On a touch screen, one finger on the plot scrolls the page too, where
in 0.4 it panned or turned the view. Drag with two fingers to pan or
turn it, and pinch to zoom:

| 0.4 | 0.5 |
|---|---|
| one finger pans or turns the view, the page can't scroll past it | one finger scrolls the page; two fingers pan or turn, a pinch zooms |

Scroll zoom counts as turned off in Makie after
`deregister_interaction!(ax, :scrollzoom)` or
`deactivate_interaction!(ax, :scrollzoom)`, or with both `xzoomlock`
and `yzoomlock` set. See [Pan and zoom a 2D axis](@ref).

On an `Axis3`, a click on a line named in `bind` picks the point you
plotted nearest the click, as it does on a 2D `Axis`. In 0.4 it picked
the whole line, and `pick.index` said which line. Now `pick.index` is the point's
position in your data and `pick.line` says which line it is on, so code
that read the line from `pick.index` reads `pick.line` instead.
`selected=` indices on such a line name points too. A `stairs!` on an
`Axis3` is still picked whole. See [What each mark returns](@ref).

| 0.4 | 0.5 |
|---|---|
| `pick.index`: the line clicked | `pick.line`: the line clicked; `pick.index`: the point on it |
| `selected = (path = [2],)`: the second line of `path` | `selected = (path = [2],)`: the second point of `path` |

## From 0.3 to 0.4

Masque 0.4 changes two things a 0.3 notebook can notice, besides
removing the `tooltip_*` keywords (see
[From 0.2 to 0.3: tooltip keywords](@ref)):

- On a plot built with `select = :many`, a plain click adds the mark to
  the selection, or takes it out when it is already selected, where it
  used to replace the selection. A box drawn by dragging adds too. A
  click on an empty part of the plot keeps the selection, where it used
  to clear it; to start over, press Escape. See
  [Select several marks](@ref).
- A `Slider`, `Toggle`, `Checkbox`, `IntervalSlider` or `Menu` laid out
  in the figure but left out of the `masque` call raises an
  `ArgumentError`, where 0.3.1 warned. Name it, as in
  `masque(fig, (freq = sl,))`, or take it out of the figure. See
  [Name every control](@ref).

## From 0.2 to 0.3: the `@bind` value

In Masque 0.3, the `@bind` value is a named tuple with one field for
each plot that takes clicks and each threshold or box, named after it,
so every notebook that reads it changes:

| 0.2 | 0.3 |
|---|---|
| `@bind sel masque(fig)`, then `sel.index` | `sel.scatter.index`, or `@bind sel masque(fig; bind = s)` to keep `sel.index` |
| `@bind level masque(fig, thr)`, then `level.value` | `level.threshold.value`, or `bind = thr` to keep `level.value` |
| `@bind picks masque(fig, pts, roi)`, the points inside | `picks.scatter` for the points and `picks.roi` for the box, or `bind = s` for the points alone |
| a click on a line gives its event | a line only shows its tooltip until you name it in `bind` |
| `selected = [1, 3]` highlights two marks | one index per plot: `selected = (scatter = 1,)` |
| one threshold, box, or colorbar per widget | as many as you like, each in its own field |

Clicking one plot no longer clears another plot's selection, and a box
with `selects` starts with the marks inside its `bounds`. See
[What the `@bind` value holds](@ref).

## From 0.2 to 0.3: tooltip keywords

Masque 0.3 groups the tooltip style keywords into one `tooltipstyle`
keyword, the way `overlaystyle` groups the overlay's. The old keywords
showed a warning in 0.3 and were removed in 0.4; passing one now raises
an error that names the replacement:

| 0.2 | 0.3 |
|---|---|
| `masque(fig; tooltip_bg = :black, tooltip_color = :white)` | `masque(fig; tooltipstyle = (; bg = :black, color = :white))` |
| `tooltip_accent`, `tooltip_font`, `tooltip_font_size`, `tooltip_radius`, `tooltip_caret` | the `tooltipstyle` keys `accent`, `font`, `font_size`, `radius`, `caret` |

`tooltip_sigdigits` stays a keyword of its own. See [Tooltip styling](@ref).

## From 0.1 to 0.2

Masque 0.2 renamed or reshaped a few calls. 0.2 still ran the old forms
with a warning; 0.3 removed them, so each one now fails with a
`MethodError` ("no method matching …"), or an `UndefVarError` for
`auto_interactables`. Use the new form instead:

| Removed in 0.3 | Use instead |
|---|---|
| `auto_interactables(fig)` | `interactables(fig)` |
| `RectInteractable(ax; grid = (xedges, yedges, values))` | `GridInteractable(ax, xedges, yedges, values)` |
| `RectInteractable(ax, hm)` for a heatmap or image | `GridInteractable(ax, hm)` |
| `RectInteractable(ax; rects = rects)` | `RectInteractable(ax, rects)` |
| `RegionInteractable(ax; regions = regions, payloads)` | `RegionInteractable(ax, regions; payloads)` |
| `masque(fig; backend = CairoBackend(; max_width))` | `masque(fig; backend = :cairo, max_width)` |
| `masque(fig; backend = WebGLBackend(; px_per_unit, max_width))` | `masque(fig; backend = :webgl, px_per_unit, max_width)` |

Four changes have no old form to fall back on:

- `masque(fig, xs...)` now keeps the plots' own hover and click and
  adds `xs` to them. Add `auto = false` to overlay only what you pass,
  as in 0.1.
- On a categorical or date axis, a mark's default `x` and `y` are now
  the label or date as text, not a number.
- A heatmap or image layer is a `GridInteractable`, so code that checks
  `isa RectInteractable` for one needs the new type.
- If you wrote your own backend, its `_ppu`, `context`, and
  `make_widget` methods take `max_width` as a new last argument.

Next: [Troubleshooting](@ref) for errors and their fixes.
