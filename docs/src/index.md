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

## [Try it](@id home-try)

Each block below is a cell of a Pluto notebook. Hover over a fruit, then
click it:

```@raw html
<div class="masque-embed-wrap">
<iframe id="masque-home-try" data-masque-embed="home_try" title="A notebook with a scatter of six fruits by sugar and calories. Hover a fruit to see its name, and click it to name it in the last cell." style="width:100%;--masque-h:1100px;border:0;background:transparent;overflow:hidden;" scrolling="no"></iframe>
</div>
```

```@eval
Main.masque_fallback("home_try")
```

`masque` takes the figure you already made, and `sel` holds what the
reader clicks. `sel.scatter` also indexes your data, as `kcal[sel.scatter]`
does above. [Getting started](@ref) walks through it.

## [Tooltips](@id home-tooltips)

```@raw html
<picture>
  <source srcset="./assets/home/hover-still.webp" media="(prefers-reduced-motion: reduce)">
  <img class="masque-loop" src="./assets/home/hover.webp" width="1168" height="768" loading="lazy"
       alt="Hovering over a star shows its name, spectral type, and distance">
</picture>
```

Hover over a point, bar, heatmap cell, or polygon to see its data in a
tooltip. You choose what the tooltip says. See [Tooltips](@ref).

## Selections in your notebook

```@raw html
<video class="masque-loop" src="./assets/selection-many.mp4" width="1448" height="804"
       poster="./assets/home/selection-many-poster.webp" muted loop playsinline preload="none" disablepictureinpicture disableremoteplayback
       aria-label="Clicking three cities selects them, clicking one again takes it out, and dragging a box adds two more"></video>
```

Click a mark, or click a legend entry to select a whole series, and the
selection is a variable in your notebook: the cells that use it
respond. With `select = :many`, clicks add up and Cmd-drag or
Ctrl-drag selects every mark in a box. Ctrl-Z (Cmd-Z on a Mac) takes back the last
change. See [Selection](@ref) and [Legend](@ref).

## [Widgets in the figure](@id home-widgets)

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

## [Publish without a server](@id home-publish)

Tooltips and highlights keep working in a static HTML export of your
notebook, like the figure below: hover over a borough to try it. See
[Publish outside Pluto](@ref).

```@raw html
<div class="masque-embed-wrap">
<iframe id="masque-home-export" data-masque-embed="home_export" title="New York City boroughs. Hover a borough to see its name." style="width:100%;--masque-h:520px;border:0;background:transparent;overflow:hidden;" scrolling="no" loading="lazy"></iframe>
</div>
```

## Plots you already make

`masque(fig)` works on more than 40 Makie plot types with no setup, and
each has a page with what a click returns and how to show your own
data. See [Plot types](plots.md).

```@raw html
<div class="masque-gallery">
<a class="masque-gallery-card" href="plots/scatter">
  <img loading="lazy" alt="Homes by size and price, with one marker selected" src="./assets/gallery/scatter.png">
  <span>scatter!</span>
</a>
<a class="masque-gallery-card" href="plots/heatmap">
  <img loading="lazy" alt="A heatmap of shop visits by weekday and hour, with one cell selected" src="./assets/gallery/heatmap.png">
  <span>heatmap!</span>
</a>
<a class="masque-gallery-card" href="plots/violin">
  <img loading="lazy" alt="Three violins of penguin weight, with the middle one selected" src="./assets/gallery/violin.png">
  <span>violin!</span>
</a>
<a class="masque-gallery-card" href="plots/surface">
  <img loading="lazy" alt="A 3D surface of two hills, with the pointer's tooltip showing the height near the top" src="./assets/gallery/surface.png">
  <span>surface!</span>
</a>
</div>
```

## More features

- [Pan, zoom and orbit](@ref) a 2D axis or an `Axis3`, with either backend.
- [Keyboard and screen readers](@ref): Tab to a plot, move between its marks with the arrow keys, and select one with Enter.
- [CairoMakie and WGLMakie](@ref Backends), with the same `masque` call and `@bind` value.

Next: [Getting started](@ref) installs Masque and makes a first figure
interactive.
