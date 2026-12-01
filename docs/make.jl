using Documenter
using DocumenterVitepress
using Masque

if get(ENV, "MASQUE_SKIP_EMBED_EXPORT", "") == "true"
    @info "MASQUE_SKIP_EMBED_EXPORT set — reusing players already in src/embeds"
else
    include("export_embeds.jl")
    export_embeds(joinpath(@__DIR__, "src", "embeds"))
end

include("player_fallback.jl")

# Vitepress serves every page at its Markdown path (clean URLs, no trailing slash), so a link
# from a page resolves against the page's folder in the source tree.
const PRETTY_URLS = false
const DOCS_BUILD = joinpath(@__DIR__, "build")
const EMBEDS_DIR = joinpath(@__DIR__, "src", "embeds")

# `@eval` entry point for a player's text twin. Harvest's `<name>.fallback.toml` adds the
# idle figure and readouts; without it (MASQUE_SKIP_EMBED_EXPORT on a fresh checkout) the
# twin still has every note and code cell. Under a segment's iframe, pass its `segment`.
function masque_fallback(name::AbstractString; segment = nothing)
    side = joinpath(EMBEDS_DIR, name * ".fallback.toml")
    doc = isfile(side) ? TOML.parsefile(side) : Dict{String, Any}()
    image = haskey(doc, "image") && isfile(joinpath(EMBEDS_DIR, doc["image"])) ?
        embeds_href(doc["image"]; build = DOCS_BUILD, pretty = PRETTY_URLS) : nothing
    return fallback_markdown(
        joinpath(EMBEDS_DIR, name * ".jl");
        image, outputs = get(doc, "outputs", Dict{String, String}()), segment,
    )
end

# DocumenterVitepress writes every admonition it doesn't know as a `tip`, which would show each
# player's text twin, open, under the player. Vitepress has `details` (collapsed) and `info`
# containers too, so keep those kinds. masque-embed.ts finds the twin as the `details` block
# right after the player.
function DocumenterVitepress.render(
        io::IO, mime::MIME"text/plain", node::Documenter.MarkdownAST.Node,
        admonition::Documenter.MarkdownAST.Admonition, page, doc; kwargs...,
    )
    category = admonition.category == "note" ? "tip" : admonition.category
    if !(category in ("tip", "info", "details", "warning", "danger", "caution"))
        isempty(admonition.title) && (admonition.title = category)
        category = "tip"
    end
    println(io, "\n::: ", category, " ", admonition.title)
    DocumenterVitepress.render(io, mime, node, node.children, page, doc; kwargs...)
    return println(io, "\n:::")
end

# A Masque widget shows as HTML (the figure with its overlay) and as a PNG (the figure alone).
# DocumenterVitepress prefers PNG to HTML, which would show the `@example` widgets on the
# publish page as plain pictures, so rank HTML above PNG.
DocumenterVitepress.mime_priority(::MIME"text/html") = 4.5

# DocumenterVitepress wraps HTML output that has a `<script>` in `<ClientOnly>`, so the page's
# HTML holds nothing there: without scripts, the reader would not see the widget's figure,
# and with them the figure would pop in after the page drew. Render it on the server instead,
# with each script's `type` set to one the browser does not run; `v-exec-scripts`
# (`.vitepress/theme/index.ts`) runs them once the page is live, keeping any `type` they had.
function _defer_scripts(html::AbstractString)
    return replace(
        html, r"<script\b([^>]*)>"i => function (tag)
            attrs = match(r"<script\b([^>]*)>"i, tag).captures[1]
            attrs = replace(attrs, r"(\s)type="i => s"\1data-vp-type=")
            return "<script type=\"text/x-vp-deferred\"$(attrs)>"
        end,
    )
end

function DocumenterVitepress.render_mime(
        io::IO, mime::MIME"text/html", node, element, page, doc; kwargs...,
    )
    html = repr(mime, element)
    scripts = occursin(r"<script"i, html)
    scripts && (html = _defer_scripts(html))
    # The same escaping as DocumenterVitepress: the HTML sits in a JS template literal inside
    # an HTML attribute.
    esc = IOBuffer()
    for char in html
        char === '\\' ? write(esc, "\\\\") :
            char === '<' ? write(esc, "&lt;") :
            char === '>' ? write(esc, "&gt;") :
            char === '&' ? write(esc, "&amp;") :
            char === '\'' ? write(esc, "&#39;") :
            char === '`' ? write(esc, "\\`") :
            char === '\n' ? write(esc, "&#10;") :
            char === '"' ? write(esc, "&quot;") :
            char === '$' ? write(esc, "\\\$") : write(esc, char)
    end
    directive = scripts ? " v-exec-scripts" : ""
    return println(io, "<div class=\"vp-raw-html\"", directive, " v-html=\"`", String(take!(esc)), "`\"></div>")
