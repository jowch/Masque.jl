# c can be a CSS string or any Makie-convertible color.
function _css_color(c)
    c isa AbstractString && return c
    rgba = Makie.RGBAf(Makie.to_color(c))
    r, g, b = round(Int, 255 * rgba.r), round(Int, 255 * rgba.g), round(Int, 255 * rgba.b)
    return rgba.alpha >= 1 ? "rgb($r,$g,$b)" : "rgba($r,$g,$b,$(round(rgba.alpha; digits = 3)))"
end

# Only set kwargs are emitted; unset ones fall through to the overlay's built-in defaults.
# `tooltip_sigdigits`: `nothing` (unset) leaves the frontend's DEFAULT_SIGDIGITS of 4, below an
# axis format string's own precision. Past 17 a Float64 has no more digits to show.

function _check_sigdigits(n)
    n === nothing && return nothing
    n isa Integer && !(n isa Bool) && 1 <= n <= 17 && return Int(n)
    throw(ArgumentError("tooltip_sigdigits must be an integer from 1 to 17, got $(repr(n))"))
end

# What a style colour key takes, for its error message.
const _STYLE_COLOR_FORMS =
    "a color name, a hex code, an `rgb(…)` or `hsl(…)` string, a `var(--…)` reference, or a Makie color"

# A style keyword's colour as CSS, or `nothing` if `v` isn't one. A string must parse as a
# colour, so a typo raises rather than reaching the browser, which drops it without a word.
# It is sent as `rgb(…)`, since Colors.jl also reads forms CSS doesn't (`0xff0000`, X11 names
# such as `gray50`). A `var(--…)` reference is the one CSS-only form let through unchecked.
# A bare number is refused: `to_color` reads it as a grey level, where a Makie `color` number
# means a colormap value, and past 1 it gives no valid CSS colour at all.
function _style_color(v)
    v isa Real && return nothing
    v isa AbstractString && occursin(r"^\s*var\(.*\)\s*$"s, v) && return String(strip(v))
    try
        return _css_color(v isa AbstractString ? Makie.to_color(v) : v)
    catch e
        e isa InterruptException && rethrow()
        return nothing
    end
end

# `tooltipstyle` key => (custom property, value kind).
const _TOOLTIP_STYLE_KEYS = (
    bg = ("--masque-tip-bg", :color),
    color = ("--masque-tip-color", :color),
    accent = ("--masque-tip-accent", :color),
    font = ("--masque-tip-font", :font),
    font_size = ("--masque-tip-font-size", :length),
    radius = ("--masque-tip-radius", :length),
    caret = ("--masque-tip-caret", :caret),
)

function _tooltip_style_value(k, kind, v)
    if kind === :color
        css = _style_color(v)
        css === nothing && throw(ArgumentError("tooltipstyle: `$k` must be $(_STYLE_COLOR_FORMS), got $(repr(v))"))
        return css
    end
    if kind === :font
        v isa AbstractString || v isa Symbol ||
            throw(ArgumentError("tooltipstyle: `font` must be a CSS font-family string, got $(repr(v))"))
        return String(v)
    end
    if kind === :caret
        v isa Bool || throw(ArgumentError("tooltipstyle: `caret` must be `true` or `false`, got $(repr(v))"))
        return v ? "block" : "none"
    end
    v isa Real && !(v isa Bool) && isfinite(v) && v >= 0 ||
        throw(ArgumentError("tooltipstyle: `$k` must be a size in px, a number ≥ 0, got $(repr(v))"))
    return "$(v)px"
end

# Only set keys are emitted; unset ones keep the tooltip's built-in look. `caret = true` is
# the built-in look, so it emits nothing either.
function tip_style_dict(style)
    d = Dict{String, String}()
    style === nothing && return d
    style isa NamedTuple || throw(
        ArgumentError("tooltipstyle must be a NamedTuple such as `(; bg = :black)`, got $(repr(style))"),
    )
    for (k, v) in pairs(style)
        haskey(_TOOLTIP_STYLE_KEYS, k) || throw(
            ArgumentError(
                "tooltipstyle: unknown key `$k`. Valid keys: " *
                    join(string.(keys(_TOOLTIP_STYLE_KEYS)), ", "),
            ),
        )
        v === nothing && continue
        prop, kind = _TOOLTIP_STYLE_KEYS[k]
        val = _tooltip_style_value(k, kind, v)
        kind === :caret && val == "block" && continue
        d[prop] = val
    end
    return d
end

# `overlaystyle` key => (custom property, value kind). The colour keys override the light/dark
# derivation mount.ts writes; the rest override the stylesheet fallbacks (the locked recipe).
const _OVERLAY_STYLE_KEYS = (
    color = ("--masque-chrome", :color),
    dodge_fill = ("--masque-hi-fill", :color),
    cross_color = ("--masque-cross", :color),
    handle_fill = ("--masque-handle-fill", :color),
    hover_width = ("--masque-hover-width", :length),
    selected_width = ("--masque-selected-width", :length),
    ring_width = ("--masque-ring-width", :length),
    ring_halo_width = ("--masque-ring-halo-width", :length),
    roi_width = ("--masque-roi-width", :length),
    handle_width = ("--masque-handle-width", :length),
    cross_width = ("--masque-cross-width", :length),
    cross_halo_width = ("--masque-cross-halo-width", :length),
    hover_fill_opacity = ("--masque-hover-fill-opacity", :opacity),
    selected_fill_opacity = ("--masque-selected-fill-opacity", :opacity),
    ring_halo_opacity = ("--masque-ring-halo-opacity", :opacity),
    cross_opacity = ("--masque-cross-opacity", :opacity),
    unpicked_opacity = ("--masque-unpicked-opacity", :opacity),
    preview_opacity = ("--masque-preview-opacity", :opacity),
)

function _overlay_style_value(k, kind, v)
    if kind === :color
        css = _style_color(v)
        css === nothing && throw(ArgumentError("overlaystyle: `$k` must be $(_STYLE_COLOR_FORMS), got $(repr(v))"))
        return css
    end
    ok = v isa Real && !(v isa Bool) && isfinite(v) && v >= 0 && (kind === :length || v <= 1)
    ok || throw(
        ArgumentError(
            "overlaystyle: `$k` must be " *
                (kind === :length ? "a width in px, a number ≥ 0" : "an opacity from 0 to 1") *
                ", got $(repr(v))",
        ),
    )
    return kind === :length ? "$(v)px" : string(v)
end

# Only set keys are emitted; unset ones keep the overlay's built-in look.
function overlay_style_dict(style)
    d = Dict{String, String}()
    style === nothing && return d
    style isa NamedTuple || throw(
        ArgumentError("overlaystyle must be a NamedTuple such as `(; hover_width = 3)`, got $(repr(style))"),
    )
    for (k, v) in pairs(style)
        haskey(_OVERLAY_STYLE_KEYS, k) || throw(
            ArgumentError(
                "overlaystyle: unknown key `$k`. Valid keys: " *
                    join(string.(keys(_OVERLAY_STYLE_KEYS)), ", "),
            ),
        )
        prop, kind = _OVERLAY_STYLE_KEYS[k]
        d[prop] = _overlay_style_value(k, kind, v)
    end
    return d
end

# A `:slice` template interpolates the live sample, not `payloads` (always empty).
function _slice_template_keys(L::HitLayer)
    geom = L.geometry
    ks = Set{Symbol}()
    push!(ks, geom["orientation"] == "v" ? :x : :y)
    for s in geom["series"]
        push!(ks, Symbol(s["id"]))
    end
    return ks
end

# union of NamedTuple field names across a payload vector (empty if none are NamedTuples)
function _payload_keys(payloads)
    ks = Set{Symbol}()
    for pl in payloads
        pl isa NamedTuple && union!(ks, keys(pl))
    end
    return ks
end

# A manifest layer's geometry in image px: a circles layer ships it in `q`ths (#588). Every
# reader of a built or shipped manifest goes through this, not `l["geometry"]`.
_geometry_px(l::AbstractDict) = haskey(l, "q") ? l["geometry"] ./ l["q"] : l["geometry"]

# Pluto's `published_to_js` takes only a few plain types: `String` but no other string, and
# only some number types. A user's payloads, labels and keys can be anything, such as a
# `SubString`, a `String7` from CSV or a `Date`, so the finished manifest is made of plain
# types here. Strings become `String`, numbers `Int64` or `Float64`, and any other value its
# printed text, which is what its tooltip shows. Nothing is changed in place: a layer's
# `payloads` is the interactable's own vector, which the `@bind` value reads from, so a click
# still hands back the user's own values. A container whose contents need nothing comes back
# as itself.
const _PACKABLE = Union{
    Nothing, Missing, String, Symbol, Bool, Int8, Int16, Int32, Int64, UInt8, UInt16, UInt32, UInt64, Float32, Float64,
}
function _packable(x)
    x isa _PACKABLE && return x
    x isa AbstractString && return String(x)
    x isa Integer && return typemin(Int64) <= x <= typemax(Int64) ? Int64(x) : Float64(x)
    x isa Real && return Float64(x)
    x isa Union{Tuple, NamedTuple} && return map(_packable, x)
    x isa Vector{<:_PACKABLE} && return x
    x isa AbstractVector{<:_PACKABLE} && return collect(x)
    x isa AbstractVector && return _same_or(v -> map(_packable, v), x)
    x isa AbstractDict && return _packable_dict(x, _packable)
    return _packable_other(x)
end
# A `DataFrameRow` becomes a named tuple (`MasqueDataFramesExt`).
_packable_other(x) = string(x)
# `v` itself when `f` changes none of its entries.
function _same_or(f, v::AbstractVector)
    out = f(v)
    return v isa Vector && all(k -> out[k] === v[k], eachindex(v)) ? v : out
end
function _packable_dict(d::AbstractDict, f)
    ps = [_packable(k) => f(v) for (k, v) in d]
    d isa Dict && all(((k, v),) -> haskey(d, k) && d[k] === v, ps) && return d
    # Any other dict, such as an `OrderedDict`, keeps its order as a named tuple, which a
    # `Dict` would lose.
    if !(d isa Dict) && all(p -> p.first isa Union{String, Symbol}, ps) && allunique(Symbol(p.first) for p in ps)
        return NamedTuple{Tuple(Symbol(p.first) for p in ps)}(Tuple(p.second for p in ps))
    end
    K = all(p -> p.first isa String, ps) ? String : Any
    return Dict{K, Any}(ps)
end

# A payload's values as its tooltip shows them, the way Julia prints them where the page
# would not: `missing` and `nothing` as those words (JavaScript has only `null`), `Inf` and
# `NaN` as Julia spells them, a `Rational` as `1//2`, and an integer past 2^53, which a
# JavaScript number can't hold exactly, as its digits. A payload of `nothing` is a mark with
# no payload, so only a value inside a payload says `nothing`.
_tip_payloads(v::AbstractVector) = _same_or(v -> Any[p === nothing ? nothing : _tip_value(p) for p in v], v)
function _tip_value(x)
    x === nothing && return "nothing"
    x === missing && return "missing"
    x isa AbstractFloat && !isfinite(x) && return string(Float64(x))
    x isa Integer && !(x isa Bool) && !(-2^53 <= x <= 2^53) && return string(x)
    x isa Rational && return string(x)
    x isa Union{Tuple, NamedTuple} && return map(_tip_value, x)
    x isa AbstractVector && return _same_or(v -> Any[_tip_value(e) for e in v], x)
    x isa AbstractDict && return _packable_dict(x, _tip_value)
    x isa Union{_PACKABLE, AbstractString, Real} && return _packable(x)
    o = _packable_other(x)
    return o isa String ? o : _tip_value(o)
