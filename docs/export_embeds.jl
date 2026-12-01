import Pkg
using Base64
using Pluto
using SHA
using TOML
using UUIDs

# Homebrew cell-series player harvest. Embeds keep nbpkg on and run in-process against
# docs/Project.toml.
# Every click the overlay can post is recorded (`player_states`), so a player reads like
# live `@bind`. Drags are continuous: the TOML lists a few, and the rest stay overlay-only.

include("player_pipeline.jl")
include("bind_cell.jl")

const PLAYER_CELL_ID = UUID("e1be0000-0000-4000-8000-000000000001")
# Snapshot bytes a player ships beyond idle, after identical snapshots are merged
# (`snapshot_table`). Over it fails the build: design the notebook so its clicks fit,
# e.g. a coarser grid, rather than dropping clicks.
const EMBED_BUDGET = 2 * 1024 * 1024

function check_budget(path, n_states, n_snaps, extra)
    extra > EMBED_BUDGET || return nothing
    return error(
        "embed $(basename(path)): $n_states states make $n_snaps distinct snapshots, " *
            "$(round(extra / 1024^2; digits = 2)) MiB beyond idle (budget $(EMBED_BUDGET ÷ 1024^2) MiB). " *
            "Fewer clickable marks, or a cheaper readout below the widget.",
    )
end

# The manifest the widget cell published (`published_to_js`).
function widget_manifest(cell)
    for v in values(cell.published_objects)
        v isa AbstractDict && haskey(v, "layers") && return v
    end
    return error("widget cell published no manifest")
end

function cell_output_html(c::Pluto.Cell)
    mime = string(c.output.mime)
    body = c.output.body
    html, n_inlined = if mime == "text/html" && body isa AbstractString
        rewrite_published_to_js(body, c.published_objects)
    elseif body isa AbstractString
        s = body
        if mime == "text/plain" && length(s) >= 2 && startswith(s, '"') && endswith(s, '"')
            s = s[2:(end - 1)]
        end
        "<pre>$(html_escape(s))</pre>", 0
    else
        "<pre>$(html_escape(repr(body)))</pre>", 0
    end
    return wrap_scripts_for_static(html), n_inlined
end

function png_bytes_from_html(html::AbstractString)
    m = match(r"data:image/png;base64,\s*([A-Za-z0-9+/=]+)", html)
    m === nothing && return 0
    # 4 base64 chars → 3 bytes, ignore padding
    return (sizeof(m.captures[1]) * 3) ÷ 4
end

function manifest_bytes(published::AbstractDict)
    isempty(published) && return 0
    return maximum(sizeof(json_write(jsonable(v))) for v in values(published); init = 0)
end

function harvest_session(; distributed::Bool)
    session = Pluto.ServerSession()
    session.options.server.disable_writing_notebook_files = true
    session.options.evaluation.workspace_use_distributed = distributed
    return session
end

# In-process: Malt.InProcessWorker leaves LOAD_PATH at --project=docs (nbpkg is a no-op).
# Mark nbpkg instantiated so Pluto does not Pkg.instantiate the file's own env.
# Distributed fallback: point nbpkg_ctx at docs/ so the worker's ACTIVE_PROJECT is the harvest env.
function open_embed(session::Pluto.ServerSession, path::AbstractString; retarget_docs::Bool)
    nb = Pluto.load_notebook(path; disable_writing_notebook_files = true)
    Pluto.will_use_pluto_pkg(nb) || error("embed $path must keep nbpkg on (will_use_pluto_pkg)")
    if retarget_docs
        docs_dir = normpath(joinpath(@__DIR__))
        nb.nbpkg_ctx = Pluto.PkgCompat.load_ctx(docs_dir)
        @info "harvest: retargeted nbpkg_ctx at docs/" docs_dir
    end
    nb.nbpkg_ctx_instantiated = true
    session.notebooks[nb.notebook_id] = nb
    Pluto.update_save_run!(session, nb, nb.cells; run_async = false, save = false)
    return nb
end

function assert_no_errors(nb, path)
    errored = [c for c in nb.cells if c.errored]
    for c in errored
        firstline = first(split(strip(string(c.code)), '\n'))
        @error "cell errored in $(basename(path))" code = firstline output = string(c.output.body)
    end
    isempty(errored) || error("embed $(basename(path)) has errored cell(s)")
    return nothing
end

function package_load_failed(nb)
    for c in nb.cells
        c.errored || continue
        msg = lowercase(string(c.output.body))
        occursin("masque", msg) || occursin("cairomakie", msg) || occursin("package", msg) || continue
        return true
    end
    return false
end

function bind_cell(nb, bond::Symbol)
    needle = "@bind $bond"
    hits = [c for c in nb.cells if is_bind_cell(c.code, bond)]
    isempty(hits) && error("no cell with `$needle`")
    length(hits) == 1 || error("multiple `$needle` cells")
    return only(hits)
end

