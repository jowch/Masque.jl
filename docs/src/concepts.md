# How Masque works

Masque adds tooltips and selection to a Makie figure you have already
made: hovering a mark shows its data, and clicking a mark, or dragging a
box or a threshold line, sends a value to your notebook through `@bind`.

```@raw html
<div class="masque-diagram-wrap">
<svg class="masque-diagram" viewBox="0 0 560 250" role="img" style="width:100%;max-width:560px;height:auto;display:block;margin:16px auto;"
     aria-label="Your notebook creates a figure and binds masque(fig) to sel, which shows the figure on the page. Hovering the figure shows a tooltip and leaves sel as it is. A click sets sel, and the cells that use sel respond.">
  <defs>
    <marker id="masque-flow-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
      <path d="M 0 1 L 10 5 L 0 9 Z" style="fill:var(--vp-c-text-2)"/>
    </marker>
  </defs>
  <g style="font-family:var(--vp-font-family-base);fill:var(--vp-c-text-1)">
    <rect x="4" y="4" width="232" height="242" rx="10" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
    <text x="120" y="30" text-anchor="middle" font-size="15" font-weight="600">Your notebook</text>
    <rect x="18" y="46" width="204" height="40" rx="6" style="fill:var(--vp-c-bg);stroke:var(--vp-c-divider)"/>
    <text x="120" y="71" text-anchor="middle" font-size="13" style="font-family:var(--vp-font-family-mono)">fig = Figure(…)</text>
    <rect x="18" y="106" width="204" height="40" rx="6" style="fill:var(--vp-c-bg);stroke:var(--vp-c-divider)"/>
    <text x="120" y="131" text-anchor="middle" font-size="13" style="font-family:var(--vp-font-family-mono)">@bind sel masque(fig)</text>
    <rect x="18" y="186" width="204" height="40" rx="6" style="fill:var(--vp-c-bg);stroke:var(--vp-c-divider)"/>
    <text x="120" y="211" text-anchor="middle" font-size="13">cells that use <tspan style="font-family:var(--vp-font-family-mono)">sel</tspan></text>
    <line x1="120" y1="86" x2="120" y2="104" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#masque-flow-arrow)"/>
    <rect x="324" y="4" width="232" height="242" rx="10" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
    <text x="440" y="30" text-anchor="middle" font-size="15" font-weight="600">The figure on the page</text>
    <rect x="344" y="46" width="192" height="110" style="fill:var(--vp-c-bg);stroke:var(--vp-c-divider)"/>
    <circle cx="372" cy="132" r="5" style="fill:var(--vp-c-text-3)"/>
    <circle cx="392" cy="96" r="5" style="fill:var(--vp-c-text-3)"/>
    <circle cx="508" cy="84" r="5" style="fill:var(--vp-c-text-3)"/>
    <circle cx="512" cy="138" r="5" style="fill:var(--vp-c-text-3)"/>
    <circle cx="450" cy="124" r="5" style="fill:var(--vp-c-brand-1)"/>
    <rect x="412" y="84" width="76" height="28" rx="4" style="fill:var(--vp-c-bg);stroke:var(--vp-c-text-3)"/>
    <text x="450" y="103" text-anchor="middle" font-size="11">x 3.1  y 2.0</text>
    <text x="440" y="186" text-anchor="middle" font-size="13">Hover shows a tooltip,</text>
    <text x="440" y="204" text-anchor="middle" font-size="13">and <tspan style="font-family:var(--vp-font-family-mono)">sel</tspan> stays as it is.</text>
    <line x1="222" y1="126" x2="322" y2="126" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#masque-flow-arrow)"/>
    <text x="272" y="118" text-anchor="middle" font-size="12" style="fill:var(--vp-c-text-2)">shows</text>
    <line x1="324" y1="206" x2="224" y2="206" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#masque-flow-arrow)"/>
    <text x="274" y="198" text-anchor="middle" font-size="12" style="fill:var(--vp-c-text-2)">a click</text>
    <text x="274" y="224" text-anchor="middle" font-size="12" style="fill:var(--vp-c-text-2)">sets <tspan style="font-family:var(--vp-font-family-mono)">sel</tspan></text>
  </g>
</svg>
</div>
```