end

# Makie clips a label to its axis, so each box is cut to the axis viewport, and a label drawn
# wholly outside it (past the limits, or panned away) ships `NaN`s and answers nowhere.
_label_boxes(i, L, ctx) = nothing
function _label_boxes(i::RectInteractable, L, ctx)
    (i.labels === nothing || L.kind !== :rects) && return nothing
    g = only(hitlayers(TextInteractable(i.ax, i.labels), ctx)).geometry
    length(g) == length(L.geometry) || return nothing
    vx, vy, vw, vh = ctx.transforms[axis_id(ctx, i.ax)].viewport
    out = Real[]
    for k in 1:4:length(g)
        cx, cy, w, h = g[k], g[k + 1], g[k + 2], g[k + 3]
        x0 = max(cx - w / 2, vx); x1 = min(cx + w / 2, vx + vw)
        y0 = max(cy - h / 2, vy); y1 = min(cy + h / 2, vy + vh)
        if all(isfinite, (x0, x1, y0, y1)) && x1 > x0 && y1 > y0
            append!(out, (_q((x0 + x1) / 2), _q((y0 + y1) / 2), _q(x1 - x0), _q(y1 - y0)))
        else
            append!(out, (NaN32, NaN32, NaN32, NaN32))
        end
    end
    return out
end

function _layer_dict(i, L::HitLayer, ctx::InteractionContext)
    hs = hoverstyle(i)
    style = Dict{String, Any}("width" => hs.width)
    hs.stroke === nothing || (style["stroke"] = hs.stroke)
    d = Dict{String, Any}(
        "id" => string(L.id), "kind" => string(L.kind), "axis" => string(L.axis),
        "geometry" => L.geometry, "payloads" => _tip_payloads(L.payloads),
        "events" => [string(e) for e in L.events],
        "style" => style,
    )
    if L.kind === :circles
        # Quarter-pixel integers (`_qc`); the overlay divides by `q` once, as the manifest lands.
        d["geometry"] = Real[isfinite(v) ? round(Int, v * CIRCLE_QUANTUM) : v for v in L.geometry]
        d["q"] = CIRCLE_QUANTUM
    end
    # The fields Masque filled in that are measured along an axis (`_merge_payloads`), each
    # with that axis: the default tooltip prints them in the axis's format (#510, #543).
    ck = _coord_keys(L.payloads)
    isempty(ck) || (d["coords"] = Dict{String, String}(string(k) => string(dim) for (k, dim) in ck))
    if L.kind in (:segments, :polyline, :lines, :rects, :polygons)
        t = hit_tol(i)
        t === nothing || (d["tol"] = round(Int, t * ctx.scaling))
    end
    # A bar's value label answers as its bar (#698): its box, `(cx, cy, w, h)` in image px
    # like the rects, one per element.
    lb = _label_boxes(i, L, ctx)
    lb === nothing || (d["labels"] = lb)
    if L.kind in (:circles, :segments, :polyline, :lines)
        # CSS px, as `masque`'s `touch`: the overlay scales a finger's reach to the screen.
        r = touch_radius(i)
        r === nothing || (d["touch"] = r)
    end
    if L.kind in (:segments, :polyline, :lines)
        # A layer built from bare vertices has no plot to read: Makie's default line width.
        d["linewidth"] = round(something(line_width(i), 1.5) * ctx.scaling; digits = 2)
    end
    s = selects(i)
    s === nothing || (d["selects"] = string(s))
    L.label === nothing || (d["label"] = L.label)
    if L.colors !== nothing
        # `index` is 1-based in Julia and 0-based on the wire (the overlay indexes a JS array).
        d["colors"] = L.colors isa AbstractString ? L.colors : Dict("palette" => L.colors.palette, "index" => L.colors.index .- 1)
    end
    L.links === nothing || (d["links"] = [[string(id) for id in ids] for ids in L.links])
    L.points === nothing || (d["points"] = L.points)
    L.step === nothing || (d["step"] = string(L.step))
    L.order === nothing || (d["order"] = L.order)
    L.ellipses === nothing || (d["ellipses"] = L.ellipses)
    L.zpoints === nothing || (d["zpoints"] = L.zpoints)
    L.drawn === nothing || (d["drawn"] = L.drawn)
    # A point's data position, unless the payload fields Masque filled with its x, y and z
    # already carry it: the overlay reads those instead. Masque fills them with plain numbers
    # on an Axis3, which draws no category or date axis. Dropped again when no view is on the
    # axis (`_drop_unviewed_xyz!`).
    L.xyz === nothing || all(dim -> any(kd -> kd[2] === dim, ck), (:x, :y, :z)) || (d["xyz"] = L.xyz)
    spec = tooltip_spec(i)
    spec === true && throw(ArgumentError("tooltip = true is not meaningful — omit `tooltip` for the auto name/value table (the default), pass masque\"…\" for a template, or `false` to suppress."))
    if spec isa Markup
        # A slice has no payloads: the live sample's fields are the probe coordinate plus each series id.
        ks = L.kind === :slice ? _slice_template_keys(L) : _payload_keys(L.payloads)
        # A line's hover readout adds the nearest sample's `x`, `y`, and 1-based index `i`, and
        # on an Axis3 its `z`.
        L.points === nothing || isempty(ks) || union!(ks, (:x, :y, :i))
        L.zpoints === nothing || isempty(ks) || push!(ks, :z)
        # A grid cell's template also sees the cell's `i`, `j`, and `value`.
        L.kind === :grid && !isempty(ks) && union!(ks, (:i, :j, :value))
        # A surface point always has its own fields, so its template is checked against them
        # plus a named tuple's fields, or `payload` for a bare value. Any other payload (a
        # `Dict`, a `DataFrame` row) spreads fields Julia can't list here, so, as for every
        # other kind, the check is skipped.
        if L.kind === :surface && !haskey(L.geometry, "suspended")
            union!(ks, (:i, :j, :x, :y, :z))
            haskey(L.geometry, "value") && push!(ks, :value)
            any(pl -> pl isa Union{Number, AbstractString, Symbol}, L.payloads) && push!(ks, :payload)
            all(pl -> pl === nothing || pl isa Union{NamedTuple, Number, AbstractString, Symbol}, L.payloads) || empty!(ks)
        end
        isempty(ks) || check_fields(spec, ks)      # build-time field check (skip if no NamedTuple payloads)
        d["template"] = markup_segments(spec)
    elseif spec === false
        d["tooltip"] = false
    end
    return d
end

# An ROI whose `selects` is a plot brushes the one layer of that plot it can brush: a
# scatterlines plot has a `:lines` and a `:circles` layer, and the box takes the points.
function _resolve_plot_targets(interactables, pairs)
    kinds = Dict(L.id => L.kind for (_, L) in pairs)
    swap = IdDict{Any, Any}()
    for i in interactables
        i isa ROIInteractable || continue
        t = i.selects
        t isa Makie.AbstractPlot && throw(
            ArgumentError(
                "ROIInteractable: `selects` is a plot, which `masque(fig, …)` resolves to its layer; " *
                    "build_manifest needs a layer id",
            ),
        )
        t isa _PlotTarget || continue
        ok = filter(id -> get(kinds, id, nothing) in compatible_kinds(i), t.ids)
        plot = Makie.plotkey(t.plot)
        if isempty(ok)
            found = join(("`:$id` ($(get(kinds, id, "none")))" for id in t.ids), ", ")
            throw(
                ArgumentError(
                    "ROIInteractable: `selects` is a `$plot` plot whose layers ($found) are none of " *
                        "$(compatible_kinds(i)); the box brushes points or grid cells",
                ),
            )
        end
        length(ok) == 1 || throw(
            ArgumentError(
                "ROIInteractable: `selects` is a `$plot` plot with several layers the box could brush " *
                    "($(join(("`:$id`" for id in ok), ", "))); pass the one you want by id, as `selects = :$(first(ok))`",
            ),
        )
        swap[i] = ROIInteractable(i.ax, i.bounds, i.id, only(ok), i.update_while_dragging)
    end
    isempty(swap) && return interactables, pairs
    return Any[get(swap, i, i) for i in interactables], Tuple{Any, HitLayer}[(get(swap, i, i), L) for (i, L) in pairs]
end

# A point's data position (`xyz`) serves only a wheel or pinch zoom over it (#643), so a layer
# on an axis with no view in this manifest drops it.
function _drop_unviewed_xyz!(built)
    viewed = Set(d["axis"] for (_, _, d) in built if d["kind"] == "view")
    for (_, _, d) in built
        haskey(d, "xyz") && !(d["axis"] in viewed) && delete!(d, "xyz")
    end
    return built
end

# A slice from plots covers the layers `_assemble` found for them unless told otherwise. Keep
# the coverable ones in this call. Covers the caller named stay, so `_validate_slices` still
# reports a missing or uncoverable one.
function _drop_absent_default_covers!(built)
    kinds = Dict(d["id"] => d["kind"] for (_, _, d) in built)
    for (i, _, d) in built
        i isa SliceInteractable && !isempty(i.cover_plots) || continue
        filter!(c -> get(kinds, c, nothing) in ("lines", "polygons"), d["geometry"]["covers"])
    end
    return nothing
end

# One slice per axis. Each `covers` id must be a `:polygons` or `:lines` layer in this call.
function _validate_slices(layers)
    by_id = Dict(l["id"] => l for l in layers)
    layer_ids = Set(Symbol(l["id"]) for l in layers)
    seen = Dict{String, String}()
    for l in layers
        l["kind"] == "slice" || continue
        ax = l["axis"]
        if haskey(seen, ax)
            throw(
                ArgumentError(
                    "SliceInteractable: this axis already has slice :$(seen[ax]); :$(l["id"]) is a second slice",
                )
            )
        end
        seen[ax] = l["id"]
        for cid in l["geometry"]["covers"]
            if !haskey(by_id, cid)
                sug = _suggest(Symbol(cid), layer_ids)
                hint = sug === nothing ? "" : " Did you mean `:$sug`?"
                throw(
                    ArgumentError(
                        "SliceInteractable: `covers` names :$(cid), which is not a layer in this masque() call.$hint" *
                            " (available: $(join(sort(string.(collect(layer_ids))), ", ")))",
                    )
                )
            end
            kind = by_id[cid]["kind"]
            kind in ("polygons", "lines") || throw(
                ArgumentError(
                    "SliceInteractable: `covers = :$(cid)` targets a `:$(kind)` layer; only :polygons and :lines can be covered",
                )
            )
        end
    end
    return nothing
end

# Fail loud when a selector's `selects` target is absent or has an incompatible kind.
function _validate_selectors(interactables, layers)
    kinds = Dict(l["id"] => l["kind"] for l in layers)
    layer_ids = Set(Symbol(l["id"]) for l in layers)
    for i in interactables
        s = selects(i)
        s === nothing && continue
        prefix = string(nameof(typeof(i)))
        if !haskey(kinds, string(s))
            sug = _suggest(s, layer_ids)
            hint = sug === nothing ? "" : " Did you mean `:$sug`?"
            throw(
                ArgumentError(
                    "$prefix: `selects = :$s` names a layer not present in this masque() call.$hint" *
                        " (available: $(join(sort(string.(collect(layer_ids))), ", ")))",
                ),
            )
        end
        target_kind = Symbol(kinds[string(s)])
        if !(target_kind in compatible_kinds(i))
            throw(
                ArgumentError(
                    "$prefix: `selects = :$s` targets a `:$target_kind` layer, " *
                        "but $prefix only supports $(compatible_kinds(i)).",
                ),
            )
        end
    end
    return
