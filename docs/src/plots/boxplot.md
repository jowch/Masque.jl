# `boxplot!`

A `boxplot!` plot draws three parts, and `masque(fig)` makes each respond
on its own: the boxes, under the name `box`, the whiskers, under
`whiskers`, and the outlier points, under `outliers`. Hovering a box
shows its category and quartiles, a whisker shows how far it reaches,
and an outlier shows its value. A click on a box or an outlier sends
it to your notebook. Hover the boxes, whiskers and outliers below, then
click one:

```@raw html
<div class="masque-embed-wrap">
<iframe id="masque-plots-boxplot-default" data-masque-embed="plots_boxplot" data-masque-segment="default" title="Box plots of trip times on three routes. Hover a box, a whisker or an outlier, or click one to see what it returns." style="width:100%;--masque-h:860px;border:0;background:transparent;overflow:hidden;" scrolling="no" loading="lazy"></iframe>
</div>
```

```@eval
Main.masque_fallback("plots_boxplot"; segment = "default")
```

## What a click returns

With the plot as `bind`, `pick` holds one field per part: `pick.box`,
`pick.whiskers` and `pick.outliers`, each `nothing` until you click
there. With `@bind sel masque(fig)`, a click on a box is
`sel.boxplot.box` and one on an outlier `sel.boxplot.outliers`; a
whisker shows its tooltip but takes a click only when you name the plot
in `bind`, as a line does. Each is an [`ElementEvent`](@ref):

| Part | One mark is | Fields |
|---|---|---|
| `box` | one box, left to right | `index`, the box's place from the left; `x`, where it sits on the axis, such as `2` for Route B (`y` for a horizontal box); `q1`, `median`, `q3`, its lower edge, middle line and upper edge |
| `whiskers` | one whisker, the lower and then the upper one of each box, left to right | `index`; `x` as for its box; `low` and `high`, the two ends of the whisker, so the lower whisker of a box runs from its `low` up to the box's `q1` |
| `outliers` | one outlier, box by box, in the order of your data within a box | `index`; `x`, the outlier's box, and `y`, its value (swapped for a horizontal box); `row`, its place in the data you passed, so `minutes[pick.outliers.row]` is its value |

## Show your own data

To show more than Masque gives each part, key `payloads` by the part's
name, with one entry per mark in the order the table gives, and give
that part a tooltip template that uses its fields. Here each box gets
its route's name and number of stops, and each outlier names its trip
from its `row`:

```@raw html
<div class="masque-embed-wrap">
<iframe id="masque-plots-boxplot-data" data-masque-embed="plots_boxplot" data-masque-segment="data" title="The same boxes with a tooltip giving each route, its stops and its median, and each outlier its trip." style="width:100%;--masque-h:600px;border:0;background:transparent;overflow:hidden;" scrolling="no" loading="lazy"></iframe>
</div>
```

```@eval
Main.masque_fallback("plots_boxplot"; segment = "data")
```

A part you leave out keeps its own payloads and tooltip.
[Plots with several parts](@ref) says more about plots like this one,
and [Tooltips](@ref) lists what a template can do.

## Supported axes

`boxplot!` works on a 2D `Axis`. On an `Axis3` or a `PolarAxis`, it is
skipped with a warning.

## Where to go next

A `rainclouds!` plot draws a box with the data points and a violin; see
[`rainclouds!`](rainclouds.md).