end

# The players are pages of their own, loaded into iframes by URL, so Vitepress must copy them
# as they are: `public/` is served unchanged at the site root. Their idle pictures stay in
# `embeds/` too, where the text twins' Markdown images point.
let public = joinpath(@__DIR__, "src", "public", "embeds")
    rm(public; force = true, recursive = true)
    mkpath(public)
    for name in readdir(EMBEDS_DIR)
        endswith(name, ".jl") && continue
        cp(joinpath(EMBEDS_DIR, name), joinpath(public, name))
    end
    # measure_players.mjs fills this in after the build (config.mts links it on every page).
    touch(joinpath(public, "heights.css"))
end

makedocs(;
    modules = [Masque],
    authors = "Jonathan Chen <jwhc@ucla.edu>",
    sitename = "Masque.jl",
    format = DocumenterVitepress.MarkdownVitepress(;
        repo = "github.com/jowch/Masque.jl",
        devbranch = "main",
        devurl = "dev",
        deploy_url = "https://jowch.github.io/Masque.jl",
    ),
    pages = [
        "Home" => "index.md",
        "Getting started" => "getting-started.md",
        "How Masque works" => "concepts.md",
        "Guides" => [
            "Show data on hover" => [
                "Tooltips" => "tooltips.md",
                "Read coordinates" => "readouts.md",
                "Slice across series" => "slice.md",
            ],
            "Send selections to your notebook" => [
                "What each mark returns" => "marks.md",
                "Selection" => "selection.md",
                "Brush a region" => "roi.md",
                "Heatmaps and images" => "grids.md",
                "Legend" => "legend.md",
                "Linked views" => "linked-views.md",
                "Use selections in other cells" => "use-selections.md",
            ],
            "Build a widget" => [
                "Build a widget" => "widgets.md",
                "Update the figure" => "onchange.md",
                "Sliders, toggles and menus" => "controls.md",
                "Label points into classes" => "label-points.md",
            ],
            "Move around a figure" => [
                "Explore a 3D figure" => "explore-3d.md",
                "Pan, zoom and orbit" => "view.md",
            ],
            "Extend Masque" => [
                "Your own plot types" => "recipes.md",
                "Custom shapes" => "custom.md",
            ],
        ],
        "Plot types" => [
            "All plot types" => "plots.md",
            "Points and labels" => [
                "scatter!" => "plots/scatter.md",
                "meshscatter!" => "plots/meshscatter.md",
                "text!" => "plots/text.md",
                "annotation!" => "plots/annotation.md",
            ],
            "Distributions" => [
                "violin!" => "plots/violin.md",
                "boxplot!" => "plots/boxplot.md",
                "rainclouds!" => "plots/rainclouds.md",
                "density!" => "plots/density.md",
                "qqplot! / qqnorm!" => "plots/qqplot.md",
            ],
            "Bars" => [
                "barplot!" => "plots/barplot.md",
                "hist!" => "plots/hist.md",
                "waterfall!" => "plots/waterfall.md",
                "crossbar!" => "plots/crossbar.md",
                "hspan! / vspan!" => "plots/hspan.md",
            ],
            "Lines" => [
                "lines!" => "plots/lines.md",
                "series!" => "plots/series.md",
                "stairs!" => "plots/stairs.md",
                "scatterlines!" => "plots/scatterlines.md",
                "ecdfplot!" => "plots/ecdfplot.md",
                "contour!" => "plots/contour.md",
                "arc!" => "plots/arc.md",
            ],
            "Grids" => [
                "heatmap! / image!" => "plots/heatmap.md",
                "contourf!" => "plots/contourf.md",
                "hexbin!" => "plots/hexbin.md",
                "datashader!" => "plots/datashader.md",
                "spy!" => "plots/spy.md",
            ],
            "3D" => [
                "Points and lines on an Axis3" => "plots/points3d.md",
                "surface!" => "plots/surface.md",
                "arrows3d!" => "plots/arrows3d.md",
                "wireframe!" => "plots/wireframe.md",
            ],
            "Segments and arrows" => [
                "linesegments!" => "plots/linesegments.md",
                "errorbars!" => "plots/errorbars.md",
                "rangebars!" => "plots/rangebars.md",
                "hlines! / vlines!" => "plots/hlines.md",
                "ablines!" => "plots/ablines.md",
                "arrows2d!" => "plots/arrows2d.md",
                "stem!" => "plots/stem.md",
            ],
            "Areas and shapes" => [
                "poly!" => "plots/poly.md",
                "band!" => "plots/band.md",
                "pie!" => "plots/pie.md",
                "voronoiplot!" => "plots/voronoiplot.md",
                "tricontourf!" => "plots/tricontourf.md",
                "triplot!" => "plots/triplot.md",
            ],
            "Several parts" => [
                "streamplot!" => "plots/streamplot.md",
            ],
        ],
        "Examples" => [
            "Examples" => "gallery.md",
            "Compare a cluster" => "gallery/cluster.md",
            "Threshold a mask" => "gallery/threshold.md",
            "Annotate a segmentation" => "gallery/segmentation.md",
            "Filter one plot from another" => "gallery/linked.md",
            "From a heatmap cell to its trace" => "gallery/heatmap-trace.md",
            "Summarize the points in a box" => "gallery/boxselect.md",
            "Measure a region of an image" => "gallery/image.md",
        ],
        "Reference" => [
            "Supported plots and axes" => "support.md",
            "Constructors" => "constructors.md",
            "API" => "api.md",
            "Backends" => "backends.md",
            "Publish outside Pluto" => "publish.md",
            "Keyboard and screen readers" => "accessibility.md",
            "Performance" => "performance.md",
            "Design and limitations" => "design.md",
            "Troubleshooting" => "troubleshooting.md",
            "Upgrading" => "upgrading.md",
        ],
        "Contributing" => "contributing.md",
    ],
    doctest = false,
    checkdocs = :exports,
    warnonly = false,
)