function snapshot_cells(nb, player, bond::Symbol)
    if haskey(player, "cells")
        ids = UUID.(player["cells"])
        return [nb.cells_dict[id] for id in ids]
    end
    defining = bind_cell(nb, bond)
    dependents = Pluto.where_referenced(nb.topology, Set([bond]))
    seen = Set{UUID}([defining.cell_id])
    cells = Pluto.Cell[defining]
    for c in nb.cells
        c.cell_id == PLAYER_CELL_ID && continue
        c in dependents || continue
        c.cell_id in seen && continue
        push!(seen, c.cell_id)
        push!(cells, c)
    end
    return cells
end

function set_bond!(session, nb, bond::Symbol, js_shape)
    nb.bonds[bond] = Pluto.BondValue(js_shape)
    Pluto.set_bond_values_reactive(;
        session, notebook = nb, bound_sym_names = [bond], run_async = false,
    )
    return nothing
end

function record_state(cells)
    htmls = Dict{String, String}()
    n_inlined = 0
    png_b = 0
    man_b = 0
    for c in cells
        html, n = cell_output_html(c)
        htmls[string(c.cell_id)] = html
        n_inlined += n
        png_b = max(png_b, png_bytes_from_html(html))
        man_b = max(man_b, manifest_bytes(c.published_objects))
    end
    return (; htmls, n_inlined, png_b, man_b)
end

function _css_brace_inner(css::AbstractString, open::Int)
    n = ncodeunits(css)
    depth = 0
    j = open
    while j <= n
        c = css[j]
        if c == '{'
            depth += 1
        elseif c == '}'
            depth -= 1
            if depth == 0
                inner_start = nextind(css, open)
                inner_end = prevind(css, j)
                inner_start > inner_end && return ""
                return String(strip(SubString(css, inner_start, inner_end)))
            end
        end
        j = nextind(css, j)
    end
    return error("unterminated CSS brace group")
end

# Pluto ships palettes as `@media (prefers-color-scheme: …)`. Documenter's toggle is a
# class, not OS preference, so rewrite those wrappers to `html.pluto-dark`.
function unwrap_prefers_color_scheme(css::AbstractString, scheme::AbstractString)
    needle = "@media (prefers-color-scheme: $scheme)"
    start = findfirst(needle, css)
    start === nothing && error("expected `$needle` in Pluto theme CSS")
    i = last(start)
    n = ncodeunits(css)
    while i <= n && css[i] != '{'
        i = nextind(css, i)
    end
    i > n && error("no opening brace for $needle")
    return _css_brace_inner(css, i)
end

function pluto_theme_css()
    frontend = joinpath(pkgdir(Pluto), "frontend", "themes")
    light = unwrap_prefers_color_scheme(read(joinpath(frontend, "light.css"), String), "light")
    dark = unwrap_prefers_color_scheme(read(joinpath(frontend, "dark.css"), String), "dark")
    light = replace(light, ":root" => "html:not(.pluto-dark)")
    dark = replace(dark, ":root" => "html.pluto-dark")
    return light * "\n" * dark
end

# JuliaMono for the players' code and text. Pluto 1.0 declares JuliaMono's small Latin files
# first and its full 1 MB Regular, Bold and Italic files after them with no character range, so
# the full files load for any text: about 3 MB per page. Here the full faces come first and the
# Latin faces (27 KB) last, with the characters those files hold, so a full file loads only for
# a character outside them. A family of our own leaves Pluto's faces unused, and
# `--custom-code-font-stack` beats the `JuliaMono` that Pluto's frontend sets on the notebook.
# Italic is drawn from the regular face. The line-number dot is the Latin file's U+00B7 instead
# of U+22C5, which only the full file has. The site theme (`docs/src/.vitepress/theme/style.css`)
# uses the same files and range, so a reader downloads each file once.
const JULIAMONO_URL = "https://cdn.jsdelivr.net/gh/cormullion/juliamono@0.062/webfonts/"
# The characters in JuliaMono-RegularLatin.woff2 and JuliaMono-BoldLatin.woff2 (0.062).
const JULIAMONO_LATIN_RANGE = "U+0020-007E, U+00A0-00A3, U+00A5-00AC, U+00AE-00B4, U+00B6-00FF, U+0101, U+0103, U+0105, U+0107, U+010B, U+010D, U+010F, U+0111, U+0113, U+0117, U+0119, U+011B, U+011F, U+0121, U+0123, U+0127, U+012B, U+012F, U+0131, U+0137, U+013A, U+013C, U+013E, U+0141-0142, U+0144, U+0146, U+0148, U+014B, U+014D, U+0151-0153, U+0155, U+0157, U+0159, U+015B, U+015F-0161, U+0163, U+0165, U+0167, U+016B, U+016F, U+0171, U+0173, U+0175, U+0177-0178, U+017A, U+017C-017E, U+0192, U+0219, U+021B, U+02C6-02C7, U+02D8-02DD, U+0300-0304, U+0306-0308, U+030A-030C, U+0312, U+0326-0328, U+0394, U+03A9, U+03BC, U+03C0, U+1E81, U+1E83, U+1E85, U+1EF3, U+2013-2014, U+2018-201A, U+201C-201E, U+2020-2022, U+2026, U+2030, U+2039-203A, U+2044, U+20AC, U+2122, U+2190-2193, U+21D2, U+2202, U+220F, U+2211-2212, U+221A, U+221E, U+222B, U+2248, U+2260, U+2264-2265, U+2500, U+2502, U+250C, U+2510, U+2514, U+2518, U+251C, U+2524, U+253C, U+2550, U+2560-2561, U+25CA, U+26B2, U+E800, U+FB01-FB02"
const PLAYER_FONT_CSS = """
@font-face {
  font-family: "Masque Mono";
  src: url("$(JULIAMONO_URL)JuliaMono-Regular.woff2") format("woff2");
  font-weight: 400;
  font-display: swap;
}
@font-face {
  font-family: "Masque Mono";
  src: url("$(JULIAMONO_URL)JuliaMono-Bold.woff2") format("woff2");
  font-weight: 700;
  font-display: swap;
}
@font-face {
  font-family: "Masque Mono";
  src: url("$(JULIAMONO_URL)JuliaMono-RegularLatin.woff2") format("woff2");
  font-weight: 400;
  font-display: swap;
  unicode-range: $JULIAMONO_LATIN_RANGE;
}
@font-face {
  font-family: "Masque Mono";
  src: url("$(JULIAMONO_URL)JuliaMono-BoldLatin.woff2") format("woff2");
  font-weight: 700;
  font-display: swap;
  unicode-range: $JULIAMONO_LATIN_RANGE;
}
:root {
  --julia-mono-font-stack: "Masque Mono", Menlo, "Roboto Mono", "Lucida Sans Typewriter", "Source Code Pro", monospace !important;
}
pluto-notebook {
  --custom-code-font-stack: "Masque Mono" !important;
}
.cm-editor .cm-lineNumbers .cm-gutterElement::after {
  content: "\u00b7" !important;
}
"""

