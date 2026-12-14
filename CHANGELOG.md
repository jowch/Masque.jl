# Changelog

All notable changes to this project are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.6.0] - 2026-12-14

### Breaking
- A `boxplot!` responds on its whiskers and outliers as well as its boxes. Hovering a whisker
  shows the two ends of it, `low` and `high`, and hovering an outlier shows its value and its
  `row`, its place in the data you passed; a click on an outlier selects it. The plot now has
  three parts, as a `stem!` has two, so a click on a box is `sel.boxplot.box` instead of
  `sel.boxplot`, with `sel.boxplot.outliers` beside it (a whisker takes a click when the plot
  is named in `bind`, as a line does). `payloads` for a box plot name their part,
  `payloads = (box = rows,)`, and so does a tooltip template that uses a box's own fields,
  `tooltip = (box = masque"…",)`, since a plain template reaches every part. `sel.boxplot` is
  never `nothing` now: check `sel.boxplot.box`. A raincloud's box plot has the same three
  parts (#686).
- On a `select = :many` plot, Alt-drag (Option-drag on a Mac) draws a box that takes the marks
  it covers out of the selection, on any plot, and shows a minus on the box and the cursor.
  Cmd-drag (on a Mac) or Ctrl-drag (elsewhere) always adds, even when the box starts on a
  selected mark. Pressing or letting go of the key while you drag switches the box. Before,
  Alt-drag added (#684).

### Fixed
- The value labels `bar_labels` draws on `barplot!`, `hist!` and `waterfall!` respond:
  hovering or clicking a label answers as its bar, with the bar's tooltip, highlight and
  value. Before, a label took no hover or click (#698).
- A `text!` made from `(string, position)` pairs, or from a string and a `position`, keeps
  its strings in the tooltip and the `@bind` value. Before, the first form was skipped and
  the second showed an empty `text` (#698).

### Documentation
- The docs site keeps a folder for each release, such as `/v0.6.0/`, and lists it in the
  version menu, so you can read the docs for the version you use (#701).

## [0.5.6] - 2026-12-02

### Added
- A plot built with `select = :many` shows a Clear button in its corner while it holds
  picks. One press clears them, and for a few seconds the button reads Undo, which puts them
  back. It works with a finger, where there is no Escape or Cmd/Ctrl-Z (#681).
- On a `select = :many` plot that you can pan or orbit, Cmd-drag (on a Mac) or Ctrl-drag
  (elsewhere) draws the selection box, as Alt-drag does (#682). Alt-drag still draws it in
  this release; from 0.6.0 Alt-drag takes marks out and Cmd-drag or Ctrl-drag always adds
  (#684).

### Fixed
- Widgets in a docs site built with DocumenterVitepress keep their hover. Before, the site
  showed only the picture. With DocumenterVitepress loaded, a CairoMakie widget shows as plain
  HTML that sets itself up when its picture loads, or from a script a site with a strict
  content security policy loads in its page head (#668).

### Documentation
- The docs site moved to DocumenterVitepress, with a new home page that opens on a notebook
  you can try in the page. Its pages load less: lighter font files, a video in place of the large
  animated hero, and clips that stay still when you ask your system for reduced motion.

## [0.5.5] - 2026-11-24

### Fixed
- The same figure now gives the same widget each time it is built. Before, a plot drawn in
  more than one part (a `poly!` with an outline, say) could record its place in the drawing
  order differently from one Julia session to the next (#658).
- `backend = :webgl` also works with WGLMakie built from Makie master ([Makie.jl#5584](https://github.com/MakieOrg/Makie.jl/pull/5584)).
  Before, the WebGL widget failed to load there (#660).

## [0.5.4] - 2026-11-19

### Added
- A drag with the middle mouse button pans a view, on a 2D `Axis` and on an `Axis3`, as
  Shift+drag does (#642).
- An `Axis3` view's corner buttons have a round pan handle beside them: press on it and drag,
  with the mouse or one finger, to pan the view. On a small plot zoom out and zoom in make room
  for it first (#644).

### Changed
- On an `Axis3`, Ctrl/Cmd+scroll and a pinch zoom around the pointer (or your fingers), as they
  do on a 2D axis, instead of around the middle of the box. `+`, `-` and the corner buttons
  still zoom around the middle (#641). With the pointer on a point, a line or a surface, the
  zoom keeps that mark inside the box: before, a mark near the front or back of the box could
  slide out of it and disappear as you zoomed in (#643).

## [0.5.3] - 2026-11-17

### Added
- A plot with several layers takes `payloads` for each of its parts, keyed by the part's name:
  `interactables(rc; payloads = (scatter = df, violin = per_group))` for a `rainclouds!`, or
  `interactables(st; payloads = (points = rows,))` for a `stem!`. A part you leave out keeps its
  own payloads. A plain list, or a name the plot has no part for, raises an error that lists the
  plot's parts (#599).
- `tooltip` can name its part the same way, `interactables(q; tooltip = (scatter = masque"…",))`,
  so a template that names one part's fields no longer raises an error on the others. A part you
  leave out keeps its default tooltip, and a plain template still applies to every part (#616).
- Hovering a `linesegments!`, `wireframe!`, `errorbars!`, `rangebars!`, `hlines!`, `vlines!` or
  `ablines!` mark, or a `stem!`'s stem, now shows what it marks, not only its `segment_index`: a
  segment's or edge's two ends (`x1`, `y1`, `x2`, `y2`, and `z1`, `z2` on an `Axis3`), an error bar's `x`, `y`, `low` and `high`, a range bar's position with `low` and
  `high`, a line's `y` or `x`, and an `ablines!` line's `intercept` and `slope`. Positions
  follow the axis tick format, and a click's event and `@bind` value carry the same fields.
  `segment_index` stays. A `spy!` entry shows its row `i`, column `j` and `value` (#619).
- Hovering a `pie!` slice shows its `value` and its `share` of the total, a `voronoiplot!` cell its
  site's `x` and `y` (and `value` when the cells are coloured by values), a `tricontourf!` region
  its `low` and `high` level, and a `triplot!` triangle its three `vertices`, as indices into your
  points. `index` stays, and a click's event carries the same fields. A `contourf!` region's `low`
  and `high` now read as the levels you set (`0.1`, not `0.10000000149011612`) (#623).
- In a `waterfall!` plot with `show_final = true`, hovering a step also shows the `total` drawn
  behind it: the total of all the steps, or with `dodge`, the total of the step's group. A
  click's event and `@bind` value carry it too (#624).

### Changed
- Masque now needs Makie 0.24.14 or later, with CairoMakie 0.15.14 or WGLMakie 0.13.14 or later.
  On older 0.24 releases, 3D axes already misbehaved: Masque picked up an Axis3's own panes as
  plots. With an older Makie, Pkg keeps the Masque version you have (#614).

### Fixed
- A widget's `image/png` and text forms, which an AI agent or the REPL reads in place of the
  figure, now follow the page. After a pan, a zoom or an `onchange` redraw, `image/png` is the
  last picture the page settled on, not the first one, and the text form's `value:` is what the
  `@bind` variable holds now, not its start. With the notebook open in two tabs, the last one
  to settle wins. Only a tool that asks the widget again sees these: the output saved when
  the cell ran stays the first picture and value until the cell reruns, and in
  `@bind x masque(fig)` the cell's result is Pluto's bond, so a tool asking that cell for a
  PNG gets none. Name the widget in one cell and bind it in another (#637).
- A `voronoiplot!` cell's `index`, its click's `ev.index` and its entry in `payloads` now follow
  the order of your points: cell `j` is the cell around point `j`, and `payloads` takes one entry
  per point. Before, they followed Makie's internal cell order, which on older Makie differs
  from your points' order, so a label could land on the wrong cell. Duplicate points no longer
  shift later cells' `index` or make `payloads` one entry too long (#634).
- In a `waterfall!` plot with `show_final = true`, each bar now answers for its own step, with
  that step's `low` and `high`. Before, every bar took the hit area and values of the
  final-total bar (#618).
- `masque(fig; payloads = …)`, and any other keyword `masque` doesn't take, raises an error that
  says where the keyword goes, instead of a `MethodError` from inside Masque (#600).
- A box plot's tooltip and `@bind` value now say which category the box is, as `x` (`y` for a
  horizontal box), the way a violin's already do. This holds with `dodge` and inside
  `rainclouds!` (#601).
- On Makie 0.24.15 and earlier, `masque` no longer leaves out the violins of a `rainclouds!`
  plot (#608).
- On an axis with hand-placed tick labels, such as `xticks = (1:3, ["a", "b", "c"])`, a
  tooltip coordinate exactly on a tick shows that tick's label in place of the number, so a
  box or violin at `1` shows `x a`, not `x 1`. The `@bind` value keeps the number (#606).
- A widget whose payloads hold a `SubString`, a CSV.jl string column, a `CategoricalValue`, a
  `Date`, a `Rational`, a `BigInt` or another value Pluto can't send to the page now shows,
  instead of failing with "Only simple objects can be shared with JS". The tooltip shows each
  value as Julia prints it, including `missing`, `nothing` and `Inf`, and the `@bind` value
  still holds your own values (#607).
- A bar's tooltip and `@bind` value now say which category the bar is, as `x` (`y` for
  horizontal bars), the way a box plot's do. With `dodge` or `stack` it is the bar's own
  category, not its shifted centre. A waterfall step gives its position as `x` too (#613).

## [0.5.2] - 2026-11-08

### Added
- `RadioGroup` and `CheckboxGroup`, two Makie blocks for the choices Makie has no block for:
  one option of several, shown as radio buttons, and a list of labelled checkboxes. Each is one
  field in `masque`, holding the chosen option or a vector of the ticked ones, and works as plain
  Makie too (#592).

### Changed
- A menu opens with the chosen option in view instead of at the top of the list. A search that
  matches no option shows "No matches" instead of an empty list, and moving into a menu with
  Tab no longer selects its text (#586).

### Fixed
- In Safari, a hovered or selected marker on a WebGL figure no longer turns black. Safari doesn't
  blend the highlight over a WebGL canvas, so there it now lightens the marker with a faint white
  instead (#589).
- A menu now closes on a press anywhere outside it. A press on the zoom and reset buttons in a
  plot's corner used to leave it open, and those buttons sat on top of an open list, so a click
  on an option under them zoomed the plot instead of picking it (#586).
- A press on the arrow of an open searchable menu closes it, as it does on a menu without
  search. A press on its text still places the caret (#586).
- Right-clicking or Control-clicking a CairoMakie figure in Safari, or in another browser
  built on WebKit, now shows the image's menu, with Save Image As and Copy Image, as other
  browsers do. Before, it showed the page's menu. Safari has no such menu for a live WGLMakie
  plot (#584).
- The ring around a hovered or picked point now sits centred on the marker. Its position was
  rounded to a whole pixel of the rendered image, which left the gap between marker and ring
  visibly wider on one side, most of all on a high-density screen (#588).

## [0.5.1] - 2026-11-05

### Changed
- Default tooltips read differently on a plot whose axes have labels, with no change to your
  code: a coordinate is named by its axis label. With `xlabel = "Time (s)"`, a point shows
  `Time (s) 2.35` instead of `x 2.35`. So do a line's readout, an
  `AxisInteractable` readout, a slice and the keyboard announcement. An unlabelled axis takes
  the label of the axes it is linked to when they agree. Event fields, the `@bind` value and
  template fields keep `x`. A label written with `L"..."` is typeset by the MathJax Pluto
  already loads, and the docs' interactive figures now load it too. A `rich(...)` label keeps
  its subscripts, superscripts, color and weight (#581, #582).
- The zoom and reset buttons in a plot's corner sit back at 60% opacity while the pointer is
  elsewhere on the plot, and come up to full when the pointer reaches them. The button under
  the pointer is shaded, a little more while it is pressed. On a touch screen, or from the
  keyboard, they show at full as before (#578).
- The same buttons now take the corner with the least data in it, among those a legend leaves
  free, so they no longer sit on top of points bunched in the top right. They pick it when the
  plot is first shown and stay there while you pan or zoom (#578).

### Fixed
- After a page reload, a threshold line, a band or a box you dragged is drawn where you left
  it. Before, the `@bind` value came back but the control was drawn at its starting value,
  and the next drag started from there (#576).

## [0.5.0] - 2026-11-03

### Breaking
- Scrolling over a plot with a `ViewInteractable` scrolls the page, as it does everywhere else
  on the page. To zoom, hold Ctrl (Cmd on a Mac) while scrolling; a trackpad pinch zooms
  too, now in Safari as well (#541). A plain scroll over the plot shows a short hint in its
  corner saying so. Before, any scroll over the plot zoomed it and the page stopped scrolling.
  `ViewInteractable(ax; wheel = :always)` brings back the old behavior, and `wheel = :none`
  turns wheel zoom off. An axis whose scroll zoom is turned off in Makie, with
  `deregister_interaction!(ax, :scrollzoom)`, `deactivate_interaction!(ax, :scrollzoom)` or
  both `xzoomlock` and `yzoomlock`, gets `wheel = :none` unless the call says otherwise;
  Masque 0.4 ignored those settings. See
  [Upgrading](https://jowch.github.io/Masque.jl/stable/upgrading/) (#526).
- On a touch screen, one finger on a plot with a `ViewInteractable` scrolls the page, and a
  short hint in its corner says to use two fingers. Two fingers pan the view and a pinch zooms
  it around them; on an `Axis3` two fingers turn it and a pinch zooms. A tap still picks.
  Before, one finger panned or turned the view and the page couldn't scroll past the plot, and
  a pinch did nothing. See [Upgrading](https://jowch.github.io/Masque.jl/stable/upgrading/)
  (#537).
- A click on a bound line on an `Axis3` picks the point you plotted nearest the click, as on
  a 2D `Axis`, where it used to pick the whole line. `pick.index` is now that point's
  position in your data, `pick.line` says which line it is on, and `pick.x`, `pick.y` and
  `pick.z` hold it. `selected=` indices on such a line name points too. To upgrade, code
  that read `pick.index` as the line now reads `pick.line`. See
  [Upgrading](https://jowch.github.io/Masque.jl/stable/upgrading/) (#518).

### Added
- A `surface!` on a `PolarAxis`, which is how Makie draws a polar heatmap, responds to hover
  and click like a surface on an `Axis3`: the tooltip shows the point nearest the pointer, and
  a click gives a `GridCellEvent` with its `(i, j)`. Before, `masque` skipped it with a
  warning (#514).
- A moved view can go back to where it started: double-click an empty part of the plot, or
  press `0` while the view has keyboard focus. Limits come back as written, so automatic
  limits are automatic again, and an `Axis3` gets its azimuth and elevation back. Linked axes
  and panels go back together. Re-running only the `masque` cell keeps the starting view (#524).
- A plot that pans or orbits shows zoom in, zoom out and reset buttons in a corner while the
  pointer is over it, so a reader can see it moves. Figures that already use
  `ViewInteractable` gain them; `ViewInteractable(ax; controls = :none)` leaves them out and
  `controls = :always` keeps them shown (#525).
- `SpanInteractable` drags a band, a `(lo, hi)` range, on an `Axis` or a `Colorbar`. Drag an
  edge to move that end, or inside the band to move both. The plot outside the band is faded
  and each edge has a grip. Its field is a `SpanEvent` with `lo` and `hi`. Points, lines, bars
  and shapes inside the band still answer hover and click; a heatmap or image inside it
  answers hover, and a press on it moves the band (#500).
- On a touch screen, a tap on a mark shows its tooltip as well as picking it, and the tooltip
  stays up after the finger lifts, until the next tap, Escape, or a scroll that moves the plot.
  A tap on an axis readout or a colorbar shows the value there. Press and hold, then slide, to
  follow a readout or a line with your finger while the page stays still. A mouse works as
  before (#529).
- On a touch screen a finger picks the nearest point or line within 16 pixels of it, instead
  of only the mark under it, so a small marker or a thin line is easy to tap. Bars, polygons
  and heatmap cells still take a tap inside them. `masque(fig; touch = (; radius = 8))` sets
  the reach for the figure, `touch_radius` sets it for one plot or layer, and `touch = false`
  turns it off. A mouse or a pen keeps its precision, also on a touchscreen laptop (#528).
- On a touch screen a finger takes a threshold line or a band edge within 16 pixels of it, and
  an ROI corner, or the middle of a side, anywhere in a 44-pixel square around it; the lines
  and grips look as before. A finger elsewhere on a threshold, band or ROI plot scrolls the
  page, where it used to hold the page still (#530).
- Sliders, toggles and checkboxes are easier to hit with a finger. On a touch screen each
  one answers a touch a little past its drawn edge, up to 44 px across, but never more than
  halfway to the next control or axis, so the rows of a `SliderGrid` don't take each other's
  touches. Nothing drawn changes, and on a computer without a touch screen they answer
  exactly where they did (#531).

### Changed
- Default tooltips and readouts show a coordinate the way its axis labels it. On a
  `PolarAxis` a point reads `θ 90°` and `r 2` instead of `x 1.571` and `y 2`. An axis with
  `ytickformat = "{:.1f} mV"` shows `3.5 mV`, and `MultiplesTicks(4, π, "π")` shows `1.5π`.
  This reaches the `AxisInteractable`, `ColorbarInteractable`, threshold, ROI, view and
  slice readouts and the keyboard announcement too, and to the `x` and `y` Masque adds beside
  your own `payloads` fields. Templates and the fields you set yourself are unchanged, and so
  is the `@bind` value. A set `tooltip_sigdigits` wins over the
  format's precision. See "Axis units" on the Tooltips page (#510).
- A bar's `low`, `high` and `value` in the default tooltip read in its axis's unit too, as
  do a histogram's, a waterfall's, a box plot's, a crossbar's and a span's values. A
  histogram's `low` and `high` are its bin edges, so they read in the bin axis's unit.
  So does the readout while you drag a `SpanInteractable` band's edges (#543).
- A `:webgl` figure wider than `max_width`, or any `:webgl` figure with a small
  `max_width`, now draws its canvas at about twice the width it shows at, as `:cairo` does.
  Before, the canvas was always twice the figure's own width, so a 1600-wide figure drew
  3200 pixels across to show at 700. Figures no wider than `max_width` are unchanged, and
  `px_per_unit` still sets the density when you pass it (#548).
- While you pan, zoom or turn a view, its readout (the axis limits, or an `Axis3`'s angles
  while it turns) shows in the bottom-left corner of the figure instead of beside the pointer,
  and a point's tooltip doesn't show over it (#526).
- The first click after Julia starts shows its value sooner. A cell that shows the `@bind`
  value took 0.2–0.4 s to print the first one, and now takes about 0.1 s (part of #567).

### Removed
- A call to `masque` with one of the `tooltip_*` keywords removed in 0.4, such as
  `tooltip_bg`, no longer prints the extra line under the error that says the keyword was
  removed in 0.4 and gives its `tooltipstyle` form. The call has failed since 0.4; write
  `tooltipstyle = (; bg = …)` instead (#401).

### Fixed
- The violin of a `rainclouds!` plot names its category in its tooltip and payload, `1`
  rather than `0.9775`. Before, it gave the position the violin is nudged to, beside the box
  and the raindrops (#564).
- A horizontal violin, `violin!(…; orientation = :horizontal)`, names its own category in
  its tooltip and payload, as the field `y` since the category runs along the y axis. Before,
  it gave an `x` read from the value axis, which could name the wrong category (#558).
- An inset axis with its own `ViewInteractable`, inside an axis that has one too, now pans
  and zooms itself when the pointer is over it. Before, a drag or Ctrl+wheel over the inset
  moved the outer plot instead (#559).
- A figure shown narrower than it was drawn for, as in the docs on a phone or in a narrow
  Pluto window, keeps its hover and click targets the same size on screen. Before, every
  target shrank with the picture: on a phone a scatter dot's target was about half its size
  in Pluto, and a threshold line was hard to grab. Pluto at full width is unchanged (#527).
- A figure you `resize!` after it is shown keeps its highlights on the marks. The next pan,
  zoom or `onchange` redraw shows the new size, and the hover ring and selection now follow
  it, where they used to land up to a few hundred pixels below the mark (#546).
- With WebGLMakie, on a page with many plots, the first pan or zoom of a view after scrolling
  back to it redraws the plot while the key or the mouse button is down. Before, that redraw
  was dropped, and the plot showed the old picture shifted until the gesture ended (#560).
- An opaque `Box` drawn over an axis hides the marks under it from the pointer too, as a
  legend does: hovering or clicking the box no longer shows a tooltip or ring for a mark you
  can't see (#547).

## [0.4.5] - 2026-11-02

### Added
- `ThresholdInteractable(ax)` and `ROIInteractable(ax)` work without a `value` or `bounds`.
  The line starts halfway along the axis, and the box over the middle half of it, as the
  axis is when `masque` runs: the middle on screen for a log scale, and the middle category
  in view on a categorical axis. On a `Colorbar`, the line starts mid-scale. A `value` or
  `bounds` given still sets the start (#513).
- `ThresholdInteractable` takes a `Colorbar`: drag a line across the bar to set a cutoff on the
  colorbar's scale, `identity`, `log10` or `log`. The line follows the bar, horizontal on a
  vertical colorbar and vertical on a horizontal one, and hovering or clicking the rest of the
  bar still reads its value (#499).
- Hovering a line on an `Axis3` shows `x`, `y` and `z` of the point you plotted nearest the
  pointer, as a line on a 2D `Axis` does, and a tooltip template can name `z`. This covers
  `lines!`, `scatterlines!`'s line, `contour3d!` and a 3D `streamplot!`. A click still picks
  the whole line (#502).

## [0.4.4] - 2026-11-01

### Fixed
- `masque` takes what `scatter(x, y)` or `scatter(fig[1, 1], …)` returns, as the figure it
  drew into. Before, it failed with a Makie field error. Anything else that isn't a `Figure`
  gets a message saying to pass the figure (#501).
- A `ThresholdInteractable` or `ROIInteractable` on a `Colorbar` is refused with a message
  that names `ColorbarInteractable`, instead of a Makie field error (#498).
- After `masque(fig; backend = :webgl)`, plots can be added to the figure again. Before,
  `lines!` and the like failed with "Screen Session uninitialized". Adding a plot after
  `masque` isn't recommended, though: the widget may not show it. See "A plot added after
  `masque` doesn't show" in
  [Troubleshooting](https://jowch.github.io/Masque.jl/stable/troubleshooting/) (#508).
- A `scatter!` sized in data units (`markerspace = :data`) on an `Axis3` responds to hover
  and clicks. Before, it was skipped with a warning. One with a `marker_offset` is still
  skipped, with a warning that says why (#511).
- When a plot on an `Axis3` or a `PolarAxis` is skipped, the warning links to the Supported
  plots and axes page. Before, it pointed to a maintainer document (#511).
- The error for a figure with an `LScene` says how to get an `Axis3` instead:
  `surface(z)`, `scatter(x, y, z)` and other 3D calls draw in an `LScene` unless given
  `axis = (; type = Axis3)` (#521).

## [0.4.3] - 2026-10-31

### Changed
- A Makie `Menu` named in `masque` is drawn the way Makie draws it, in place of the browser's
  own list: a press opens Makie's list of options under the menu, or over it when there is
  more room above or `direction = :up`, in its cell and text colours, with its pale arrow.
  Makie's menu is `searchable` by default, so typing in the open menu keeps the options whose
  label holds the text, ignoring case, with its `search_placeholder`; a menu with its own
  `filter` warns that the browser uses this rule instead. Arrow keys, Home, End, Enter, Escape
  and typing a label's first letters work it from the keyboard (#429).

### Fixed
- A plot drawn with `visible = false` is left alone when a series is picked or hovered: the
  fade no longer covers its path, which left gaps in the gridlines under it. A hidden plot
  also takes no hover or clicks now when the call has no `onchange`, as it already did with
  one (#484).
- A large block of cells picked on a grid of small cells is outlined inside its edge, like any
  other area 12 px or more across. Before, the outline went by the grid's smallest cell, so it
  sat on the edge and spilled onto the neighbouring cells. Lone cells and one-cell-wide strokes
  stay outlined on their edge, so their colour still shows (#463).
- A mark hidden under a legend stays hidden: its hover ring, pick outline and fade no longer
  draw over the legend, and the pointer inside the legend no longer shows its tooltip, picks it,
  or reads the axis under the legend. The keyboard and a box selection still reach it. A legend
  with no background, or a mostly see-through one, still shows the marks under it and lets the
  pointer reach them (#437, #472).
- The text of a `Menu`, `Button`, `Textbox` or `SliderGrid` value label is in the font Makie
  draws it in, so it matches the rest of the figure. Before, it was in Helvetica or Arial. For
  Makie's own fonts the browser downloads each font file once, about 33 KB for the regular one,
  and only on a page showing one of these controls; offline it keeps Helvetica or Arial. A font of your own is
  used if the reader has it installed (#476).
- Hovering a line plot with many points keeps up with the pointer: a figure of 100 000 points
  no longer drops frames as the pointer crosses its lines (#469).
- A faded line stays faded where it crosses a line or mark that stays in focus. It used to show at
  full strength at each crossing (#462).
- A plot holding thousands of picked segments or polyline pieces stays quick to click and to
  hover. Since 0.4.2 each pick's outline carried its own mask, so with 5 000 segments held a
  click took about a second and hovering could stall the page for seconds. A click now changes
  only the outline of the pick it adds or takes out, for every kind of pick. Where two picked
  lines cross, one's outline no longer paints over the other (#478).

## [0.4.2] - 2026-10-30

### Added
- A Makie `SliderGrid` named in `masque` works in the notebook: its field holds a tuple of its
  sliders' values, in order, and each value label follows its slider, written with the grid's
  own `format`. A grid that `masque` isn't given warns, as before (#430).
- A Makie `Button` named in `masque` works in the notebook, drawn as Makie draws it, with its
  hover and pressed colours. Its field counts the clicks. With `onchange`, each click also sets
  the button's `clicks`, so code listening to it runs. A button that `masque` isn't given warns,
  as before (#431).
- A Makie `Textbox` named in `masque` works in the notebook, drawn as Makie draws it. Its field
  holds the text the reader last entered with Enter, or `nothing` before any. A `Regex` or
  number-type `validator` and the `restriction` are checked as the reader types; a function
  `validator` is checked on Enter, and text it refuses leaves the field as it was; without
  `onchange` the box can't learn that, so `masque` warns. A text box that `masque` isn't given
  warns, as before (#433).
- `linked(plots...)` makes plots that draw the same rows one selection: clicking a mark in
  any of them selects its row in all of them, and hovering a mark outlines the same row on the
  others. The `@bind` field holds the row's position, or with `key = :id` the `id` of its
  payload, so plots that order or split the rows differently still pair up, and an axis
  stands for every plot on it. With `select = :many` the field holds several rows, and a box
  or a legend entry picks many at once. `selected=` takes the rows, and
  `interactables(plot; key = vector)` gives a plot keys of its own (#346).
- `interactables(plot)` works on a recipe Masque builds from the plots it draws, such as
  `contour!`, `tricontourf!` or `rainclouds!`. It returns the layers `masque(fig)` gives the
  recipe, under the same ids, so `masque(fig, interactables(c), ViewInteractable(ax);
  auto = false)` keeps a contour and adds a pan. Before, it raised an error.
- `overlaystyle` takes `preview_opacity`, how much of the other marks still shows while you
  hover a line or a legend entry and nothing is picked, from 0 to 1 (default 0.35).

### Changed
- A tooltip near the figure's edge can now extend past the figure onto the page around it,
  instead of being pushed back over the plot. It still sits above the mark, and moves below
  it or sideways only at the edge of the browser window. In browsers without the Popover API
  (before Safari 17 and Firefox 125) it stays inside the figure as before.
- Highlights read on any colour. The outline on a hovered or picked mark, a focused mark, a
  picked heatmap cell or region, and a picked point on a line is now a dark line between two
  light ones (light between dark on a dark figure), where it was one grey that vanished on
  mid-tone cells. It sits inside a cell, bar or shape, so neighbouring outlines never overlap,
  and outside a marker, so the marker keeps its colour. It is one screen pixel per band:
  1.5 px for hover and 2 px for a pick on a high-density screen, 3 and 4 px on a standard one.
  `overlaystyle` `color`, `hover_width` and `selected_width` still set it.
- Lines fade like other plots. Hovering a line fades the other lines and marks the point the
  tooltip reads out, instead of drawing grey over the whole line. Hovering or picking a legend
  entry fades the other lines too, and the picked line keeps its own colour instead of a grey
  wash. Hovering a legend entry no longer outlines each of its points. A line with a
  `hoverstyle` stroke gets that colour on the dot, not along the whole line.
- A hover preview (a legend entry's or a line's) fades the rest less than a pick does: 35%
  of them still shows, against 20% for a pick.
- The first widget in a session shows in under a second instead of after 15 to 25 s, and
  its first pick, pan or orbit answers right away instead of after several seconds. Masque
  now compiles that work when it is installed, which takes about 2 minutes longer, once per
  backend. To turn this off, see the troubleshooting page.

### Fixed
- On `backend = :webgl`, a line with gaps, such as a `contour!` or a `lines!` with `NaN`
  points, breaks at each gap, and so does a zero on a log axis. Before, each gap drew a straight
  line to the axis origin (#439).
- A click on a colorbar or an axis readout now gives the value its tooltip shows. Before,
  it could be off by up to half a pixel, such as `9.525` against a tooltip's `9.500` (#448).
- A figure with a Makie `Button`, `Textbox` or `SliderGrid` that `masque` isn't given now
  warns that it shows as a picture and won't respond. Before, it looked live and did
  nothing (#426).
- A Makie `Toggle` named in `masque` is drawn the way Makie draws it: a vertical or angled
  toggle (`orientation`) stands the right way, and `length`, `markersize`, `rimfraction` and
  `toggleduration` carry over. Before, every toggle was a horizontal pill stretched over its
  box (#427).
- A Makie `Menu` named in `masque` shows its own `prompt` before a choice, instead of
  "Select…", and its `fontsize`, `textcolor`, `textpadding` and
  `selection_cell_color_inactive` carry over to the closed menu (#429).
- A Makie `Checkbox` named in `masque` is drawn the way Makie draws it: its `size`,
  `roundness`, stroke, both box and checkmark colours and its `checkmark` marker carry over,
  and the checkmark shows in its unchecked colour under the pointer. Only the square takes the
  pointer, as in Makie. Makie's `onchange` on a checkbox does nothing in `masque`, where a
  click always flips the box, and `masque` warns once when a named checkbox has one (#428,
  #457).
- A legend entry over `select = :many` plots picks their marks when `bind` leaves the legend
  out, as in `bind = :picked`. Before, the click did nothing.
- On a focused figure, Cmd or Ctrl or Alt with an arrow key, Home, End, Page Up or Page Down
  now goes to the browser, so Cmd-Left (Back on a Mac) and Alt-Left (Back elsewhere) work.
  A bare arrow or Shift with an arrow still moves through the marks (#404).
- While a pan or zoom preview is showing, a second axis drawn over the one you pan, such as a
  twin y axis in the same cell or an inset, keeps its selection rings, threshold lines, ROI
  boxes and slice readout on its own marks, and hover, click and drags find them there. A
  threshold line, ROI box or box selection on an axis tied by `linkaxes!` in a cell of its
  own moves with that axis instead of with the one you pan. On a twin tied by `linkxaxes!`,
  the axis you pan now follows the pointer up and down as well as across; the twin's marks
  move the same way until the new frame arrives (#391).

## [0.4.1] - 2026-10-24

### Added
- `overlaystyle` takes `unpicked_opacity`, how much of an unpicked mark still shows once
  its plot has a pick, from 0 to 1 (default 0.2) (#394).
- With a figure focused, Cmd-Z (on a Mac) or Ctrl-Z (elsewhere) undoes the last change to the
  selection, whether a click, a box, a legend click, or Escape made it, and Shift-Cmd-Z,
  Shift-Ctrl-Z, or Ctrl-Y redoes it. Each step changes the `@bind` value once. Undo covers the
  selection only, and with nothing to undo the key reaches the page as before. Escape that
  clears a selection now keeps the figure focused, so an undo can follow, and a second Escape
  leaves the figure (#386).

### Changed
- A pick on a scatter, bar, polygon, text or violin plot keeps its own color and the plot's
  other marks fade, instead of a grey highlight over the pick. A pick with no other pick next
  to it gets a thin outline in a shade of its own color, so it stands out among faded marks.
  The fade also shows a legend entry's series while you hover it. With thousands of picks the
  plot now reads at a glance where the highlights covered it
  ([before](docs/src/assets/selection-look-before.png),
  [after](docs/src/assets/selection-look-after.png)), and a click on such a plot redraws
  faster. Lines keep their ring, and heatmap cells and regions their outline (#394).

### Fixed
- After a click on a figure, a Cmd or Ctrl shortcut, such as undo, no longer draws the
  keyboard focus outline around it. Keys that move through the figure still do (#402).
- While a pan or zoom preview is showing, hovering or clicking a mark on an axis tied to the
  view by `linkaxes!`, or on any other axis, finds the mark where it is drawn. A mark on
  another axis couldn't be hovered or clicked until the new frame arrived, and a linked axis
  with a different scale answered at the wrong point (#379).

## [0.4.0] - 2026-10-22

### Added
- A CairoMakie widget has a PNG form, `show(io, MIME"image/png"(), w)`, so a tool that reads a
  notebook without a browser, such as an AI agent, can see the figure. Pluto still shows the
  live figure. Printed in the REPL, a widget now gives a short summary instead of its fields:
  each axis with its title, each layer with what it draws, the gestures it takes and its
  tooltip fields, and the `@bind` value it starts with. A WGLMakie widget has the summary but
  no PNG, since the browser draws it (#373).

### Changed
- **Breaking:** on a plot built with `select = :many`, a click adds the mark or cell to the
  selection, or takes it out when it is already selected, so a stray click no longer throws
  the rest of the selection away. It used to replace the selection with the one mark, and
  only Cmd-click or Ctrl-click added to it; now both do the same. The same goes for a whole
  region of a grid built with `regions`, for Enter on a focused mark, and for a legend entry
  whose legend holds several picks. A box drawn by dragging adds what it covers, or takes it
  out when the drag starts on a selected mark, where a plain drag used to replace the
  selection. A click on an empty part of the plot now keeps the selection too; to start
  over, press Escape. A plot with the default `select = :one` still clears its pick on an
  empty click (#358, #384).
- On a Documenter page, a CairoMakie widget shows as a plain picture unless the build sets
  `example_size_threshold = nothing`: Documenter prefers a picture to an output larger than
  8 KB, and every widget is. The build log warns when it does (#373).

### Fixed
- While you pan or zoom a view, a selected or hovered mark on an axis tied to it by
  `linkaxes!` keeps its ring, which slides with that axis's data. A ring on any other axis
  stays where it is. Both used to disappear until the new frame arrived (#368).
- A click on a figure gives it keyboard focus, so Escape clears the selection and the arrow
  keys work. A click on a `select = :many` plot, or anywhere on a plot you can pan, orbit, or
  drag a line or box on, used to leave the figure unfocused, and Escape did nothing until you
  pressed Tab. The click does not scroll the page (#380).

### Removed
- **Breaking:** the keywords `tooltip_bg`, `tooltip_color`, `tooltip_accent`, `tooltip_font`,
  `tooltip_font_size`, `tooltip_radius`, and `tooltip_caret`, deprecated in 0.3, are gone.
  Passing one raises a `MethodError` whose message names the `tooltipstyle` form, such as
  `tooltipstyle = (; bg = …)`. `tooltip_sigdigits` stays (#374).
- **Breaking:** a `Slider`, `Toggle`, `Checkbox`, `IntervalSlider` or `Menu` laid out in the
  figure but not named in the `masque` call is an `ArgumentError`, where 0.3.1 warned. Name
  it, `masque(fig, (name = block,))`, or take it out of the figure. A `SliderGrid` stays a
  picture (#374).
- The error messages that named the 0.3 replacement for a form removed in 0.3, such as
  `RectInteractable(ax; grid = …)` or `auto_interactables`, are gone. The calls raise the same
  errors as before, without the hint; the 0.3.0 entry below lists the replacements (#374).

## [0.3.1] - 2026-10-16

### Added
- A WGLMakie widget shown outside Pluto, in Documenter or in an HTML page written with
  `show(io, MIME"text/html"(), w)`, draws its figure and keeps its tooltips and highlights,
  where it used to show a box saying it is drawn only in Pluto. As with CairoMakie, a click
  highlights a mark but sets no `@bind` value, and orbiting or panning the view needs Pluto
  (#300).

  The page loads WGLMakie's script, about 1 MB, once from jsDelivr (or GitHub when jsDelivr
  is down), from the release of your installed Makie, checked against your copy's hash.
  Read offline, or if the published script differs from your copy, each figure shows a note
  in its box saying which. Each figure writes its scene into the page, so a Documenter page
  with one goes in `size_threshold_ignore`. A WGLMakie installed with `Pkg.develop` writes
  the script into each widget instead.
- `linkcameras!(ax1, ax2, ...)` turns several `Axis3` panels together: orbiting one turns
  the others to the same azimuth and elevation. With `limits = true`, zooming and panning
  are shared too. Add a `ViewInteractable` to each panel you want to drag (#362).
- A heatmap or image built with `select = :many` can start with cells selected:
  `selected = (region = mask,)` takes a `Bool` matrix the size of the plotted matrix, and
  also a `GridSelection`, `CartesianIndex`es, or linear indices. The cells start highlighted
  and in the `@bind` value, so a selection saved to a file can be loaded back, and a
  Cmd-click or Ctrl-click takes one out like any other. A mask of the wrong size raises an
  `ArgumentError` (#356).
- A heatmap or image takes `regions`, a matrix of whole numbers the size of the plotted one
  that gives each cell a region id, such as the labels of a segmentation. Cells that share
  an id act as one: hovering outlines the whole region, and on a `select = :many` grid a
  click, Cmd-click, or Ctrl-click picks or drops the whole region, and a box picks every
  region it touches. `GridSelection` gains `regions`, the ids of the regions it holds whole,
  and a click on a grid that picks one cell carries the region's id in `GridCellEvent`'s
  `region`. Cells with id `0` act alone, as before (#359).
- `masque(fig, ...; onchange = state -> ...)` changes the figure as the reader works the
  widget, without running the cell again, so picks, controls and the view stay put. `state`
  has a field for every plot you can pick from and every control, named as in the `@bind`
  value, and a field `bind` leaves out still reaches `onchange`. The function changes plots
  that already exist, with Makie's `update!`; it runs once before the figure first shows, then
  after every click and release, and while a threshold or box moves. `update_while_dragging =
  false` on a `ThresholdInteractable` or `ROIInteractable` waits for the release. A plot whose
  number of marks changes loses its picks. Works on both backends (#334).
- Makie's `Slider`, `IntervalSlider`, `Toggle`, `Checkbox` and `Menu` work in the notebook:
  name one in `masque` (`masque(fig, (freq = sl,))`) and the reader gets a real control where
  the figure's layout put it. Its field holds the block's plain value: the slider's value,
  `(lo, hi)`, `true`/`false`, or the menu's selection. With `onchange` the figure follows the
  control as it moves (`update_while_dragging = false` waits for the release), and the block's
  own value is set first, so `on(sl.value)` and `@lift` code keeps working. A block in the
  figure that `masque` isn't given stays a picture, with a warning (#345).

### Fixed
- Where marks of one plot overlap, hover and click answer with the one drawn on top. On a 2D
  `Axis` that is the one listed last: a later `scatter!` marker, `text!` label or `poly!`
  shape no longer loses to an earlier one hidden under it (#340). On an `Axis3`, the
  `meshscatter!` sphere nearer the camera answers on both backends, and so does the nearer
  `scatter!` marker with `backend = :webgl`; CairoMakie draws `scatter!` markers in the order
  you give them, so the last one listed answers there (#331).
- A `series!` works again under Makie 0.24.16, which draws its lines one level further down
  and without their default `series k` names: hover and click on a `PolarAxis`, a slice
  readout over it, and its legend links find the lines, and the tooltip names each line as
  before. A legend whose entries Makie leaves unlabelled (and so doesn't draw) no longer stops
  the figure from building, and a legend with no drawn entries gets no hover or click layer
  (#361).
- Panning an axis tied to others with `linkaxes!`, `linkxaxes!`, or `linkyaxes!` moves them
  all. Before, the pan did nothing. While you drag, the data in the linked axes slides along
  with the axis you hold (#363).

## [0.3.0] - 2026-10-10

### Added
- A `surface!` on an `Axis3` responds to hover and click. Hovering shows the data point
  under the pointer, its `i`, `j`, `x`, `y`, and `z`, and `value` when `color` is a separate
  matrix, always from the side of the surface you can see. A click binds a `GridCellEvent`,
  so `z[pick]` reads the point. A very fine grid is thinned to about one point every four
  screen pixels, and a `wireframe!` over the same grid is left as decoration. While you
  orbit, the surface's highlight hides and comes back on release. `SurfaceInteractable`
  builds one by hand (#259).
- `text!` on an `Axis3` responds to hover and click, so a label can be picked like the point
  it names. Where labels overlap, the one drawn on top answers: the nearest with
  `backend = :webgl`, and the one listed last with CairoMakie, which draws labels in order. A
  label outside the axis limits isn't drawn and doesn't respond. Its default payload adds the
  anchor's `z` (#292).
- `masque(fig; tooltipstyle = (; bg = :black, color = :white, radius = 6))` sets the tooltip
  card's look in one keyword, like `overlaystyle` does for the overlay. Its keys are `bg`,
  `color`, `accent`, `font`, `font_size`, `radius`, and `caret`; an unknown key, or a value
  of the wrong kind, raises an `ArgumentError` (#305).
- An ROI's `selects` takes the plot it brushes, as in `ROIInteractable(ax; bounds, selects = sc)`,
  so you no longer need to know which scatter became `:scatter_2`. A plot that
  draws both lines and points, such as `scatterlines`, gives the box its points. A layer id
  still works (#302).
- A `ViewInteractable` on an `Axis3` zooms as well as orbits: scroll, or press `+` / `-`,
  to zoom around the middle of the axis box, and Shift+drag, or Shift with an arrow key, to
  pan. As in Makie, the box keeps its size and the limits change, so marks outside the new
  limits are hidden and stop responding to hover and clicks. A line that crosses the edge
  of the box still responds along the part that is drawn (#321).
- `interactables(sc; select = :many)` lets a reader select several marks of a plot: its
  `@bind` field is a `Vector{ElementEvent}`, empty to start. A click replaces the selection
  with one mark, and Cmd-click on a Mac, or Ctrl-click elsewhere, adds a mark or takes it
  out. With the keyboard, Cmd+Enter or Ctrl+Enter does the same. Legends and
  `AxisInteractable` take `select = :many` too and hold a vector of their events, and so do
  the constructors for points, bars, polygons, segments, lines, text and regions; heatmap,
  image and surface cells don't take it yet. `selected = (scatter = [1, 3],)` starts with
  several marks selected. A colorbar's pick is one value, so `select = :many` on one raises an
  `ArgumentError` (#335).
- A heatmap or image built with `interactables(hm; select = :many)`, or
  `GridInteractable(ax, hm; select = :many)`, lets a reader select any set of cells: its
  `@bind` field is a `GridSelection`, a `BitMatrix` of the selected cells the size of the
  plotted matrix, empty to start. `img[sel.region]` gives the selected values,
  `findall(sel.region)` the cells, and `sel.region.mask` the matrix. A click selects one cell,
  Cmd-click on a Mac or Ctrl-click elsewhere adds a cell or takes it out, and a click on empty
  plot space or Escape clears it. The selected cells are drawn as one highlighted area with
  an outline around its edge (#335).
- On a plot with `select = :many`, dragging across the plot selects every mark whose centre
  is inside the box (a line's data points inside it, a heatmap's cells it touches), replacing
  the selection; Cmd-drag on a Mac, or Ctrl-drag elsewhere,
  adds them, and takes them out when the drag starts on a selected mark. On a plot that pans
  or orbits, a plain drag still moves the view and Alt-drag draws the box; Alt-drag works on
  every plot; Escape drops the box. A finger drag still scrolls the page, so the box is drawn
  with a mouse or pen. A legend click selects every mark of its entry's plot, Cmd-click or
  Ctrl-click adds them, and clicking a selected entry again takes them out (#335).

### Changed
- **Breaking:** `payloads` add to a mark's own data instead of replacing it. A scatter
  point given `(; name = "a")` now has `name`, `x`, and `y` in its tooltip and `@bind`
  value, so labelling points no longer means copying the coordinates into each payload. The
  same goes for every mark with its own data, such as a bar's `low`, `high`, and `value`,
  and for `DataFrame` rows and `Dict`s. A field the payload names itself wins, and `index`
  is not added, since `pick.index` already holds it. A payload that isn't key-value, such
  as a bare string, still replaces the default (#308).

  Two things change in existing notebooks. A default tooltip that showed only your fields
  now also shows the mark's, such as `x` and `y`; to show only yours, pass a `tooltip`
  template that names them. And a payload that passes its own `x` (or `y`) for something
  other than the plotted coordinate, such as a category name, now sits next to the mark's
  other coordinate, and on a line it takes the place of the `x` the hover reads out from
  the nearest point. Rename that field if you want both.
- **Breaking: the `@bind` value is now a `NamedTuple` with one field for each thing a reader
  can set in the figure, so every notebook that reads it changes.** Each plot that takes
  clicks gets a field, and so does each control you pass (a threshold, an ROI box). A field
  is named by the plot's layer id, so code that read `sel.index` now reads
  `sel.scatter.index`, and a figure with two scatters gives `sel.scatter` and
  `sel.scatter_2`, each holding its own pick. Clicking one plot no longer clears the other's
  pick. Before, one widget held one value, so a click anywhere replaced it (#335):

  ```julia
  @bind sel masque(fig)       # before: sel was an ElementEvent or nothing
  sel.scatter                 # now: one field per plot, an ElementEvent or nothing
  ```

  To get one value back, name it with `bind`: `masque(fig; bind = sc)`, with `sc` the plot
  `scatter!` returned, makes `sel` that plot's `ElementEvent` or `nothing` again, and
  `bind = thr` makes it the threshold's `ThresholdEvent`. `bind` also takes several, as a
  tuple of plots, interactables or field names (`bind = (sc, :cutoff)`), and a `NamedTuple`
  that names the fields where you list them: `bind = (left = sc1, right = sc2)` gives
  `sel.left` and `sel.right`, and the events carry those names as their `layer`. A
  `NamedTuple` argument names interactables the same way, as in
  `masque(fig, (cutoff = thr,))`. An object given two different names, by `id`, by a
  `NamedTuple` argument or by `bind`, raises an `ArgumentError`. Plots and fields left out
  of `bind` keep their hover and tooltip and take no clicks.

  A threshold's field starts at a `ThresholdEvent` at its `value`, and a box's at a
  `BoundsEvent` at its `bounds`, so `sel.cutoff.value` works from the first run. Before, a
  threshold's or a box's value was `nothing` until the first drag, so a check such as
  `isnothing(level)` is now never true (#309):

  ```julia
  @bind level masque(fig, thr; bind = thr)
  level           # before: nothing until the first drag; now: ThresholdEvent at thr's value
  ```

  A pick starts at `nothing`, or at the element `selected=` names.
- **Breaking:** clicking an empty part of a plot, or pressing Escape on a focused figure,
  clears the selection. A click on empty space clears the picks of the plots in that axis
  (both axes, for twin axes), and Escape clears every pick in the figure before it clears
  the focus. A click on a mark that only shows a tooltip, such as a line, inside a legend's
  box, or with Cmd/Ctrl held, keeps the picks. Cells that use the `@bind` value run again
  when a clear changes it. Before, both left
  the selection as it was, and only a second click on the selected mark cleared it (#335).
- **Breaking:** a plot that builds several layers names them as its parts. A `stem!` gives
  `stem.points` and `stem.stems`, a `scatterlines!` gives `scatterlines.points` and
  `scatterlines.line`, and a `RegionInteractable` with more than one kind of shape gives
  `region.circles`, `region.rects` and `region.polygons`. A `RegionInteractable` of one kind
  of shape is just `:region`, where it used to be `:region_c`, `:region_r` or `:region_p`. The `@bind` value nests them, as
  in `sel.stem.stems`, and an event on a part has the plot's name as its `layer` and the
  rest in `part`, so `pick.layer == :stem` and `pick.part == (:stems,)`. Before, the second
  layer added a suffix (`:stem_stems`, `:scatterlines_line`, `:region_c`), and the first
  took the plot's name, so code that read `pick.layer == :stem` for a stem's points now
  reads `pick.part`. `selected=` nests the same way:
  `selected = (stem = (stems = [2],),)`. A recipe's `interactables` method names its parts
  by returning a `NamedTuple`; one that returns a vector still works, and its layers become
  parts named by their own ids (#335):

  ```julia
  st = stem!(ax, x, y)
  @bind sel masque(fig; bind = st)
  sel.stems.layer     # before, a stem click gave an event whose layer was :stem_stems
  sel.stems.part      # now its layer is :stem and its part (:stems,)
  ```
- **Breaking:** a box with `selects` adds two fields: its own `BoundsEvent`, which used to be
  left out, and its target's, holding what the box contains. The target's field starts at
  what the box's starting `bounds` contain, highlighted: a `Vector{ElementEvent}` of the
  points inside, or a `GridWindowEvent` for the cells under it. Before, the value was
  `nothing` until the first drag. The target takes no clicks, and the other plots in the
  widget keep theirs. Several boxes may now share a figure (#330, #335).
- **Breaking:** a `lines!` plot, the line of a `scatterlines!`, a `stairs!` and a `series!`
  show their tooltip on hover but take no clicks, since neither the whole line nor a point
  on it is the obvious pick. Before, a click selected the whole line. Bind one to make it clickable, as in `bind = (fit = ln,)`, or
  pass `interactables(ln)` (#335).
- **Breaking:** `selected=` names fields: `selected = (scatter = 3,)`, or `selected = 3` when
  the widget has one plot that takes picks. A field holds one pick, so several indices for
  one plot raise an `ArgumentError`, where they used to highlight without setting the value.
  So does `selected=` for a control, which starts at its own value, or for a plot left out
  of `bind`. Several indices still work on the target of a box with `selects`. To start that
  target empty, name it, as in `selected = (scatter = Int[],)`; a bare `selected = Int[]`,
  which used to start it empty, now sets nothing, so the box starts at what it contains (#335).
- **Breaking:** a `wireframe!` layer has one element per drawn edge. Makie outlines every
  face, so an edge shared by two faces used to ship twice, and its second copy could never
  be hovered or clicked. Edges keep Makie's drawing order, with a shared edge kept where it
  first appears, so every edge after the first shared one moves to a lower index. Edge `k`
  is `SegmentInteractable(ax, w).vertices[2k-1:2k]`, and half that vector's length is the
  edge count. A `payloads` vector of the old length, or a `selected` index past the new
  count, raises an `ArgumentError`. An in-range `selected` index, or a saved `pick.index`,
  silently points at a different edge, so check those by hand (#316).
- **Breaking:** a color string in `overlaystyle` or `tooltipstyle` must be a color, so a
  typo such as `color = "steelbleu"` raises an `ArgumentError` instead of being dropped by
  the browser. Names, hex codes, and `rgb(…)` and `hsl(…)` strings work as before, and
  `"var(--name)"` still follows a CSS custom property. Other CSS-only forms, such as
  `currentColor`, `color-mix(…)`, or `oklch(…)`, now raise; pass a Makie color or wrap the
  value in a custom property your page sets. An `overlaystyle` colour given as a bare number,
  which used to be read as a grey level, raises too, as it already did in `tooltipstyle` (#342).
- **Breaking:** a click on a line named in `bind` picks the point you plotted nearest the
  click, the one its tooltip shows, instead of the whole line, and a ring marks that point.
  `pick.index` is now the point's position in the line's data, so `xs[pick]` reads it; the
  event also holds `x` and `y`, and `line`, which line of a `series!` it is on. Code that
  read `pick.index` as which line reads `pick.line` now. `selected = (fit = [3],)` on a bound
  line starts at its third point; on a `series!` the starting point can't be given by index.
  From the keyboard, Shift + ← / → moves along a focused line's points and Enter picks one.
  With `select = :many`, each pick on a line is a point, and `selected=` names points.
  A line on an `Axis3` has no points to pick, so its click still picks the whole line (#335).

### Deprecated
- The keywords `tooltip_bg`, `tooltip_color`, `tooltip_accent`, `tooltip_font`,
  `tooltip_font_size`, `tooltip_radius`, and `tooltip_caret` still work, with a warning naming
  the `tooltipstyle` form, and are removed in 0.4. Their values are now checked like
  `tooltipstyle`'s, so one such as `tooltip_font_size = "12"` raises an `ArgumentError`, and
  passing a key both ways is an error. `tooltip_sigdigits` stays (#305).

### Removed
- **Breaking:** the forms deprecated in 0.2 are gone. Calling one now raises a
  `MethodError` ("no method matching …"), or an `UndefVarError` for `auto_interactables`,
  and the error message names the form to use instead (#299, #348):

  | Removed | Use instead |
  |---|---|
  | `CairoBackend(; max_width)` | `masque(fig; backend = :cairo, max_width)` |
  | `WebGLBackend(; px_per_unit, max_width)` | `masque(fig; backend = :webgl, px_per_unit, max_width)` |
  | `auto_interactables(fig)` and its export | `interactables(fig)` |
  | `RectInteractable(ax, p)` for a heatmap or image | `GridInteractable(ax, p)` |
  | `RectInteractable(ax; grid = …)` | `GridInteractable(ax, xedges, yedges, values)` |
  | `RectInteractable(ax; rects = …)` | `RectInteractable(ax, rects)` |
  | `RegionInteractable(ax; regions = …)` | `RegionInteractable(ax, regions)` |

### Fixed
- A `meshscatter!` sphere on `Axis3` responds to hover and clicks out to its drawn edge, and
  its highlight sits on its outline. Before, its hit circle could fall well inside the
  sphere, so pointing near the edge missed it (#317).
- A box with `selects` on a heatmap or image no longer takes an extra row or column when
  its edge sits exactly on a cell edge. With cell edges at 0, 1, 2, 3, a box from 1 to 2
  selects only the cell between them, where it used to take the cells on either side too.
  This changes the cells a release and the starting value return for such boxes (#337).
- Hovering a line near the edge of its axis reads out the nearest point you can see. It
  used to show a point past the axis limits when that one was closer along the line, and a
  click on a bound line there picked that hidden point (#335).

## [0.2.2] - 2026-10-09

### Added
- A CairoMakie widget shown outside Pluto, in Documenter or in an HTML page written with
  `show(io, MIME"text/html"(), w)`, keeps its tooltips and highlights, with nothing to turn
  on. Clicks highlight a mark but set no `@bind` value, and dragging the view needs Pluto. A
  display that blocks scripts still shows the plain figure (#298).

  The page loads the overlay script once from jsDelivr, pinned to the installed Masque
  release and checked against its hash, so each widget adds little beyond its image. Read
  offline, the page shows the plain figures. A Masque checked out with `Pkg.develop` writes
  the script into each widget instead, about 80 KB apiece. An install from a branch or URL
  shows the plain figures; use `Pkg.develop` to try unreleased changes outside Pluto (#298).
- `SliceInteractable([a, b])` builds a slice from plots without naming the axis; `masque`
  puts it on the axis that draws them, and plots on different axes raise an error naming
  both. `SliceInteractable(ax, [a, b])` still works (#306).
- A heatmap or image takes `payloads`, one per cell: a function `(i, j) -> payload` or a
  matrix the same size as the plotted one, passed to `interactables(p; payloads)` or
  `GridInteractable`. The tooltip lists the payload's fields and the cell's value, a
  template can use those fields next to `i`, `j`, and `value`, and a click's
  `GridCellEvent` carries the payload, so `pick.row` reads it. Before, a grid took no
  payloads, and labelling cells meant one `RectInteractable` per cell (#290).
- A plot's layer is named after the plot's own `label`, the text its legend entry shows, so
  `scatter!(ax, xs, ys; label = "wild type")` announces "wild type, element 3 of 10: …" to
  screen readers. Passing `label` to `interactables(plot; …)` or a constructor still names the
  layer, and `label = nothing` leaves the name out. A plot with no `label`, or one written in
  LaTeX or rich text (whose markup a screen reader would read out), announces what it did
  before (#304).

### Fixed
- A slice built from a `lines!` plot (or `stairs`, `series`, `band`, `density`) whose data
  has a NaN in one coordinate, such as a missing `y` value, now samples around the gap the
  way the line is drawn. Before, it raised "series 1 has a non-finite coordinate" (#319).
- `masque` warns once per call about the plots it skips, listing each kind, with a count when
  one repeats. Before, it warned once per skipped plot, so two `Axis3` panels with `text!`
  gave two identical warnings per call (#289).
- Two interactables of the same kind in one `masque` call no longer clash over their
  default id. Two `ViewInteractable(ax)` on two axes become `:view` and `:view_2`, the way
  two scatters become `:scatter` and `:scatter_2`; the same holds for `AxisInteractable`,
  `ColorbarInteractable`, `LegendInteractable`, `ThresholdInteractable`, `ROIInteractable`,
  and every other constructor's default. Before, `masque` raised "two interactables use the
  layer id". Ids you choose are unchanged, and two that match still raise. With two
  `AxisInteractable`s, each panel now reads its own coordinates; before, the first one
  answered over both panels (#287).
- A `scatter!` sized in data units (`markerspace = :data`) no longer stops `masque(fig)`
  from showing the figure. Each marker responds over its drawn shape (a square marker over
  its square, a circle over its circle). Passing `radius` to `interactables(plot; …)` still gives circles of that
  many pixels. More generally, a plot `masque(fig)` can't make interactive is now skipped
  with a warning instead of failing the whole widget (#291).
- Showing a `masque` widget outside Pluto no longer throws an `AssertionError`. A
  `backend = :webgl` widget, which has no image to fall back on, shows a box of the figure's
  size saying it is drawn only in Pluto. Widgets in Pluto are unchanged (#288).
- Two tooltip examples, in the `interactables` docstring and on the constructors page, wrote a
  template field as `{x}`, which a tooltip shows as literal text. They now write `$(x)`.
  Thanks to Jah-yee (#303).

## [0.2.1] - 2026-10-04

### Added
- `scatterlines!` on an `Axis3` responds to hover and click, with the same `:scatterlines`
  (markers) and `:scatterlines_line` (line) layers it gives on a 2D `Axis`. Before, `masque`
  skipped it with a warning (#273).
- `arrows2d!` (and `arrows!` on a 2D `Axis`) responds to hover and click: each arrow is one
  element of an `:arrows2d` layer, hit along the drawn arrow from tail to tip, with payload
  `(; index, x, y, u, v)`. Before, `masque` made no layer for it (#274).
- Hovering a line from `lines!`, `stairs!`, `series!`, or `scatterlines!` shows `x` and `y`
  of the plotted point nearest the pointer along the line, and a tooltip template can name
  `x`, `y`, and `i`, that point's index. Clicks and the `@bind` value still pick the whole
  line. Lines on an `Axis3` are unchanged (#262).

### Fixed
- The 0.2 deprecations now show their warning in Pluto and the REPL. Before, Julia showed
  them only when it ran with `--depwarn=yes`, so a notebook still using `CairoBackend(…)`,
  `auto_interactables`, or a keyword form of `RectInteractable` or `RegionInteractable` got
  no warning before 0.3 removes them (#269).
- After a page reload, the highlighted selection matches the value Pluto restored to the
  `@bind` variable. Before, it showed the `selected=` element while the variable held your
  last click, so the next click could clear the selection instead of making it (#272).
- A slice built from plots replaces the hover of exactly those plots. Before, it guessed
  their layer ids by counting the plots passed to it, so slicing only the second of two
  `lines!` plots took over the first one's hover and left the sliced one's in place. It also
  no longer needs `covers = []` when `auto = false` leaves those plots out of the widget,
  where `masque` used to raise an error. A layer you name in `covers` yourself must still be
  in the call (#271).
- Hovering a `datashader!` pixel shows how many points fell in it. Before, with the default
  `operation`, it showed the histogram-equalized colour value, a number near 1 such as
  `0.99998` (#276).
- An `interactables` method for your own plot type no longer needs an `id` keyword:
  `Masque.interactables(ax, p::MyPlot)` works, and `masque` names the layers it returns after
  the plot. Before, `masque` said it had no default for the plot type. A caller's keyword the
  method does not take, as in `interactables(p; tooltip = …)`, now fails with an error that
  names the plot type and says to add `; kwargs...`, not a bare `MethodError`
  (#270).

## [0.2.0] - 2026-10-03

Some calls written for 0.1 behave differently: each is marked **Breaking** below, and the
categorical and date payloads under Fixed are a change too. The forms listed under Deprecated
still work and are removed in 0.3.

### Changed
- Clicking the selected mark or legend entry again clears the selection, and the `@bind`
  value goes back to `nothing`. Before, a selection could only be replaced by another click.
- **Breaking:** `masque(fig, xs...)` adds to the interactions `masque(fig)` builds instead of
  replacing them, so `masque(fig, ViewInteractable(ax))` keeps every hover and click and adds
  panning. An interactable whose `id` matches a default layer's replaces that layer. To keep
  the old behavior, where only the interactables you pass respond, add `auto = false`:
  `masque(fig, ints; auto = false)`. Two layers with the same id now raise an error.
- **Breaking:** heatmap and image grids are now a `GridInteractable` instead of a
  `RectInteractable`, and `masque(fig)` builds one for each `heatmap!` and `image!`. Build one
  with `GridInteractable(ax, xedges, yedges, values)` or `GridInteractable(ax, p)` for a heatmap
  or image plot. `RectInteractable` is now the list of rectangles only. Code that checks
  `isa RectInteractable` for a heatmap layer needs `GridInteractable`.
- **Breaking:** choose the backend by name, `masque(fig; backend = :cairo)` or
  `backend = :webgl`, and set `max_width` and `px_per_unit` as `masque` keywords, which both
  backends now accept: `px_per_unit = 3` also sharpens a CairoMakie PNG. The
  `CairoBackend(; max_width)` and `WebGLBackend(; px_per_unit, max_width)` objects still work,
  are deprecated, and are removed in 0.3; when a call passes both a backend object
  and `masque`'s `max_width`, the keyword now wins. A third-party `AbstractBackend`'s `_ppu`,
  `context`, and `make_widget` methods take `max_width` as a new last argument.
- `RectInteractable` and `RegionInteractable` take their shapes as the second argument, like
  the other element constructors: `RectInteractable(ax, rects)` and
  `RegionInteractable(ax, regions; payloads)`. `payloads` is now optional for
  `RegionInteractable` and defaults to each region's `index`.
- Where two plots overlap, the one drawn on top now gets the pointer: on each axis, the plot
  created last. A graph's nodes respond over its edges, and points respond over the line or
  shape drawn before them. `interactables(fig)` lists each axis's plots in that order, the
  plot created last first; layer ids are unchanged.
- A legend with no `targets` links to the layers of the `masque` call it is in, including
  layers built with `interactables(plot)` and calls with `auto = false`.

### Added
- `masque(fig; overlaystyle = (; …))` sets the look of highlights, the selection, the
  crosshair, and ROI boxes for one widget: their color, outline widths, fill opacities, and
  the ROI grips. Keys you leave out keep the built-in look. Most keys are also `--masque-*` CSS
  custom properties, which a page can set without Julia. See the Overlay styling section of
  the API page.
- Threshold lines, ROI boxes, and pan and orbit views each get a Tab stop after the plot.
  Arrow keys move the line or the box, or pan or rotate the view; Alt with an arrow resizes an
  ROI box, and `+` / `-` zoom a pan view. The `@bind` value updates once, when the key is
  released.
- `interactables(plot; tooltip, payloads, label, id)` changes one plot's layer without
  rebuilding the rest: `masque(fig, interactables(s; tooltip = masque"…"))`. It keeps the
  layer's id, so `selected=` and legend links still work. `stem!`, `scatterlines!`,
  `boxplot!`, and `annotation!` can be customized this way too.
- `interactables(fig)` and `interactables(ax)` return the interactables `masque(fig)` builds,
  for the whole figure or one axis.
- A recipe can define `Masque.interactables(ax, p::MyPlot; id, kwargs...)`, and `masque(fig)`
  uses it for every plot of that type.
- `AxisInteractable` works on a `PolarAxis`: hovering shows the angle and radius under the
  pointer, and a click returns them as `x` and `y` in the order the axis plots them (angle in
  radians first, unless `theta_as_x = false`). It works in a static export too. Thresholds,
  ROI boxes, slices, and pan views still raise an error on a `PolarAxis`.
- `hexbin!` plots respond: each hexagon is one mark, and hovering shows its center and its
  count (the summed weight when `weights` is given). `PolygonInteractable(ax, p)` builds the
  layer, `:hexbin`, for one hexbin plot.

### Deprecated
- `auto_interactables(fig)`: use `interactables(fig)`. It will be removed in 0.3.
- `RectInteractable(ax; grid = (xedges, yedges, values))` and `RectInteractable(ax, p)` for a
  heatmap or image: use `GridInteractable`. They return a `GridInteractable` until they are
  removed in 0.3.
- `RectInteractable(ax; rects = …)` and `RegionInteractable(ax; regions = …)`: pass the shapes
  positionally, `RectInteractable(ax, rects)` and `RegionInteractable(ax, regions)`. The keyword
  forms will be removed in 0.3.

### Fixed
- The tooltip that follows the pointer (an axis or colorbar readout, a threshold, an ROI, a
  view, a slice) now points at the pointer. Before, its arrow sat about 24 pixels to the side.
- `masque(fig)` no longer fails when a scatter has one marker size per point
  (`scatter!(…; markersize = [10, 20, 30])`, or a GraphMakie `graphplot` with `node_size` or
  `ilabels`). Each point now gets a highlight and click target the size of its own marker.
  `PointInteractable`'s `radius` also takes one value per point.
- `masque(fig)` no longer fails when `poly!` draws shapes instead of point rings: a `Rect2f`,
  a `Circle`, a `Polygon`, a `MultiPolygon`, or a vector of them, and so `tricontourf!` works
  too. Each entry of the vector is one hover and click target, the same element its `color`
  colors, and a polygon's holes are not part of it. A single `MultiPolygon` is one target per
  polygon, since Makie colors each one separately.
- A `band!` drawn with `direction = :y` now responds where it is drawn. Before, its hover and
  click target was the band mirrored across the diagonal.
- `masque(fig)` no longer fails when an `arrows3d!` gives one direction for every arrow
  (`arrows3d!(ax, points, Vec3f(1, 0, 1))`).
- A plot moved by `translate!`, `scale!`, or `rotate!` now responds where it is drawn, and so
  does a scatter drawn with `marker_offset` (pixel or data markerspace) and a `text!` with
  `markerspace = :data`, on linear and scaled axes alike. A `meshscatter!` enlarged by
  `scale!` gets a target of the enlarged size. Before, these targets stayed at the unmoved
  positions and sizes. Tooltips still show the plot's own data values. A rotated plot whose
  targets are rectangles (bars, a heatmap) is skipped with a warning, since its rectangles are
  no longer axis-aligned.
- A plot drawn with `space = :relative`, `:pixel`, or `:clip` is now skipped with a warning, as
  such text already was. Before, its targets were placed as if its positions were data.
- Thick strokes respond over their whole width. A line's hover and click target now covers
  its `linewidth` (it was a fixed 6 px either side), a scatter marker's covers its
  `strokewidth`, bars and polygons respond over their drawn outline, and `errorbars!` and
  `rangebars!` respond on their whiskers.
- On a categorical or date axis, default tooltips and events show the value you plotted:
  `x = "b"` for `Makie.Categorical(["a", "b", "c"])`, `x = "2024-01-02"` for dates. Before,
  they showed Makie's internal number (`2.0`, or milliseconds since the epoch). On those axes
  `x`, `y`, and `z` are now strings, so arithmetic such as `pick.x + 1` no longer works there;
  pass `payloads` to keep numbers of your own.

## [0.1.1] - 2026-10-01

### Changed
- Tooltip numbers show up to four significant figures, so `0.30000000000000004` reads `0.3`.
  This covers the default tooltip, a heatmap cell's value, and a template field with no
  format spec. Whole numbers show in full, and a number too large for four figures (10 000 or
  more) rounds to a whole number (`123456.789` reads `123457`). Axis and colorbar readouts,
  slice samples, and drag labels keep their trailing zeros (`2.500`), so the label does not
  change width as the pointer moves. The `@bind` value is not rounded.

### Added
- `masque(...; tooltip_sigdigits = 4)` sets those significant figures, from 1 to 17.

## [0.1.0] - 2026-09-28

First registered release. It adds hover tooltips and click selection to Makie figures in a
Pluto notebook, and sends the clicked element to the rest of the notebook through `@bind`.
Code written for an earlier development version, installed from the repository, needs 1
added to the `index` in `colors = (; palette, index)`, which is now 1-based like every other
Masque index.

### Added
- `masque(fig)` makes a figure interactive in a Pluto cell, and `@bind pick masque(fig)` binds
  what the reader clicks. It picks up scatters, lines, bars, heatmaps and images, polygons,
  text, legends, and colorbars from the figure. `masque(fig, interactables)` uses the list you
  pass instead.
- Interactables for each kind of mark and gesture: `PointInteractable`,
  `SegmentInteractable`, `RectInteractable` (bars and heatmap or image grids),
  `PolygonInteractable`, `TextInteractable`, `LegendInteractable`, `AxisInteractable` and
  `ColorbarInteractable` (coordinate readouts), `SliceInteractable` (sample series at the
  cursor), `ThresholdInteractable` (a draggable line), `ROIInteractable` (a brush box that can
  select the marks inside it), and `ViewInteractable` (pan and wheel zoom on a 2D axis, orbit
  on an `Axis3`). `RegionInteractable` and `FunctionInteractable` add your own hit regions
  without writing JavaScript.
- Typed `@bind` values. A click on a mark or a legend entry gives an `ElementEvent` or a
  `LegendEvent`, with a 1-based `index` and the Julia object you passed as `payload`, so
  `ev.payload.field` reads it back. A heatmap or image cell gives a `GridCellEvent`, and a
  brushed block of cells a `GridWindowEvent`, both with 1-based cell indices. `AxisEvent`, `ColorbarEvent`,
  `ThresholdEvent`, and `BoundsEvent` carry the coordinates or value you picked.
- Tooltips that show an element's payload, or your own text from a `masque"..."` template.
  They take their light or dark theme from the figure's background.
- `selected=` sets the starting selection, so a second widget can show the element clicked in
  the first.
- Two backends, CairoMakie (a static image) and WGLMakie (a live canvas, for animation, large
  data, and live 3D), with the same overlay and `@bind` values on both. Each is a package
  extension. If both are loaded, `masque` uses CairoMakie unless you pass
  `backend = Base.get_extension(Masque, :MasqueWGLMakieExt).WebGLBackend()`.
- `Axis`, `Axis3`, and `PolarAxis`, with some plot types skipped on the last two. A figure
  that holds an `LScene` is refused.
- Keyboard navigation between elements, and screen-reader announcements for each one.
- Tooltips and highlights keep working in a static HTML export of the notebook.
- User documentation at <https://jowch.github.io/Masque.jl>.

Requires Julia 1.10 or later, Makie 0.24, and CairoMakie 0.15 or WGLMakie 0.13.

[Unreleased]: https://github.com/jowch/Masque.jl/compare/v0.6.0...HEAD
[0.6.0]: https://github.com/jowch/Masque.jl/compare/v0.5.6...v0.6.0
[0.5.6]: https://github.com/jowch/Masque.jl/compare/v0.5.5...v0.5.6
[0.5.5]: https://github.com/jowch/Masque.jl/compare/v0.5.4...v0.5.5
[0.5.4]: https://github.com/jowch/Masque.jl/compare/v0.5.3...v0.5.4
[0.5.3]: https://github.com/jowch/Masque.jl/compare/v0.5.2...v0.5.3
[0.5.2]: https://github.com/jowch/Masque.jl/compare/v0.5.1...v0.5.2
[0.5.1]: https://github.com/jowch/Masque.jl/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/jowch/Masque.jl/compare/v0.4.5...v0.5.0
[0.4.5]: https://github.com/jowch/Masque.jl/compare/v0.4.4...v0.4.5
[0.4.4]: https://github.com/jowch/Masque.jl/compare/v0.4.3...v0.4.4
[0.4.3]: https://github.com/jowch/Masque.jl/compare/v0.4.2...v0.4.3
[0.4.2]: https://github.com/jowch/Masque.jl/compare/v0.4.1...v0.4.2
[0.4.1]: https://github.com/jowch/Masque.jl/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/jowch/Masque.jl/compare/v0.3.1...v0.4.0
[0.3.1]: https://github.com/jowch/Masque.jl/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/jowch/Masque.jl/compare/v0.2.2...v0.3.0
[0.2.2]: https://github.com/jowch/Masque.jl/compare/v0.2.1...v0.2.2
[0.2.1]: https://github.com/jowch/Masque.jl/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/jowch/Masque.jl/compare/v0.1.1...v0.2.0
[0.1.1]: https://github.com/jowch/Masque.jl/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/jowch/Masque.jl/releases/tag/v0.1.0