end

# Whether a bad `links` target on this interactable's layer(s) should warn-and-drop rather than
# raise `ArgumentError` — true only for a `LegendInteractable` whose links came from the
# plotmap/empty fallback (the auto path), not a user-given `targets=`. Every other interactable
# either doesn't emit `links` at all, or (a future one that does) defaults to strict.
_links_lenient(::AbstractInteractable) = false
_links_lenient(i::LegendInteractable) = i.lenient

# An unknown `links` id (absent from the manifest entirely) always fails loud, in both modes —
# it's not a "can't highlight this" shape, it's a typo/dangling reference. Only an id that
# resolves to a layer whose KIND can't be pre-highlighted is lenient-mode-dependent: fail loud
# by default, or (for a lenient/auto-resolved layer) warn and drop. Specs are either a layer id
# (every element of that layer) or `id:k` pinning element `k` (1-based); an exact layer id
# wins, so a real layer named `foo:1` is not parsed as an element pin.
function _parse_link_spec(tid_str, by_id)
    haskey(by_id, tid_str) && return (tid_str, nothing)
    m = match(r"^(.*):(\d+)$", tid_str)
    m === nothing && return nothing
    base = m.captures[1]
    haskey(by_id, base) || return nothing
    return (base, parse(Int, m.captures[2]))
end
# Whether a link spec (`"id"` or `"id:k"`) names a plot whose picks a legend click edits.
function _link_reaches_pick(spec, by_id)
    m = match(r"^(.*):\d+$", spec)
    id = Symbol(m === nothing || haskey(by_id, Symbol(spec)) ? spec : m.captures[1])
    haskey(by_id, id) || return false
    d = by_id[id][2]
    return haskey(d, "group") || get(d, "many", false) === true
end
function _validate_links(layer_owners, layers)
    by_id = Dict(l["id"] => l for l in layers)
    kinds = Dict(l["id"] => Symbol(l["kind"]) for l in layers)
    for (owner, d) in zip(layer_owners, layers)
        haskey(d, "links") || continue
        lenient = _links_lenient(owner)
        d["links"] = map(enumerate(d["links"])) do (k, ids)
            kept = String[]
            dropped = false
            for tid_str in ids
                tid = Symbol(tid_str)
                parsed = _parse_link_spec(tid_str, by_id)
                if parsed === nothing
                    throw(ArgumentError("links: layer :$(d["id"]) element $k links to unknown layer :$(tid)"))
                end
                base_id, elem = parsed
                tk = kinds[base_id]
                if tk in _SELECTED_KINDS
                    if elem !== nothing
                        n = _layer_n_elements(tk, by_id[base_id]["geometry"])
                        if !(1 <= elem <= n)
                            throw(
                                ArgumentError(
                                    "links: layer :$(d["id"]) element $k links to :$(tid), but layer :$(base_id) " *
                                        "has $n elements (valid: 1:$n)",
                                ),
                            )
                        end
                    end
                    push!(kept, tid_str)
                elseif lenient
                    @warn "masque: legend entry $k of layer :$(d["id"]) links to :$(tid) (kind :$(tk)), " *
                        "which cannot be highlighted (supported: $(join(_SELECTED_KINDS, ", "))); dropping" maxlog = 16
                    dropped = true
                else
                    throw(
                        ArgumentError(
                            "links: layer :$(d["id"]) element $k links to :$(tid) (kind :$(tk)), which cannot " *
                                "be highlighted (supported: $(join(_SELECTED_KINDS, ", ")))",
                        ),
                    )
                end
            end
            # Keep the payload's own `targets` list (shown in the tooltip) in sync with what
            # actually got kept — otherwise a dropped id lingers in the payload while the
            # highlight itself silently drops it, and the two disagree.
            if dropped && haskey(d, "payloads") && k <= length(d["payloads"])
                pl = d["payloads"][k]
                if pl isa NamedTuple && haskey(pl, :targets)
                    d["payloads"][k] = merge(pl, (; targets = kept))
                end
            end
            return kept
        end
    end
    return nothing
end

_transform_dict(t::AxisTransform) = Dict{String, Any}(
    "xlims" => collect(t.xlims), "ylims" => collect(t.ylims),
    "xscale" => string(t.xscale), "yscale" => string(t.yscale),
    "viewport" => collect(t.viewport), "xreversed" => t.xreversed, "yreversed" => t.yreversed,
    "xcats" => t.xcats, "ycats" => t.ycats,
    "valueaxis" => t.valueaxis === nothing ? nothing : string(t.valueaxis),
    "is3d" => t.is3d,
    "ispolar" => t.ispolar,
    "polar" => _polar_dict(t.polar),
    (k => f for (k, f) in ("xfmt" => t.xfmt, "yfmt" => t.yfmt, "zfmt" => t.zfmt) if f !== nothing)...,
)

_polar_dict(::Nothing) = nothing
_polar_dict(p::PolarFrame) = Dict{String, Any}(
    "theta_as_x" => p.theta_as_x, "direction" => p.direction, "theta_0" => p.theta_0,
    "r0" => p.r0, "branch" => collect(p.branch),
)

"""
    build_manifest(interactables, ctx; selected) -> Dict

Validate every interactable (fail loud) and assemble the JS-facing manifest. Pure — the unit
tests call this directly; the Pluto-only `published_to_js` step happens later in `show`.

`interactables` is a plain vector, or the `_Plan` `masque` builds, whose binding says which
layers are fields. `"fields"` lists them; a layer outside it loses its `"click"` event.
`"initial"` holds every field's starting wire envelope, with `selected` (1-based, the forms
`masque` documents) seeding the picks; `with_initial = false` leaves it out, for a frame.
Each layer carries a `"bond"` stamp, and a `selects` box's target a `"brush"` stamp.

`owners_out`, when a `Ref`, receives `layer id => LayerOwner` for the widget. It is not part of
the published manifest.
"""
function build_manifest(
        interactables, ctx::InteractionContext;
        selected = nothing, tip_style = nothing, tip_digits = nothing, background = nothing,
        overlay_style = nothing, owners_out = nothing, suspend_surfaces = false, with_initial = true,
        touch = nothing,
    )
    plan = interactables
    # A threshold or box with no start takes it from the limits. `masque` sets it once at mount;
    # a direct call (tests, a backend) sets it here. Before `validate`, which reads the value; an
    # axis `validate` refuses keeps an unset start (`_start_transform`).
    interactables = _pin_starts(interactables, ctx)
    pairs = Tuple{Any, HitLayer}[]
    for i in interactables
        msg = validate(i, ctx)
        msg === nothing || throw(ArgumentError(msg))
        Ls = suspend_surfaces && i isa SurfaceInteractable ? [_suspended_surface(i, ctx)] : hitlayers(i, ctx)
        for L in Ls
            push!(pairs, (i, L))
        end
    end
    interactables, pairs = _resolve_plot_targets(interactables, pairs)
    built = Tuple{Any, HitLayer, Dict{String, Any}}[(i, L, _layer_dict(i, L, ctx)) for (i, L) in pairs]
    layers = Any[d for (_, _, d) in built]
    layer_owners = Any[i for (i, _, _) in built]
    _validate_selectors(interactables, layers)
    _drop_absent_default_covers!(built)
    _drop_unviewed_xyz!(built)
    _validate_slices(layers)
    _validate_links(layer_owners, layers)
    binding = _binding(plan)
    brushed = Set{Symbol}(s for s in map(selects, interactables) if s !== nothing)
    for (i, L, d) in built
        d["bond"] = bond_stamp(i, L)
    end
    by_id = Dict(L.id => (L, d) for (_, L, d) in built)
    link_layers, linked = _link_layers(binding.links, by_id)
    fields, roles = _fields(binding, built, brushed, linked)
    # With `onchange`, every field of the state takes its gestures, bound or not; the bind
    # value is the `bind` subset of it.
    stateful = _onchange(plan) !== nothing
    bound = fields
    stateful && (fields = _state_fields(binding, built, brushed, fields, roles, linked))
    groups = Any[]
    tables = Dict{Symbol, Any}()
    for (g, kept) in link_layers
        g.name in fields || continue
        table, rows = _link_table(g, kept, by_id)
        tables[g.name] = g.key === nothing && isempty(g.keys) ? nothing : table
        push!(groups, _group_dict(g, kept, table, rows))
        for ids in kept, id in ids
            by_id[id][2]["group"] = string(g.name)
        end
    end
    # A layer outside the bind value takes no clicks, and keeps hover (its tooltip). A box's
    # target takes none either: the box chooses its elements. A linked plot's clicks edit its
    # group's field.
    clicks = Dict(L.id => "click" in d["events"] for (_, L, d) in built)
    for (i, L, d) in built
        haskey(d, "group") && continue
        L.id in fields && roles[L.id] === :pick || filter!(!=("click"), d["events"])
        if roles[L.id] === :brush
            d["brush"] = L.kind === :grid ? "grid" : "elements"
        end
        # A `select = :many` field holds a vector of picks, `{items: [...]}` on the wire, or on a
        # grid a cell mask, `{runs}` or `{bits}`.
        roles[L.id] === :pick && "click" in d["events"] && select_mode(i) === :many && (d["many"] = true)
    end
    # A legend's click picks its entry's marks, so a legend outside the bind value keeps it
    # while a link reaches a plot whose picks are bound: a `select = :many` plot or a linked
    # group's plot.
    for (_, L, d) in built
        haskey(d, "links") && clicks[L.id] && !("click" in d["events"]) || continue
        any(ids -> any(s -> _link_reaches_pick(s, by_id), ids), d["links"]) && push!(d["events"], "click")
    end
    # A plot drawn with `visible = false` has no marks: it takes no hover, no clicks and no
    # fade (#484), and keeps its field, with nothing to pick. With `onchange`, hiding a plot is
    # how a figure shows it only sometimes.
    hidden = _hidden(plan)
    for (_, L, d) in built
        L.id in hidden || continue
        empty!(d["events"])
        d["hidden"] = true
    end
    draw = _draw(plan)
    for (_, L, d) in built
        k = get(draw, L.id, nothing)
        k === nothing || (d["draw"] = k)
    end
    initial = with_initial ? _initial_value(built, fields, roles, binding, selected, ctx, layers, groups, tables) : nothing
    # Precedence for the frontend's first-match-in-manifest-order `hitTest` (geometry.ts):
    # `LegendInteractable` layers sort FIRST (a legend drawn over plot geometry must win the
    # pixels under it, or it's unhoverable), `:view` layers sort LAST (catch-all viewport hits
    # go after Tier-0 threshold/ROI so an ordinary drag wins without a modifier — Shift+drag
    # still forces view in overlay.ts), everything else keeps its original relative order.
    # `layers`/`layer_owners` are parallel; one stable sortperm keeps them aligned.
    rank = [
        layer_owners[k] isa LegendInteractable ? 0 : (layers[k]["kind"] == "view" ? 2 : 1)
            for k in eachindex(layers)
    ]
    perm = sortperm(rank; alg = Base.Sort.DEFAULT_STABLE)
    permute!(layers, perm)
    permute!(layer_owners, perm)
    m = Dict{String, Any}(
        "width" => ctx.width, "height" => ctx.height, "scaling" => ctx.scaling,
        # The CSS width the figure is drawn for: hit slack keeps its on-screen size when the
        # figure is shown narrower (frontend `slopScale`, #527).
        "cssWidth" => round(Int, ctx.width * ctx.display_scale),
        "layers" => layers,
        "transforms" => Dict(string(id) => _transform_dict(t) for (id, t) in ctx.transforms),
    )
    m["fields"] = String[string(f) for f in fields]
    isempty(groups) || (m["groups"] = groups)
    if stateful
        m["onchange"] = true
        m["bind"] = String[string(f) for f in bound]
    end
    binding.bare && length(unique(_head.(bound))) == 1 && (m["bare"] = true)
    initial === nothing || (m["initial"] = initial)
    (tip_style === nothing || isempty(tip_style)) || (m["tipStyle"] = tip_style)
    (overlay_style === nothing || isempty(overlay_style)) || (m["overlayStyle"] = overlay_style)
    # Sent only when the user set it: a set `tooltip_sigdigits` outranks a Makie format string's
    # precision, and Masque's default does not (#510).
    tip_digits === nothing || (m["tipDigits"] = tip_digits)
    # Sent only when the user set it; the overlay's default radius is 16 CSS px (#528).
    touch === nothing || (m["touch"] = touch)
    background === nothing || (m["background"] = _css_color(background))
    # An axis whose empty plot area is not the figure's colour ships that colour as `fill`: the
    # selected look fades unpicked marks toward it (#394).
    if background !== nothing
        for (ax, id) in ctx.ids
            t = get(m["transforms"], string(id), nothing)
            (t === nothing || !(ax isa Makie.Block) || !hasproperty(ax, :backgroundcolor)) && continue
            fill = _css_color(_axis_fill(ax))
            fill == m["background"] || (t["fill"] = fill)
        end
    end
    # The boxes Makie draws over the axes' plots (an opaque legend or `Box` over an axis): the
    # overlay draws no data mark's highlight or fade inside them (#437), and a data mark takes
    # no pointer there (#472, #547).
    axes = [(blk, ctx.transforms[id].viewport) for (blk, id) in ctx.ids if blk isa _SUPPORTED_AXES]
    meets((x, y, w, h), (vx, vy, vw, vh)) = x < vx + vw && vx < x + w && y < vy + vh && vy < y + h
    occluders = Vector{Float64}[]
    for (blk, _) in ctx.ids
        blk isa Makie.Legend || continue
        box = _legend_occluder(blk, ctx.scaling, ctx.height)
        box === nothing || any(a -> meets(box, a[2]), axes) && push!(occluders, box)
    end
    fig = isempty(axes) ? nothing : first(axes)[1].parent
    if fig isa Makie.Figure
        for blk in fig.content
            blk isa Makie.Box || continue
            box = _box_occluder(blk, ctx.scaling, ctx.height)
            box === nothing && continue
            over(ax) = _box_over_plots(fig, blk, ax, ctx.depth_test)
            any(((ax, v),) -> meets(box, v) && over(ax), axes) && push!(occluders, box)
        end
    end
    isempty(occluders) || (m["occluders"] = sort!(occluders))
    m = _packable(m)
    # The page gets each group's keys as text; its `@bind` value reads back the keys as given.
    for g in get(m, "groups", ())
        t = get(tables, Symbol(g["id"]), nothing)
        t === nothing || _note_group_table!(g, t)
    end
    if owners_out !== nothing
        owners = Dict{String, LayerOwner}()
        for (i, L, _) in built
            owners[string(L.id)] = LayerOwner(i, L)
        end
        owners_out[] = owners
    end
    return m