# Cell chrome copied from Pluto `frontend/editor.css` (variables, notebook, output, cell,
# trafficlight, assignee). Palette is not redefined here — it comes from the theme files.
const PLAYER_LAYOUT_CSS = raw"""
:root {
  --pluto-cell-spacing: 17px;
  --pluto-operator-ligatures: none;
  --lato-ui-font-stack: "Lato", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Oxygen-Sans, Cantarell, "Apple Color Emoji", "Segoe UI Emoji", "Segoe UI Symbol", system-ui, sans-serif;
  --custom-code-font-stack: "";
  --code-font-stack: var(--julia-mono-font-stack);
}
html:not(.pluto-dark) { color-scheme: light; }
html.pluto-dark { color-scheme: dark; }
html { font-size: 16px; }
* { box-sizing: border-box; }
html, body {
  margin: 0;
  overflow: hidden;
  background-color: var(--main-bg-color);
  color: var(--pluto-output-color);
  font-family: var(--lato-ui-font-stack);
}
body { position: relative; padding: 2.25rem 0; }
pluto-notebook {
  display: block;
  overflow: hidden;
  background: var(--main-bg-color);
  --code-font-stack: var(--custom-code-font-stack), var(--julia-mono-font-stack);
  padding-left: 25px;
  padding-right: 6px;
}
pluto-output {
  font-family: "Alegreya Sans", "Trebuchet MS", sans-serif;
  font-size: 14.5px;
  font-weight: 400;
  color: var(--pluto-output-color);
  display: block;
  padding-left: 10px;
  padding-right: 10px;
  align-items: baseline;
  overflow: hidden;
  background-color: var(--pluto-output-bg-color);
}
pluto-output pre {
  display: inline-block;
  margin: 0px;
  white-space: pre-wrap;
  word-break: break-all;
  tab-size: 4;
  font-family: var(--julia-mono-font-stack);
  font-size: 0.8rem;
  font-variant-ligatures: none;
}
pluto-cell {
  display: block;
  min-height: calc(23px + 1px + 1px);
  margin-top: var(--pluto-cell-spacing);
  position: relative;
}
pluto-cell:first-child { margin-top: 0; }
pluto-output:not(.rich_output) {
  display: flex;
  flex-wrap: wrap;
  padding-top: 3px;
  padding-bottom: 3px;
}
pluto-output > assignee {
  font-family: var(--julia-mono-font-stack);
  font-size: 0.75rem;
  font-variant-ligatures: none;
  color: var(--cm-color-variable) !important;
  font-weight: 700;
}
pluto-output > assignee::after {
  content: "\a0=\a0";
  opacity: 0.6;
}
pluto-output > assignee:empty { display: none; }
pluto-output > div {
  flex-shrink: 0;
  overflow-y: hidden;
}
pluto-trafficlight {
  box-sizing: content-box;
  width: 4px;
  position: absolute;
  left: -4px;
  top: 0px;
  bottom: 0px;
  pointer-events: none;
  border-top-left-radius: 4px;
  border-bottom-left-radius: 4px;
  border-left-color: var(--normal-cell-color);
  background: var(--normal-cell-color);
  overflow: hidden;
}
.ip-host { isolation: isolate; max-width: 100%; }
.masque-sim-chip {
  position: absolute;
  top: 8px;
  right: 8px;
  z-index: 20;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 8px 4px 6px;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, var(--pluto-output-color) 28%, transparent);
  background: transparent;
  color: var(--pluto-output-color);
  font-family: var(--lato-ui-font-stack);
  font-size: 0.72rem;
  font-weight: 500;
  line-height: 1.2;
  letter-spacing: 0.01em;
  cursor: help;
  user-select: none;
}
.masque-sim-chip-icon {
  width: 13px;
  height: 13px;
  flex: 0 0 auto;
}
.masque-sim-chip-label code {
  font-family: var(--julia-mono-font-stack);
  font-size: 0.92em;
  font-weight: 600;
}
.masque-sim-tip {
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  width: max-content;
  padding: 6px 8px;
  border-radius: 6px;
  border: 1px solid color-mix(in srgb, var(--pluto-output-color) 22%, transparent);
  background: var(--pluto-output-bg-color);
  color: var(--pluto-output-color);
  box-shadow: 0 6px 18px color-mix(in srgb, #000 16%, transparent);
  font-size: 0.72rem;
  font-weight: 400;
  line-height: 1.35;
  letter-spacing: 0;
  text-align: left;
  white-space: nowrap;
  opacity: 0;
  visibility: hidden;
  pointer-events: none;
  transform: translateY(-2px);
  transition: opacity 80ms ease, visibility 80ms ease, transform 80ms ease;
}
.masque-sim-chip:hover .masque-sim-tip,
.masque-sim-chip:focus-visible .masque-sim-tip {
  opacity: 1;
  visibility: visible;
  transform: none;
}
pluto-input {
  display: block;
  position: relative;
}
/* Unfolded source stands in for Pluto's CodeMirror box: same border, same token colors. */
pre.masque-src {
  display: block;
  margin: 0;
  padding: 2px 6px 2px 4px;
  overflow-x: auto;
  white-space: pre;
  tab-size: 4;
  font-family: var(--code-font-stack);
  font-size: 15px;
  line-height: 1.45;
  font-variant-ligatures: none;
  background: transparent;
  color: var(--cm-color-editor-text);
  border: 1px solid var(--normal-cell-color);
  border-left: none;
  border-bottom-right-radius: 4px;
  min-height: 25px;
}
/* Same mapping as Pluto frontend/highlightjs.css: token classes onto the editor palette. */
pre.masque-src .hljs-keyword { color: var(--cm-color-keyword); }
pre.masque-src .hljs-built_in,
pre.masque-src .hljs-type { color: var(--cm-color-builtin); }
pre.masque-src .hljs-literal,
pre.masque-src .hljs-number { color: var(--cm-color-literal); }
pre.masque-src .hljs-string { color: var(--cm-color-string); }
pre.masque-src .hljs-symbol { color: var(--cm-color-symbol); }
pre.masque-src .hljs-comment { color: var(--cm-color-comment); }
pre.masque-src .hljs-meta { color: var(--cm-color-macro); font-weight: 700; }
pluto-cell.masque-note pluto-output {
  font-family: var(--lato-ui-font-stack);
  font-size: 15px;
  padding-top: 0;
  padding-bottom: 0;
}
pluto-cell.masque-note pluto-output p {
  margin: 0.4em 0;
}
"""