## One figure, one widget

`masque(fig)` returns a widget: your figure with an interactive layer on
top. A figure with several axes still needs only one `masque` call.

```julia
@bind sel masque(fig)
```

On its own, `masque(fig)` makes every plot it recognizes interactive,
along with every legend and colorbar. [Plots `masque(fig)` makes interactive](@ref)
lists the plots it knows. To attach your own data to a plot, or to add
something Makie did not draw, such as a draggable threshold, pass your
own interactables after `fig`, and the other plots stay interactive. To
make only the marks you pass interactive, add `auto = false`.

## Interactables and payloads

An *interactable* tells Masque which marks respond to the pointer.
[`PointInteractable`](@ref) covers the points of a scatter,
[`RectInteractable`](@ref) covers bars, [`GridInteractable`](@ref) covers
heatmap cells, and
[`ROIInteractable`](@ref) adds a box you drag. [Constructors](@ref)
lists them all.

A *payload* is the data that belongs to one mark. To attach your data,
pass `payloads` with one entry per mark, in the order you plotted them,
as a vector of named tuples or a `DataFrame` with one row per mark:

```julia
cities = interactables(s; payloads = rows)   # rows[i] belongs to point i
```

The tooltip shows the payload, and a click returns it to Julia, so with
`pick = sel.scatter` you read `pick.city`, `pick.pop`, and so on. Without `payloads`, each mark gets
an `index` and its own data, such as `x` and `y` for a scatter point or
`x`, `low`, `high`, and `value` for a bar.

Your payloads are added to the mark's own data, so `(; city = "Lyon")`
on a scatter point gives `city`, `x`, and `y`, and `pick.index` still
says which point it is. A field you name yourself, such as your own
`x`, takes the place of the mark's. To show only some fields in the
tooltip, pass a template that names them; see [Tooltips](@ref). A
payload that isn't a named tuple, `DataFrame` row, or `Dict`, such as a
bare string, is shown as it is.

## Tooltip templates

A tooltip shows the payload of the mark under the pointer, by default as
a small table of the payload's fields. A `masque"..."` template
chooses which fields it shows and how they are formatted. A template can
use only payload fields, so to show a value you compute, add it to the
payload in Julia. See [Tooltips](@ref).

## How interactions work

Clicking a mark updates the `@bind` variable, and cells that use the
variable respond to the change. Hovering shows a tooltip and highlights
the mark without changing the variable.

| Gesture | On the figure | The `@bind` value | Cells that use it |
|---|---|---|---|
| Hover a mark | Tooltip and highlight | Unchanged | No change |
| Click a mark (or Enter / Space on a focused mark) | Mark stays highlighted | Its plot's field holds the clicked mark's event | Respond |
| Click the selected mark again (or Enter / Space on it) | Highlight clears | Its plot's field is `nothing` | Respond |
| Drag an ROI box or threshold line | Box or line moves | Unchanged while dragging | No change |
| Release the ROI or threshold | Enclosed marks highlight (with `selects`) | The box's or line's field, and with `selects` the enclosed marks | Respond |
| Pan or orbit ([`ViewInteractable`](@ref)) | The view moves | Never changes | No change |

## What the `@bind` value holds

The `@bind` value is a named tuple with one field for each thing you can
set in the figure: each plot that takes clicks, and each threshold or box
you pass. A field is named after its plot, the same name the plot's
events carry as `pick.layer`, so a figure with a scatter and a bar plot
gives `sel.scatter` and `sel.bars`, and a second scatter is
`sel.scatter_2`. [What `masque(fig)` builds](@ref) lists the names. A
figure with only one plot still gives a named tuple, `sel.scatter`.