end

struct MasqueWidget
    b64::String
    manifest::Dict{String, Any}
    display_css::Int
    render_frame::Union{Nothing, Function}
    # Layer id → owner. Not published. Empty for hand-built test widgets; built-in bonds then
    # use the layer's `"bond"` stamp.
    owners::Dict{String, LayerOwner}
    # Axis id => title, in figure order, for the text form (src/describe.jl). Not published.
    titles::Vector{Pair{String, String}}
    # The `@bind` value Pluto last read from the page, shared by every copy of the widget, for
    # the text form (#637). `nothing` until Pluto reads one.
    value::Base.RefValue{Any}
end
MasqueWidget(b64, manifest, display_css) = MasqueWidget(b64, manifest, display_css, nothing)
function MasqueWidget(b64, manifest, display_css, render_frame)
    return MasqueWidget(b64, manifest, display_css, render_frame, Dict{String, LayerOwner}())
end
function MasqueWidget(b64, manifest, display_css, render_frame, owners)
    return MasqueWidget(b64, manifest, display_css, render_frame, owners, Pair{String, String}[])
end
function MasqueWidget(b64, manifest, display_css, render_frame, owners, titles)
    return MasqueWidget(b64, manifest, display_css, render_frame, owners, titles, Ref{Any}(nothing))
end
function with_owners(w::MasqueWidget, owners::Dict{String, LayerOwner})
    return MasqueWidget(w.b64, w.manifest, w.display_css, w.render_frame, owners, w.titles, w.value)
end

# The built-in backends by `backend=` symbol: the extension that defines each, and the package
# that loads it. Each extension adds a `_builtin_backend(::Val{name})` method.
const _BUILTIN_BACKENDS = (
    cairo = (:MasqueCairoMakieExt, "CairoMakie"),
    webgl = (:MasqueWGLMakieExt, "WGLMakie"),
)
function _builtin_backend end

# Backend choice follows which package extension is loaded, never sniffed from Makie's global
# `current_backend()` state. `explicit` is the caller's `backend=`.
function _resolve_backend(explicit)
    explicit isa AbstractBackend && return explicit
    if explicit isa Symbol
        valid = join((":$k" for k in keys(_BUILTIN_BACKENDS)), ", ")
        haskey(_BUILTIN_BACKENDS, explicit) ||
            throw(ArgumentError("masque: unknown backend `:$explicit`; use one of $valid"))
        ext, pkg = _BUILTIN_BACKENDS[explicit]
        Base.get_extension(@__MODULE__, ext) === nothing && throw(
            ArgumentError(
                "masque: `backend = :$explicit` needs `using $pkg` first (it loads that backend), " *
                    "then call `masque` again",
            ),
        )
        return _builtin_backend(Val(explicit))
    end
    # Both loaded: prefer Cairo so a preloaded WGLMakie doesn't block the default static path.
    for (name, (ext, _)) in pairs(_BUILTIN_BACKENDS)
        Base.get_extension(@__MODULE__, ext) === nothing || return _builtin_backend(Val(name))
    end
    throw(
        ArgumentError(
            "masque(fig) needs a rendering backend loaded: `using CairoMakie` for a static base, or " *
                "`using WGLMakie` for animation/large or frequently re-rendered data — then call " *
                "`masque` again. (Both expose the same interactions, `Axis3` included; the choice " *
                "is a cost profile.)",
        ),
    )
end

# Rounded once, so the CSS width, the density, and `display_scale` all use the same box.
function _check_max_width(w::Real)
    isfinite(w) && round(Int, w) >= 1 && return round(Int, w)
    throw(ArgumentError("masque: `max_width` must be at least 1 pixel, got $w"))
end
_check_max_width(w) = throw(ArgumentError("masque: `max_width` must be a positive number of pixels, got $(repr(w))"))
_check_px_per_unit(::Nothing) = nothing
_check_px_per_unit(p::Real) = isfinite(p) && p > 0 ? Float64(p) :
    throw(ArgumentError("masque: `px_per_unit` must be a positive number or `nothing`, got $p"))
_check_px_per_unit(p) = throw(ArgumentError("masque: `px_per_unit` must be a positive number or `nothing`, got $(repr(p))"))

# The backend that renders, and the `max_width` / `px_per_unit` it renders with.
function _backend_settings(backend, max_width, px_per_unit)
    b = _resolve_backend(backend)
    return b, _check_max_width(something(max_width, 700)), _check_px_per_unit(px_per_unit)
end