function pluto_player_css()
    return PLAYER_FONT_CSS * "\n" * PLAYER_LAYOUT_CSS * "\n" * pluto_theme_css()
end

# The site (DocumenterVitepress) marks dark mode with `dark` on `<html>`, so the player
# starts dark from its first paint instead of waiting for the page to push the theme in.
# Documenter's `themeswap.js` classes (`theme--<name>`, empty for light) still work.
const PARENT_IS_DOC_DARK_JS = raw"""function isDocDark() {
  var c = (window.parent && window.parent.document.documentElement.className) || "";
  if (!c) return false;
  if (/(^|\s)dark(\s|$)/.test(c)) return true;
  if (/(^|\s)theme--(documenter-light|catppuccin-latte)(\s|$)/.test(c)) return false;
  return /(^|\s)theme--/.test(c);
}"""

const BOOT_PLUTO_DARK_JS = """
<script>
{
  $PARENT_IS_DOC_DARK_JS
  try { if (isDocDark()) document.documentElement.classList.add("pluto-dark"); } catch (e) {}
}
</script>
"""

const SIM_CHIP_HTML = raw"""
<div class="masque-sim-chip" tabindex="0" aria-describedby="masque-sim-tip">
  <svg class="masque-sim-chip-icon" viewBox="0 0 16 16" aria-hidden="true">
    <circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" stroke-width="1.4"/>
    <circle cx="8" cy="5.15" r="1" fill="currentColor"/>
    <path d="M8 7.4v4.1" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
  </svg>
  <span class="masque-sim-chip-label">Simulating <code>@bind</code></span>
  <span id="masque-sim-tip" class="masque-sim-tip" role="tooltip">Precomputed snapshots, not a live Julia process.</span>
</div>
"""


function is_markdown_annotation(code::AbstractString)
    s = lstrip(code)
    return startswith(s, "md\"") || startswith(s, "md\"\"\"")
end

function masque_widget_cell(cells, bond)
    needle = "@bind $bond"
    hits = [c for c in cells if is_bind_cell(c.code, bond) && occursin("masque(", c.code)]
    length(hits) == 1 || error("show_code player needs one `$needle masque(...)` cell")
    return only(hits)
