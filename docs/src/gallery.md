# Examples

Each example is a small notebook you can copy, with its code below it.
Hover over a figure, click a mark, or drag a box, and the cells below it
respond. [Examples on this site](@ref this-site) says how the examples
work without Julia running.

## Analyses

A click or a box feeds the next step of an analysis.

```@raw html
<div class="masque-gallery">
<a class="masque-gallery-card" href="gallery/cluster">
  <img alt="A scatter of two clusters with a box and a comparison histogram" src="./assets/gallery/cluster.png">
  <span>Compare a cluster</span>
</a>
<a class="masque-gallery-card" href="gallery/threshold">
  <img alt="A picture of bright cells with the ones above a cutoff in red, beside its brightness histogram and the cutoff line" src="./assets/gallery/threshold.png">
  <span>Threshold a mask</span>
</a>
<a class="masque-gallery-card" href="gallery/segmentation">
  <img alt="A picture of bright cells, with three objects that are cells stuck together outlined as selected" src="./assets/gallery/segmentation.png">
  <span>Annotate a segmentation</span>
</a>
<a class="masque-gallery-card" href="gallery/linked">
  <img alt="Two scatters of the same cars, with the heaviest cars selected on both" src="./assets/gallery/linked.png">
  <span>Filter one plot from another</span>
</a>
<a class="masque-gallery-card" href="gallery/heatmap-trace">
  <img alt="A heatmap of daily temperature by station, with one cell selected and its tooltip showing" src="./assets/gallery/heatmap-trace.png">
  <span>From a heatmap cell to its trace</span>
</a>
<a class="masque-gallery-card" href="gallery/boxselect">
  <img alt="A two-group scatter with a selection box" src="./assets/gallery/boxselect.png">
  <span>Summarize the points in a box</span>
</a>
<a class="masque-gallery-card" href="gallery/image">
  <img alt="An RGB image with a region box" src="./assets/gallery/image.png">
  <span>Measure a region of an image</span>
</a>
</div>
```

## Plot types

Each of these plots has its own page: what a click returns, how to show
your own data in the tooltip, and the options that plot has. [All plot
types](plots.md) lists every plot that has a page.