"""
    masque(fig, xs...; auto = true, bind = nothing, kwargs...) -> MasqueWidget

Overlay `fig` with JS hit-testing and return a Pluto `@bind` source. `fig` is not mutated.
`fig` is a `Figure`, or what `scatter(x, y)` or `scatter(fig[1, 1], …)` returns.

`masque(fig)` overlays the figure's defaults, the list [`interactables(fig)`](@ref
interactables) returns. Each argument after `fig` adds to them: an interactable, a vector of
them, or `interactables(plot; …)` for one plot.

- `interactables(plot; …)` replaces that plot's default layers, at the same position and with
  the same ids.
- An interactable whose layer id matches a default's replaces that default.
- Anything else (`ViewInteractable`, `ThresholdInteractable`, `SpanInteractable`, `ROIInteractable`,
  `PointInteractable(ax, pts)`, …) is added after the defaults, in argument order.

Two layers with the same id raise `ArgumentError`. Legends link to the layers of this call.
`auto = false` drops the defaults, so only the arguments are overlaid. A `NamedTuple`
argument names what it holds: `masque(fig, (cutoff = thr,))` builds `thr` under the id
`:cutoff`.

The `@bind` value is a `NamedTuple` with one field per layer a reader can set, named by its
id, in the order the layers are listed. A plot that takes clicks holds its pick: `nothing`
until a click, then one [`InteractionEvent`](@ref), and `nothing` again when the same mark is
clicked twice. A [`ThresholdInteractable`](@ref) holds a [`ThresholdEvent`](@ref), starting
at its `value` (or the middle of the axis without one), a [`SpanInteractable`](@ref) a
[`SpanEvent`](@ref), starting at its `span`, and an [`ROIInteractable`](@ref) a
[`BoundsEvent`](@ref), starting at its `bounds` (or the middle half of the axis without
them). A box with `selects` also fills its target's field with what it contains: a
`Vector{ElementEvent}` over points (an empty box is `ElementEvent[]`), one
[`GridWindowEvent`](@ref) over a grid, starting at what its `bounds` contain. That target
takes no clicks. A line (`lines!`, `stairs!`, `series!`, the line of a `scatterlines!`) only
shows its tooltip unless `bind` names it or it is passed as `interactables(plot)`. A view or
a slice has no field. A plot that builds several layers (`stem!`, `scatterlines!`, a recipe
whose `interactables` method returns a `NamedTuple`) holds a `NamedTuple` of its parts, as in
`sel.stem.stems`; their events have the plot's name as `layer` and the path inside it as
`part`.

# Keywords
- `auto` — start from the figure's defaults. Default `true`.
- `bind` — the fields to keep. Default `nothing`, every field. A tuple of plots,
  interactables or field names keeps those, in that order: `bind = (sc, :cutoff)`. A
  `NamedTuple` also names them, so `bind = (left = sc1, right = sc2)` gives `sel.left` and
  `sel.right`, and their events' `layer` is `:left` and `:right`. One plot, interactable or
  name instead of a tuple makes the value that one field's own value: `bind = thr` gives a
  `ThresholdEvent`, and `bind = sc` an `ElementEvent` or `nothing`. An object that builds
  several layers, such as a `stem!` plot, gives the `NamedTuple` of its parts. A plot or interactable not
  otherwise passed is added. Every other layer keeps hover and takes no clicks. An object
  named two different ways, by `id`, a `NamedTuple` argument or `bind`, raises
  `ArgumentError`.
- `selected` — a pick's starting value, 1-based: `selected = (scatter = 3,)`, or `selected = 3`
  when one field takes picks. Also accepts the event itself, a vector of events, or a `Dict`
  keyed by field. A plot with parts takes a `NamedTuple` of them, as in
  `selected = (stem = (stems = [2],),)`. A pick holds one element, so several indices for one field raise
  `ArgumentError`, except on a field built with `select = :many`, which starts with all of
  them, and on the target of a box with `selects`, where they replace what the box starts at, and an empty one keyed to the target, as in `selected = (pts = Int[],)`,
  starts it empty (a bare `Int[]` sets nothing). A heatmap or image built with
  `select = :many` starts with the cells you give it: a `Bool` matrix the size of the plotted
  matrix (`selected = (region = mask,)`), a `GridSelection`, `CartesianIndex`es, or linear
  indices into that matrix; a mask of another size raises `ArgumentError`. Works on
  `:circles`/`:rects`/`:polygons`/`:segments`/`:polyline`/`:lines` and those grids; any other
  kind, an out-of-range index (`0` included), a control, or a layer that is not a field raises
  `ArgumentError`. Use it to carry a pick through a rebuild or to restore a saved one — and it must come
  from a cell that doesn't read this widget's own value, which Pluto rejects as a cyclic
  reference.
- `onchange` — a function of the widget's state, `state -> …`, that changes the figure's
  plots as the reader works the widget, without re-running the cell, so picks, controls and
  the view stay where they are. `state` is a `NamedTuple` with every field the value would
  have with no `bind`, plus any `bind` adds; a field `bind` leaves out still reaches
  `onchange` and still takes clicks. The function changes plots that already exist, with
  Makie's `update!(plot, args...; attrs...)` or `plot[1] = …`; adding or removing a plot
  raises `ArgumentError`. It runs once inside `masque`, before the first picture, then on
  every click and release, and while a threshold, span or box moves unless that control was built
  with `update_while_dragging = false`. A plot whose number of marks changes loses its picks.
  An error while the reader works the widget keeps the last picture, shows a short note over
  it, and logs the full error. It needs a running kernel: in a static export the picture
  stays as it was while picks, controls and the value keep working. Default `nothing`.
- `backend` — `:cairo` (a static image) or `:webgl` (a live canvas). Defaults to whichever of
  `CairoMakie` / `WGLMakie` is loaded, `:cairo` if both. Raises `ArgumentError` if neither is
  loaded, if the named backend's package is not loaded, or for an unknown name.
- `max_width` — the widest the plot shows on the page, in CSS px (Pluto's column). Default `700`.
- `px_per_unit` — image pixels per figure unit, on either backend. Default `nothing`:
  `2 * min(figure width, max_width) / figure width`, so the picture is twice the width it
  shows at. A larger number gives a sharper, heavier picture. Neither this
  nor `max_width` follows `CairoMakie.activate!` or `WGLMakie.activate!`.
- `touch` — how a finger picks a mark. A touch picks the nearest point or line whose drawn
  edge is within `radius` CSS px of the finger, rather than only the one under it, as a mouse
  does; bars, polygons and heatmap cells take a touch inside them. `touch = (; radius = 8)`
  sets the radius (default 16), `(; radius = 0)` picks only what the finger lands on, and
  `touch = false` gives a finger the mouse's rule. A layer's own `touch_radius` (see
  [`interactables`](@ref)) wins over it. A finger takes a threshold line or a band edge within
  the same radius, and an ROI grip anywhere in a 44 CSS px square around it; elsewhere on the
  plot it scrolls the page. On a [`ViewInteractable`](@ref), one finger scrolls the page and
  two fingers pan, pinch-zoom or (on an `Axis3`) orbit the view. `touch = false` gives a finger
  the mouse's reach on marks and handles; views still take two fingers. A mouse or a pen is never
  affected, so a touchscreen laptop keeps the mouse's precision. Default `true`.
- `tooltip_sigdigits` — significant figures for a tooltip number that has no format spec.
  Unset, it is 4, so `0.30000000000000004` shows as `0.3` and `2.71828` as `2.718`;
  integers, and the whole-number part of a value at or above `10^tooltip_sigdigits`, show in
  full. Readouts and drag labels keep their trailing zeros (`2.500`), so they don't change
  width as the pointer moves. A coordinate on an axis with a format string, such as
  `ytickformat = "{:.1f} mV"`, shows that format's precision unless you set this. A template
  field with a spec, such as `\$(x:.2f)`, ignores it, and the `@bind` value is never rounded.
- `tooltipstyle` — the look of the tooltip card, as a `NamedTuple`:
  `tooltipstyle = (; bg = :black, color = :white, radius = 6)`. Keys: `bg`, `color`, `accent`,
  `font`, `font_size`, `radius`, `caret`. Each key you leave out keeps the built-in look. See
  [Tooltip styling](@ref).
- `overlaystyle` — the look of highlights, the selection, the crosshair, and ROI boxes, as a
  `NamedTuple`: `overlaystyle = (; color = :steelblue, hover_width = 2)`. Each key you leave
  out keeps the built-in look. See [Overlay styling](@ref) for the keys.

# Examples
```julia
using Masque, CairoMakie
fig = Figure(); ax = Axis(fig[1, 1])
pts = [(1.0, 1.0), (2.0, 4.0), (3.0, 9.0)]
s = scatter!(ax, first.(pts), last.(pts))
@bind sel masque(fig)                                                # sel.scatter
@bind sel masque(fig; bind = s)                                      # sel is the pick itself
@bind sel masque(fig, interactables(s; payloads = ["a", "b", "c"]))  # one plot customised
@bind sel masque(fig, ViewInteractable(ax))                          # defaults plus pan
@bind sel masque(fig, (pts = PointInteractable(ax, pts),); auto = false)  # sel.pts
```
"""
function masque(fig, xs...; auto::Bool = true, bind = nothing, onchange = nothing, kwargs...)
    _check_masque_kwargs(kwargs)
    fig = _as_figure(fig)
    plan = _bind_call(fig, xs, bind; auto)
    _check_unnamed_blocks(fig, plan)
    auto && isempty(plan) && @warn "masque(fig): no introspectable plots found — overlaying nothing (static image only)"
    _check_onchange(onchange)
    _warn_textbox_check(plan, onchange)
    onchange === nothing || (plan = _with_onchange(plan, onchange, () -> _bind_call(fig, xs, bind; auto)))
    return _masque(fig, plan; onchange, kwargs...)
end

# The keywords `masque` takes besides `auto`, `bind` and `onchange`: those of `_masque`.
# `test/core/compose_tests.jl` checks the two lists agree.
const _MASQUE_KWARGS = (
    :backend, :max_width, :px_per_unit, :selected, :tooltipstyle, :tooltip_sigdigits, :overlaystyle, :touch,
)
# The keywords of one plot, which a reader may try on `masque` first (#600).
const _PLOT_KWARGS = (:payloads, :tooltip, :label, :id, :select, :touch_radius, :key)

# An unknown keyword would otherwise fail inside `_masque` with a MethodError that names it.
function _check_masque_kwargs(kwargs)
    for k in keys(kwargs)
        k in _MASQUE_KWARGS && continue
        k in _PLOT_KWARGS && throw(
            ArgumentError(
                "masque: `$k` belongs to one plot, not the figure; pass it as " *
                    "`masque(fig, interactables(plot; $k = …))`" *
                    (
                    k === :payloads ? ", one entry per mark. For a plot with several layers, such as " *
                        "`stem!` or `rainclouds!`, key it by part: `payloads = (points = …, stems = …)`" : ""
                ),
            ),
        )
        known = join(("`$n`" for n in (:auto, :bind, :onchange, _MASQUE_KWARGS...)), ", ")
        throw(ArgumentError("masque: no keyword `$k`; it takes $known"))
    end
    return nothing
end

# `scatter(x, y)` returns a FigureAxisPlot and `scatter(fig[1, 1], …)` an AxisPlot: both name
# the figure they drew into, so take it (#501). Anything else that isn't a Figure is refused
# here, before it fails deep in the stack.
_as_figure(fig::Makie.Figure) = fig
_as_figure(fap::Makie.FigureAxisPlot) = fap.figure
function _as_figure(ap::Makie.AxisPlot)
    fig = ap.axis.parent
    fig isa Makie.Figure && return fig
    throw(ArgumentError("masque: this plot's axis is not in a Figure; pass the Figure it was drawn in"))
end
_as_figure(x) = throw(
    ArgumentError(
        "masque: the first argument must be a Figure, or what `scatter(x, y)`-style calls return, " *
            "got $(typeof(x)). For an axis or a plot, pass the Figure it is in."
    ),
)

# `masque(...; touch)` as the manifest's `touch`: `nothing` for the default (sent as nothing),
# `false` for a finger that hits as a mouse does, or `{radius}` in CSS px.
_touch_dict(t::Bool) = t ? nothing : false
function _touch_dict(t::NamedTuple)
    for k in keys(t)
        k === :radius || throw(ArgumentError("masque: `touch` takes the key `radius`, got `$k`"))
    end
    haskey(t, :radius) || return nothing
    r = t.radius
    r isa Real && isfinite(r) && r >= 0 ||
        throw(ArgumentError("masque: `touch.radius` must be a finite number of CSS px, at least 0; got $(repr(r))"))
    return Dict{String, Any}("radius" => Float64(r))
end
_touch_dict(t) = throw(ArgumentError("masque: `touch` must be `true`, `false`, or a NamedTuple such as `(; radius = 16)`; got $(repr(t))"))


_check_onchange(f) = f === nothing || f isa Function || throw(
    ArgumentError("masque: `onchange` must be a function of the widget's state, `state -> …`, got $(typeof(f))"),
)

function _masque(
        fig, interactables::AbstractVector; backend::Union{Nothing, Symbol, AbstractBackend} = nothing,
        max_width = nothing, px_per_unit = nothing, selected = nothing, onchange = nothing,
        tooltipstyle = nothing, tooltip_sigdigits = nothing, overlaystyle = nothing, touch = true,
    )
    tip_digits = _check_sigdigits(tooltip_sigdigits)
    touch = _touch_dict(touch)
    _check_onchange(onchange)
    interactables = _with_onchange(interactables, onchange)
    tip_style = tip_style_dict(tooltipstyle)
    overlay_style = overlay_style_dict(overlaystyle)
    backend, max_width, px_per_unit = _backend_settings(backend, max_width, px_per_unit)
    bg0 = fig.scene.backgroundcolor[]
    try
        fig.scene.backgroundcolor[] = RGBAf(Makie.red(bg0), Makie.green(bg0), Makie.blue(bg0), 1)
        # Before anything draws: a view's home is the limits the author wrote (#524).
        _record_view_homes!(interactables)
        _finalize!(fig)        # finalize once; render + context share it
        _pin_pan_ticklabelspace!(fig, interactables)
        ppu = something(px_per_unit, _ppu(backend, fig, max_width))
        round(Int, size(fig.scene)[1] * ppu) >= 1 || throw(
            ArgumentError("masque: `px_per_unit = $ppu` makes the picture less than 1 pixel wide"),
        )
        ctx = context(backend, fig, ppu, max_width)
        # A threshold or box with no start takes it from the limits now, and keeps it.
        interactables = _pin_starts(interactables, ctx)
        owners_out = Ref(Dict{String, LayerOwner}())
        build() = build_manifest(
            interactables, ctx; selected, tip_style, tip_digits,
            background = fig.scene.backgroundcolor[], overlay_style, owners_out, touch,
        )
        manifest = build()
        if onchange !== nothing
            # The first picture is `onchange` of the starting state, so a mistake in it fails
            # the cell. The manifest is built again: the function may have moved what it draws.
            _run_onchange(onchange, fig, state_from_js(manifest, owners_out[], mount_envelope(manifest)))
            _finalize!(fig)
            interactables = _rebuilt(interactables)
            ctx = context(backend, fig, ppu, max_width)
            manifest = build()
            interactables.mount[] = (manifest, owners_out[])
        end
        result = _with_blocks_hidden(() -> render(backend, fig, ppu), interactables)
        display_css = round(Int, min(size(fig.scene)[1], max_width))
        w = make_widget(backend, result, manifest, display_css, fig, interactables, ppu, max_width)
        return with_titles(with_owners(w, owners_out[]), _axis_titles(fig, ctx))
    finally
        fig.scene.backgroundcolor[] = bg0
    end