end

function source_pre_html(code::AbstractString)
    body = highlight_julia_html(chomp(code))
    return "<pluto-input><pre class=\"masque-src\"><code class=\"language-julia hljs\">$body</code></pre></pluto-input>"
end

# A `nothing` cell is source-only. Pluto prints that as an empty or literal output.
function blank_cell_output(body::AbstractString)
    text = strip(replace(body, r"<[^>]*>" => ""))
    return isempty(text) || text == "nothing"
end

# `show_code` players list every teaching cell. Markdown cells stay folded
# (rendered notes). Code cells stay unfolded (source above the output).
function show_code_cells_html(cells, widget, htmls, widget_html::AbstractString)
    parts = String[]
    for c in cells
        cid = string(c.cell_id)
        body = get(htmls, cid, "")
        if is_markdown_annotation(c.code)
            push!(
                parts, """
                <pluto-cell class="masque-note">
                  <pluto-output class="rich_output">$body</pluto-output>
                </pluto-cell>
                """
            )
        elseif c.cell_id == widget.cell_id
            push!(
                parts, """
                <pluto-cell>
                  <pluto-trafficlight></pluto-trafficlight>
                  $(source_pre_html(c.code))
                  <pluto-output class="rich_output">
                    <div id="masque-widget">
                      $widget_html
                    </div>
                  </pluto-output>
                </pluto-cell>
                """
            )
        else
            output = if blank_cell_output(body)
                ""
            else
                """
                  <pluto-output>
                    <div data-masque-cell="$cid">$body</div>
                  </pluto-output>
                """
            end
            push!(
                parts, """
                <pluto-cell>
                  <pluto-trafficlight></pluto-trafficlight>
                  $(source_pre_html(c.code))
                  $output
                </pluto-cell>
                """
            )
        end
    end
    return join(parts, "\n")
end