# The site used to be Documenter's, at `page/` URLs: links to it are out there (the README's
# and General's history, posts, search results). Vitepress serves `page.html` at `page`, so give
# each old URL a page that sends the reader on. That includes pages with a folder of their
# own (`gallery`, `plots`): GitHub Pages serves `gallery.html` at `gallery` even when a `gallery/`
# folder exists, so the stub at `gallery/index.html` answers only `gallery/` and can't loop.
for site in filter(d -> all(isdigit, d), readdir(DOCS_BUILD)), (dir, _, files) in walkdir(joinpath(DOCS_BUILD, site))
    occursin("embeds", relpath(dir, joinpath(DOCS_BUILD, site))) && continue
    for file in files
        (endswith(file, ".html") && file ∉ ("index.html", "404.html")) || continue
        name = file[1:(end - 5)]
        isfile(joinpath(dir, name, "index.html")) && continue
        mkpath(joinpath(dir, name))
        write(
            joinpath(dir, name, "index.html"),
            """<!doctype html><meta charset="utf-8"><title>Moved</title>
            <meta http-equiv="refresh" content="0; url=../$(name)">
            <link rel="canonical" href="../$(name)">
            <script>location.replace("../$(name)" + location.hash)</script>
            <p>This page moved to <a href="../$(name)">$(name)</a>.</p>
            """,
        )
    end
end

# Reserve each player's height at every column width, so pages don't move as players load
# (test/e2e/measure_players.mjs, which needs its npm install). The docs job sets
# MASQUE_MEASURE_PLAYERS; a local build keeps the iframe heights in the Markdown.
if get(ENV, "MASQUE_MEASURE_PLAYERS", "") == "true"
    run(Cmd(`node measure_players.mjs $DOCS_BUILD`; dir = joinpath(@__DIR__, "..", "test", "e2e")))
end

DocumenterVitepress.deploydocs(;
    repo = "github.com/jowch/Masque.jl",
    target = DOCS_BUILD,
    branch = "gh-pages",
    devbranch = "main",
    push_preview = false,
)