end

# A pan frame changes `ax.limits[]`, and a tick label that grows wider (a minus sign, one more
# digit) moves Makie's axis box: every later frame, and the settle, would shift the frame the
# preview held still (#171). Pin the automatic tick-label space of each pan axis, and of each
# axis linked to one, to the width it has now, after layout, so the first picture is unchanged
# and no later frame moves the box. Labels that later outgrow it hang into the margin instead.
# An explicit space is left alone.
function _pin_pan_ticklabelspace!(fig, interactables)
    pinned = false
    # A linked axis moves with the pan (#363), so its box is pinned too.
    pan_axes = unique(
        Iterators.flatten(
            (i.ax, union(_axis_links(i.ax)...)...) for i in interactables if i isa ViewInteractable && i.ax isa Makie.Axis
        ),
    )
    for ax in pan_axes
        ax isa Makie.Axis || continue
        # `tight_*ticklabel_spacing!` returns the measured space; assign it, so the pin lives
        # on the axis attribute the author can see rather than only in the axis internals.
        if ax.xticklabelspace[] isa Makie.Automatic
            ax.xticklabelspace = Float64(Makie.tight_xticklabel_spacing!(ax))
            pinned = true
        end
        if ax.yticklabelspace[] isa Makie.Automatic
            ax.yticklabelspace = Float64(Makie.tight_yticklabel_spacing!(ax))
            pinned = true
        end
    end
    pinned && _finalize!(fig)
    return nothing
end


# One gesture closure's compile-ahead call. `show` schedules it and returns; the closure waits
# if a drag arrives while it is still running. Keyed by the closure so display and cancellation
# can find it without a widget field. The closure is immutable, so it cannot be a weak key;
# the entry is removed when the discarded calls finish or a drag runs them.
mutable struct _ViewWarmup
    apply::Function
    axes::Dict{Symbol, Any}
    # `onchange` frames at the starting state, run after the view poses.
    warm::Vector{Dict{String, Any}}
    task::Union{Nothing, Task}
    # The deferred task `wait`s this one before drawing. Joining from it would deadlock.
    blocked_on::Union{Nothing, Task}
    started::Bool
    done::Bool
    cancelled::Bool
end

const _VIEW_WARMUPS = IdDict{Function, _ViewWarmup}()
const _VIEW_WARMUP_LOCK = ReentrantLock()

function _view_warmup_state(render_frame)
    return lock(_VIEW_WARMUP_LOCK) do
        return get(_VIEW_WARMUPS, render_frame, nothing)
    end
end

function _drop_view_warmup!(render_frame)
    lock(_VIEW_WARMUP_LOCK) do
        delete!(_VIEW_WARMUPS, render_frame)
    end
    return nothing
end

# `true` once the discarded calls have finished, or when this closure has nothing scheduled.
function _view_warmup_finished(render_frame)::Bool
    state = _view_warmup_state(render_frame)
    state === nothing && return true
    return lock(_VIEW_WARMUP_LOCK) do
        return state.done
    end
end

_warmup_cancelled(state::_ViewWarmup) = lock(_VIEW_WARMUP_LOCK) do
    return state.cancelled
end

function _run_view_warmup!(state::_ViewWarmup, render_frame)
    try
        go = lock(_VIEW_WARMUP_LOCK) do
            return !state.cancelled
        end
        go && _warm_view_render_frame!(state.apply, state.axes; stop = () -> _warmup_cancelled(state), extra = state.warm)
    catch err
        @error "Masque view warmup failed" exception = (err, catch_backtrace())
    finally
        lock(_VIEW_WARMUP_LOCK) do
            state.done = true
            state.blocked_on = nothing
        end
        _drop_view_warmup!(render_frame)
    end
    return nothing
end

# Run the discarded calls after `caller` finishes. On Pluto's worker that task is the cell
# evaluation, and it flushes the formatted output before it ends, so the browser can hydrate
# while this runs. The root task (a test or the REPL) never ends; there the call just waits
# for the next yield, which is after `show` has written the HTML. If `caller` joins first,
# this task sees `done` and does not draw a second time.
function _defer_view_warmup!(state::_ViewWarmup, render_frame)
    caller = current_task()
    return @async begin
        if caller !== Base.roottask
            try
                wait(caller)
            catch
            end
        end
        run = lock(_VIEW_WARMUP_LOCK) do
            return !state.done
        end
        run && _run_view_warmup!(state, render_frame)
    end
end

function _kick_view_warmup!(render_frame)
    state = _view_warmup_state(render_frame)
    state === nothing && return nothing
    lock(_VIEW_WARMUP_LOCK) do
        state.started && return nothing
        state.cancelled && return nothing
        state.started = true
        state.blocked_on = current_task() === Base.roottask ? nothing : current_task()
        state.task = _defer_view_warmup!(state, render_frame)
    end
    return nothing
end

# `on_cancellation` runs just before the cell re-evaluates. A discarded frame may already
# have moved the camera. Wait until that frame's `finally` puts it back, so the next
# `masque` on this figure snapshots the mount camera. Running the wait on the task the
# deferred warmup is blocked on would deadlock; that task runs the restore itself.
function _cancel_view_warmup!(render_frame)
    state = _view_warmup_state(render_frame)
    state === nothing && return nothing
    run_here = false
    task = nothing
    lock(_VIEW_WARMUP_LOCK) do
        state.cancelled = true
        if !state.done && state.blocked_on === current_task()
            state.blocked_on = nothing
            state.started = true
            state.task = current_task()
            run_here = true
        else
            task = state.task
        end
    end
    if run_here
        _run_view_warmup!(state, render_frame)
    elseif task isa Task && task !== current_task()
        wait(task)
    end
    return nothing
end

# A drag that lands before the deferred call finishes waits for it. A drag that lands before
# `show` (tests, a callback with no display) runs the calls on this task instead. A drag on
# the task the deferred call is blocked on runs the calls here too: waiting would deadlock,
# and the deferred task then sees `done` and does not draw again.
function _join_view_warmup!(state::_ViewWarmup, render_frame)
    run_here = lock(_VIEW_WARMUP_LOCK) do
        state.done && return false
        if state.blocked_on === current_task() || !state.started
            state.blocked_on = nothing
            state.started = true
            state.task = current_task()
            return true
        end
        return false
    end
    if run_here
        _run_view_warmup!(state, render_frame)
    else
        t = lock(_VIEW_WARMUP_LOCK) do
            return state.task
        end
        t === nothing || t === current_task() || wait(t)
    end
    return nothing
end

function _sync_view_warmup!(render_frame)
    state = _view_warmup_state(render_frame)
    state === nothing && return nothing
    _join_view_warmup!(state, render_frame)
    return nothing
end

function _view_render_frame(backend::AbstractBackend, fig, interactables, ppu, max_width)
    view_axes = Dict{Symbol, Any}(i.id => i.ax for i in interactables if i isa ViewInteractable)
    onchange = _onchange(interactables)
    isempty(view_axes) && onchange === nothing && return nothing
    live = nothing
    warm = Dict{String, Any}[]
    if onchange !== nothing
        manifest, _ = interactables.mount[]
        # Frames rebuild and move the controls in their own plan; the widget's stays as built.
        live = _LiveFigure(
            _Plan(copy(interactables.ints), interactables.binding, onchange, interactables.rebuild, interactables.mount, interactables.hidden, interactables.draw),
            manifest, _pick_counts(manifest), "",
        )
        start = mount_envelope(manifest)
        warm = [
            Dict{String, Any}("onchange" => true, "state" => start, "settle" => false),
            Dict{String, Any}("onchange" => true, "state" => start, "settle" => true),
        ]
    end
    state = _ViewWarmup(
        input -> _apply_view_frame(input, view_axes, backend, fig, interactables, ppu, max_width; live),
        view_axes, warm, nothing, nothing, false, false, false,
    )
    local frame
    frame = _GestureFrame(
        function (input)
            _join_view_warmup!(state, frame)
            return state.apply(input)
        end,
        live === nothing ? nothing : interactables.mount,
    )
    lock(_VIEW_WARMUP_LOCK) do
        _VIEW_WARMUPS[frame] = state
    end
    return frame
end

# The widget's gesture callback. With `onchange`, `decode` holds the manifest and layer owners
# of the picture the browser shows now, which the state and the `@bind` value are read with:
# a pick names a mark of that picture, not of the first one.
struct _GestureFrame <: Function
    f::Function
    decode::Union{Nothing, Base.RefValue{Any}}
    # The PNG of the last settled frame the page asked for, which `image/png` returns in place
    # of the first picture (#637). With the widget open in two tabs, the last one to settle
    # wins. The warmup's frames don't come through here.
    png::Base.RefValue{Any}
end
_GestureFrame(f, decode) = _GestureFrame(f, decode, Ref{Any}(nothing))
function (g::_GestureFrame)(input)
    frame = g.f(input)
    if frame isa AbstractDict && get(input, "settle", false) === true && !haskey(frame, "error")
        png = get(frame, "png", nothing)
        png isa AbstractVector{UInt8} && (g.png[] = png)
    end
    return frame
end

# The picture the widget shows now: the last settled frame, else the first picture.
_latest_png(rf::_GestureFrame) = rf.png[]
_latest_png(rf) = nothing

# The manifest and owners a value from the browser is read with.
function _decoder(w)
    rf = w.render_frame
    if rf isa _GestureFrame && rf.decode !== nothing
        d = rf.decode[]
        d === nothing || return d
    end
    return (w.manifest, w.owners)
end

# What an `onchange` widget's frames share: the plan they rebuild the manifest from, with its
# controls moved to where the browser has them; the mount manifest, whose starting value fills
# a field the state leaves out; each pick field's mark count in the picture the browser holds
# now; and the last error logged, so a drag that keeps failing logs it once. The manifest and
# owners the state is read with are in `plan.mount`, shared with the widget.
mutable struct _LiveFigure
    plan::_Plan
    start::Dict{String, Any}
    counts::Dict{String, Int}
    last_error::String
end

function _pick_counts(manifest)
    counts = Dict{String, Int}()
    fields = Set{String}(get(manifest, "fields", String[]))
    # A group's rows are positions in its key table: a table that changed clears its picks.
    for g in get(manifest, "groups", ())
        counts[g["id"]] = reinterpret(Int, hash((g["n"], _group_table(manifest, g))))
    end
    for d in manifest["layers"]
        d["id"] in fields && get(d, "bond", nothing) ∉ ("threshold", "span", "bounds", "control") || continue
        # A hidden plot has no marks to pick: hiding it clears its picks.
        get(d, "hidden", false) === true && (counts[d["id"]] = 0; continue)
        n = try
            _layer_n_elements(Symbol(d["kind"]), d["geometry"])
        catch
            nothing
        end
        n === nothing || (counts[d["id"]] = n)
    end
    return counts