function emit_player(path, outpath, player, cells, states, bond::Symbol)
    show_code = get(player, "show_code", false) === true
    widget = show_code ? masque_widget_cell(cells, bond) : first(cells)
    downstream = show_code ? [c for c in cells if c.cell_id != widget.cell_id] : cells[2:end]
    keyed = Pair{String, Any}[]
    n_inlined_total = 0
    png_b = 0
    man_b = 0
    widget_id = string(widget.cell_id)
    src_for_idle = first(states)
    src_for_idle.key == "null" || error("first player state must be idle")
    idle_html = src_for_idle.record.htmls[widget_id]
    idle_png = png_data_url(idle_html)
    for st in states
        key = st.key
        rec = st.record
        cell_snaps = if show_code
            Dict(string(c.cell_id) => rec.htmls[string(c.cell_id)] for c in downstream)
        else
            [rec.htmls[string(c.cell_id)] for c in downstream]
        end
        snap = Dict{String, Any}("cells" => cell_snaps)
        png = png_data_url(get(rec.htmls, widget_id, ""))
        if png !== nothing && png != idle_png
            snap["png"] = png
        end
        push!(keyed, key => snap)
        n_inlined_total += rec.n_inlined
        png_b = max(png_b, rec.png_b)
        man_b = max(man_b, rec.man_b)
    end
    idle_down = String[]
    src_state = src_for_idle
    src_state.record.n_inlined >= 1 || error(
        "idle masque cell in $(basename(path)) inlined $(src_state.record.n_inlined) published objects; rewrite_published_to_js missed getPublishedObject"
    )
    for c in downstream
        push!(idle_down, src_state.record.htmls[string(c.cell_id)])
    end

    n_states = length(states)
    snapshots, extra = snapshot_table(keyed; manifest = widget_manifest(widget))
    check_budget(path, n_states, length(snapshots["snaps"]), extra)

    # The page loads the overlay script, its pictures and each state's cells from `shared/`
    # beside the players, as the Pluto-export players do (`externalize_html`).
    embeds = dirname(outpath)
    overlay = read(joinpath(@__DIR__, "..", "assets", "overlay.js"), String)
    occursin(overlay, something(idle_html, "")) ||
        error("$(basename(path)): the widget's cell doesn't carry this checkout's overlay script")
    snapshots = externalize_table(snapshots, embeds; overlay)
    overlay_src = write_shared(embeds, Vector{UInt8}(overlay), ".js")
    shared(h) = externalize_html(h, embeds; overlay)
    widget_html = shared(inject_manifest_snapshots(something(idle_html), snapshots))
    down_html = shared(join(idle_down, "\n"))
    bond_name = html_escape(string(bond))
    title = html_escape(get(player, "title", "Masque embed"))
    player_css = pluto_player_css()
    show_chip = get(player, "chip", true) !== false
    chip_html = show_chip ? SIM_CHIP_HTML : ""
    downstream_cell = if show_code
        ""
    elseif isempty(downstream)
        ""
    else
        """
        <pluto-cell>
          <pluto-trafficlight></pluto-trafficlight>
          <pluto-output>
            <assignee>$bond_name</assignee>
            <div id="masque-out" data-masque-bind>
              $down_html
            </div>
          </pluto-output>
        </pluto-cell>
        """
    end
    notebook_inner = if show_code
        show_code_cells_html(cells, widget, Dict(k => shared(v) for (k, v) in src_state.record.htmls), widget_html)
    else
        """
        <pluto-cell>
          <pluto-trafficlight></pluto-trafficlight>
          <pluto-output class="rich_output">
            <div id="masque-widget">
              $widget_html
            </div>
          </pluto-output>
        </pluto-cell>
        $downstream_cell
        """
    end

    html = """
    <!doctype html>
    <html lang="en">
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <title>$title</title>
      $(needs_mathjax(widget_manifest(widget)) ? MATHJAX_HEAD : "")
      <script src="$(html_escape(overlay_src))"></script>
      $BOOT_PLUTO_DARK_JS
      <style>
    $player_css
      </style>
    </head>
    <body>
      $chip_html
      <pluto-notebook class="masque-player">
        $notebook_inner
      </pluto-notebook>
      <script>
    {
      $PLAYER_LOOKUP_JS
      function sizeFrame() {
        if (!window.frameElement) return;
        window.frameElement.style.overflow = "hidden";
        window.frameElement.setAttribute("scrolling", "no");
        const nb = document.querySelector("pluto-notebook");
        const padBottom = parseFloat(getComputedStyle(document.body).paddingBottom) || 0;
        const bottom = (nb ? nb.getBoundingClientRect().bottom : document.documentElement.scrollHeight) + padBottom;
        window.frameElement.style.height = Math.max(1, Math.ceil(bottom)) + "px";
      }
      const host = document.querySelector(".ip-host");
      const idlePng = (host && host.querySelector("img") && host.querySelector("img").getAttribute("src")) || "";
      // innerHTML does not run scripts. A swapped cell can be another widget, so
      // rebuild each inline script or the selected highlight never mounts.
      function setCellHtml(el, html) {
        el.innerHTML = html;
        el.querySelectorAll("script").forEach(function (old) {
          if (old.src) return;
          const s = document.createElement("script");
          for (let i = 0; i < old.attributes.length; i++) {
            s.setAttribute(old.attributes[i].name, old.attributes[i].value);
          }
          s.text = old.textContent;
          old.replaceWith(s);
        });
      }
      function apply(snap) {
        const img = host.querySelector("img");
        if (img) {
          const next = snap.png || idlePng;
          if (next && img.getAttribute("src") !== next) img.src = next;
        }
        const out = document.getElementById("masque-out");
        if (out && Array.isArray(snap.cells)) setCellHtml(out, snap.cells.join("\\n"));
        if (snap.cells && !Array.isArray(snap.cells)) {
          Object.keys(snap.cells).forEach(function (id) {
            const el = document.querySelector('[data-masque-cell="' + id + '"]');
            if (el) setCellHtml(el, snap.cells[id]);
          });
        }
        sizeFrame();
      }
      // Each state's cells (and a remounted picture) are a file fetched when the reader gets there.
      const show = latestOnly(jsonFiles(), apply, function () {});
      function applyFromHost(host) {
        const man = host && host.masqueManifest;
        const snaps = man && man.snapshots;
        if (!snaps) return false;
        const file = lookup(snaps, host.value);
        if (!file && host.value != null) console.warn("masque player: no snapshot for", keyOf(snaps, host.value));
        show(file);
        return !!file;
      }
      if (host) {
        let cur = host.value;
        Object.defineProperty(host, "value", {
          configurable: true,
          enumerable: true,
          get: function () { return cur; },
          set: function (v) {
            cur = v;
            applyFromHost(host);
            sizeFrame();
          },
        });
        const dispatch = host.dispatchEvent.bind(host);
        host.dispatchEvent = function (ev) {
          const ok = dispatch(ev);
          if (ev && ev.type === "input") {
            applyFromHost(host);
            sizeFrame();
          }
          return ok;
        };
        host.addEventListener("input", function () {
          applyFromHost(host);
          sizeFrame();
        });
        applyFromHost(host);
      }
      sizeFrame();
      window.addEventListener("load", sizeFrame);
      // Refit when the column changes width (a turned phone, a resized window).
      new ResizeObserver(sizeFrame).observe(document.documentElement);
    }
      </script>
    </body>
    </html>
    """
    mkpath(dirname(outpath))
    write(outpath, html)
    player_bytes = filesize(outpath)
    idle_paid = sizeof(something(idle_html)) + sum(sizeof, idle_down; init = 0)
    return (;
        outpath, n_states, n_snaps = length(snapshots["snaps"]), extra, png_b, man_b, n_inlined_total,
        size = player_bytes, idle_paid,
    )
end

include("pluto_html_export.jl")

