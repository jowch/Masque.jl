# Build a widget

A figure with a few named plots and controls, passed to one `masque`
call, becomes a small tool: the reader clicks, selects and chooses, and
other cells get one value that holds all of it. By the end of this
section you can build one that labels points into classes:

```@raw html
<video class="masque-guide-clip" id="masque-widgets-classes-clip" src="./assets/widgets-classes.mp4" width="1448" height="1028" title="Labeling three points good, switching the menu to bad and boxing a group of points, labeling one point unsure, then clicking a good point to take its label off, with CairoMakie"
       poster="./assets/widgets-classes-poster.webp" controls muted loop playsinline preload="none"
       style="width:100%;max-width:640px;height:auto;border:0;background:transparent;"></video>
```

Its code is on [Label points into classes](@ref), the last page of this
section, once the pages before it have shown each part.

## Name each part

Name each plot and each control in one named tuple, and the names
become the fields of the value. The example below has two plots:

```@raw html
<div class="masque-embed-wrap">
<iframe id="masque-widgets-value" data-masque-embed="widgets_value" title="A scatter of samples and a bar chart of batches. Click a point and a bar, and the readout names both." style="width:100%;--masque-h:780px;border:0;background:transparent;overflow:hidden;" scrolling="no" loading="lazy"></iframe>
</div>
```

```@eval
Main.masque_fallback("widgets_value")
```

[What the `@bind` value holds](@ref) lists what each kind of field
holds, and [Choose the fields with `bind`](@ref) shows how to keep a
field out of the value.

## Add each click to the selection

A widget that builds something up, such as a set of labeled points,
needs every click to add to what the reader has already selected
rather than replace it. Pass the plot with `select = :many`, as
[Select several marks](@ref) describes:

```julia
@bind w masque(fig, (pts = interactables(sc; select = :many),))
```

## Put the controls in the figure

A widget often needs a setting next to the plot, such as which class a
click assigns or how strongly to smooth a curve. If the `masque` cell
reads a slider or menu from another cell, changing it runs the `masque`
cell again, and the reader loses the selection. To keep it, lay out
Makie's own `Menu`, `Slider` or `Toggle` in the figure and name it in the
same named tuple:

```julia
class = Menu(fig[2, 1]; options = ["good", "bad", "unsure"])
@bind w masque(
    fig,
    (
        class = class,
        pts = interactables(sc; select = :many),
    ),
)
```

`w.class` is then the option chosen, and changing it leaves the selection as
it was. [Sliders, toggles and menus](@ref) lists the controls you can use.

### [Keep the axis at full size](@id widgets-tell-size)

Some controls set the height of their row and the width of their column
to their own size, as other Makie blocks do: a `Toggle`, a `RadioGroup`,
a `CheckboxGroup`, a `Menu` beside the axis, and any control you give a
fixed `width` or `height`. The axis in that row or column then shrinks to
the size of the control. Pass `tellwidth = false` to a control below the
axis and `tellheight = false` to one beside it:

```julia
class = Menu(
    fig[2, 1];
    options = ["good", "bad", "unsure"],
    width = 160,
    tellwidth = false,
)
scale = RadioGroup(
    fig[1, 2];
    options = ["linear", "log"],
    tellheight = false,
)
```

The axis then keeps its full size, and each control sits centered next
to it.
[Makie's layout tutorial](https://docs.makie.org/stable/tutorials/layout-tutorial)
explains both keywords.

## Where to go next

[Update the figure](@ref) changes the plots each time the reader clicks
or moves a control, without running the cell again. After it,
[Sliders, toggles and menus](@ref) lists the controls, and
[Label points into classes](@ref) builds the widget in the clip above.