```@raw html
<div class="masque-gallery">
<a class="masque-gallery-card" href="plots/scatter">
  <img alt="Homes by size and price, with one marker selected" src="./assets/gallery/scatter.png">
  <span>scatter!</span>
</a>
<a class="masque-gallery-card" href="plots/meshscatter">
  <img alt="Spheres scattered on a plane, with one sphere selected" src="./assets/gallery/meshscatter.png">
  <span>meshscatter!</span>
</a>
<a class="masque-gallery-card" href="plots/text">
  <img alt="City names placed by longitude and latitude, with Berlin selected" src="./assets/gallery/text.png">
  <span>text!</span>
</a>
<a class="masque-gallery-card" href="plots/annotation">
  <img alt="Visitors by year with two notes, with the pandemic note selected" src="./assets/gallery/annotation.png">
  <span>annotation!</span>
</a>
<a class="masque-gallery-card" href="plots/violin">
  <img alt="Three violins of penguin weight, with the middle one selected" src="./assets/gallery/violin.png">
  <span>violin!</span>
</a>
<a class="masque-gallery-card" href="plots/boxplot">
  <img alt="Three box plots of travel time, with the middle box selected" src="./assets/gallery/boxplot.png">
  <span>boxplot!</span>
</a>
<a class="masque-gallery-card" href="plots/rainclouds">
  <img alt="Two rainclouds of scores, with the pointer's tooltip showing a box's quartiles" src="./assets/gallery/rainclouds.png">
  <span>rainclouds!</span>
</a>
<a class="masque-gallery-card" href="plots/density">
  <img alt="Two overlapping height densities, with the blue one selected" src="./assets/gallery/density.png">
  <span>density!</span>
</a>
<a class="masque-gallery-card" href="plots/qqplot">
  <img alt="A normal Q-Q plot of wait times, with the highest point selected" src="./assets/gallery/qqplot.png">
  <span>qqplot!</span>
</a>
<a class="masque-gallery-card" href="plots/barplot">
  <img alt="Four bars of crates sold, with the apples bar selected" src="./assets/gallery/barplot.png">
  <span>barplot!</span>
</a>
<a class="masque-gallery-card" href="plots/hist">
  <img alt="A histogram of heights, with one bin selected" src="./assets/gallery/hist.png">
  <span>hist!</span>
</a>
<a class="masque-gallery-card" href="plots/waterfall">
  <img alt="A waterfall of income and costs, with the wages bar selected" src="./assets/gallery/waterfall.png">
  <span>waterfall!</span>
</a>
<a class="masque-gallery-card" href="plots/crossbar">
  <img alt="Four crossbars of response by dose, with the 10 mg one selected" src="./assets/gallery/crossbar.png">
  <span>crossbar!</span>
</a>
<a class="masque-gallery-card" href="plots/hspan">
  <img alt="A price line with two shaded spans, the first one selected" src="./assets/gallery/hspan.png">
  <span>hspan! / vspan!</span>
</a>
<a class="masque-gallery-card" href="plots/lines">
  <img alt="Daily temperature in two cities, with the warmest hour selected" src="./assets/gallery/lines.png">
  <span>lines!</span>
</a>
<a class="masque-gallery-card" href="plots/series">
  <img alt="Weekly sales of three products, with one week of one product selected" src="./assets/gallery/series.png">
  <span>series!</span>
</a>
<a class="masque-gallery-card" href="plots/stairs">
  <img alt="Staff on shift by day as a staircase, with one step selected" src="./assets/gallery/stairs.png">
  <span>stairs!</span>
</a>
<a class="masque-gallery-card" href="plots/scatterlines">
  <img alt="Visitors by month as points joined by a line, with the busiest month selected" src="./assets/gallery/scatterlines.png">
  <span>scatterlines!</span>
</a>
<a class="masque-gallery-card" href="plots/ecdfplot">
  <img alt="The cumulative share of trains by delay, with one step selected" src="./assets/gallery/ecdfplot.png">
  <span>ecdfplot!</span>
</a>
<a class="masque-gallery-card" href="plots/contour">
  <img alt="Contours of a hill's height, with a point on the outer contour selected" src="./assets/gallery/contour.png">
  <span>contour!</span>
</a>
<a class="masque-gallery-card" href="plots/arc">
  <img alt="Two arcs, an inner half circle and an outer quarter, with a point on the outer arc selected" src="./assets/gallery/arc.png">
  <span>arc!</span>
</a>
<a class="masque-gallery-card" href="plots/heatmap">
  <img alt="A heatmap of shop visits by weekday and hour, with one cell selected" src="./assets/gallery/heatmap.png">
  <span>heatmap! / image!</span>
</a>
<a class="masque-gallery-card" href="plots/contourf">
  <img alt="Filled contours of two hills, with the top of the higher hill selected" src="./assets/gallery/contourf.png">
  <span>contourf!</span>
</a>
<a class="masque-gallery-card" href="plots/hexbin">
  <img alt="A hexbin of height and weight, with one hexagon selected" src="./assets/gallery/hexbin.png">
  <span>hexbin!</span>
</a>
<a class="masque-gallery-card" href="plots/datashader">
  <img alt="A ring of points drawn with datashader, with the pointer's tooltip showing a pixel's count" src="./assets/gallery/datashader.png">
  <span>datashader!</span>
</a>
<a class="masque-gallery-card" href="plots/spy">
  <img alt="The nonzero entries of a 20 by 20 matrix, with one entry selected" src="./assets/gallery/spy.png">
  <span>spy!</span>
</a>
<a class="masque-gallery-card" href="plots/points3d">
  <img alt="A 3D scatter of response by dose and age, with one marker selected" src="./assets/gallery/points3d.png">
  <span>3D scatter! / lines!</span>
</a>
<a class="masque-gallery-card" href="plots/surface">
  <img alt="A 3D surface of two hills, with the pointer's tooltip showing the height near the top" src="./assets/gallery/surface.png">
  <span>surface!</span>
</a>
<a class="masque-gallery-card" href="plots/arrows3d">
  <img alt="Nine arrows in 3D, with one arrow selected" src="./assets/gallery/arrows3d.png">
  <span>arrows3d!</span>
</a>
<a class="masque-gallery-card" href="plots/wireframe">
  <img alt="A hill drawn as a wireframe, with one edge selected" src="./assets/gallery/wireframe.png">
  <span>wireframe!</span>
</a>
<a class="masque-gallery-card" href="plots/streamplot">
  <img alt="A swirling streamplot, with one arrowhead selected" src="./assets/gallery/streamplot.png">
  <span>streamplot!</span>
</a>
<a class="masque-gallery-card" href="plots/linesegments">
  <img alt="A project schedule drawn as segments, with the build task selected" src="./assets/gallery/linesegments.png">
  <span>linesegments!</span>
</a>
<a class="masque-gallery-card" href="plots/errorbars">
  <img alt="Mean response at five doses with error bars, with the 10 mg bar selected" src="./assets/gallery/errorbars.png">
  <span>errorbars!</span>
</a>
<a class="masque-gallery-card" href="plots/rangebars">
  <img alt="Monthly temperature ranges, with April selected" src="./assets/gallery/rangebars.png">
  <span>rangebars!</span>
</a>
<a class="masque-gallery-card" href="plots/hlines">
  <img alt="Daily load with two horizontal limits and two event lines, with the upper limit selected" src="./assets/gallery/hlines.png">
  <span>hlines! / vlines!</span>
</a>
<a class="masque-gallery-card" href="plots/ablines">
  <img alt="Points with a fitted line and the line y = x, with the fitted line selected" src="./assets/gallery/ablines.png">
  <span>ablines!</span>
</a>
<a class="masque-gallery-card" href="plots/arrows2d">
  <img alt="A field of arrows, with one arrow selected" src="./assets/gallery/arrows2d.png">
  <span>arrows2d!</span>
</a>
<a class="masque-gallery-card" href="plots/stem">
  <img alt="A decaying signal drawn as stems, with one point selected" src="./assets/gallery/stem.png">
  <span>stem!</span>
</a>
<a class="masque-gallery-card" href="plots/poly">
  <img alt="Four fields drawn as polygons, with the barley field selected" src="./assets/gallery/poly.png">
  <span>poly!</span>
</a>
<a class="masque-gallery-card" href="plots/band">
  <img alt="Two forecast bands, with the blue one selected" src="./assets/gallery/band.png">
  <span>band!</span>
</a>
<a class="masque-gallery-card" href="plots/pie">
  <img alt="Sales by region as a pie, with the north slice selected" src="./assets/gallery/pie.png">
  <span>pie!</span>
</a>
<a class="masque-gallery-card" href="plots/voronoiplot">
  <img alt="Rainfall cells around 18 stations, with one cell selected" src="./assets/gallery/voronoiplot.png">
  <span>voronoiplot!</span>
</a>
<a class="masque-gallery-card" href="plots/tricontourf">
  <img alt="Filled depth contours from scattered points, with one region selected" src="./assets/gallery/tricontourf.png">
  <span>tricontourf!</span>
</a>
<a class="masque-gallery-card" href="plots/triplot">
  <img alt="The triangles between 12 points, with one triangle selected" src="./assets/gallery/triplot.png">
  <span>triplot!</span>
</a>
</div>
```

```@raw html
```