function harvest_one(session, path::AbstractString, outdir::AbstractString; retarget_docs::Bool)
    path = abspath(path)
    outdir = abspath(outdir)
    player = parse_player_toml(path)
    haskey(player, "bond") || error("player TOML missing bond in $path")
    bond = Symbol(player["bond"])
    player_segments(player)
    file_hash_before = hash(read(path))
    assert_embed_masque_path_relative(path)

    nb = open_embed(session, path; retarget_docs)
    try
        if package_load_failed(nb)
            return (; failed_pkg = true, nb, info = nothing, cells = nothing, states = nothing)
        end
        assert_no_errors(nb, path)
        cells = snapshot_cells(nb, player, bond)
        isempty(cells) && error("no cells to snapshot in $path")

        widget = get(player, "show_code", false) === true ? masque_widget_cell(cells, bond) : first(cells)
        rows = player_states(player, widget_manifest(widget))
        outpath = joinpath(outdir, splitext(basename(path))[1] * ".html")
        if get(player, "pluto_html", false) === true
            info = emit_pluto_notebook(session, nb, path, outpath, player, cells, bond, rows)
            file_hash_after = hash(read(path))
            file_hash_before == file_hash_after || error("harvest rewrote $path — disable_writing_notebook_files failed")
            return (; failed_pkg = false, nb, info, cells, states = nothing)
        end

        states = NamedTuple[]
        default_rec = record_state(cells)
        for (; key, value) in rows
            rec = if value === nothing
                default_rec
            else
                set_bond!(session, nb, bond, value)
                assert_no_errors(nb, path)
                record_state(cells)
            end
            push!(states, (; key, record = rec))
        end

        outpath = joinpath(outdir, splitext(basename(path))[1] * ".html")
        info = emit_player(path, outpath, player, cells, states, bond)
        file_hash_after = hash(read(path))
        file_hash_before == file_hash_after || error("harvest rewrote $path — disable_writing_notebook_files failed")
        return (; failed_pkg = false, nb, info, cells, states)
    finally
        Pluto.SessionActions.shutdown(session, nb)
    end
end

function harvest_embed(path::AbstractString, outdir::AbstractString)
    path = abspath(path)
    outdir = abspath(outdir)
    @info "harvesting embed" name = basename(path) in_process = true
    session = harvest_session(; distributed = false)
    result = harvest_one(session, path, outdir; retarget_docs = false)
    if result.failed_pkg
        @warn "in-process `using Masque, CairoMakie` failed; retrying with distributed workers + nbpkg_ctx → docs/"
        session2 = harvest_session(; distributed = true)
        result = harvest_one(session2, path, outdir; retarget_docs = true)
        result.failed_pkg && error("embed harvest could not `using Masque, CairoMakie` in-process or via retargeted nbpkg_ctx")
        return merge(result.info, (; harvest = "distributed-retarget"))
    end
    @info "using Masque, CairoMakie resolved in-process"
    return merge(result.info, (; harvest = "in-process"))
end

function find_embed_notebooks()
    d = joinpath(@__DIR__, "src", "embeds")
    isdir(d) || return String[]
    return sort(filter(p -> endswith(p, ".jl") && startswith(readline(p), "### A Pluto.jl notebook ###"), readdir(d; join = true)))
end

# The harvest cache (MASQUE_EMBED_CACHE, set by the docs job on pull requests only). A player
# is reused when nothing that shapes it changed: its notebook, Masque's code and bundle, this
# harvester, the resolved docs packages and Julia. Each notebook harvests into a directory of
# its own, so the cached copy holds every file it wrote, `shared/` files included.
const HARVEST_INPUT_DIRS = ("src", "ext", "assets")
const HARVEST_INPUT_FILES = ("Project.toml", "docs/Project.toml", "docs/Manifest.toml")

function harvest_inputs_hash(repo = normpath(joinpath(@__DIR__, "..")))
    files = String[]
    for d in HARVEST_INPUT_DIRS, (root, _, names) in walkdir(joinpath(repo, d)), n in names
        push!(files, joinpath(root, n))
    end
    append!(files, joinpath.(repo, HARVEST_INPUT_FILES))
    append!(files, filter(f -> endswith(f, ".jl"), readdir(@__DIR__; join = true)))
    ctx = SHA.SHA256_CTX()
    SHA.update!(ctx, codeunits("julia $(VERSION)\n"))
    for f in sort!(unique!(files))
        SHA.update!(ctx, codeunits(relpath(f, repo) * "\n"))
        SHA.update!(ctx, sha256(read(f)))
    end
    return bytes2hex(SHA.digest!(ctx))
end

embed_cache_key(inputs::AbstractString, path::AbstractString) =
    bytes2hex(sha256(inputs * bytes2hex(sha256(read(path)))))[1:32]

# Copy every file under `src` into `dst`, keeping the tree. `shared/` files are named by their
# content, so two players writing the same one write the same bytes.
function merge_tree(src::AbstractString, dst::AbstractString)
    for (root, _, names) in walkdir(src), n in names
        to = joinpath(dst, relpath(joinpath(root, n), src))
        mkpath(dirname(to))
        cp(joinpath(root, n), to; force = true)
    end
    return
end