end

# Every plot of the figure, by identity. A recipe's own children are its business.
function _figure_plots(fig)
    out = Base.IdSet{Any}()
    stack = Any[fig.scene]
    while !isempty(stack)
        sc = pop!(stack)
        union!(out, sc.plots)
        append!(stack, sc.children)
    end
    return out
end

function _run_onchange(f, fig, state)
    before = _figure_plots(fig)
    f(state)
    after = _figure_plots(fig)
    for p in after
        p in before || throw(
            ArgumentError(
                "onchange: it added a `$(Makie.plotkey(p))` plot; onchange can only change plots " *
                    "that already exist. Create it before `masque` and change it with `update!(plot, …)`",
            ),
        )
    end
    for p in before
        p in after || throw(
            ArgumentError(
                "onchange: it removed a `$(Makie.plotkey(p))` plot; onchange can only change plots " *
                    "that already exist. Hide it with `update!(plot; visible = false)` instead",
            ),
        )
    end
    return nothing
end

# A control in the state moves to where the browser has it, so the rebuilt manifest draws the
# line or the box there instead of at its start.
function _move_controls!(live::_LiveFigure, manifest, owners, js)
    ints = live.plan.ints
    for k in eachindex(ints)
        i = ints[k]
        i isa Union{ThresholdInteractable, SpanInteractable, ROIInteractable} || continue
        f = string(i.id)
        haskey(js, f) && js[f] !== nothing || continue
        ev = _field_value(manifest, owners, f, js[f])
        ints[k] = if i isa ThresholdInteractable
            ThresholdInteractable(i.ax, i.orientation, _threshold_value(ev), i.id, i.update_while_dragging)
        elseif i isa SpanInteractable
            SpanInteractable(i.ax, i.orientation, _span_values(ev)..., i.id, i.update_while_dragging)
        else
            ROIInteractable(i.ax, _roi_bounds(ev), i.id, i.selects, i.update_while_dragging)
        end
    end
    return nothing
end

# One line for the note over the picture; the log has the rest.
function _short_error(err)
    msg = err isa Exception ? sprint(showerror, err) : string(err)
    line = first(split(msg, '\n'))
    return length(line) > 160 ? first(line, 159) * "…" : line
end

# The manifest and owners the next value from the browser is read with: this frame's, with
# the mount's starting value, which a frame leaves out.
function _store_decoder!(live::_LiveFigure, frame, owners)
    m = copy(frame["manifest"])
    haskey(live.start, "initial") && (m["initial"] = live.start["initial"])
    live.plan.mount[] = (m, owners)
    return nothing
end

function _apply_onchange_frame(input, live::_LiveFigure, backend, fig, ppu, max_width)
    js = input["state"]
    local frame
    owners_out = Ref(Dict{String, LayerOwner}())
    try
        js isa AbstractDict || throw(ArgumentError("onchange: expected one value per field, got $(typeof(js))"))
        manifest, owners = live.plan.mount[]
        state = state_from_js(manifest, owners, js)
        _sync_controls!(live.plan, js)
        _run_onchange(live.plan.onchange, fig, state)
        _finalize!(fig)
        live.plan = _rebuilt(live.plan)
        _move_controls!(live, manifest, owners, js)
        frame = _render_gesture_frame(input, backend, fig, live.plan, ppu, max_width; owners_out)
    catch err
        # A thrown frame would reject the round trip, and the browser takes that as a dead
        # kernel. The reader gets a note instead and can keep going. A drag that keeps
        # failing the same way logs once.
        short = _short_error(err)
        if short != live.last_error || get(input, "settle", false) === true
            @error "Masque onchange failed; the picture stays as it was" exception = (err, catch_backtrace())
        end
        live.last_error = short
        return Dict{String, Any}("error" => short)
    end
    live.last_error = ""
    _store_decoder!(live, frame, owners_out[])
    counts = _pick_counts(frame["manifest"])
    clear = String[f for (f, n) in counts if get(live.counts, f, n) != n]
    live.counts = counts
    isempty(clear) || (frame["clear"] = sort!(clear))
    return frame
end

function _apply_view_frame(input, view_axes, backend, fig, interactables, ppu, max_width; live = nothing)
    if get(input, "onchange", false) === true
        live === nothing && throw(ArgumentError("Masque gesture channel: this widget has no `onchange`"))
        return _apply_onchange_frame(input, live, backend, fig, ppu, max_width)
    end
    id = Symbol(input["id"])
    ax = get(view_axes, id, nothing)
    ax === nothing && throw(
        ArgumentError("Masque gesture channel: no ViewInteractable with id :$(id) on this widget"),
    )
    if get(input, "reset", false) === true
        _reset_view!(ax)
    elseif haskey(input, "azimuth") || haskey(input, "limits")
        if haskey(input, "azimuth")
            ax.azimuth[] = Float64(input["azimuth"])
            ax.elevation[] = Float64(input["elevation"])
        end
        if haskey(input, "limits")
            l = Float64.(input["limits"])
            length(l) == 6 && all(isfinite, l) && l[2] > l[1] && l[4] > l[3] && l[6] > l[5] ||
                throw(ArgumentError("Masque gesture channel: Axis3 limits must be 6 finite, increasing pairs"))
            ax.limits[] = (l[1], l[2], l[3], l[4], l[5], l[6])
        end
    else
        xlims = (Float64(input["xmin"]), Float64(input["xmax"]))
        ylims = (Float64(input["ymin"]), Float64(input["ymax"]))
        ax.limits[] = (xlims..., ylims...)
        _pan_linked_axes!(ax, xlims, ylims)
    end
    _note_view_left!(view_axes)
    live === nothing && return _render_gesture_frame(input, backend, fig, interactables, ppu, max_width)
    owners_out = Ref(Dict{String, LayerOwner}())
    frame = _render_gesture_frame(input, backend, fig, live.plan, ppu, max_width; owners_out)
    _store_decoder!(live, frame, owners_out[])
    return frame
end

function _render_gesture_frame(input, backend, fig, interactables, ppu, max_width; owners_out = nothing)
    # Frame resolution drops to 1x (or the mount ppu, if lower) for every in-drag frame and
    # restores to the mount ppu on release ("settle", the frontend's terminal request) — the
    # MANIFEST always stays in the mount ppu's coordinate space below, so image-px geometry
    # (viewBox, hit regions) never moves out from under the overlay; only the PNG's own pixel
    # density changes (the <img> is width:100% CSS-scaled — see frontend-delivery.md — so
    # that's decoupled from its intrinsic size). A figure `resize!`d after display changes the
    # manifest's width and height, at the same scale, and the frontend resizes the overlay to
    # match (#546).
    render_ppu = get(input, "settle", false) === true ? ppu : min(ppu, 1.0)
    bg0 = fig.scene.backgroundcolor[]
    try
        # Same forcing masque() does around its own render — that guard is restored in ITS
        # `finally` before this closure ever runs, so each frame has to redo it.
        fig.scene.backgroundcolor[] = RGBAf(Makie.red(bg0), Makie.green(bg0), Makie.blue(bg0), 1)
        _finalize!(fig)
        ctx = context(backend, fig, ppu, max_width)
        manifest = build_manifest(
            interactables, ctx; suspend_surfaces = get(input, "settle", false) !== true, with_initial = false,
            background = fig.scene.backgroundcolor[], owners_out,
        )
        result = _with_blocks_hidden(() -> render(backend, fig, render_ppu), interactables)
        frame = _gesture_frame(result)
        frame["manifest"] = manifest
        # The figure can be resized after display (#546); the widget follows it, as at mount.
        frame["displayWidth"] = round(Int, min(size(fig.scene)[1], max_width))
        return frame
    finally
        fig.scene.backgroundcolor[] = bg0
    end
end

# Makie's `linkaxes!` shares the target limits, but the finalize step resets every axis from its
# own `limits`: a linked axis still on automatic limits recomputes the shared autolimits and
# pushes them back through the link, so the pan did nothing (#363). Write the pan into each
# linked axis's `limits` too, as `xlims!` and `ylims!` do, keeping the dimension it doesn't share.
function _pan_linked_axes!(ax, xlims, ylims)
    xlinks, ylinks = _axis_links(ax)
    for link in union(xlinks, ylinks)
        lx, ly = _limit_dims(link.limits[])
        lims = (any(l -> l === link, xlinks) ? xlims : lx, any(l -> l === link, ylinks) ? ylims : ly)
        link.limits[] == lims || (link.limits[] = lims)
    end
    return nothing
end

# The two forms Makie's `Axis.limits` takes.
_limit_dims(l::Tuple{Any, Any, Any, Any}) = ((l[1], l[2]), (l[3], l[4]))
_limit_dims(l::Tuple{Any, Any}) = l

# The `limits` of every axis linked to `ax`, so the warmup can put them back.
_linked_limits(ax) = [(l, l.limits[]) for l in union(_axis_links(ax)...)]

function _restore_limits!(saved)
    for (l, lim) in saved
        l.limits[] == lim || (l.limits[] = lim)
    end
    return nothing
end

# An in-drag frame (any view drag in the figure: an orbit, or a pan of a 2D axis beside the
# surface) leaves out every surface layer's geometry: at the thinning cap a surface
# outweighs the in-drag picture several times over (perf-findings.md, Section J), and
# no one hovers mid-drag. The layer is not built at all, so the drag doesn't pay for its
# projection either. It stays, with no hit area and no highlight, until the release frame
# ships it again. §12.5 forbids a stale overlay, not a suspended one.
_suspended_surface(i::SurfaceInteractable, ctx) =
    HitLayer(i.id, :surface, Dict{String, Any}("suspended" => true), Any[], axis_id(ctx, i.ax), events(i), i.label)

# A real call is what compiles this path (camera write, `ppu=1` render, JS payload). The
# frames are discarded. `show` schedules it after the mount HTML is written. Tiny nudges plus
# one farther pose cover the compile a coalesced first drag otherwise still pays. `stop`
# bails between frames when the cell is replaced; the camera is put back either way.
function _warm_view_render_frame!(frame, view_axes; stop = () -> false, extra = ())
    left = _view_left_snapshot(view_axes)
    try
        _warm_view_poses!(frame, view_axes, stop)
    finally
        _restore_view_left!(left)
    end
    for input in extra
        stop() && break
        frame(input)
    end
    return nothing
end

