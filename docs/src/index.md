```@raw html
---
layout: home

hero:
  name: Masque.jl
  text: Your Makie plots in Pluto, ready to hover and click
  tagline: Tooltips, click and box selection, and Makie sliders and menus for CairoMakie and WGLMakie. What the reader selects comes back to your notebook as a variable.
  actions:
    - theme: brand
      text: Get started
      link: /getting-started
    - theme: alt
      text: See the examples
      link: /gallery
    - theme: alt
      text: GitHub
      link: https://github.com/jowch/Masque.jl

features:
  - title: Tooltips you write
    details: Hover over a point, line, bar, heatmap cell or polygon to see its data.
    link: /tooltips
  - title: Selections as a variable
    details: Click or box-select marks, and the cells that use the variable respond.
    link: /selection
  - title: Widgets in the figure
    details: Makie sliders, toggles and menus work in the notebook, in the same variable.
    link: /widgets
  - title: No server
    details: An exported notebook keeps its tooltips and highlights, with no Julia running.
    link: /publish
---
```

## [Make a figure interactive](@id home-start)

In a Pluto notebook, create a Makie figure as usual, pass it to `masque`,
and bind the result to a variable, each block in its own cell:

```julia
using Masque, CairoMakie
```

```julia
fig, ax, s = scatter(rand(20), rand(20));
```

```julia
@bind sel masque(fig)
```

Hover over a point to see its data. Click it, and `sel.scatter` holds
that point, so cells that use `sel` respond. [Getting started](@ref)
walks through it.

## [Tooltips](@id home-tooltips)

```@raw html
<img class="masque-loop" src="./assets/home/hover.webp" width="1168" height="768"
     alt="Hovering over a star shows its name, spectral type, and distance">
```

Hover over a point, bar, heatmap cell, or polygon to see its data in a
tooltip. You choose what the tooltip says. See [Tooltips](@ref).

## Select marks

```@raw html
<video class="masque-loop" src="./assets/selection-many.mp4" width="1448" height="804"
       muted loop playsinline autoplay
       aria-label="Clicking three cities selects them, clicking one again takes it out, and dragging a box adds two more"></video>
```

Click a mark to send it to your notebook. With `select = :many`, each
click adds a mark, and dragging a box selects every mark inside it.
Ctrl-Z (Cmd-Z on a Mac) takes back the last change. See
[What each mark returns](@ref) and [Selection](@ref).

## [Build a widget](@id home-widgets)

```@raw html
<div class="masque-embed-wrap">
<iframe id="masque-home-controls" data-masque-embed="controls_wave" data-masque-segment="widget" title="A sine curve with a frequency slider and a dotted-line toggle. Moving either redraws the curve." style="width:100%;--masque-h:620px;border:0;background:transparent;overflow:hidden;" scrolling="no" loading="lazy"></iframe>
</div>
```

Lay out a Makie slider, toggle, or menu in the figure, and it works in
the notebook next to the marks you can select, all in one `@bind` value.
With `onchange`, the figure redraws as the reader moves a control,
without running the cell again. [Build a widget](@ref) walks through
one that labels points into classes.

## [Pan, zoom and orbit](@id home-pan-orbit)

```@raw html
<video class="masque-loop" src="./assets/home/orbit.mp4" width="1456" height="828"
       muted loop playsinline autoplay
       aria-label="Dragging the pointer on an Axis3 trefoil knot in a Pluto cell orbits the camera"></video>
```

Drag a 2D axis to pan, or an `Axis3` to orbit, and Ctrl+scroll
(Cmd+scroll on a Mac) to zoom either. See [Pan, zoom and orbit](@ref).

## Highlight from the legend

```@raw html
<img class="masque-loop" src="./assets/home/legend.webp" width="1188" height="878"
     alt="Clicking a species in the legend keeps that class and fades the others">
```

Click a legend entry to keep the points it labels and fade the rest,
and the entry goes to your notebook. See [Legend](@ref).

## [Publish outside Pluto](@id home-publish)

Tooltips and highlights keep working in a static HTML export of your
notebook, like the figure below: hover over a borough to try it. See
[Publish outside Pluto](@ref).

```@raw html
<div class="masque-embed-wrap">
<iframe id="masque-home-export" data-masque-embed="home_export" title="New York City boroughs. Hover a borough to see its name." style="width:100%;--masque-h:520px;border:0;background:transparent;overflow:hidden;" scrolling="no" loading="lazy"></iframe>
</div>
```

## [Backends](@id home-backends)

Masque works with CairoMakie and WGLMakie. See [Backends](@ref) to
choose between them.

Next: [Getting started](@ref) installs Masque and makes a first figure
interactive.