function export_embeds(outdir = joinpath(@__DIR__, "src", "embeds"))
    if get(ENV, "MASQUE_SKIP_EMBED_EXPORT", "") == "true"
        @info "MASQUE_SKIP_EMBED_EXPORT set — reusing players already in $outdir"
        return
    end
    notebooks = find_embed_notebooks()
    isempty(notebooks) && error("no embed notebooks found under docs/src/embeds/")
    mkpath(outdir)
    cache = get(ENV, "MASQUE_EMBED_CACHE", "")
    inputs = isempty(cache) ? "" : harvest_inputs_hash()
    @info "Harvesting $(length(notebooks)) embed notebook(s)" names = basename.(notebooks) cache = isempty(cache) ? "off" : cache
    reused = 0
    for path in notebooks
        if isempty(cache)
            t0 = time()
            info = harvest_embed(path, outdir)
            log_harvest(path, info, time() - t0)
            continue
        end
        hit = joinpath(cache, embed_cache_key(inputs, path))
        if isdir(hit)
            merge_tree(hit, outdir)
            reused += 1
            @info "✓ embed $(basename(path)) reused from the harvest cache"
            continue
        end
        t0 = time()
        mkpath(cache)
        tmp = mktempdir(cache; cleanup = false)
        info = harvest_embed(path, tmp)
        log_harvest(path, info, time() - t0)
        merge_tree(tmp, outdir)
        mv(tmp, hit)
    end
    if !isempty(cache)
        @info "Harvest cache: reused $(reused) of $(length(notebooks)) player(s)"
        # Keep only this build's entries, so the saved cache doesn't grow with every change.
        keep = Set(embed_cache_key(inputs, p) for p in notebooks)
        for d in readdir(cache)
            d in keep || rm(joinpath(cache, d); recursive = true, force = true)
        end
    end
    return
end

function log_harvest(path, info, seconds)
    elapsed = round(seconds; digits = 1)
    size_kb = round(info.size / 1024; digits = 1)
    extra_kb = round(info.extra / 1024; digits = 1)
    @info "✓ embed $(basename(path))" harvest = info.harvest elapsed_s = elapsed size_kb = size_kb extra_kb = extra_kb n_states = info.n_states n_snaps = info.n_snaps png_bytes = info.png_b manifest_bytes = info.man_b inlined = info.n_inlined_total
    return
end

# nbpkg `Pkg.develop` records an absolute path. Embeds must ship checkout-relative
# (`../../..` from `docs/src/embeds/` to the repo root) so they open off this VM.
const MANIFEST_TOML_RE = r"PLUTO_MANIFEST_TOML_CONTENTS\s*=\s*\"\"\"(.*?)\"\"\""s

function embed_masque_relpath(nb_path::AbstractString, repo = normpath(joinpath(@__DIR__, "..")))
    return replace(relpath(abspath(repo), abspath(dirname(nb_path))), '\\' => '/')
end

function embed_manifest_toml(nb_path::AbstractString)
    src = read(nb_path, String)
    m = match(MANIFEST_TOML_RE, src)
    m === nothing && error("embed $(basename(nb_path)): missing PLUTO_MANIFEST_TOML_CONTENTS")
    return src, m
end

function _nbpkg_masque_entry(parsed)
    deps = get(parsed, "deps", nothing)
    deps isa AbstractDict || return nothing
    masque = get(deps, "Masque", nothing)
    masque isa AbstractVector && return only(masque)
    return masque
end

function embed_masque_nbpkg_path(nb_path::AbstractString)
    _, m = embed_manifest_toml(nb_path)
    parsed = TOML.parse(String(m.captures[1]))
    masque = _nbpkg_masque_entry(parsed)
    masque isa AbstractDict && haskey(masque, "path") ||
        error("embed $(basename(nb_path)): nbpkg Manifest missing [deps.Masque] path")
    return String(masque["path"])
end

function assert_embed_masque_path_relative(nb_path::AbstractString)
    p = embed_masque_nbpkg_path(nb_path)
    isabspath(p) && error("embed nbpkg Masque path must be checkout-relative, got $(repr(p)) in $(basename(nb_path))")
    return p
end

function rewrite_embed_masque_path!(nb_path::AbstractString, repo = normpath(joinpath(@__DIR__, "..")))
    src, m = embed_manifest_toml(nb_path)
    rel = embed_masque_relpath(nb_path, repo)
    old_path = embed_masque_nbpkg_path(nb_path)
    manifest = String(m.captures[1])
    needle = "path = \"$old_path\""
    occursin(needle, manifest) || error("embed $(basename(nb_path)): could not find $needle in nbpkg Manifest")
    new_manifest = replace(manifest, needle => "path = \"$rel\"", count = 1)
    i = m.offset
    j = i + ncodeunits(m.match) - 1
    new_cell = "PLUTO_MANIFEST_TOML_CONTENTS = \"\"\"$(new_manifest)\"\"\""
    new_src = src[1:(i - 1)] * new_cell * src[(j + 1):end]
    if new_src != src
        write(nb_path, new_src)
        @info "rewrote nbpkg Masque path to checkout-relative" path = basename(nb_path) masque_path = rel
    end
    return assert_embed_masque_path_relative(nb_path)
end

function fill_embed_nbpkg(path::AbstractString, repo = normpath(joinpath(@__DIR__, "..")))
    Pluto.activate_notebook_environment(path) do
        Pkg.develop(; path = repo)
        Pkg.add("CairoMakie")
    end
    Pluto.will_use_pluto_pkg(path) || error("fill_embed_nbpkg left nbpkg off for $path")
    rewrite_embed_masque_path!(path, repo)
    return path
end