A plot's field starts as `nothing`. After a click it is an *event*, a
small struct whose fields you read directly. A clicked mark's event has
the payload's fields, such as `pick.city`, along with `pick.layer`, the
plot you clicked, and `pick.index`, the mark's position in your data.
The event indexes your data too: `xs[pick]` is that mark's value and
`df[pick, :]` is its row. Clicking another mark of the same plot
replaces the event, and clicking the selected mark again, clicking empty
space in its axis, or pressing Escape sets the field back to `nothing`.
Each plot keeps its own pick, so clicking a bar leaves `sel.scatter` as
it was. To hold several marks of one plot, see [Select several marks](@ref).

A threshold or a box always has a value: its field starts at the line's
`value` or the box's `bounds`, and changes when you release it. A box
with `selects` also fills the field of the plot it selects from, which
starts with the marks inside the box. To start with marks selected, see
[Selection](@ref).

| Interaction | The field holds | Read it as |
|---|---|---|
| Click a point, bar, polygon, or text label | [`ElementEvent`](@ref) | `pick.index`, payload fields; `xs[pick]` |
| Click a legend entry | [`LegendEvent`](@ref) | `pick.label` |
| Release an ROI with `selects` over points | `Vector{ElementEvent}` | one event per enclosed point; `[]` when empty |
| Click a heatmap or image cell | [`GridCellEvent`](@ref) | `pick.i`, `pick.j`, `pick.value`; `A[pick]` |
| Click cells of a heatmap built with `select = :many` | [`GridSelection`](@ref) | `A[sel]`, `findall(sel)`, `sel.mask` |
| Release an ROI with `selects` over a grid | [`GridWindowEvent`](@ref) | `win.i1:win.i2`, `win.j1:win.j2`; `A[win]` |
| Release an ROI | [`BoundsEvent`](@ref) | `box.xmin`, `box.xmax`, `box.ymin`, `box.ymax` |
| Click an axis ([`AxisInteractable`](@ref)) | [`AxisEvent`](@ref) | `pick.x`, `pick.y` |
| Click a colorbar | [`ColorbarEvent`](@ref) | `pick.value` |
| Release a threshold line | [`ThresholdEvent`](@ref) | `pick.value` |

Hovering a line shows its tooltip, but a click on it changes nothing,
not even the other picks, until you name the line in `bind`, as below.
A click then picks the point you plotted nearest it; see [What each mark returns](@ref).

### Choose the fields with `bind`

To make the value one plot's pick, with no named tuple around it, pass
that plot as `bind`. Here `s` is what `scatter!` returned:

```julia
@bind pick masque(fig; bind = s)
```

`pick` is now `nothing` or an [`ElementEvent`](@ref), and the other
plots in the figure still show their tooltips but take no clicks. The
same works for a threshold or a box: with
`cutoff = ThresholdInteractable(ax; value = 0.5)`, `bind = cutoff` makes
the value the line's [`ThresholdEvent`](@ref).

To keep several fields under their usual names, pass a tuple, as in
`bind = (s, cutoff)`, which gives `sel.scatter` and `sel.threshold`. To
name the fields yourself, pass a named tuple. Both take the plots
`scatter!` and the like return, or the interactables you pass:

```julia
@bind sel masque(fig; bind = (left = s1, right = s2))
```

Then `sel.left` and `sel.right` each hold their plot's pick, and the
events say `:left` or `:right` in `pick.layer`. A named tuple passed
after `fig` names interactables the same way, so
`masque(fig, (cutoff = ThresholdInteractable(ax; value = 0.5),))` gives
`sel.cutoff`. Giving one plot two different names raises an
`ArgumentError`.

Next: [Tooltips](@ref) to change what a tooltip says, or
[Selection](@ref) for what a click selects and how to keep it.