function _warm_view_poses!(frame, view_axes, stop)
    for (id, ax) in view_axes
        stop() && break
        sid = String(id)
        if hasproperty(ax, :azimuth) && hasproperty(ax, :elevation)
            az0 = Float64(ax.azimuth[])
            el0 = Float64(ax.elevation[])
            lim0 = ax.limits[]
            fl = _finallimits(ax)
            lo = Float64.(Tuple(fl.origin)); w = Float64.(Tuple(fl.widths))
            zoomed = Float64[lo[1] + w[1] / 8, lo[1] + 7w[1] / 8, lo[2] + w[2] / 8, lo[2] + 7w[2] / 8, lo[3] + w[3] / 8, lo[3] + 7w[3] / 8]
            try
                !stop() && frame(Dict{String, Any}("id" => sid, "azimuth" => az0 + 0.05, "elevation" => el0, "settle" => false))
                !stop() && frame(Dict{String, Any}("id" => sid, "azimuth" => az0, "elevation" => el0 + 0.05, "settle" => false))
                !stop() && frame(Dict{String, Any}("id" => sid, "azimuth" => az0 + 0.8, "elevation" => el0 - 0.2, "settle" => false))
                !stop() && frame(Dict{String, Any}("id" => sid, "limits" => zoomed, "settle" => false))
                ax.limits[] == lim0 || (ax.limits[] = lim0)
                !stop() && frame(Dict{String, Any}("id" => sid, "azimuth" => az0, "elevation" => el0, "settle" => true))
            finally
                if ax.azimuth[] != az0 || ax.elevation[] != el0
                    ax.azimuth[] = az0
                    ax.elevation[] = el0
                end
                ax.limits[] == lim0 || (ax.limits[] = lim0)
            end
        else
            lim0 = ax.limits[]
            links0 = _linked_limits(ax)
            fl = _finallimits(ax)
            xmin = Float64(fl.origin[1])
            ymin = Float64(fl.origin[2])
            xmax = xmin + Float64(fl.widths[1])
            ymax = ymin + Float64(fl.widths[2])
            dx = 0.01 * (xmax - xmin)
            dy = 0.01 * (ymax - ymin)
            try
                !stop() && frame(
                    Dict{String, Any}(
                        "id" => sid, "xmin" => xmin + dx, "xmax" => xmax + dx,
                        "ymin" => ymin, "ymax" => ymax, "settle" => false,
                    ),
                )
                !stop() && frame(
                    Dict{String, Any}(
                        "id" => sid, "xmin" => xmin, "xmax" => xmax,
                        "ymin" => ymin + dy, "ymax" => ymax + dy, "settle" => false,
                    ),
                )
                !stop() && frame(
                    Dict{String, Any}(
                        "id" => sid, "xmin" => xmin, "xmax" => xmax,
                        "ymin" => ymin, "ymax" => ymax, "settle" => true,
                    ),
                )
            finally
                _restore_limits!(links0)
                ax.limits[] == lim0 || (ax.limits[] = lim0)
            end
        end
    end
    return nothing
end

# Render-time capability question ONLY (§12.9) — NOT how a static export is detected.
# Exporting doesn't re-render (`generate_html` serializes existing notebook state), so this
# decision gets baked into the exported HTML from a session where a kernel was live and
# would read back as stale `true` to a kernel-less reader. The frontend's own
# `window.pluto_disable_ui` gate + try/catch backstop (gesture.ts) is what actually degrades
# a dead channel at use time; this only decides whether to interpolate a `with_js_link` call
# into the page at all. `null` when there is no callback, or this display can't host one.
function _request_frame_js(io, render_frame)
    link = render_frame === nothing ? nothing :
        (
            APD.is_supported_by_display(io, APD.Display.with_js_link) ?
            APD.Display.with_js_link(render_frame, () -> _cancel_view_warmup!(render_frame)) : nothing
        )
    return link === nothing ? HypertextLiteral.JavaScript("null") : link
end

# Outside Pluto (Documenter, VS Code, IJulia, a plain HTML page, `sprint` in a test) there is
# no `published_to_js`, and no `currentScript`/`invalidation` for the overlay. The context key
# is what `published_to_js` itself asserts on, so any display where the Pluto widget worked
# before still gets it.
_hosts_overlay(io) = APD.is_supported_by_display(io, APD.Display.published_to_js) ||
    get(io, :pluto_published_to_js, nothing) !== nothing

# The manifest written into the page as a JS literal, where Pluto would publish it. JS, not
# JSON: NaN is the polyline gap sentinel and JSON has no spelling for it. Every `<` is escaped
# so a tooltip containing `</script>` can't end the script element.
_js_literal(io::IO, ::Union{Nothing, Missing}) = print(io, "null")
_js_literal(io::IO, x::Bool) = print(io, x ? "true" : "false")
_js_literal(io::IO, x::Integer) = print(io, x)
# With `:masque_json => true` the output is JSON instead, for a widget that carries its
# manifest in an attribute: NaN and ±Infinity become the strings `masque-loader.js` revives.
function _js_literal(io::IO, x::AbstractFloat)
    json = get(io, :masque_json, false)::Bool
    isnan(x) && return json ? _js_literal(io, "\0NaN") : print(io, "NaN")
    isinf(x) && return json ? _js_literal(io, x > 0 ? "\0Inf" : "\0-Inf") : print(io, x > 0 ? "Infinity" : "-Infinity")
    # Float32's shortest form ("0.1f0") keeps the payload as small as Pluto's; `f` → `e`
    # makes it a JS number.
    x isa Union{Float16, Float32} && return print(io, replace(string(Float32(x)), 'f' => 'e'))
    return print(io, Float64(x))
end
_js_literal(io::IO, x::Symbol) = _js_literal(io, String(x))
function _js_literal(io::IO, s::AbstractString)
    print(io, '"')
    for c in s
        if c == '"'
            print(io, "\\\"")
        elseif c == '\\'
            print(io, "\\\\")
        elseif !isvalid(c)
            print(io, "\\ufffd")
        elseif c == '<' || c < ' ' || c == '\u2028' || c == '\u2029'
            print(io, "\\u", string(UInt32(c); base = 16, pad = 4))
        else
            print(io, c)
        end
    end
    return print(io, '"')
end
function _js_literal(io::IO, xs::Union{AbstractArray, Tuple})
    print(io, '[')
    for (i, x) in enumerate(xs)
        i > 1 && print(io, ',')
        _js_literal(io, x)
    end
    return print(io, ']')
end
function _js_literal(io::IO, d::Union{AbstractDict, NamedTuple})
    print(io, '{')
    for (i, (k, v)) in enumerate(pairs(d))
        i > 1 && print(io, ',')
        _js_literal(io, string(k))
        print(io, ':')
        _js_literal(io, v)
    end
    return print(io, '}')
end
_js_literal(io::IO, x) = _js_literal(io, string(x))

# Outside Pluto: hover, highlights and tooltips run in the browser with the manifest inlined
# (#298). Clicks still highlight, but nothing reads the bond and no frame comes back for a
# pan. The block gives each widget's `const`s their own scope, so two widgets on one plain
# page don't collide. A display that blocks inline scripts shows the plain `<img>`.
# The script finds its host by id, not `currentScript.parentElement`: the classic Jupyter
# Notebook runs output scripts from `<head>`. `mount` takes the host's child, so the `<img>`
# stands in for the script. Ids come from a counter and the clock, not `rand`, so showing a
# widget leaves the user's random stream alone.
const _STANDALONE_IDS = Threads.Atomic{Int}(0)
_standalone_id() = string("masque-", string(hash((time_ns(), Threads.atomic_add!(_STANDALONE_IDS, 1))); base = 36))

# A registered install loads the bundle once per page from jsDelivr (`_OVERLAY_CDN`, #311):
# widgets share one load through `window.__masqueLoads`, keyed by URL so two versions on a
# page don't mix. If the load fails or the hash doesn't match, the widget stays a plain
# figure. A git checkout inlines the bundle in each widget.
function _standalone_boot(cdn::NamedTuple)
    return HypertextLiteral.JavaScript(
        """
        const loads = window.__masqueLoads || (window.__masqueLoads = {});
        const url = $(sprint(_js_literal, cdn.url));
        const load = loads[url] || (loads[url] = new Promise((ok, fail) => {
          const s = document.createElement("script");
          s.src = url;
          s.integrity = $(sprint(_js_literal, cdn.integrity));
          s.crossOrigin = "anonymous";
          s.onload = () => ok(window.Masque);
          s.onerror = fail;
          document.head.appendChild(s);
        }));
        """
    )
end
_standalone_boot(::Nothing) = HypertextLiteral.JavaScript(
    _OVERLAY_JS[] * "\nconst load = Promise.resolve(window.Masque);\n"
)

# The script-free form (#668), for a site that only server-renders HTML without scripts
# (DocumenterVitepress): the manifest and where to get the overlay script sit in attributes,
# and the `<img>`'s `onload` runs `masque-loader.js`, which mounts every such widget on the
# page. A site can load that file in `<head>` instead, which is all a strict content security
# policy allows.
function _script_free_html(w::MasqueWidget)
    manifest = sprint(_js_literal, w.manifest; context = :masque_json => true)
    cdn = _OVERLAY_CDN[]
    overlay = cdn === nothing ?
        (; data_masque_code = _OVERLAY_JS[], data_masque_key = string(hash(_OVERLAY_JS[]); base = 36)) :
        (; data_masque_src = cdn.url, data_masque_integrity = cdn.integrity)
    onload = "if(!window.__masqueMount){" * _LOADER_JS[] * "}window.__masqueMount(this.parentElement)"
    return @htl(
        """
        <div class="ip-host" data-masque-manifest=$(manifest) $(overlay) style="position:relative; display:inline-block; width:100%; max-width:$(w.display_css)px;">
          <img src="data:image/png;base64,$(w.b64)" style="display:block; width:100%; height:auto;" draggable="false" onload=$(onload)>
        </div>
        """
    )
end

function _standalone_html(w::MasqueWidget)
    _SCRIPT_FREE_HTML[] && return _script_free_html(w)
    boot = _standalone_boot(_OVERLAY_CDN[])
    manifest = HypertextLiteral.JavaScript(sprint(_js_literal, w.manifest))
    id = _standalone_id()
    return @htl(
        """
        <div class="ip-host" id="$(id)" style="position:relative; display:inline-block; width:100%; max-width:$(w.display_css)px;">
          <img src="data:image/png;base64,$(w.b64)" style="display:block; width:100%; height:auto;" draggable="false">
          <script>
            {
              $(boot)
              load.then((Masque) => {
                const host = document.getElementById($(id));
                const img = host && host.querySelector("img");
                if (img) Masque.mount(img, $(manifest), new Promise(() => {}), null);
              }, () => console.warn("Masque: the overlay script didn't load, so this figure has no hover."));
            }
          </script>
        </div>
        """
    )
end

function Base.show(io::IO, m::MIME"text/html", w::MasqueWidget)
    _hosts_overlay(io) || return show(io, m, _standalone_html(w))
    # Inject unconditionally: wrapping the esbuild IIFE in `if (!window.Masque) {…}` makes it
    # install `{}` instead of `{mount}` (a JS block-scope/strict-mode quirk).
    boot = HypertextLiteral.JavaScript(_OVERLAY_JS[])
    request_frame_js = _request_frame_js(io, w.render_frame)
    html = @htl(
        """
        <div class="ip-host" style="position:relative; display:inline-block; width:100%; max-width:$(w.display_css)px;">
          <img src="data:image/png;base64,$(w.b64)" style="display:block; width:100%; height:auto;" draggable="false">
          <script>
            $(boot)
            const manifest = $(APD.Display.published_to_js(w.manifest));
            const requestFrame = $(request_frame_js);
            window.Masque.mount(currentScript, manifest, invalidation, requestFrame);
          </script>
        </div>
        """
    )
    show(io, m, html)
    # HTML is in `io`. The discarded compile call runs after this returns; on Pluto's worker
    # it waits until the cell result has been flushed, so the browser hydrates first.
    _kick_view_warmup!(w.render_frame)
    return nothing
end

# Hydration and click both go through `bond_from_js` (src/bond.jl). `mount.ts` seeds the same
# envelope `mount_envelope` builds, or the browser's mount-time report would overwrite
# `initial_value`.
APD.Bonds.initial_value(w::MasqueWidget) = initial_bond(w)
_value_ref(w::MasqueWidget) = w.value
APD.Bonds.transform_value(w::MasqueWidget, js) = _note_value!(w, bond_from_js(w, js))
