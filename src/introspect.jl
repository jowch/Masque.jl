# ax is passed explicitly: a plot holds no back-reference to its Axis, and `axis_id`
# keys the transform by the Axis object.

const _GB = Makie.GeometryBasics

_conv(p) = _converted(p)

# markersize is a :pixel-space diameter (Makie's default markerspace); radius = ms/2 for markers
# whose drawn extent fills that square. Fails loud on non-:pixel markerspace (e.g. :data), where
# ms/2 would be the wrong unit.
function _marker_radius(p)
    p.markerspace[] === :pixel || error(
        "PointInteractable: scatter has markerspace=$(repr(p.markerspace[])); radius can only be " *
            "derived from markersize for :pixel markers (the default). Pass radius=… explicitly, or " *
            "use `interactables(ax, scatter)` to hit each marker's drawn outline."
    )
    ms = p.markersize[]
    f = _marker_extent_factor(p.marker[])
    # A per-point markersize gives a per-point radius, so a small marker does not take the
    # largest one's ring (graphplot's `node_size`, `scatter(…; markersize = [...])`).
    _per_point(ms) || return _ms_extent(ms) * f / 2
    return Float64[_ms_extent(m) * f / 2 for m in ms]
end

# The drawn outline width in px: `strokewidth`, the largest of a per-element vector.
function _stroke_width(p)
    hasproperty(p, :strokewidth) || return 0.0
    sw = p.strokewidth[]
    sw isa Real && return max(0.0, Float64(sw))
    sw isa AbstractVector{<:Real} && !isempty(sw) && return max(0.0, Float64(maximum(sw)))
    return 0.0
end
# Lines, bars and polygons center their outline on the path, on every backend.
_stroke_half(p) = _stroke_width(p) / 2

# One diameter for a markersize element: a number, or a `Vec2f` (width, height), which is what
# Makie converts a per-point vector of numbers to. A non-square marker takes its larger side, so
# the click target never undershoots it.
_ms_extent(m::Real) = Float64(m)
_ms_extent(m) = Float64(maximum(m))
# A `Vec2f` is itself an `AbstractVector`: one size, not one per point.
_per_point(ms) = ms isa AbstractVector && !(ms isa Makie.VecTypes)
_ms_diameter(ms) = !_per_point(ms) ? _ms_extent(ms) : isempty(ms) ? 0.0 : maximum(_ms_extent, ms)

# Drawn extent of one marker as a fraction of markersize (1.0 = fills the markersize square, e.g.
# Makie's default :circle draws a BezierPath disc scaled to a 0.705·markersize bounding box, not
# markersize itself — see Makie.default_marker_map()/marker_scale_factor). `p.marker[]` is already
# converted by the time a Scatter plot holds it (`to_spritemarker` resolves a Symbol like :circle
# to its BezierPath at construction), so the Symbol branch below is a defensive fallback, not the
# normal path. A `GeometryBasics` `Circle`/`Rect` marker — TYPE or instance — always draws at
# exactly markersize: Makie never rescales by the instance's own radius/widths (the generic
# `rescale_marker(atlas, char, font, markersize) = markersize` fallback, commented "Rect / Circle
# dont need no rescaling", is what a Circle/Rect instance hits; `to_spritemarker` passes both forms
# through unchanged), so their factor is 1.0 — same fallback as markers with no readable bbox (a
# `Char` glyph, an image, a per-element vector of markers) — those still draw within markersize,
# just not filling it, so treating them as radius=ms/2 stays a safe (if loose) click-target bound,
# never an undershoot.
function _marker_extent_factor(marker)
    shape = if marker isa Symbol
        get(Makie.default_marker_map(), marker, nothing)
    elseif marker isa Makie.BezierPath
        marker
    else
        nothing
    end
    # Makie.bbox is internal (not exported API, Makie/src/bezier.jl) — Project.toml pins Makie to
    # the 0.24 minor series; a compat bump should re-check this still resolves.
    shape !== nothing && return Float64(maximum(Makie.widths(Makie.bbox(shape))))
    return 1.0
end

# Theme `markersize` (a scalar, or Makie's per-point vector) as one diameter. The points
# constructor's fallback when no single scatter matches — default `:circle`, not a fixed 9.
function _theme_markersize()
    ms = Makie.theme(:markersize)
    return _ms_diameter(ms isa Makie.Observable ? ms[] : ms)
end
_default_circle_radius() = _theme_markersize() * _marker_extent_factor(:circle) / 2

# Every Scatter under `ax`, including a recipe's child (scatterlines!/stem! keep the marker
# on a child plot, not the recipe object `ax.scene.plots` lists).
function _scatters_on(ax)
    found = Makie.Scatter[]
    seen = IdDict{Any, Nothing}()
    function walk(p)
        haskey(seen, p) && return nothing
        seen[p] = nothing
        p isa Makie.Scatter && push!(found, p)
        for c in _child_plots(p)
            walk(c)
        end
        return nothing
    end
    scene = ax isa Makie.Scene ? ax : ax.scene
    for p in _child_plots(scene)
        walk(p)
    end
    return found
end

# Same length and the same positions, in order. Compared as Point3f (z = 0 for 2D) so a
# tuple, a Point2, and the scatter's converted vector agree after one conversion.
function _scatter_matches(p::Makie.Scatter, pts::Vector{Point3f})
    raw = _converted(p)
    (raw isa Tuple && length(raw) >= 1) || return false
    pos = raw[1]
    (pos isa AbstractVector && length(pos) == length(pts)) || return false
    for (a, b) in zip(pos, pts)
        _pt3(a) == b || return false
    end
    return true
end

# Radius for `PointInteractable(ax, points)` when `radius` is omitted. One matching scatter
# takes `_marker_radius` (drawn extent; unreadable markers stay `markersize / 2`; a non-:pixel
# markerspace errors, same as passing that scatter). None, or more than one, assumes the
# default `:circle` — guessing which of two scatters to hug would halo one of them.
function _point_radius(ax, pts::Vector{Point3f})
    matches = [p for p in _scatters_on(ax) if _scatter_matches(p, pts)]
    if length(matches) == 1
        return _marker_radius(only(matches)), _stroke_width(only(matches))
    end
    if length(matches) > 1
        @warn "PointInteractable: $(length(matches)) scatters on this axis share these " *
            "positions, so the highlight radius is ambiguous; using the default :circle. " *
            "Pass radius= or PointInteractable(ax, scatter)."
    end
    return _default_circle_radius(), 0.0
end
# Tooltip accent colour for a Scatter's points (HitLayer's `colors` field): a shared palette of
# CSS strings + one 1-based index per point, or a single CSS string when every point is the same
# colour. `nothing` (no accent) for anything not shaped one of those two ways — not an error,
# since an accent is a nice-to-have, not something a plot must support.
const _COLOR_PALETTE_SIZE = 32
function _resolve_scatter_colors(p)
    c = p.color[]
    # A bare Real (not a Vector) is still colormap-driven in Makie — `color = 2` maps the single
    # value 2 through `colormap` the same as any element of a numeric vector would — not a
    # colorant; `_css_color(2.0f0)` would misread it as a raw grayscale channel value (`Makie.
    # to_color` clamps it to white, since 2 > 1) instead of resolving it through the colormap.
    # Every point gets the identical resolved colour here, so collapse to a uniform string
    # rather than the palette+index shape (whose `index` must have one entry per point).
    if c isa Real
        r = _colormap_palette_index(p, [c])
        return r === nothing ? nothing : r.palette[only(r.index)]
    end
    c isa AbstractVector || return _css_color(c)
    if eltype(c) <: Real
        return _colormap_palette_index(p, c)
    end
    return _categorical_palette_index(c)
end

# c's elements are already resolved Colorants (Makie converts non-numeric `color=` up front) —
# de-duplicate into a palette so a small number of distinct colours (the common categorical case)
# stays compact on the wire, same shape as the colormap branch below. A Dict lookup (not
# `findfirst` per element) keeps this O(n) — a large explicit per-point colour vector is exactly
# the case this is meant to compress, not blow up quadratically on.
function _categorical_palette_index(c)
    palette = String[]
    seen = Dict{String, Int}()
    index = Vector{Int}(undef, length(c))
    for (k, v) in enumerate(c)
        s = _css_color(v)
        idx = get(seen, s, nothing)
        if idx === nothing
            push!(palette, s)
            idx = length(palette)
            seen[s] = idx
        end
        index[k] = idx
    end
    return (; palette, index)
end

# values are the RAW numbers (colormap not yet applied to them); resolve via the same
# ComputePipeline nodes Makie's own colour lookup reads (`scaled_color`/`scaled_colorrange`,
# post-`colorscale`; `raw_colormap`, the resolved colour ramp) — `Makie.numbers_to_colors`
# itself takes a mid-render "primitive" dict a live plot doesn't have, not a plot object.
# `raw_colormap` is downsampled to `_COLOR_PALETTE_SIZE` stops: a 3px accent border doesn't need
# the full 256-entry ramp, and a smaller palette keeps the manifest small (see perf-findings.md).
function _colormap_palette_index(p, values)
    cmap = _raw_colormap(p)
    lo, hi = Float64.(_scaled_colorrange(p))
    scaled = _scaled_color(p)
    length(scaled) == length(values) || return nothing
    isfinite(lo) && isfinite(hi) || return nothing   # e.g. every value NaN — nothing to derive
    # Evenly spaced indices spanning [1, length(cmap)] inclusive — a fixed stride (e.g.
    # `1:8:256`) drops the ramp's last stop whenever length(cmap) isn't an exact multiple of
    # _COLOR_PALETTE_SIZE, so the colorrange max's accent would visibly differ from the
    # colour the marker is actually drawn in.
    n_stops = min(_COLOR_PALETTE_SIZE, length(cmap))
    stop_idx = n_stops == 1 ? [1] : round.(Int, range(1, length(cmap); length = n_stops))
    palette = [_css_color(cmap[i]) for i in stop_idx]
    n = length(palette)
    span = hi - lo
    # A non-finite element (NaN/Inf — Makie renders it via `nan_color`) can't map into the
    # palette; round(Int, NaN) throws before clamp can help, so check first. An element Makie
    # has clamped to something merely huge (not literally Inf, e.g. a saturated Float32) still
    # overflows Int64 in round(Int, huge*n) — clamp the FLOAT index into [0, n-1] before
    # rounding, not just after, so no magnitude of finite input can escape. Falls back to
    # palette[1] rather than erroring — the accent is a nice-to-have, not a rendering guarantee.
    offset = if span == 0
        fill(0, length(scaled))
    else
        [
            let idxf = (Float64(v) - lo) / span * (n - 1)
                isfinite(idxf) ? round(Int, clamp(idxf, 0.0, Float64(n - 1))) : 0
            end
                for v in scaled
        ]
    end
    return (; palette, index = offset .+ 1)
end

function PointInteractable(ax, p::Makie.Scatter; id = :scatter, payloads = nothing, radius = nothing, colors = _resolve_scatter_colors(p), tooltip = nothing, label = _plot_label(p))
    pts = _conv(p)[1]
    # On an Axis3 a data-sized marker faces the camera, so its outline is a sphere's.
    billboard = radius === nothing && ax isa Makie.Axis3 && p.markerspace[] === :data
    billboard && _check_billboard_offset(p, length(pts))
    r3 = billboard ? _billboard_extents(p, length(pts)) : nothing
    r = radius !== nothing ? radius : billboard ? 9 : _marker_radius(p)
    kw = (; id, radius = r, radius3d = r3, colors, tooltip, label)
    i = PointInteractable(ax, pts; kw..., payloads)
    billboard && (i = _with_billboard(i))
    # An explicit radius is the whole target; otherwise the outline adds to the marker.
    i = _with_marker_stroke(i, radius === nothing ? _stroke_width(p) : 0.0)
    p.markerspace[] === :data && return _shift_data_markers(ax, i, p.marker_offset[])
    return _with_offset(i, _marker_offset(p, length(i.points)))
end

# `marker_offset` moves each marker from its point (Makie converts it to a `Vec3f`, one for
# every point or one per point). In `:pixel` markerspace it is px, kept as the circle's offset.
function _marker_offset(p, n)
    p.markerspace[] === :pixel || return Makie.Vec2f(0, 0)
    mo = p.marker_offset[]
    mo isa Makie.VecTypes && return Makie.Vec2f(mo[1], mo[2])
    return Makie.Vec2f[Makie.Vec2f(m[1], m[2]) for m in _marker_offset_vec(mo, n)]
end
# In `:data` markerspace the offset is in the axis's transformed units, added after the scale:
# the marker is drawn at `f⁻¹(f(x) + offset)`. Payloads keep the plot's own values.
function _shift_data_markers(ax, i::PointInteractable, mo)
    offs = _marker_offset_vec(mo, length(i.points))
    all(iszero, offs) && return i
    tf = _transform_func(ax.scene)
    finv = Makie.inverse_transform(tf)
    if _no_inverse(finv)
        _warn_no_inverse(i.id)
        return i
    end
    pts = map(eachindex(i.points)) do k
        x = i.points[k]
        t = _apply_transform(tf, Makie.Point3d(x[1], x[2], x[3])) .+ offs[k]
        d = _apply_transform(finv, Makie.Point3d(t...))
        Point3f(d[1], d[2], ax isa Makie.Axis3 ? d[3] : x[3])
    end
    return PointInteractable(
        i.ax, pts, i.id, i.payloads, i.radius, i.radius3d, i.tooltip, i.label, i.colors, i.offset, i.stroke, i.billboard, i.select, i.touch_radius,
    )
end
function _marker_offset_vec(mo, n)
    mo isa Makie.VecTypes && return fill(Makie.Vec3d(_pt3(mo)...), n)
    length(mo) == n || error("PointInteractable: $(length(mo)) marker offsets for $n points (Makie internals changed?)")
    return [Makie.Vec3d(_pt3(m)...) for m in mo]
end
# Makie returns `nothing`, or a tuple holding `nothing` for a per-axis transform, when a
# transform has no inverse.
_no_inverse(finv) = finv === nothing || (finv isa Tuple && any(isnothing, finv))
function _warn_no_inverse(id)
    @warn "masque: layer :$(id) stays at its unmoved positions; the axis transform has no " *
        "inverse, so the drawn positions can't be mapped back to data" maxlog = 16
    return nothing
end
_with_offset(i::PointInteractable, o) = PointInteractable(
    i.ax, i.points, i.id, i.payloads, i.radius, i.radius3d, i.tooltip, i.label, i.colors, o, i.stroke, i.billboard, i.select, i.touch_radius,
)
_with_billboard(i::PointInteractable) = PointInteractable(
    i.ax, i.points, i.id, i.payloads, i.radius, i.radius3d, i.tooltip, i.label, i.colors, i.offset, i.stroke, true, i.select, i.touch_radius,
)
# On an Axis3, Makie adds a `markerspace = :data` scatter's `marker_offset` after the scene's
# model, in the axis box's units, so where a marker lands in data depends on the current
# limits. The hit circles are built once, and a zoom changes the limits, so an offset marker
# would lose its circle. Refused, so `masque` skips the plot with a warning.
function _check_billboard_offset(p, n)
    all(iszero, _marker_offset_vec(p.marker_offset[], n)) && return nothing
    return error(
        "PointInteractable: a scatter on an Axis3 with markerspace = :data and a marker_offset " *
            "isn't supported; Makie moves each marker in the axis box's units, which change with " *
            "the limits. Drop the marker_offset and shift the points instead."
    )
end
_with_marker_stroke(i::PointInteractable, s) = PointInteractable(
    i.ax, i.points, i.id, i.payloads, i.radius, i.radius3d, i.tooltip, i.label, i.colors, i.offset, s, i.billboard, i.select, i.touch_radius,
)

# A `markerspace = :data` scatter on an Axis3 draws camera-facing markers `markersize` wide in
# world units, past the scene's model (which fits the limits into the axis box). A world-space
# sphere of the marker's drawn radius has the same outline under the orthographic camera, so
# the hit circle is that sphere's (`_world_extent_to_data` turns it into data units).
function _billboard_extents(p, n)
    f = _marker_extent_factor(p.marker[])
    ms = p.markersize[]
    ext(m) = (r = Float32(_ms_extent(m) * f / 2); Makie.Vec3f(r, r, r))
    _per_point(ms) || return fill(ext(ms), n)
    return Makie.Vec3f[ext(m) for m in ms]
end

# markersize is DATA-space (no markerspace attribute), so pixel radius is camera/depth-dependent;
# normalize to per-element Vec3f half-extents (radius3d) and let hitlayers project the outline.
# Makie's default marker is a unit sphere, so these are its semi-axes; a custom `marker` or a
# `rotation` isn't read, so pass radius=/radius3d= explicitly for those.
function _meshscatter_extents(ms, n)
    ms isa Makie.VecTypes{3} && return fill(Makie.Vec3f(ms...), n)
    ms isa Real && return fill(Makie.Vec3f(ms, ms, ms), n)
    if ms isa AbstractVector && length(ms) == n
        return Makie.Vec3f[v isa Real ? Makie.Vec3f(v, v, v) : Makie.Vec3f(v...) for v in ms]
    end
    return error(
        "PointInteractable: can't derive hit radii from meshscatter markersize " *
            "$(typeof(ms)) for $(n) elements; pass radius= (pixels) or radius3d= explicitly."
    )
end
function PointInteractable(ax, p::Makie.MeshScatter; id = :meshscatter, payloads = nothing, radius = nothing, radius3d = nothing, tooltip = nothing, label = _plot_label(p))
    pts = _conv(p)[1]
    r3 = radius !== nothing || radius3d !== nothing ? radius3d : _meshscatter_extents(p.markersize[], length(pts))
    kw = (; id, radius = something(radius, 9), radius3d = r3, tooltip, label)
    return PointInteractable(ax, pts; kw..., payloads)
end

function SegmentInteractable(ax, p::Makie.Lines; id = :lines, payloads = nothing, tol = _line_tol(p), tooltip = nothing, label = _plot_label(p))
    data = _conv(p)[1]
    i = SegmentInteractable(ax, data; mode = :polyline, unit = :line, id, payloads, tol, tooltip, label)
    return _with_linewidth(_with_samples(i, nothing, [[_pt3d(v) for v in data]]), p)
end
# Each segment's default payload holds its two ends, `x1`, `y1` to `x2`, `y2` (and `z1`, `z2`
# on an Axis3), beside the `segment_index` it has always had (#619).
function SegmentInteractable(ax, p::Makie.LineSegments; id = :segments, payloads = nothing, tol = _line_tol(p), tooltip = nothing, label = _plot_label(p))
    vs = _conv(p)[1]
    defaults, dims = _segment_end_payloads(vs)
    pl = _merge_payloads(_unconvert_payloads(ax, defaults; dims), payloads, "SegmentInteractable"; dims)
    return _with_linewidth(SegmentInteractable(ax, vs; mode = :pairs, id, payloads = pl, tol, tooltip, label), p)
end
# Makie holds most converted data as Float32, and `Float64(0.1f0)` is 0.10000000149011612: a
# payload field takes the shortest decimal that reads back as the same Float32 (0.1), which is
# closer to what the user plotted and a third the size on the wire.
_short64(x::Float32) = isfinite(x) ? parse(Float64, replace(string(x), "f" => "e")) : Float64(x)
_short64(x::Real) = Float64(x)
# An error bar's end, `c ± offset`, computed in Float64 either way. Makie keeps Float64 data as
# Float64 (`1e8 + 3 ± 1` must keep its digits); from Float32 data the sum takes the Float32
# that Makie draws at, printed short, so `0.3 - 0.1` reads 0.2 and not 0.19999999999999998.
_end_value(v, x) = eltype(v) === Float32 ? _short64(Float32(x)) : x
function _segment_end_payloads(vs)
    nd = isempty(vs) ? 2 : length(first(vs))
    ks = nd >= 3 ? (:x1, :y1, :z1, :x2, :y2, :z2) : (:x1, :y1, :x2, :y2)
    dims = nd >= 3 ? (; x1 = :x, y1 = :y, z1 = :z, x2 = :x, y2 = :y, z2 = :z) : (; x1 = :x, y1 = :y, x2 = :x, y2 = :y)
    pls = Any[]
    for k in 1:(length(vs) ÷ 2)
        a, b = vs[2k - 1], vs[2k]
        ends = nd >= 3 ? (a[1], a[2], a[3], b[1], b[2], b[3]) : (a[1], a[2], b[1], b[2])
        push!(pls, merge((; segment_index = k), NamedTuple{ks}(map(_short64, ends))))
    end
    return pls, dims
end

# The rendered edges live in the child LineSegments' converted (DATA space), including
# mesh-triangulation diagonals a grid-edge reconstruction would miss. Makie outlines every
# quad (or triangle), so an edge two faces share is drawn twice; `_unique_edges` keeps one
# copy so each drawn edge is one element (#316).
# Each edge's default payload is its two ends, as a `linesegments!` segment's (#619).
function SegmentInteractable(ax, p::Makie.Wireframe; id = :wireframe, payloads = nothing, tol = _line_tol(p), tooltip = nothing, label = _plot_label(p))
    vs = _unique_edges(_conv(_childof(p, Makie.LineSegments))[1])
    defaults, dims = _segment_end_payloads(vs)
    pl = _merge_payloads(_unconvert_payloads(ax, defaults; dims), payloads, "SegmentInteractable"; dims)
    return _with_linewidth(SegmentInteractable(ax, vs; mode = :pairs, id, payloads = pl, tol, tooltip, label), p)
end

# Drop repeated `:pairs` edges, in either direction, keeping each edge's first occurrence and
# its order. Endpoints compare with `isequal`, so a NaN gap edge still matches its own copy.
function _unique_edges(v::AbstractVector)
    T = eltype(v)
    seen = Set{Tuple{T, T}}()
    out = similar(v, 0)
    for k in 1:2:(length(v) - 1)
        a, b = v[k], v[k + 1]
        key = isless(Tuple(b), Tuple(a)) ? (b, a) : (a, b)
        key in seen && continue
        push!(seen, key)
        push!(out, a, b)
    end
    return out
end

# Default hit slack for a line-like plot, in px: at least 6, and wide enough to cover the
# drawn stroke (`linewidth / 2` either side of the line; the largest of a per-element vector)
# and `errorbars!`/`rangebars!` whiskers, which reach `whiskerwidth / 2` from each bar's end.
function _line_tol(p)
    w = 0.0
    for a in (:linewidth, :whiskerwidth)
        hasproperty(p, a) || continue
        v = p[a][]
        if v isa Real
            w = max(w, Float64(v))
        elseif v isa AbstractVector{<:Real} && !isempty(v)
            w = max(w, Float64(maximum(v)))
        end
    end
    return max(6.0, w / 2)
end

# The drawn line width in logical px (the widest of a per-element vector), or nothing.
function _line_width(p)
    hasproperty(p, :linewidth) || return nothing
    v = p.linewidth[]
    v isa Real && return Float64(v)
    v isa AbstractVector{<:Real} && !isempty(v) && return Float64(maximum(v))
    return nothing
end

_bcast(v, k) = length(v) == 1 ? v[1] : v[k]

# Raw pos→pos+dir is wrong: arrows3d autoscales and renders via MeshScatter children in a
# normalized, anisotropically-scaled space. Read the processed startpoints/endpoints instead
# (already post-align/lengthscale/normalize, in DATA coords).
SegmentInteractable(ax, p::Makie.Arrows3D; id = :arrows3d, payloads = nothing, tol = 6, tooltip = nothing, label = _plot_label(p)) =
    _arrow_segments(ax, p, Makie.Point3f, "Arrows3D"; id, payloads, tol, tooltip, label)

# `arrows2d!` draws each arrow as a `Poly` in pixel space, which the child walk skips. The
# drawn arrow (tail, shaft and head together) is scaled to span exactly startpoint→endpoint
# on screen, so the data-space start→end segment lies along it with its end on the tip.
SegmentInteractable(ax, p::Makie.Arrows2D; id = :arrows2d, payloads = nothing, tol = _arrow2d_tol(p), tooltip = nothing, label = _plot_label(p)) =
    _arrow_segments(ax, p, Makie.Point2f, "Arrows2D"; id, payloads, tol, tooltip, label)

# Hit slack wide enough to cover the drawn head and shaft: half the widest part, at least 6px.
# The widths are pixels only while `markerspace = :pixel` (the default); in any other space
# they are not screen sizes, so the slack stays at the 6px line default. Makie draws each
# width as one number for every arrow, so there is no per-arrow vector to read.
function _arrow2d_tol(p)
    p.markerspace[] === :pixel || return 6.0
    w = max(Float64(p.tipwidth[]), Float64(p.shaftwidth[]))
    p.taillength[] > 0 && (w = max(w, Float64(p.tailwidth[])))
    return max(6.0, w / 2)
end

function _arrow_segments(ax, p, P, name; id, payloads, tol, tooltip, label)
    starts, ends_ = p.startpoints[], p.endpoints[]
    length(starts) == length(ends_) || error(
        "$name introspection: startpoints/endpoints length mismatch ($(length(starts)) vs $(length(ends_)))"
    )
    verts = P[]
    sizehint!(verts, 2 * length(starts))
    for (a, b) in zip(starts, ends_)
        push!(verts, P(a[1:length(P)]...), P(b[1:length(P)]...))
    end
    # Makie broadcasts a single point or direction over every arrow, so either can have
    # length 1 while startpoints has one entry per arrow.
    pts, dirs = p.points[], p.directions[]
    for (vname, v) in (("points", pts), ("directions", dirs))
        length(v) in (1, length(starts)) || error(
            "$name introspection: $vname/startpoints length mismatch ($(length(v)) vs $(length(starts)))"
        )
    end
    defaults = _unconvert_payloads(ax, Any[_arrow_payload(P, k, _bcast(pts, k), _bcast(dirs, k)) for k in eachindex(starts)])
    pl = _merge_payloads(defaults, payloads, "SegmentInteractable")
    return SegmentInteractable(ax, verts; mode = :pairs, id, payloads = pl, tol, tooltip, label)
end
_arrow_payload(::Type{Makie.Point3f}, k, pt, d) = (;
    index = k,
    x = Float64(pt[1]), y = Float64(pt[2]), z = Float64(pt[3]),
    u = Float64(d[1]), v = Float64(d[2]), w = Float64(d[3]),
)
_arrow_payload(::Type{Makie.Point2f}, k, pt, d) =
    (; index = k, x = Float64(pt[1]), y = Float64(pt[2]), u = Float64(d[1]), v = Float64(d[2]))

# Makie converts cell centers to an edge vector (length n+1); the coordinate-free form gives
# `EndPoints` (length 2), expanded here to n+1 uniform edges.
_edges(e, n) = length(e) == n + 1 ? collect(Float64, e) :
    collect(range(Float64(e[1]), Float64(e[end]); length = n + 1))
function GridInteractable(
        ax, p::Union{Makie.Heatmap, Makie.Image}; id = :cells, payloads = nothing, tooltip = nothing,
        label = _plot_label(p), select = :one, regions = nothing,
    )
    xr, yr, vals = _conv(p)
    # A `datashader!` image holds the colour-mapped aggregate (histogram-equalized by
    # default); hover reads the aggregate itself, the count for the default `AggCount`.
    if p isa Makie.Image
        counts = _datashader_aggregate(p)
        counts === nothing || size(counts) != size(vals) || (vals = counts)
    end
    ncols, nrows = size(vals)
    return GridInteractable(ax, _edges(xr, ncols), _edges(yr, nrows), vals; id, payloads, tooltip, label, select, regions)
end
# A surface's converted `x`/`y` are vectors or matrices (a range or an interval converts to a
# vector). `color` colours it by a separate matrix when it is one of `z`'s shape.
function SurfaceInteractable(ax, p::Makie.Surface; id = :surface, payloads = nothing, tooltip = nothing, label = _plot_label(p))
    x, y, z = _converted(p)
    value = _surface_matrix(p.color[], size(z))
    return SurfaceInteractable(ax, x, y, z; id, value, payloads, tooltip, label)
end

# The child Poly carries the final laid-out rectangles (dodge/stack/automatic-width applied);
# read those instead of replaying Makie's bar solver.
function _bar_rects(p)
    for c in _child_plots(p)
        cv = _converted(c)
        if cv isa Tuple && !isempty(cv) && cv[1] isa AbstractVector && eltype(cv[1]) <: _GB.HyperRectangle
            return [
                (r.origin[1] + r.widths[1] / 2, r.origin[2] + r.widths[2] / 2, r.widths[1], r.widths[2])
                    for r in cv[1]
            ]
        end
    end
    error("BarPlot introspection: no laid-out rectangles found in child plots (Makie internals changed?)")
end
# Value-axis extent is keyed by bar `direction` (:y default runs along y, :x along x).
# A bar's, box's or span's default fields are measured along one axis (#543): the value axis
# of a bar, hist, waterfall, box or crossbar, the bin axis for a hist's `low`/`high`.
_value_dim(vertical::Bool) = vertical ? :y : :x
_along(dim, ks::Symbol...) = NamedTuple{ks}(ntuple(_ -> dim, length(ks)))

# Each bar also names where it stands on the category axis (#613), as a box or violin does: the
# plotted position, read from the converted input rather than the laid-out rectangle, so
# `dodge` and `stack` don't move it. The field is `x`, or `y` for `direction = :x`, so it follows
# that axis's categories, tick format and hand-placed tick labels. Bars and input points pair
# up one to one; if a recipe ever breaks that, the field is left out rather than misassigned.
function _bar_category(pts, k, horiz)
    (pts === nothing || length(pts) < k) && return (;)
    c = Float64(pts[k][1])
    return horiz ? (; y = c) : (; x = c)
end
_bar_points(p, n) = (pts = _converted(p)[1]; pts isa AbstractVector && length(pts) == n ? pts : nothing)
function _bar_payloads(p, rects, direction)
    vert = direction === :y
    pts = _bar_points(p, length(rects))
    return Any[
        let (cx, cy, w, h) = rects[k]
            lo, hi = vert ? (cy - h / 2, cy + h / 2) : (cx - w / 2, cx + w / 2)
            (; _bar_category(pts, k, !vert)..., low = Float64(lo), high = Float64(hi), value = Float64(hi - lo))
        end
            for k in eachindex(rects)
    ]
end
function RectInteractable(ax, p::Makie.BarPlot; id = :bars, payloads = nothing, tooltip = nothing, label = _plot_label(p))
    rs = _bar_rects(p)
    defaults = _unconvert_payloads(ax, _bar_payloads(p, rs, p.direction[]))
    pl = _merge_payloads(defaults, payloads, "RectInteractable"; dims = _along(_value_dim(p.direction[] === :y), :low, :high, :value))
    return _with_bar_labels(RectInteractable(ax, rs; id, payloads = pl, tooltip, label), p)
end

# A bar plot's value labels (`bar_labels`) are drawn by a `Text` child, one label per bar in
# bar order. A label belongs to its bar: hovering or clicking it answers as the bar (#698).
# With no labels, or a count that doesn't match the bars, the rects stand alone.
function _bar_label_text(bar)
    for c in _child_plots(bar)
        c isa Makie.Text || continue
        hasproperty(c, :visible) && c.visible[] == false && continue
        isempty(_text_strings(c)) || return c
    end
    return nothing
end
function _with_bar_labels(i::RectInteractable, bar)
    t = _bar_label_text(bar)
    (t === nothing || length(_text_strings(t)) != length(i.data)) && return i
    return RectInteractable(
        i.ax, i.data, i.id, i.payloads, i.tooltip, i.clamp_to_viewport, i.resolve, i.label, i.tol, i.select, t,
    )
end

# One element per mesh Makie draws, which is also what a per-element `color` vector indexes
# (`Makie.poly_convert`): a vector gives one element per entry, and a lone `MultiPolygon`
# gives one per polygon. A `Polygon` keeps its interiors as holes. A `MultiPolygon` entry is
# one element whose rings after the first ride along as holes; the even-odd hit-test fills
# disjoint pieces and leaves their interiors out. `Rect`, `Circle`, and other primitives are
# sampled by `coordinates`, the outline Makie tessellates. A lone mesh keeps one element per
# triangle. A mesh in a vector is one element whose rings are its faces: `coordinates` would
# be the vertex buffer, which is not an outline, and the even-odd test over faces that do
# not overlap is their union.
_poly_point(x) = x isa _GB.Point || x isa Makie.VecTypes || x isa Tuple
function _poly_element(x)
    x isa AbstractVector && return (collect(x), Vector{Any}[])
    if x isa _GB.AbstractMesh
        faces = [collect(t) for t in x]
        isempty(faces) && return (Any[], Vector{Any}[])
        return (first(faces), faces[2:end])
    end
    if x isa _GB.Polygon
        return (_GB.coordinates(x.exterior), [_GB.coordinates(h) for h in x.interiors])
    end
    if x isa _GB.MultiPolygon
        parts = [_poly_element(q) for q in x.polygons]
        isempty(parts) && return (Any[], Vector{Any}[])
        others = Any[]
        for (k, (ext, hs)) in enumerate(parts)
            k == 1 || push!(others, ext)
            append!(others, hs)
        end
        return (first(parts)[1], others)
    end
    return (_GB.coordinates(x), Vector{Any}[])
end
function _poly_elements(g)
    g isa _GB.AbstractMesh && return [(collect(t), Vector{Any}[]) for t in g]
    (g isa AbstractVector && (isempty(g) || _poly_point(first(g)))) && return [_poly_element(g)]
    g isa _GB.MultiPolygon && return [_poly_element(q) for q in g.polygons]
    g isa AbstractVector && return [_poly_element(x) for x in g]
    return [_poly_element(g)]
end
function PolygonInteractable(ax, p::Makie.Poly; id = :poly, payloads = nothing, tooltip = nothing, label = _plot_label(p))
    els = _poly_elements(_conv(p)[1])
    rings = [first(e) for e in els]
    holes = [last(e) for e in els]
    d = _recipe_poly_payloads(_plot_parent(p), p, length(rings))
    d === nothing || (payloads = _merge_payloads(d, payloads, "PolygonInteractable"))
    return PolygonInteractable(ax, rings; id, payloads, holes, tooltip, label)
end
_plot_parent(p) = hasfield(typeof(p), :parent) ? getfield(p, :parent) : nothing

# A `Poly` drawn by a recipe Masque reads through its children (`pie!`, `tricontourf!`,
# `triplot!`) takes its default payload from that recipe, one per element beside its `index`
# (#623). `nothing` leaves the bare `(; index)`. A count that doesn't match what was drawn
# means Makie changed how it draws the recipe, so it errors rather than mislabel the marks.
_recipe_poly_payloads(parent, p, n) = nothing
function _recipe_poly_payloads(parent::Makie.Pie, p, n)
    vals = _short64.(parent.values[])
    _recipe_count(parent, length(vals), n)
    total = sum(vals; init = 0.0)
    return Any[(; index = k, value = v, share = v / total) for (k, v) in enumerate(vals)]
end
# Bands come out as contourf's do, so they get its `low` and `high`.
_recipe_poly_payloads(parent::Makie.Tricontourf, p, n) = Any[merge((; index = k), pl) for (k, pl) in enumerate(_contourf_payloads(parent, p))]
# The triangles are a mesh over every point of the triangulation, in your points' order, so a
# triangle's faces are indices into the points you passed.
function _recipe_poly_payloads(parent::Makie.Triplot, p, n)
    faces = parent.triangle_faces[]
    _recipe_count(parent, length(faces), n)
    return Any[(; index = k, vertices = (Int(f[1]), Int(f[2]), Int(f[3]))) for (k, f) in enumerate(faces)]
end
_recipe_count(parent, m, n) = m == n ||
    error("$(typeof(parent).name.name) introspection: $m marks but $n drawn polygons (Makie internals changed?)")

# Ring = lower curve followed by the reversed upper curve, in data space. Open ring (last
# vertex ≠ first); the :polygons even-odd hit-test closes it implicitly.
_band_ring(lower, upper) = vcat(collect(lower), reverse(collect(upper)))
# direction=:y flips only the mesh; converted[] stays Point2(x, y), so swap to match the drawn band.
function PolygonInteractable(ax, p::Makie.Band; id = :band, payloads = nothing, tooltip = nothing, label = _plot_label(p))
    lower, upper = _conv(p)
    if p.direction[] === :y
        lower, upper = reverse.(lower), reverse.(upper)
    end
    return PolygonInteractable(ax, [_band_ring(lower, upper)]; id, payloads, tooltip, label)
end

# density! renders its KDE fill as a descendant Band; read that instead of recomputing the KDE.
function PolygonInteractable(ax, p::Makie.Density; id = :density, payloads = nothing, tooltip = nothing, label = _plot_label(p))
    b = _descendant(p, Makie.Band)
    lower, upper = _conv(b)
    return PolygonInteractable(ax, [_band_ring(lower, upper)]; id, payloads, tooltip, label)
end

# Voronoi cells are Polygons whose interior list is empty (Makie clips an exterior only).
# Contourf polygons carry holes and do not use this.
_poly_exterior_rings(polys) = [poly.exterior for poly in polys]

# Makie's `computed_levels` are the true band edges, but the child Poly's per-polygon `color`
# is the band MIDPOINT, not the lower edge — map each color to its nearest midpoint to recover
# (low, high).
function _contourf_payloads(p, poly)
    edges = sort(_short64.(_computed_levels(p)))
    length(edges) >= 2 || error("Contourf introspection: <2 computed level edges (Makie internals changed?)")
    mids = [(edges[k] + edges[k + 1]) / 2 for k in 1:(length(edges) - 1)]
    colors = Float64.(poly.color[])
    return Any[
        let k = argmin(abs.(mids .- c))
            (; low = edges[k], high = edges[k + 1])
        end
            for c in colors
    ]
end
function PolygonInteractable(ax, p::Makie.Contourf; id = :contourf, payloads = nothing, tooltip = nothing, label = _plot_label(p))
    poly = _childof(p, Makie.Poly)
    polys = _conv(poly)[1]
    rings = [piece.exterior for piece in polys]
    holes = [piece.interiors for piece in polys]
    pl = _merge_payloads(_contourf_payloads(p, poly), payloads, "PolygonInteractable")
    return PolygonInteractable(ax, rings; id, payloads = pl, holes, tooltip, label)
end

# The category is read from Makie's converted category data (not ring geometry) to avoid
# Float32 projection noise; each ring's geometry-center is used only to snap to the nearest
# category. A horizontal violin is drawn with x and y swapped (`flip_xy`), so its category
# runs along y: the snap reads the ring's y extent and the field is `y`, which then follows
# the y axis's categories and tick format (#558).
#
# `rainclouds!` draws its violin at positions nudged off the categories (to make room for the
# box and the raindrops), so a violin inside a raincloud snaps once more, from its own
# position to the nearest of the raincloud's categories (#564).
function _violin_payloads(p, rings)
    cats = sort(unique(Float64.(_conv(p)[1])))
    outer = _raincloud_cats(p)
    horiz = p.orientation[] === :horizontal
    d = horiz ? 2 : 1
    near(vs, v) = vs[argmin(abs.(vs .- v))]
    return Any[
        let vs = [Float64(pt[d]) for pt in ring]
            c = near(cats, (minimum(vs) + maximum(vs)) / 2)
            outer === nothing || (c = near(outer, c))
            horiz ? (; y = c) : (; x = c)
        end
            for ring in rings
    ]
end
# The categories of the `rainclouds!` a plot was drawn by, or `nothing` outside one.
function _raincloud_cats(p)
    q = p.parent
    while q isa Makie.AbstractPlot
        q isa Makie.RainClouds && return sort(unique(Float64.(_raincloud_positions(q))))
        q = q.parent
    end
    return nothing
end
# Makie 0.24.16+ keeps the category positions as the `x_positions` node; earlier 0.24 releases
# compute them inside `plot!` and keep no copy, so they are recomputed from the labels as Makie
# numbers them: string categories 1, 2, … in first-appearance order, numbers as given. Makie
# first expands the deprecated nested-vector data per point, which drops the label of an empty
# group; here that label still takes a number. Payloads snap to the nearest category, so the
# reported category is the same either way.
function _raincloud_positions(q)
    haskey(q.attributes, :x_positions) && return q.x_positions[]
    return _raincloud_positions_from(q.category_labels[])
end
function _raincloud_positions_from(labels)
    any(x -> x isa AbstractString, labels) || return labels
    pos = Dict(l => i for (i, l) in enumerate(unique(labels)))
    return [pos[l] for l in labels]
end
function PolygonInteractable(ax, p::Makie.Violin; id = :violin, payloads = nothing, tooltip = nothing, label = _plot_label(p))
    poly = _childof(p, Makie.Poly)
    rings = _conv(poly)[1]
    pl = _merge_payloads(_unconvert_payloads(ax, _violin_payloads(p, rings)), payloads, "PolygonInteractable")
    return PolygonInteractable(ax, rings; id, payloads = pl, tooltip, label)
end

# `hexbin!` draws one data-space hexagon marker per bin at `hb.points`, which are already
# through the axis transform (`positions_transformed`). Each corner is the center plus the
# marker's unit vertex scaled by `hb.markersize`, an offset in transformed units. A corner
# goes back through the inverse transform as `f⁻¹(center + offset)`, so it projects onto the
# drawn corner with edges straight in pixels as drawn. `place` is `_placement`'s: the marker
# keeps `transform_marker = false`, so a plot's `translate!`/`scale!`/`rotate!` moves the
# center and leaves the offset alone, which `place(corner, offset)` does.
const _HEX_UNIT = [Makie.Vec2d(cos(a), sin(a)) for a in range(pi / 6, 13pi / 6; length = 7)[1:6]]
function _hex_rings(finv, p; place = nothing)
    ms = p.markersize[]
    s = ms isa Real ? Makie.Vec2d(ms, ms) : Makie.Vec2d(ms[1], ms[2])
    offs = [s .* u for u in _HEX_UNIT]
    corner(c, o) = _apply_transform(finv, Makie.Point2d(c[1] + o[1], c[2] + o[2]))
    at(c, o) = place === nothing ? corner(c, o) : place(corner(c, o), Makie.Vec3d(o[1], o[2], 0))
    return [[(q = at(c, o); Point2f(q[1], q[2])) for o in offs] for c in p.points[]]
end
function PolygonInteractable(ax, p::Makie.Hexbin; id = :hexbin, payloads = nothing, tooltip = nothing, label = _plot_label(p))
    finv = Makie.inverse_transform(_transform_func(ax.scene))
    if _no_inverse(finv)
        _skip_note(
            "hexbin; the axis transform has no inverse, so the hexagons can't be " *
                "mapped back to data"
        )
        return PolygonInteractable(ax, Vector{Point2f}[]; id, payloads = Any[], tooltip, label)
    end
    rings = _hex_rings(finv, p)
    # Unweighted counts are whole numbers; summed weights stay Float64.
    counts = p.weights[] === nothing ? round.(Int, p.count_hex[]) : p.count_hex[]
    # The centers are Float32; the shortest Float32 repr drops the widening noise (3.05, not
    # 3.049999952316284).
    clean(v) = parse(Float64, string(Float32(v)))
    pl = Any[]
    for (c, n) in zip(p.points[], counts)
        d = _apply_transform(finv, Makie.Point2d(c[1], c[2]))
        push!(pl, (; x = clean(d[1]), y = clean(d[2]), count = n))
    end
    pl = _merge_payloads(_unconvert_payloads(ax, pl), payloads, "PolygonInteractable")
    return PolygonInteractable(ax, rings; id, payloads = pl, tooltip, label)
end
# A moved hexbin: rebuild the corners so the model moves each center and not its offset.
function _place_hexbin(i::PolygonInteractable, p, f)
    isempty(i.rings) && return i
    rings = _hex_rings(Makie.inverse_transform(_transform_func(i.ax.scene)), p; place = f.place)
    return PolygonInteractable(i.ax, rings, i.id, i.payloads, i.tooltip, i.label, i.holes, i.tol, i.select)
end

# A scatter sized in data units (`markerspace = :data`) draws each marker as an area,
# `markersize` wide in the axis's transformed units, so a pixel radius can't describe it.
# Each marker becomes a polygon built as hexbin's hexagons are: a corner is the drawn center
# `f(x) + marker_offset` plus the marker's rotated outline offset, mapped back through the
# inverse transform. The outline is the marker's bounding box, or the ellipse inside it for
# a round marker. On `Axis3` the markers face the camera, so this stays 2D (and polar).
_data_markers(ax, p) = p isa Makie.Scatter && p.markerspace[] === :data && !(ax isa Makie.Axis3)

const _BOX_UNIT = [Makie.Vec2d(-0.5, -0.5), Makie.Vec2d(0.5, -0.5), Makie.Vec2d(0.5, 0.5), Makie.Vec2d(-0.5, 0.5)]
const _ROUND_UNIT = [Makie.Vec2d(cos(a), sin(a)) ./ 2 for a in range(0, 2pi; length = 33)[1:32]]
# The outline of one marker in markersize units. A `BezierPath` (every symbol marker) is
# drawn at its own bounding box; a `Circle`/`Rect` geometry, a glyph or an image fills the
# whole `markersize` square, as `_marker_radius` assumes.
function _data_marker_outline(marker)
    m = marker isa Symbol ? get(Makie.default_marker_map(), marker, nothing) : marker
    is_round = marker === :circle || m isa _GB.Circle || m === _GB.Circle
    lo, w = if m isa Makie.BezierPath
        bb = Makie.bbox(m)
        Makie.Vec2d(minimum(bb)...), Makie.Vec2d(Makie.widths(bb)...)
    else
        Makie.Vec2d(-0.5, -0.5), Makie.Vec2d(1, 1)
    end
    return [lo .+ (u .+ 0.5) .* w for u in (is_round ? _ROUND_UNIT : _BOX_UNIT)]
end
_data_marker_size(m::Real) = Makie.Vec2d(m, m)
_data_marker_size(m) = Makie.Vec2d(m[1], m[2])
_data_marker_rotation(r) = r isa Makie.Billboard ? nothing : Makie.to_rotation(r)
function _data_marker_rings(tf, finv, p; place = nothing)
    pts = _conv(p)[1]
    n = length(pts)
    ms, mk, rot = p.markersize[], p.marker[], p.rotation[]
    mos = _marker_offset_vec(p.marker_offset[], n)
    perm = mk isa AbstractVector && !(mk isa Makie.BezierPath)
    perr = rot isa AbstractVector && !(rot isa Makie.VecTypes)
    shared = perm ? nothing : _data_marker_outline(mk)
    return map(1:n) do k
        x = _pt3(pts[k])
        c = _apply_transform(tf, Makie.Point3d(x[1], x[2], x[3]))
        s = _data_marker_size(_per_point(ms) ? ms[k] : ms)
        q = _data_marker_rotation(perr ? rot[k] : rot)
        map(perm ? _data_marker_outline(mk[k]) : shared) do u
            v = Makie.Vec3d(s[1] * u[1], s[2] * u[2], 0)
            o = (q === nothing ? v : Makie.Vec3d(q * v)) .+ mos[k]
            d = _apply_transform(finv, Makie.Point3d(c[1] + o[1], c[2] + o[2], c[3]))
            place === nothing && return Point2f(d[1], d[2])
            e = place(d, o)
            return Point2f(e[1], e[2])
        end
    end
end
function _data_marker_polygons(ax, p; id = :scatter, payloads = nothing, tooltip = nothing, label = _plot_label(p))
    tf = _transform_func(ax.scene)
    finv = Makie.inverse_transform(tf)
    if _no_inverse(finv)
        _skip_note(
            "$(Makie.plotkey(p)) drawn in markerspace = :data; the axis transform has no " *
                "inverse, so its markers can't be mapped back to data"
        )
        return PolygonInteractable(ax, Vector{Point2f}[]; id, payloads = Any[], tooltip, label)
    end
    rings = _data_marker_rings(tf, finv, p)
    defaults = _unconvert_payloads(
        ax, Any[(; index = k, x = Float64(x[1]), y = Float64(x[2])) for (k, x) in enumerate(_conv(p)[1])],
    )
    pl = _merge_payloads(defaults, payloads, "PolygonInteractable")
    return PolygonInteractable(ax, rings; id, payloads = pl, tooltip, label)
end
# Moved: rebuild the corners so the model moves each center and not its outline.
function _place_data_markers(i::PolygonInteractable, p, f)
    isempty(i.rings) && return i
    tf = _transform_func(i.ax.scene)
    # `transform_marker` lets the model scale and turn the outline too.
    tm = p.transform_marker[] === true
    place = tm ? ((pt, _) -> f.place(pt)) : f.place
    rings = _data_marker_rings(tf, Makie.inverse_transform(tf), p; place)
    return PolygonInteractable(i.ax, rings, i.id, i.payloads, i.tooltip, i.label, i.holes, i.tol, i.select)
end

# Makie builds one cell per generator with a polygon, in its generator order
# (`get_voronoi_tiles!`): sorted on newer Makie, `each_generator` (`Dict`) order on older
# releases such as the 0.24.14 compat floor. A generator's index is its input site's index,
# even when `smooth = true` moves the generator or a clip empties the cell. So the cells are put
# back in site order, cell `j` being site `j`: `index`, `ev.index` and a user's `payloads` (one
# per site) all follow the user's points. A site with no cell (a duplicate the triangulation
# dropped) gets an empty ring, which is never hit. Each cell's default payload is its site's
# `x`, `y` and, when the cells are coloured by values (`voronoiplot!(xs, ys, zs)` or a `color`
# vector), its `value` (#623, #634). When the cells can't be mapped to sites they stay in
# Makie's order with a bare `index`.
function PolygonInteractable(ax, p::Makie.Voronoiplot; id = :voronoiplot, payloads = nothing, tooltip = nothing, label = _plot_label(p))
    poly = _descendant(p, Makie.Poly)
    rings = _poly_exterior_rings(_conv(poly)[1])
    m = _voronoi_sites(p, rings)
    if m !== nothing
        rings, d = m
        payloads = _merge_payloads(_unconvert_payloads(ax, d), payloads, "PolygonInteractable")
    end
    return PolygonInteractable(ax, rings; id, payloads, tooltip, label)
end
function _voronoi_sites(p, rings)
    args = _converted(p)
    args[1] isa AbstractVector{<:Makie.VecTypes} || return nothing   # a tessellation passed in
    sites = args[1]
    (isempty(sites) || isempty(rings)) && return nothing
    vals = if length(eltype(sites)) == 3
        [s[3] for s in sites]
    else
        c = p.color[]
        c isa AbstractVector{<:Real} && length(c) == length(sites) ? c : nothing
    end
    gens = try
        v = p.vorn[]
        order = isdefined(Makie, :sorted_generators) ? Makie.sorted_generators(v) : collect(Makie.DelTri.each_generator(v))
        [i for i in order if Makie.DelTri.has_polygon(v, i)]
    catch e
        e isa InterruptException && rethrow()
        return nothing
    end
    # Count guard: if Makie ever orders or filters the cells differently, keep its own order.
    (length(gens) == length(rings) && allunique(gens) && all(j -> j isa Integer && 1 <= j <= length(sites), gens)) || return nothing
    byside = [empty(first(rings)) for _ in sites]
    for (k, j) in enumerate(gens)
        byside[j] = rings[k]
    end
    d = map(eachindex(sites)) do j
        s = sites[j]
        pl = (; index = j, x = _short64(s[1]), y = _short64(s[2]))
        vals === nothing ? pl : merge(pl, (; value = _short64(vals[j])))
    end
    return byside, d
end

# Stats come from Makie's computed-stats node (converted is a 4-tuple centers/medians/q1s/q3s,
# the exact numbers Makie drew the box and median line from) — read them rather than
# recomputing or reading the median LineSegments.
function _boxplot_stats_node(p)
    cv = try
        _conv(p)
    catch e
        e isa InterruptException && rethrow()
        nothing
    end
    if cv isa Tuple && length(cv) == 4 && all(x -> x isa AbstractVector && eltype(x) <: Real, cv) &&
            length(cv[1]) == length(cv[2]) == length(cv[3]) == length(cv[4])
        return p
    end
    for c in _child_plots(p)
        r = try
            _boxplot_stats_node(c)
        catch e
            e isa InterruptException && rethrow()
            nothing
        end
        r !== nothing && return r
    end
    return error("BoxPlot introspection: computed-stats node (4-tuple of equal-length numeric vectors) not found (Makie internals changed?)")
end
# Each box also names its category, as a violin does (#601): Makie's `centers` are Float32 and
# shifted by `dodge`, so each snaps to the nearest of the plotted categories, and inside a
# `rainclouds!` (which nudges the box off its category) once more to the raincloud's. The field
# is `x`, or `y` for a horizontal box, so it follows that axis's categories and tick format.
# Whiskers and outliers (#686) name their category the same way.
function _boxplot_category(p)
    cats = sort(unique(Float64.(_conv(p)[1])))
    outer = _raincloud_cats(p)
    near(vs, v) = vs[argmin(abs.(vs .- v))]
    return function (center)
        c = near(cats, Float64(center))
        return outer === nothing ? c : near(outer, c)
    end
end
_boxplot_cat_field(p, c) = p.orientation[] === :horizontal ? (; y = c) : (; x = c)
function _boxplot_payloads(p, statscv)
    centers, medians, q1s, q3s = statscv
    cat = _boxplot_category(p)
    return Any[
        (; _boxplot_cat_field(p, cat(centers[k]))..., q1 = Float64(q1s[k]), median = Float64(medians[k]), q3 = Float64(q3s[k]))
            for k in eachindex(medians)
    ]
end

# `boxplot!` has three parts (#686), as `stem!` has two: the boxes, the whiskers and the
# outliers, each under its own name (`boxplot.box`, `boxplot.whiskers`, `boxplot.outliers`).
# The outliers keep their part when there are none, so the `@bind` value has the same shape
# whatever the data. `payloads`, `tooltip` and `label` reach every part (the first two by part
# name, as for any plot with parts); `tol` is the whiskers' and `radius` the outliers', and any
# other keyword, such as `clamp_to_viewport`, is the box's.
const _BOX_SHARED = (:payloads, :tooltip, :label)
function _boxplot_parts(ax, p, base; kw...)
    kb, kw_, ko = _part_kwargs(p, [:box, :whiskers, :outliers], kw)
    pick(k, ks) = NamedTuple{Tuple(n for n in keys(k) if n in ks)}(k)
    kb = Base.structdiff(kb, NamedTuple{(:tol, :radius)})
    kw_ = pick(kw_, (_BOX_SHARED..., :tol))
    ko = pick(ko, (_BOX_SHARED..., :radius))
    _check_one_template(p, kb; part = :box)
    _check_one_template(p, kw_; part = :whiskers)
    _check_one_template(p, ko; part = :outliers)
    parts = AbstractInteractable[
        _boxplot_interactable(ax, p; kb..., id = _part_id(base, :box)),
        _boxplot_whiskers(ax, p; kw_..., id = _part_id(base, :whiskers)),
        _boxplot_outliers(ax, p; ko..., id = _part_id(base, :outliers)),
    ]
    _check_shared_template(p, get(kw, :tooltip, nothing), parts, (:box, :whiskers, :outliers))
    return parts
end
# A plain template reaches every part, and the parts have different fields: one written for the
# boxes (`median`) would fail on the whiskers when the widget is built, with an error that names
# neither. Before 0.6 such a template was the box's alone, so say which part lacks the field and
# how to give the template to the boxes only.
function _check_shared_template(p, tip, parts, names)
    tip isa Markup || return nothing
    for (part, name) in zip(parts, names)
        ks = _payload_keys(part.payloads)
        isempty(ks) && continue
        missing_fields = [f for f in tip.fields if !(f in ks)]
        isempty(missing_fields) && continue
        fs = join(("`$f`" for f in missing_fields), ", ")
        throw(
            ArgumentError(
                "interactables($(Makie.plotkey(p))): a plain `tooltip` template applies to every part " *
                    "of the plot, and its `$name` part has no field $fs (its fields: " *
                    join(sort(string.(collect(ks))), ", ") * "). To give one part a template, key it " *
                    "by the part's name: `tooltip = ($(first(names)) = masque\"…\",)`.",
            ),
        )
    end
    return nothing
end

# Makie draws each box's whiskers as one `linesegments!` of eight points per box: the lower
# whisker from the box edge to its end, then its cap, then the upper whisker and its cap (the
# caps have no length at the default `whiskerwidth = 0`). Each whisker is one element, its cap
# included, lower first; its payload is the stretch it covers, `low` to `high`: from its end up
# to the box's `q1` for the lower one, from the box's `q3` up to its end for the upper one. The
# box edge is the box's own Float64 quartile, and the end the data value Makie drew it at.
function _boxplot_whiskers(ax, p; id = :whiskers, payloads = nothing, tol = nothing, tooltip = nothing, label = _plot_label(p))
    segs = _childof(p, Makie.LineSegments)
    pts = _conv(segs)[1]
    nbox = length(_conv(_boxplot_stats_node(p))[2])
    length(pts) == 8 * nbox ||
        error("BoxPlot introspection: expected 8 whisker points per box, got $(length(pts)) for $nbox boxes (Makie internals changed?)")
    horiz = p.orientation[] === :horizontal
    d, v = horiz ? (2, 1) : (1, 2)
    cat = _boxplot_category(p)
    _, _, q1s, q3s = _conv(_boxplot_stats_node(p))
    data = _boxplot_values(p)
    gap = Point2f(NaN, NaN)
    paths = Vector{Point2f}[]
    defaults = Any[]
    for k in 1:nbox, side in 0:1
        # `a` on the box edge, `b` at the whisker's end; the path starts at the end.
        a, b, c1, c2 = (Point2f(pts[8 * (k - 1) + 4 * side + j]) for j in 1:4)
        push!(paths, c1 == c2 ? [b, a] : [b, a, gap, c1, c2])
        tip = _data_value(data, b[v])
        lo, hi = side == 0 ? (tip, Float64(q1s[k])) : (Float64(q3s[k]), tip)
        push!(defaults, (; _boxplot_cat_field(p, cat(a[d]))..., low = lo, high = hi))
    end
    dims = _along(_value_dim(!horiz), :low, :high)
    pl = _merge_payloads(_unconvert_payloads(ax, defaults), payloads, "SegmentInteractable"; dims)
    i = _whole_lines(ax, paths, id, pl, something(tol, _line_tol(segs)), label; tooltip)
    # A whisker's vertices are its ends and its cap's, not data points: it reads out as a whole,
    # its payload alone, rather than the vertex nearest the pointer.
    return _with_linewidth(_with_samples(i, nothing, nothing), segs)
end

# The outliers are the box plot's `scatter!`, one element per point, box by box and in the
# order of your data within a box. Each names its category and value, and its `row`: where it
# is in the data you passed, so `data[row]` is the point.
function _boxplot_outliers(ax, p; id = :outliers, payloads = nothing, kw...)
    sc = _childof(p, Makie.Scatter)
    pts = _conv(sc)[1]
    rows = _boxplot_outlier_rows(p, length(pts))
    horiz = p.orientation[] === :horizontal
    cat = _boxplot_category(p)
    data = _boxplot_values(p)
    defaults = Any[
        let pt = pts[k], r = rows === nothing ? (;) : (; row = rows[k])
            # The value as you passed it: Makie draws the point at a Float32.
            val = rows !== nothing && data !== nothing && checkbounds(Bool, data, rows[k]) ? Float64(data[rows[k]]) :
                _short64(Float32(pt[horiz ? 1 : 2]))
            horiz ? (; index = k, x = val, y = cat(pt[2]), r...) :
                (; index = k, x = cat(pt[1]), y = val, r...)
        end
            for k in eachindex(pts)
    ]
    pl = _merge_payloads(_unconvert_payloads(ax, defaults), payloads, "PointInteractable")
    i = _scatter_interactable(ax, sc; id, kw...)
    return _set_payloads(i, pl)
end
# The values the box plot summarizes, as plotted (`nothing` if they aren't plain numbers).
function _boxplot_values(p)
    vs = try
        _conv(p)[2]
    catch e
        e isa InterruptException && rethrow()
        return nothing
    end
    return vs isa AbstractVector{<:Real} ? vs : nothing
end
# The data value Makie drew at the Float32 `v` (a whisker's end is one of your values), or the
# shortest decimal that reads back as `v`.
function _data_value(data, v)
    data === nothing && return _short64(Float32(v))
    j = findfirst(x -> isfinite(x) && Float32(x) == Float32(v), data)
    return j === nothing ? _short64(Float32(v)) : Float64(data[j])
end
# Makie keeps each outlier's position in the data as `outlier_indices`.
function _boxplot_outlier_rows(p, n)
    rows = try
        p.outlier_indices[]
    catch e
        e isa InterruptException && rethrow()
        return nothing
    end
    rows isa AbstractVector{<:Integer} && length(rows) == n || return nothing
    return Int.(rows)
end
_set_payloads(i, pl) = typeof(i)(ntuple(k -> fieldname(typeof(i), k) === :payloads ? pl : getfield(i, k), fieldcount(typeof(i)))...)
function _boxplot_interactable(ax, p; id = :boxplot, payloads = nothing, kw...)
    node = _boxplot_stats_node(p)
    boxpoly = _childof(node, Makie.Poly)
    geom = _conv(boxpoly)[1]
    who = eltype(geom) <: _GB.HyperRectangle ? "RectInteractable" : "PolygonInteractable"
    dim = _value_dim(p.orientation[] !== :horizontal)
    pl = _merge_payloads(_unconvert_payloads(ax, _boxplot_payloads(p, _conv(node))), payloads, who; dims = _along(dim, :q1, :median, :q3))
    if eltype(geom) <: _GB.HyperRectangle
        rects = [(r.origin[1] + r.widths[1] / 2, r.origin[2] + r.widths[2] / 2, r.widths[1], r.widths[2]) for r in geom]
        return RectInteractable(ax, rects; id, payloads = pl, kw...)
    else
        return PolygonInteractable(ax, geom; id, payloads = pl, kw...)   # notched: Vector{Vector{Point}}
    end
end

_childof(p, T) = (
    for c in _child_plots(p)
        c isa T && return c
    end; error("$(typeof(p).name.name): no $T child plot found (Makie internals changed?)")
)

# Recursive (whole-subtree) search: some recipes nest the target plot below a wrapper child
# (Density wraps Band; Voronoiplot nests Poly), where _childof (direct children only) misses it.
_descendant_or_nothing(p, T) = p isa T ? p :
    (
        for c in _child_plots(p)
            r = _descendant_or_nothing(c, T)
            r !== nothing && return r
    end; nothing
    )
function _descendant(p, T)
    d = _descendant_or_nothing(p, T)
    d === nothing && error("$(typeof(p).name.name): no $T descendant found (Makie internals changed?)")
    return d
end

# The parent `converted` is the raw input points; the rendered staircase (the actual click
# target) lives in the child Lines as the pre-expanded step polyline.
# The hover readout snaps to the input points, not the corners, so they ride along with the
# step mode.
function SegmentInteractable(ax, p::Makie.Stairs; id = :stairs, payloads = nothing, tol = _line_tol(p), tooltip = nothing, label = _plot_label(p))
    i = SegmentInteractable(ax, _converted(_childof(p, Makie.Lines))[1]; mode = :polyline, unit = :line, id, payloads, tol, tooltip, label)
    return _with_linewidth(_with_samples(i, p.step[], [[_pt3d(v) for v in _converted(p)[1]]]), p)
end
_with_samples(i::SegmentInteractable, step, paths) = SegmentInteractable(
    i.ax, i.vertices, i.mode, i.id, i.payloads, i.tol, i.tooltip, i.resolve, i.label, i.unit, i.paths, (step, paths), i.select, i.linewidth, i.touch_radius,
)
# The plot's drawn line width, carried for the overlay's line fade.
_with_linewidth(i::SegmentInteractable, p) = SegmentInteractable(
    i.ax, i.vertices, i.mode, i.id, i.payloads, i.tol, i.tooltip, i.resolve, i.label, i.unit, i.paths, i.samples, i.select, _line_width(p), i.touch_radius,
)

# Each child line (or a ScatterLines child's line, when markers are on) is one element.
# BezierPath curves aren't sampled here — a child that isn't Lines/ScatterLines fails loud.
function _series_line(child)
    child isa Makie.Lines && return child
    child isa Makie.ScatterLines && return _childof(child, Makie.Lines)
    return error(
        "Series introspection: expected a Lines or ScatterLines child, got $(typeof(child).name.name)",
    )
end
# The plot's own Makie `label` (the text its legend entry shows), which names its layers by
# default. `nothing` when unset or empty, and for rich or LaTeX text, which would be read out
# as markup.
function _plot_label(p)
    hasproperty(p, :label) || return nothing
    return _label_text(p.label[])
end
_label_text(l) = l isa AbstractString && !(l isa Makie.LaTeXString) && !isempty(l) ? String(l) : nothing

function _series_payloads(labels)
    return Any[
        labels[k] === nothing ? (; index = k) : (; index = k, label = labels[k])
            for k in eachindex(labels)
    ]
end
function SegmentInteractable(ax, p::Makie.Series; id = :series, payloads = nothing, tol = _line_tol(p), tooltip = nothing, label = _plot_label(p))
    children = _series_children(p)
    isempty(children) && error("Series introspection: no child lines (Makie internals changed?)")
    paths = [_conv(_series_line(c))[1] for c in children]
    pl = _merge_payloads(_series_payloads(_series_labels(p, children)), payloads, "SegmentInteractable")
    i = _whole_lines(ax, paths, id, pl, tol, label; tooltip)
    return _with_linewidth(_with_samples(i, nothing, [[_pt3d(v) for v in path] for path in paths]), p)
end

# Errorbars `converted` is Vec4 (x, y, low, high) with low/high RELATIVE offsets; Rangebars is
# Vec3 (val, low, high) ABSOLUTE.
function _errorbar_pairs(p)
    horiz = p.direction[] === :x
    vs = Point2f[]
    for v in _converted(p)[1]
        x, y, lo, hi = v[1], v[2], v[3], v[4]
        horiz ? (push!(vs, Point2f(x - lo, y)); push!(vs, Point2f(x + hi, y))) :
            (push!(vs, Point2f(x, y - lo)); push!(vs, Point2f(x, y + hi)))
    end
    return vs
end
function _rangebar_pairs(p)
    horiz = p.direction[] === :x
    vs = Point2f[]
    for v in _converted(p)[1]
        val, lo, hi = v[1], v[2], v[3]
        horiz ? (push!(vs, Point2f(lo, val)); push!(vs, Point2f(hi, val))) :
            (push!(vs, Point2f(val, lo)); push!(vs, Point2f(val, hi)))
    end
    return vs
end
# A bar's default payload is the point it marks and its two ends, in data, all along the axes
# they are measured on: `x`, `y`, `low`, `high` for an error bar, and the position (`x`, or `y`
# for `direction = :x`) with `low`, `high` for a range bar (#619).
function _errorbar_payloads(p)
    horiz = p.direction[] === :x
    return Any[
        let (x, y, lo, hi) = map(_short64, (v[1], v[2], v[3], v[4]))
            c = horiz ? x : y
            (; segment_index = k, x, y, low = _end_value(v, c - lo), high = _end_value(v, c + hi))
        end
            for (k, v) in enumerate(_converted(p)[1])
    ]
end
function _rangebar_payloads(p)
    horiz = p.direction[] === :x
    return Any[
        let (val, lo, hi) = map(_short64, (v[1], v[2], v[3]))
            horiz ? (; segment_index = k, y = val, low = lo, high = hi) : (; segment_index = k, x = val, low = lo, high = hi)
        end
            for (k, v) in enumerate(_converted(p)[1])
    ]
end
function SegmentInteractable(ax, p::Makie.Errorbars; id = :errorbars, payloads = nothing, tol = _line_tol(p), tooltip = nothing, label = _plot_label(p))
    dims = _along(_value_dim(p.direction[] !== :x), :low, :high)
    pl = _merge_payloads(_unconvert_payloads(ax, _errorbar_payloads(p); dims), payloads, "SegmentInteractable"; dims)
    return _with_linewidth(SegmentInteractable(ax, _errorbar_pairs(p); mode = :pairs, id, payloads = pl, tol, tooltip, label), p)
end
function SegmentInteractable(ax, p::Makie.Rangebars; id = :rangebars, payloads = nothing, tol = _line_tol(p), tooltip = nothing, label = _plot_label(p))
    dims = _along(_value_dim(p.direction[] !== :x), :low, :high)
    pl = _merge_payloads(_unconvert_payloads(ax, _rangebar_payloads(p); dims), payloads, "SegmentInteractable"; dims)
    return _with_linewidth(SegmentInteractable(ax, _rangebar_pairs(p); mode = :pairs, id, payloads = pl, tol, tooltip, label), p)
end

# `ablines!` draws a child `LineSegments` across the axis limits; its default payload is each
# line's `intercept` (where it crosses x = 0, so measured along y) and `slope` (#619).
function SegmentInteractable(ax, p::Makie.ABLines; id = :segments, payloads = nothing, tol = _line_tol(p), tooltip = nothing, label = _plot_label(p))
    vs = _conv(_childof(p, Makie.LineSegments))[1]
    defaults = Any[]
    Makie.broadcast_foreach(_converted(p)[1], _converted(p)[2]) do b, m
        push!(defaults, (; segment_index = length(defaults) + 1, intercept = _short64(b), slope = _short64(m)))
    end
    length(defaults) == length(vs) ÷ 2 ||
        error("ABLines introspection: $(length(defaults)) lines but $(length(vs) ÷ 2) drawn segments")
    dims = (; intercept = :y)
    pl = _merge_payloads(_unconvert_payloads(ax, defaults; dims), payloads, "SegmentInteractable"; dims)
    return _with_linewidth(SegmentInteractable(ax, vs; mode = :pairs, id, payloads = pl, tol, tooltip, label), p)
end

# `xmin`/`xmax` (HLines) and `ymin`/`ymax` (VLines) are fractions of the axis in relative
# units. Default 0 and 1 is the full limits. Makie applies the fraction on the transformed
# limits (`axis_limits_transformed`); the hit segment stores the inverse-transformed
# data-space endpoints, and the position stays in data space, so projection matches the
# drawn line. `broadcast_foreach` is Makie's scalar-or-vector rule: a scalar position with
# a vector of fractions is one segment per fraction.
function _span_pairs(ax, p, ishoriz)
    dim = ishoriz ? 1 : 2
    tlo, thi = _span_transformed_interval(ax, dim)
    finv = _span_inverse(ax, dim)
    vals = _converted(p)[1]
    fr0, fr1 = ishoriz ? (p.xmin[], p.xmax[]) : (p.ymin[], p.ymax[])
    vs = Point2f[]
    Makie.broadcast_foreach(vals, fr0, fr1) do val, a, b
        s0 = _frac_to_data(finv, tlo, thi, a)
        s1 = _frac_to_data(finv, tlo, thi, b)
        ishoriz ? (push!(vs, Point2f(s0, val)); push!(vs, Point2f(s1, val))) :
            (push!(vs, Point2f(val, s0)); push!(vs, Point2f(val, s1)))
    end
    return vs
end

# Each segment's position (an `hlines!` line's `y`, a `vlines!` line's `x`), in the order
# `_span_pairs` lays the segments out.
function _span_values(p, ishoriz)
    fr0, fr1 = ishoriz ? (p.xmin[], p.xmax[]) : (p.ymin[], p.ymax[])
    out = Float64[]
    Makie.broadcast_foreach((val, _, _) -> push!(out, _short64(val)), _converted(p)[1], fr0, fr1)
    return out
end

# Transformed min/max of one axis dimension, from `finallimits` through the scene scale.
function _span_transformed_interval(ax, dim)
    fl = _finallimits(ax)
    tf = _transform_func(ax.scene)
    o = fl.origin
    hi = o .+ fl.widths
    a = _apply_transform(tf, Makie.Point2d(Float64(o[1]), Float64(o[2])))
    b = _apply_transform(tf, Makie.Point2d(Float64(hi[1]), Float64(hi[2])))
    return min(Float64(a[dim]), Float64(b[dim])), max(Float64(a[dim]), Float64(b[dim]))
end

function _span_inverse(ax, dim)
    inv = Makie.inverse_transform(_transform_func(ax.scene))
    f = inv isa Tuple ? inv[dim] : inv
    f === nothing && error(
        "Masque: this axis scale has no inverse_transform, so an hlines/vlines span fraction " *
            "cannot be placed in data space"
    )
    return f
end

_frac_to_data(finv, tlo, thi, frac) = Float64(_apply_transform(finv, tlo + (thi - tlo) * Float64(frac)))

function SegmentInteractable(ax, p::Makie.HLines; id = :hlines, payloads = nothing, tol = _line_tol(p), tooltip = nothing, label = _plot_label(p))
    vs = _span_pairs(ax, p, true)
    defaults = Any[(; segment_index = k, y = v) for (k, v) in enumerate(_span_values(p, true))]
    pl = _merge_payloads(_unconvert_payloads(ax, defaults), payloads, "SegmentInteractable")
    return _with_linewidth(_segment_with_resolve(ax, vs, :pairs, id, pl, tol, _ax -> _span_pairs(_ax, p, true); tooltip, label), p)
end
function SegmentInteractable(ax, p::Makie.VLines; id = :vlines, payloads = nothing, tol = _line_tol(p), tooltip = nothing, label = _plot_label(p))
    vs = _span_pairs(ax, p, false)
    defaults = Any[(; segment_index = k, x = v) for (k, v) in enumerate(_span_values(p, false))]
    pl = _merge_payloads(_unconvert_payloads(ax, defaults), payloads, "SegmentInteractable")
    return _with_linewidth(_segment_with_resolve(ax, vs, :pairs, id, pl, tol, _ax -> _span_pairs(_ax, p, false); tooltip, label), p)
end

# Spy renders nonzeros as a child Scatter with markerspace=:data, so markersize IS the cell
# size in data units (PointInteractable would fail: :data markerspace can't derive a pixel
# radius).
function _spy_rects(p)
    sc = _childof(p, Makie.Scatter)
    ms = sc.markersize[]
    ms isa AbstractVector && length(ms) != 2 && error(
        "Spy introspection: expected a length-2 Vec cell size, got length-$(length(ms)) markersize " *
            "(per-marker sizes unsupported)."
    )
    w, h = ms isa AbstractVector ? (Float64(ms[1]), Float64(ms[2])) : (Float64(ms), Float64(ms))
    return [(Float64(c[1]), Float64(c[2]), w, h) for c in _converted(sc)[1]]
end
# Each entry's default payload is its row `i`, column `j` and `value` in the matrix, in the
# order Makie draws the entries (`findnz`) (#619).
function RectInteractable(ax, p::Makie.Spy; id = :spy, payloads = nothing, tooltip = nothing, label = _plot_label(p))
    rs = _spy_rects(p)
    is, js, vs = Makie.SparseArrays.findnz(_converted(p)[3])
    length(is) == length(rs) || error("Spy introspection: $(length(is)) entries but $(length(rs)) drawn cells")
    defaults = Any[(; index = k, i = Int(is[k]), j = Int(js[k]), value = _spy_value(vs[k])) for k in eachindex(is)]
    return RectInteractable(ax, rs; id, payloads = _merge_payloads(defaults, payloads, "RectInteractable"), tooltip, label)
end
_spy_value(v::Integer) = Int(v)
_spy_value(v::Real) = _short64(v)
_spy_value(v) = v

# Hist bar height is the bin value: a count only for default normalization=:none; with
# :pdf/:density/:probability it's a density/fraction (hence `value`, not `count`).
function _hist_payloads(rects, direction)
    vert = direction === :y
    return Any[
        let (cx, cy, w, h) = r
            cnt = vert ? h : w
            lo, hi = vert ? (cx - w / 2, cx + w / 2) : (cy - h / 2, cy + h / 2)
            (; value = Float64(cnt), low = Float64(lo), high = Float64(hi))
        end
            for r in rects
    ]
end
function _waterfall_payloads(p, rects, totals)
    deltas = _converted(p)[1]
    pts = length(deltas) == length(rects) ? deltas : nothing
    return Any[
        let (cx, cy, w, h) = rects[k], t = totals === nothing ? (;) : (; total = Float64(totals[k][2]))
            (; _bar_category(pts, k, false)..., low = Float64(cy - h / 2), high = Float64(cy + h / 2), value = Float64(deltas[k][2]), t...)
        end
            for k in eachindex(rects)
    ]
end
function RectInteractable(ax, p::Makie.Hist; id = :hist, payloads = nothing, tooltip = nothing, label = _plot_label(p))
    bar = _childof(p, Makie.BarPlot)
    rs = _bar_rects(bar)
    vert = bar.direction[] === :y
    dims = (; value = _value_dim(vert), _along(_value_dim(!vert), :low, :high)...)
    pl = _merge_payloads(_hist_payloads(rs, bar.direction[]), payloads, "RectInteractable"; dims)
    return _with_bar_labels(RectInteractable(ax, rs; id, payloads = pl, tooltip, label), bar)
end
# With `show_final = true` Makie draws the final-total bars first (one translucent bar behind
# each step, at the step's own x and dodge slot), then the step bars, so the step bars are the
# last BarPlot child. The total bars stay out of the hit layer: they sit behind every step and
# would compete with it. Instead each step's payload carries its group's `total` (#624), read
# from the total bar drawn behind it (the grand total, or its group's total with `dodge`).
function _waterfall_bars(p)
    bars = filter(c -> c isa Makie.BarPlot, _child_plots(p))
    length(bars) == 1 + p.show_final[] ||
        error("Waterfall: expected $(1 + p.show_final[]) BarPlot children, got $(length(bars)) (Makie internals changed?)")
    p.show_final[] || return (last(bars), nothing)
    totals = _converted(first(bars))[1]
    length(totals) == length(_converted(p)[1]) ||
        error("Waterfall: expected one total bar per step, got $(length(totals)) (Makie internals changed?)")
    return (last(bars), totals)
end
function RectInteractable(ax, p::Makie.Waterfall; id = :waterfall, payloads = nothing, tooltip = nothing, label = _plot_label(p))
    bar, totals = _waterfall_bars(p)
    rs = _bar_rects(bar)
    # Waterfall has no `direction`: its bars always stand on y.
    pl = _merge_payloads(_unconvert_payloads(ax, _waterfall_payloads(p, rs, totals)), payloads, "RectInteractable"; dims = _along(:y, :low, :high, :value, :total))
    return _with_bar_labels(RectInteractable(ax, rs; id, payloads = pl, tooltip, label), bar)
end

function _span_payloads(p)
    cv = _converted(p)                                   # HSpan (ymin,ymax) / VSpan (xmin,xmax)
    lo, hi = cv[1], cv[2]
    return Any[(; low = Float64(lo[k]), high = Float64(hi[k])) for k in eachindex(lo)]
end
# Do NOT reuse _bar_rects(p): it reads the child Poly's HyperRectangle, which can exceed the
# axis limits and bleed into a neighboring axis's viewport. `full` is the axis direction the
# span fills completely (:x for HSpan, :y for VSpan).
function _span_rects(ax, p, full::Symbol)
    cv = _converted(p)
    lo_vec, hi_vec = cv[1], cv[2]
    fl = _finallimits(ax)
    fa_lo = fl.origin[full === :x ? 1 : 2]
    fa_hi = fa_lo + fl.widths[full === :x ? 1 : 2]
    fa_ctr = (fa_lo + fa_hi) / 2
    fa_wid = fa_hi - fa_lo
    return [
        full === :x ?
            (fa_ctr, (Float64(lo_vec[k]) + Float64(hi_vec[k])) / 2, fa_wid, Float64(hi_vec[k]) - Float64(lo_vec[k])) :
            ((Float64(lo_vec[k]) + Float64(hi_vec[k])) / 2, fa_ctr, Float64(hi_vec[k]) - Float64(lo_vec[k]), fa_wid)
            for k in eachindex(lo_vec)
    ]
end
function RectInteractable(ax, p::Makie.HSpan; id = :hspan, payloads = nothing, tooltip = nothing, label = _plot_label(p))
    rs = _span_rects(ax, p, :x)
    pl = _merge_payloads(_span_payloads(p), payloads, "RectInteractable"; dims = _along(:y, :low, :high))
    return _rect_with_resolve(ax, rs, id, pl, true, _ax -> _span_rects(_ax, p, :x); tooltip, label)
end
function RectInteractable(ax, p::Makie.VSpan; id = :vspan, payloads = nothing, tooltip = nothing, label = _plot_label(p))
    rs = _span_rects(ax, p, :y)
    pl = _merge_payloads(_span_payloads(p), payloads, "RectInteractable"; dims = _along(:x, :low, :high))
    return _rect_with_resolve(ax, rs, id, pl, true, _ax -> _span_rects(_ax, p, :y); tooltip, label)
end

function _crossbar_payloads(p)
    _, midpts, lows, highs = _converted(p)
    return Any[(; midpoint = Float64(midpts[i]), low = Float64(lows[i]), high = Float64(highs[i])) for i in eachindex(midpts)]
end
function RectInteractable(ax, p::Makie.CrossBar; id = :crossbar, payloads = nothing, tooltip = nothing, label = _plot_label(p))
    rs = _bar_rects(p)
    dims = _along(_value_dim(p.orientation[] !== :horizontal), :midpoint, :low, :high)
    pl = _merge_payloads(_crossbar_payloads(p), payloads, "RectInteractable"; dims)
    return RectInteractable(ax, rs; id, payloads = pl, tooltip, label)
end

# Point layer keeps the base id; the line/segment layer gets a suffix so the two ids stay
# distinct in the manifest.
# Every layer below the two-layer plots takes one `tooltip` template. One keyed by part name
# (#616) is for a plot with several parts, and would otherwise fail on the constructor's
# `tooltip` type.
function _check_one_template(p, kw; part = nothing)
    get(kw, :tooltip, nothing) isa NamedTuple || return nothing
    who = part === nothing ? "this plot has one layer" : "its part `$part` has one layer"
    throw(
        ArgumentError(
            "interactables($(Makie.plotkey(p))): $who, so `tooltip` takes one template, " *
                "`tooltip = masque\"…\"`, not one per part.",
        ),
    )
end

# `label` and a plain `tooltip` apply to both parts; `payloads`, and a `tooltip` given as a
# `NamedTuple`, name their part, as in `payloads = (points = rows,)` (see `_part_kwargs`).
function _stem_parts(ax, p, base; kw...)
    kp, ks = _part_kwargs(p, [:points, :stems], kw)
    _check_one_template(p, kp; part = :points); _check_one_template(p, ks; part = :stems)
    return AbstractInteractable[
        PointInteractable(ax, _childof(p, Makie.Scatter); kp..., id = _part_id(base, :points)),
        SegmentInteractable(ax, _childof(p, Makie.LineSegments); ks..., id = _part_id(base, :stems)),
    ]
end
function _scatterlines_parts(ax, p, base; kw...)
    kp, kl = _part_kwargs(p, [:points, :line], kw)
    _check_one_template(p, kp; part = :points); _check_one_template(p, kl; part = :line)
    return AbstractInteractable[
        PointInteractable(ax, _childof(p, Makie.Scatter); kp..., id = _part_id(base, :points)),
        SegmentInteractable(ax, _childof(p, Makie.Lines); kl..., id = _part_id(base, :line)),
    ]
end

# Only DATA-anchored text projects to a meaningful (x, y); other space= text is skipped loudly
# but specifically, not via the generic "unsupported plot type" path.
function _text_interactables(ax, p::Makie.Text, id; kw...)
    if p.space[] !== :data
        _skip_note("non-data-space text (space=$(p.space[]))")
        return AbstractInteractable[]
    end
    return AbstractInteractable[TextInteractable(ax, p; id, kw...)]
end

# A plot drawn in another space (`space = :relative`, `:pixel`, `:clip`) is placed relative
# to the axis or the screen, not at its data coordinates, which is where Masque would put
# its hit target. Text has its own check above, which also covers `annotation!`.
function _nondata_space(p)
    hasproperty(p, :space) || return false
    sp = p.space[]
    return sp isa Symbol && sp !== :data
end

# the layer-id base for a plot, or nothing if Masque can't introspect it
function _plotbase(p)
    p isa Makie.Scatter && return :scatter
    p isa Makie.MeshScatter && return :meshscatter
    p isa Makie.Lines && return :lines
    p isa Makie.LineSegments && return :segments
    p isa Makie.Wireframe && return :wireframe
    p isa Makie.Surface && return :surface
    p isa Makie.Arrows3D && return :arrows3d
    p isa Makie.Arrows2D && return :arrows2d
    (p isa Makie.Heatmap || p isa Makie.Image) && return :cells
    p isa Makie.BarPlot && return :bars
    p isa Makie.Poly && return :poly
    p isa Makie.Stairs && return :stairs
    p isa Makie.Errorbars && return :errorbars
    p isa Makie.Rangebars && return :rangebars
    p isa Makie.HLines && return :hlines
    p isa Makie.VLines && return :vlines
    p isa Makie.ABLines && return :segments
    p isa Makie.Spy && return :spy
    p isa Makie.Hist && return :hist
    p isa Makie.Waterfall && return :waterfall
    p isa Makie.CrossBar && return :crossbar
    p isa Makie.HSpan && return :hspan
    p isa Makie.VSpan && return :vspan
    p isa Makie.Band && return :band
    p isa Makie.Density && return :density
    p isa Makie.Contourf && return :contourf
    p isa Makie.Violin && return :violin
    p isa Makie.Voronoiplot && return :voronoiplot
    p isa Makie.Hexbin && return :hexbin
    p isa Makie.Stem && return :stem
    p isa Makie.ScatterLines && return :scatterlines
    p isa Makie.Series && return :series
    p isa Makie.BoxPlot && return :boxplot
    p isa Makie.Text && return :text
    p isa Makie.Annotation && return :annotation
    return nothing
end

# returns a Vector{AbstractInteractable} — usually one, two for composites (Stem, ScatterLines).
# A non-data-space plot gives none (with a warning), the layers of a plot moved by its own
# transformation are moved with it, and a rect or polygon layer also responds over the plot's
# drawn outline.
function _construct(ax, p, id; kw...)
    # A layer is named after its plot unless the caller names it, also for a plot whose
    # layers are built from its children (`stem!`, `annotation!`), which carry no label.
    haskey(kw, :label) || (kw = (; kw..., label = _plot_label(p)))
    if !(p isa Makie.Text || p isa Makie.Annotation) && _nondata_space(p)
        _skip_note(
            "$(Makie.plotkey(p)) drawn in space = :$(p.space[]); only data-space " *
                "plots get hover and click targets"
        )
        return AbstractInteractable[]
    end
    built = _construct_unplaced(ax, p, id; kw...)
    f = _placement(ax, p)
    placed = f === nothing ? built :
        p isa Makie.Hexbin ? AbstractInteractable[_place_hexbin(i, p, f) for i in built] :
        p isa Makie.Scatter && only(built) isa PolygonInteractable ?
        AbstractInteractable[_place_data_markers(only(built), p, f)] :
        AbstractInteractable[i for i in (_place(i, f) for i in built) if i !== nothing]
    sw = _stroke_half(p)
    sw > 0 || return placed
    return AbstractInteractable[_with_stroke(i, sw) for i in placed]
end
_with_stroke(i::AbstractInteractable, sw) = i
_with_stroke(i::RectInteractable, sw) = RectInteractable(
    i.ax, i.data, i.id, i.payloads, i.tooltip, i.clamp_to_viewport, i.resolve, i.label, sw, i.select, i.labels,
)
_with_stroke(i::PolygonInteractable, sw) = PolygonInteractable(
    i.ax, i.rings, i.id, i.payloads, i.tooltip, i.label, i.holes, sw, i.select,
)

# A positional default payload (`x`, `y`, `z`) holds Makie's converted number. On an axis
# that converts that dimension, show what the user plotted instead: a category's label (as
# the axis readout does), or a date/time. Both go out as strings, the form the tooltip
# shows. Any other conversion, or a number that maps back to nothing, is left as is.
# `dims` names other position fields with their axis, as `_merge_payloads` takes them: a
# segment's `x1` along `:x`. Only positions belong there, never a length such as a bar's `value`.
const _DIM_CONVERSIONS = (; x = :dim1_conversion, y = :dim2_conversion, z = :dim3_conversion)
function _unconvert_payloads(ax, pls; dims::NamedTuple = (;))
    out = nothing
    fields = [(k, _DIM_CONVERSIONS[k]) for k in (:x, :y, :z)]
    for (k, dim) in pairs(dims)
        push!(fields, (k, _DIM_CONVERSIONS[dim]))
    end
    for (k, d) in fields
        hasproperty(ax, d) || continue
        c = getproperty(ax, d)[]
        (c isa Makie.CategoricalConversion || c isa Makie.DateTimeConversion) || continue
        has(pl) = pl isa NamedTuple && haskey(pl, k) && pl[k] isa Real
        any(has, pls) || continue
        vals = Any[has(pl) ? _dim_value(c, pl[k]) : nothing for pl in pls]
        strs = _dim_strings(vals)
        out = something(out, Any[pl for pl in pls])
        for (j, sv) in enumerate(strs)
            sv === nothing || (out[j] = merge(out[j], NamedTuple{(k,)}((sv,))))
        end
    end
    return something(out, pls)
end
function _dim_value(c::Makie.CategoricalConversion, v)
    isfinite(v) && isinteger(v) || return nothing
    j = findfirst(kv -> first(kv) == Int(v), c.int_to_category)
    return j === nothing ? nothing : last(c.int_to_category[j])
end
function _dim_value(c::Makie.DateTimeConversion, v)
    isfinite(v) || return nothing
    try
        return Makie.number_to_date(c.type[], v)
    catch e
        e isa Union{MethodError, InexactError, ArgumentError} || rethrow()
        return nothing
    end
end
# Dates plotted as `Date` convert to `DateTime`s at midnight; when every one is, show the
# dates alone.
function _dim_strings(vals)
    D = Makie.Dates
    dts = [v for v in vals if v isa D.DateTime]
    dateonly = !isempty(dts) && all(t -> D.Time(t) == D.Time(0), dts)
    return Any[
        v === nothing ? nothing : dateonly && v isa D.DateTime ? string(D.Date(v)) : string(v)
            for v in vals
    ]
end

function _construct_unplaced(ax, p, id; kw...)
    p isa Makie.Stem && return _stem_parts(ax, p, id; kw...)
    p isa Makie.ScatterLines && return _scatterlines_parts(ax, p, id; kw...)
    p isa Makie.BoxPlot && return _boxplot_parts(ax, p, id; kw...)
    _check_one_template(p, kw)
    p isa Makie.Scatter && return [_scatter_interactable(ax, p; id, kw...)]
    p isa Makie.MeshScatter && return [PointInteractable(ax, p; id, kw...)]
    (p isa Makie.Lines || p isa Makie.LineSegments || p isa Makie.Wireframe || p isa Makie.Arrows3D || p isa Makie.Arrows2D) &&
        return [SegmentInteractable(ax, p; id, kw...)]
    (
        p isa Makie.Stairs || p isa Makie.Errorbars || p isa Makie.Rangebars ||
            p isa Makie.HLines || p isa Makie.VLines || p isa Makie.ABLines
    ) && return [SegmentInteractable(ax, p; id, kw...)]
    (p isa Makie.Heatmap || p isa Makie.Image) && return [GridInteractable(ax, p; id, kw...)]
    p isa Makie.Surface && return [SurfaceInteractable(ax, p; id, kw...)]
    (p isa Makie.BarPlot || p isa Makie.Spy) && return [RectInteractable(ax, p; id, kw...)]
    (p isa Makie.Hist || p isa Makie.Waterfall || p isa Makie.CrossBar) && return [RectInteractable(ax, p; id, kw...)]
    (p isa Makie.HSpan || p isa Makie.VSpan) && return [RectInteractable(ax, p; id, kw...)]
    p isa Makie.Band && return [PolygonInteractable(ax, p; id, kw...)]
    p isa Makie.Density && return [PolygonInteractable(ax, p; id, kw...)]
    p isa Makie.Poly && return [PolygonInteractable(ax, p; id, kw...)]
    p isa Makie.Contourf && return [PolygonInteractable(ax, p; id, kw...)]
    p isa Makie.Violin && return [PolygonInteractable(ax, p; id, kw...)]
    p isa Makie.Voronoiplot && return [PolygonInteractable(ax, p; id, kw...)]
    p isa Makie.Hexbin && return [PolygonInteractable(ax, p; id, kw...)]
    p isa Makie.Series && return [SegmentInteractable(ax, p; id, kw...)]
    p isa Makie.Text && return _text_interactables(ax, p, id; kw...)
    p isa Makie.Annotation && return _text_interactables(ax, _descendant(p, Makie.Text), id; kw...)
    # unreachable while _plotbase gates callers; loud if the two ever drift (kind added to one, not the other)
    return error("interactables: $(typeof(p).name.name) passed _plotbase but has no _construct branch")
end

# A data-space scatter hits each marker's outline, unless a `radius` asks for circles.
function _scatter_interactable(ax, p; radius = nothing, kw...)
    radius === nothing && _data_markers(ax, p) && return _data_marker_polygons(ax, p; kw...)
    return PointInteractable(ax, p; radius, kw...)
end

# The plot's own transformation (`translate!`, `scale!`, `rotate!`) is applied after the axis
# scale: Makie draws a point `x` at `model * f(x)`, with `f` the axis transform (`log10`, …).
# Hit geometry is projected as data, so each point is replaced by the data point drawn in its
# place, `f⁻¹(model * f(x))`. Payloads keep the plot's own values. On a 2D axis only x and y
# move: a z translation is draw order, not position. `model` here is the plot's own part: an
# `Axis3` scene has a model of its own (fitting the limits into its box), which every plot
# inherits and the projection already applies. `nothing` when the plot is not moved.
function _placement(ax, p)
    hasproperty(p, :model) || return nothing
    M = inv(Makie.transformationmatrix(ax.scene)[]) * Makie.transformationmatrix(p)[]
    is3d = ax isa Makie.Axis3
    off(r, c) = abs(M[r, c] - (r == c)) > 1.0e-6
    moved = is3d ? any(off(r, c) for r in 1:4, c in 1:4) : any(off(r, c) for r in 1:2, c in 1:4)
    moved || return nothing
    tf = _transform_func(ax.scene)
    finv = Makie.inverse_transform(tf)
    if _no_inverse(finv)
        _warn_no_inverse(Makie.plotkey(p))
        return nothing
    end
    rot = is3d ? any(off(r, c) for r in 1:3, c in 1:3 if r != c) : (off(1, 2) || off(2, 1))
    # `o` is a data-space `marker_offset`, already folded into the point as `f⁻¹(f(x) + o)` (see
    # `_shift_data_markers`). Makie adds it after the model, so it is taken out before the model
    # and added back after: the marker is drawn at `M * f(x) + o`.
    place = function (pt, o = zero(Makie.Vec3d))
        x = _pt3(pt)
        t = _apply_transform(tf, Makie.Point3d(x[1], x[2], x[3])) .- o
        m = M * Makie.Vec4d(t[1], t[2], t[3], 1)
        d = _apply_transform(finv, Makie.Point3d(m[1] + o[1], m[2] + o[2], m[3] + o[3]))
        return Point3f(d[1], d[2], is3d ? d[3] : x[3])
    end
    tm = hasproperty(p, :transform_marker) && p.transform_marker[] === true
    # A marker sized in data units (`meshscatter`) grows with the model's scale when
    # `transform_marker`; a rotation turns it but leaves its size alone.
    marker = tm ? Makie.Vec3d((sqrt(sum(abs2, M[r, c] for r in 1:3)) for c in 1:3)...) : nothing
    dataoffset = p isa Makie.Scatter && p.markerspace[] === :data && !tm ? p.marker_offset[] : nothing
    return (; place, rotated = rot, marker, dataoffset)
end

# A drawn (world) position back to the data point drawn there: `f⁻¹(inv(scene model) * w)`.
# With no inverse (a custom transform) the world position is used as is.
function _world_to_data(ax)
    S = inv(Makie.transformationmatrix(ax.scene)[])
    finv = Makie.inverse_transform(_transform_func(ax.scene))
    return function (w)
        m = S * Makie.Vec4d(w[1], w[2], length(w) >= 3 ? w[3] : 0, 1)
        d = _no_inverse(finv) ? Makie.Point3d(m[1], m[2], m[3]) : _apply_transform(finv, Makie.Point3d(m[1], m[2], m[3]))
        return ax isa Makie.Axis3 ? Point3f(d[1], d[2], d[3]) : Point2f(d[1], d[2])
    end
end

_place(i::AbstractInteractable, f) = i
_place(i::TextInteractable, f) = i   # string_boundingboxes already include the transformation
function _place(i::PointInteractable, f)
    r3 = i.radius3d === nothing || f.marker === nothing ? i.radius3d :
        [Makie.Vec3f((Makie.Vec3d(r...) .* f.marker)...) for r in i.radius3d]
    pts = if f.dataoffset === nothing
        map(f.place, i.points)
    else
        offs = _marker_offset_vec(f.dataoffset, length(i.points))
        [f.place(i.points[k], offs[k]) for k in eachindex(i.points)]
    end
    return PointInteractable(
        i.ax, pts, i.id, i.payloads, i.radius, r3, i.tooltip, i.label, i.colors, i.offset, i.stroke, i.billboard, i.select, i.touch_radius,
    )
end
function _place(i::SegmentInteractable, f)
    res = i.resolve === nothing ? nothing : (ax -> map(f.place, i.resolve(ax)))
    paths = i.paths === nothing ? nothing : [map(f.place, path) for path in i.paths]
    return SegmentInteractable(
        i.ax, map(f.place, i.vertices), i.mode, i.id, i.payloads, i.tol, i.tooltip, res, i.label, i.unit, paths, i.samples, i.select, i.linewidth,
    )
end
_place(i::PolygonInteractable, f) = PolygonInteractable(
    i.ax, [map(f.place, ring) for ring in i.rings], i.id, i.payloads, i.tooltip, i.label,
    [[map(f.place, h) for h in group] for group in i.holes], i.tol, i.select,
)
# A rect or a grid cell stays axis-aligned only when the plot is not rotated.
function _place_rect(f, r)
    a = f.place((r[1] - r[3] / 2, r[2] - r[4] / 2))
    b = f.place((r[1] + r[3] / 2, r[2] + r[4] / 2))
    return ((a[1] + b[1]) / 2, (a[2] + b[2]) / 2, abs(b[1] - a[1]), abs(b[2] - a[2]))
end
function _place(i::RectInteractable, f)
    _warn_rotated(i, f) && return nothing
    res = i.resolve === nothing ? nothing : (ax -> [_place_rect(f, r) for r in i.resolve(ax)])
    return RectInteractable(
        i.ax, [_place_rect(f, r) for r in i.data], i.id, i.payloads, i.tooltip, i.clamp_to_viewport, res, i.label, i.tol, i.select, i.labels,
    )
end
function _place(i::GridInteractable, f)
    _warn_rotated(i, f) && return nothing
    y0, x0 = i.yedges[1], i.xedges[1]
    xe = Float64[f.place((x, y0))[1] for x in i.xedges]
    ye = Float64[f.place((x0, y))[2] for y in i.yedges]
    return GridInteractable(i.ax, xe, ye, i.values, i.id, i.tooltip, i.label, i.payloads, i.select, i.regions)
end
_place(i::SurfaceInteractable, f) = SurfaceInteractable(
    i.ax, map(f.place, i.pos), i.x, i.y, i.z, i.value, i.id, i.payloads, i.tooltip, i.label,
)
function _warn_rotated(i, f)
    f.rotated || return false
    _skip_note(
        "layer :$(i.id); its plot is rotated, and its rectangles would no longer " *
            "be axis-aligned"
    )
    return true
end

# Recursive `_child_plots` walk: registers `ids` for every descendant of `p` (a leaf plot's
# `_child_plots` is `[]`, so this terminates there). The auto walk keeps an entry already in
# `plotmap`, so a plot's own entry wins over its parent's. A replacement passes
# `overwrite = true`, so the descendants stop pointing at the layer it replaced.
function _register_descendants!(plotmap, p, ids; overwrite = false)
    for c in _child_plots(p)
        (overwrite || !haskey(plotmap, c)) && (plotmap[c] = ids)
        _register_descendants!(plotmap, c, ids; overwrite)
    end
    return nothing
end

# A Series child's legend entry (`Makie.get_plots` returns the child Lines/ScatterLines, not
# the Series) must pin that one element of the parent `:lines` layer, not every series. The
# spec is `id:k` (1-based); the bare layer id still means the whole layer.
function _register_series_elements!(plotmap, p, layer_id; overwrite = false)
    for (k, c) in enumerate(_series_children(p))
        ids = [Symbol(layer_id, :(:), k)]
        (overwrite || !haskey(plotmap, c)) && (plotmap[c] = ids)
        _register_descendants!(plotmap, c, ids; overwrite)
    end
    return nothing
end

# `plotmap` is plot -> the layer ids it became: what a legend entry links through.
function _register_plot!(plotmap, p, ids; overwrite = false)
    plotmap[p] = ids
    if p isa Makie.Series
        _register_series_elements!(plotmap, p, first(ids); overwrite)
    else
        _register_descendants!(plotmap, p, ids; overwrite)
    end
    return nothing
end

# A skipped plot is noted, not warned on the spot. Inside one `masque` or `interactables`
# call the notes are gathered and warned once at the end, a repeated note counted rather than
# repeated: two Axis3 panels with `text!` give one line, not one warning per panel. Outside
# such a call (an explicit constructor) the note is warned at once.
const _SKIPS = :masque_skipped_plots

function _skip_note(note::AbstractString)
    notes = get(task_local_storage(), _SKIPS, nothing)
    if notes === nothing
        @warn "masque: skipping $(note)"
    else
        push!(notes, note)
    end
    return nothing
end

# Run `f` with skip notes gathered, then warn once. A nested call joins the outer one.
function _collecting_skips(f)
    haskey(task_local_storage(), _SKIPS) && return f()
    notes = String[]
    r = task_local_storage(f, _SKIPS, notes)
    _warn_skips(notes)
    return r
end

function _warn_skips(notes)
    isempty(notes) && return nothing
    counts = Dict{String, Int}()
    order = String[]
    for n in notes
        haskey(counts, n) || push!(order, n)
        counts[n] = get(counts, n, 0) + 1
    end
    times(n) = counts[n] == 1 ? n : "$(counts[n]) × $(n)"
    if length(notes) == 1
        @warn "masque: skipping $(only(notes))"
    else
        lines = join(("  - " * times(n) for n in order), "\n")
        @warn "masque: skipping $(length(notes)) plots, which get no hover or click " *
            "targets:\n$(lines)"
    end
    return nothing
end

const _SUPPORT_PAGE = "What each axis supports: https://jowch.github.io/Masque.jl/stable/support/"

# Other 2D recipes extract pixel-separable geometry that a 3D perspective projection
# silently misaligns, and separable-edge / axis-aligned rect recipes assume Cartesian pixel
# geometry (polar maps those into arcs and wedges). Skip loudly rather than construct.
function _skip_for_axis(ax, p)
    if ax isa Makie.Axis3 && !(
            p isa Union{
                Makie.Scatter, Makie.Lines, Makie.LineSegments,
                Makie.MeshScatter, Makie.Wireframe, Makie.Arrows3D, Makie.ScatterLines,
                Makie.Surface, Makie.Text, Makie.ABLines,
            }
        )
        _skip_note(
            "$(Makie.plotkey(p)) on Axis3 — only Scatter/Lines/LineSegments/MeshScatter/" *
                "Wireframe/Arrows3D/ScatterLines/Surface/Text/ABLines have 3D-valid extraction today. " * _SUPPORT_PAGE
        )
        return true
    end
    if ax isa Makie.Axis && p isa Makie.Surface
        _skip_note("surface on a 2D Axis — surfaces get hover and click targets on Axis3 and PolarAxis only")
        return true
    end
    if ax isa Makie.PolarAxis && !(
            p isa Union{
                Makie.Scatter, Makie.Lines, Makie.LineSegments,
                Makie.ScatterLines, Makie.Series, Makie.Surface,
            }
        )
        _skip_note(
            "$(Makie.plotkey(p)) on PolarAxis — only Scatter/Lines/LineSegments/ScatterLines/" *
                "Series/Surface have polar-valid extraction today. " * _SUPPORT_PAGE
        )
        return true
    end
    return false
end

# A known child of an unknown recipe that must not become its own layer. A data-space
# `Scatter` (`markerspace = :data`) is how a recipe draws areas, as `hexbin!` does, not
# marks of its own. `bracket!` draws a
# pixel-space `Series`; `SegmentInteractable` would project those points as data. Non-data
# `Text` is not refused here — `_text_interactables` warns and returns an empty vector.
function _walk_refuses(p)
    p isa Makie.Scatter && p.markerspace[] !== :pixel && return true
    p isa Makie.Text && return false
    hasproperty(p, :space) || return false
    sp = p.space[]
    return sp isa Symbol && sp !== :data
end

# Vertices the interactable would hit. A grid is not a vertex list; treat it as present.
# A zero count is an empty construct: `qqplot!` with `qqline = :none` still builds a
# `LineSegments` whose converted points are `Point2f[]`.
_nverts(i::PointInteractable) = length(i.points)
_nverts(i::SegmentInteractable) = i.paths === nothing ? length(i.vertices) : sum(length, i.paths; init = 0)
_nverts(i::PolygonInteractable) = sum(length, i.rings; init = 0)
_nverts(i::RectInteractable) = length(i.data)
_nverts(::GridInteractable) = 1
_nverts(i::SurfaceInteractable) = length(i.z)
_nverts(i::TextInteractable) = length(i.payloads)
_nverts(::AbstractInteractable) = 1

# `_text_interactables` or `_construct` already warned about a non-data-space plot. The parent
# walk must not add the generic "unsupported plot type" warning on top of that (`bracket!`).
function _warned_empty(p)
    t = if p isa Makie.Text
        p
    elseif p isa Makie.Annotation
        _descendant_or_nothing(p, Makie.Text)
    else
        return _nondata_space(p)
    end
    return t !== nothing && hasproperty(t, :space) && t.space[] !== :data
end

# A method a recipe defined for itself (`Masque.interactables(ax, p::MyPlot; kwargs...)`)
# rather than the built-in one.
function _has_custom(ax, p)
    m = which(interactables, Tuple{typeof(ax), typeof(p)})
    return m.sig != Tuple{typeof(interactables), Any, Makie.AbstractPlot}
end
_known(ax, p) = _plotbase(p) !== nothing || _has_custom(ax, p)
# The id a plot's first layer takes before numbering. A recipe with its own method takes its
# plot function's name (`myplot!` gives `:myplot`).
_base(ax, p) = something(_plotbase(p), Symbol(Makie.plotkey(p)))

# Construct `p` (`_known` already accepted it) and register every descendant under the new
# layer ids. `haskey` in `_register_descendants!` keeps a plot's own entry. A later parent
# constructor, or a second visit, must not construct those descendants again — that is the
# double layer (`:violin` plus the violin's `:poly`). Series children register as `id:k`.
# An empty construct — non-data text, or a construct with no vertices — does not consume a
# layer id. Returns `(built, warned)`: `warned` is the axis-skip warning or the non-data
# text warning, so the caller can suppress a second, generic one. A recipe's own method is
# trusted on every axis kind; the axis skip is for the built-in extraction.
function _install_known!(d, ax, p)
    _has_custom(ax, p) || !_skip_for_axis(ax, p) || return (built = false, warned = true)
    base = _base(ax, p)
    n = get(d.seen, base, 0) + 1
    d.seen[base] = n
    id = n == 1 ? base : Symbol(base, :_, n)
    # One plot Masque can't build must not stop the whole widget: warn and skip it. A plot
    # the caller replaces with `interactables(plot; …)` skips quietly; its replacement is
    # built on its own. An error in a recipe's own `interactables` method is its author's
    # bug, and passes through.
    failed = false
    built = try
        _plot_interactables(ax, p; id)
    catch e
        (e isa InterruptException || _has_custom(ax, p)) && rethrow()
        failed = true
        p in d.replaced || @warn "masque: skipping $(Makie.plotkey(p)); its hover and click targets " *
            "could not be built. Pass `interactables(plot; …)` to build it another way." exception = (e, catch_backtrace()) maxlog = 16
        AbstractInteractable[]
    end
    if isempty(built) || all(i -> _nverts(i) == 0, built)
        if n == 1
            delete!(d.seen, base)
        else
            d.seen[base] = n - 1
        end
        return (built = false, warned = failed || isempty(built) && _warned_empty(p))
    end
    push!(d.drawn, built)
    ids = Symbol[ii.id for ii in built]
    d.installed[p] = ids
    _register_plot!(d.plotmap, p, ids)
    return (built = true, warned = false)
end

# Children of a recipe Masque does not know. Stop at the first known plot: constructing
# a `Violin` and also its `Poly` would be two layers for one mark. A zero-string `Text`
# (`contour!` with labels off) is not a layer; keep walking so the sibling `Lines` is still
# found. A child with `visible[] == false` is not drawn (`triplot!` ghost edges, convex hull,
# constrained edges, point scatter) and is not a layer; do not walk into it. Descendants of
# a plot just installed are already in `plotmap` and are skipped. Returns `(built, warned)`.
function _walk_unknown!(d, ax, parent)
    built_any = false
    warned_any = false
    for c in _child_plots(parent)
        haskey(d.plotmap, c) && continue
        if hasproperty(c, :visible) && c.visible[] == false
            continue
        end
        if !_known(ax, c)
            r = _walk_unknown!(d, ax, c)
            built_any |= r.built
            warned_any |= r.warned
            continue
        end
        if c isa Makie.Text && c.text[] isa AbstractVector && isempty(c.text[])
            r = _walk_unknown!(d, ax, c)
            built_any |= r.built
            warned_any |= r.warned
            continue
        end
        _walk_refuses(c) && continue
        r = _install_known!(d, ax, c)
        built_any |= r.built
        warned_any |= r.warned
    end
    return (built = built_any, warned = warned_any)
end

# The plots `_walk_unknown!` builds layers from under `parent`, a recipe Masque has no default
# for, so `interactables(recipe)` builds the same ones. A part the axis can't take is left
# out without a note: the defaults note it once already.
function _recipe_parts(ax, parent, out = Makie.AbstractPlot[])
    for c in _child_plots(parent)
        hasproperty(c, :visible) && c.visible[] == false && continue
        if !_known(ax, c) || c isa Makie.Text && c.text[] isa AbstractVector && isempty(c.text[])
            _recipe_parts(ax, c, out)
        elseif !_walk_refuses(c) && (_has_custom(ax, c) || !_quiet_skip(ax, c))
            push!(out, c)
        end
    end
    return out
end
_quiet_skip(ax, p) = task_local_storage(() -> _skip_for_axis(ax, p), _SKIPS, String[])

# A `wireframe!` of the grid a `surface!` on the same `Axis3` draws is decoration: its edges
# sit a few pixels apart over the whole surface, so as a layer it would answer nearly every
# hover with an edge instead of a data point, hidden side included. An explicit `SegmentInteractable(ax, wf)` still builds it.
function _surface_grids(ax)
    ax isa Makie.Axis3 || return ()
    return [_grid3(_converted(p)) for p in _child_plots(ax.scene) if p isa Makie.Surface]
end
function _decorates_surface(p, grids)
    p isa Makie.Wireframe && !isempty(grids) || return false
    g = _grid3(_converted(p))
    # `isequal`, not `==`: a NaN hole is in both grids, and NaN != NaN.
    return g !== nothing && any(h -> isequal(h, g), grids)
end
# A grid's `(x, y, z)` as three Float32 matrices of `z`'s shape: Makie converts a surface's
# `x`/`y` to ranges and a wireframe's to matrices, and keeps `z`'s own eltype.
function _grid3(args)
    length(args) == 3 || return nothing
    x, y, z = args
    z isa AbstractMatrix || return nothing
    m(v, d) = v isa AbstractMatrix ? (size(v) == size(z) ? Float32.(v) : nothing) :
        v isa AbstractVector && length(v) == size(z, d) ?
        Float32[d == 1 ? v[a] : v[b] for a in axes(z, 1), b in axes(z, 2)] : nothing
    X, Y = m(x, 1), m(y, 2)
    (X === nothing || Y === nothing) && return nothing
    return (X, Y, Float32.(z))
end

# Every default of `fig`. `plotmap` is plot -> layer ids for the legend links, descendants
# included. `installed` holds only the plots built directly, so a replacement can find the
# layers its plot's default took.
function _defaults(fig; replaced = Base.IdSet{Any}())
    # Introspection reads post-layout axis state (e.g. `ax.finallimits[]`).
    _finalize!(fig)
    d = (
        replaced,
        ints = AbstractInteractable[],
        drawn = Vector{Vector{AbstractInteractable}}(),
        seen = Dict{Symbol, Int}(),
        plotmap = IdDict{Any, Vector{Symbol}}(),
        installed = IdDict{Any, Vector{Symbol}}(),
    )
    for ax in fig.content
        ax isa _SUPPORTED_AXES || continue
        grids = _surface_grids(ax)
        for p in _child_plots(ax.scene)
            _decorates_surface(p, grids) && continue
            if !_known(ax, p)
                r = _walk_unknown!(d, ax, p)
                # A child already warned (non-data text, or an axis skip). A second warning
                # that names the parent only repeats that, which `bracket!` used to do.
                if !r.built && !r.warned
                    _skip_note("unsupported plot type $(Makie.plotkey(p)) (no introspection recipe)")
                end
                continue
            end
            _install_known!(d, ax, p)
        end
        # Hit precedence is manifest order, first match wins. Makie draws a later plot over
        # an earlier one, so the plot drawn last on an axis comes first: a `scatter!` after a
        # `lines!` through the same points (a graph's nodes over its edges) wins the hover.
        # The ids above are numbered in drawing order; a plot's own layers keep their order.
        for built in Iterators.reverse(d.drawn)
            append!(d.ints, built)
        end
        empty!(d.drawn)
    end
    # Colorbar blocks live in fig.content, not in an Axis's scene.
    nc = 0
    for c in fig.content
        c isa Makie.Colorbar || continue
        nc += 1
        id = nc == 1 ? :colorbar : Symbol(:colorbar_, nc)
        push!(d.ints, ColorbarInteractable(c, id, true))
    end
    # Likewise Legend blocks, linked through the plotmap built above.
    nl = 0
    for c in fig.content
        c isa Makie.Legend || continue
        nl += 1
        id = nl == 1 ? :legend : Symbol(:legend_, nl)
        li = _legend_interactable(c; id, plotmap = d.plotmap)
        # A legend Makie draws no entries in (a bare `series!` under Makie 0.24.16 labels its
        # entries `nothing`) has nothing to hit. Its id stays taken, so later legends keep theirs.
        isempty(li.targets) && continue
        push!(d.ints, li)
    end
    return d
end

"""
    interactables(fig) -> Vector{AbstractInteractable}
    interactables(ax)  -> Vector{AbstractInteractable}

The interactables `masque(fig)` builds by default: for every supported plot in every `Axis`,
`Axis3`, or `PolarAxis`, the interactable its explicit constructor would build, then one
[`ColorbarInteractable`](@ref) per `Colorbar` and one [`LegendInteractable`](@ref) per
`Legend`, linked to the layers of the plots each entry stands for. `interactables(ax)` is the
part of that list on one axis, with the same ids.

On each axis the plot drawn last comes first. Where marks overlap, the first in the list gets
the pointer, so it is the mark drawn on top.

On `Axis3`, only `Scatter`/`Lines`/`LineSegments`/`MeshScatter`/`Wireframe`/`Arrows3D`/
`ScatterLines`/`Surface`/`Text` are supported, and a `Wireframe` drawn on the same grid as a `Surface`
there is decoration, with no layer of its own; on `PolarAxis`, only `Scatter`/`Lines`/`LineSegments`/`ScatterLines`/`Series`.
Other kinds are skipped, and one call warns once, listing the skipped plots together. A
recipe with its own `Masque.interactables(ax, p::MyPlot)` method uses it. Any other recipe contributes each child
that has a default (`arc!` is the `lines!` it draws), under that child's layer id. A child
with `visible[] == false` is not a layer (`triplot!`'s ghost edges). A construct with no
vertices does not take a layer id (`qqplot!` with `qqline = :none`). A data-space `Scatter`
child is left alone, and so is a child whose `space` is not `:data` (`bracket!`).

Layer ids are the plot kind (`:scatter`, `:lines`, …), suffixed `_2`, `_3`, … when a kind
repeats across the figure. Passing an entry of this list to `masque` replaces the default with
the same id, so an edited copy of the list is a valid call.

Each interactable inherits its constructor's default per-element payloads, so the zero-config
path on a very large plot allocates one payload per element; construct with a lean `payloads=`
yourself for huge data.
"""
interactables(fig::Makie.Figure) = _collecting_skips(() -> _defaults(fig).ints)
function interactables(ax::_SUPPORTED_AXES)
    fig = ax.parent
    fig isa Makie.Figure ||
        throw(ArgumentError("interactables(ax): this axis is not in a Figure"))
    return filter(i -> hasproperty(i, :ax) && i.ax === ax, interactables(fig))
end

# --- SliceInteractable from a plot -----------------------------------------------------------
# Vertices are the points the plot already draws. Stairs keeps the child line's steppoints,
# repeated probe and all, so a tread samples as a constant. Density/Band contribute the band's
# upper curve as drawn (not a recomputed KDE): a Band with direction=:y is stored unflipped
# and swapped here; a Density with direction=:y is already Point2(value, position) and is not
# swapped again. A strictly decreasing probe is stored left-to-right; a non-monotonic one fails
# in the constructor.

# Makie breaks a line where either coordinate is NaN, so the gap is NaN in both: the series
# constructor rejects a point that is finite on one side only.
function _slice_xy(pts)
    xs = Float64[]
    ys = Float64[]
    for p in pts
        x = Float64(p[1])
        y = Float64(p[2])
        isfinite(x) && isfinite(y) || (x = y = NaN)
        push!(xs, x)
        push!(ys, y)
    end
    return xs, ys
end

function _slice_color(p)
    hasproperty(p, :color) || return nothing
    c = p.color[]
    (c isa AbstractVector || c isa Real || c isa Makie.Automatic) && return nothing
    try
        _css_color(c)
    catch
        return nothing
    end
    return c
end

function _slice_label(p)
    hasproperty(p, :label) || return nothing
    lab = p.label[]
    return lab isa AbstractString && !isempty(lab) ? String(lab) : nothing
end

_slice_ident_id(lab) = lab isa AbstractString && occursin(r"^[A-Za-z][A-Za-z0-9_]*$", lab) ? Symbol(lab) : nothing

# Reverse only a strictly decreasing finite probe, so a right-to-left upper curve still samples.
function _flip_if_decreasing!(xs, ys, orientation)
    probe = orientation === :vertical ? xs : ys
    prev = nothing
    decreasing = false
    for v in probe
        isfinite(v) || continue
        if prev !== nothing
            v < prev && (decreasing = true)
            v > prev && return nothing
        end
        prev = v
    end
    decreasing && (reverse!(xs); reverse!(ys))
    return nothing
end

function _slice_parts(p)
    if p isa Makie.Lines
        xs, ys = _slice_xy(_conv(p)[1])
        lab = _slice_label(p)
        return :vertical, [(; id = _slice_ident_id(lab), label = lab, color = _slice_color(p), x = xs, y = ys)]
    elseif p isa Makie.Stairs
        line = _childof(p, Makie.Lines)
        xs, ys = _slice_xy(_conv(line)[1])
        lab = _slice_label(p)
        col = _slice_color(p)
        col === nothing && (col = _slice_color(line))
        # plateau: :pre, :post, and :center each repeat x on the riser. Kept, so the linear
        # sampler holds the tread instead of interpolating across the step.
        return :vertical, [(; id = _slice_ident_id(lab), label = lab, color = col, x = xs, y = ys, plateau = true)]
    elseif p isa Makie.Series
        children = _series_children(p)
        isempty(children) && error("SliceInteractable: Series has no child lines")
        series = NamedTuple[]
        for (c, fallback) in zip(children, _series_labels(p, children))
            # A line's own label as other slices read it (LaTeX kept), else the Series' default.
            own = _slice_label(c)
            lab = own === nothing ? fallback : own
            line = _series_line(c)
            xs, ys = _slice_xy(_conv(line)[1])
            push!(series, (; id = _slice_ident_id(lab), label = lab, color = _slice_color(line), x = xs, y = ys))
        end
        return :vertical, series
    elseif p isa Makie.Density
        # The child band is called with no direction, so it stays :x. direction=:y already
        # stored Point2(offset + density, k.x); swapping that again would undo the curve.
        band = _descendant(p, Makie.Band)
        orient = p.direction[] === :y ? :horizontal : :vertical
        _lower, upper = _conv(band)
        xs, ys = _slice_xy(upper)
        lab = _slice_label(p)
        col = _slice_color(p)
        col === nothing && (col = _slice_color(band))
        return orient, [(; id = _slice_ident_id(lab), label = lab, color = col, x = xs, y = ys)]
    elseif p isa Makie.Band
        # converted[] stays Point2(x, yupper). direction=:y flips only the mesh, so the
        # drawn upper edge is reverse.(point).
        swap = p.direction[] === :y
        orient = swap ? :horizontal : :vertical
        _lower, upper = _conv(p)
        xs, ys = _slice_xy(upper)
        swap && ((xs, ys) = (ys, xs))
        lab = _slice_label(p)
        col = _slice_color(p)
        return orient, [(; id = _slice_ident_id(lab), label = lab, color = col, x = xs, y = ys)]
    else
        throw(
            ArgumentError(
                "SliceInteractable: $(typeof(p).name.name) is not a Lines, Stairs, Series, Band, or Density",
            )
        )
    end
end

"""
    SliceInteractable(ax, plot; orientation=nothing, crosshair=true, id=:slice, covers=nothing, tooltip=nothing)
    SliceInteractable(ax, plots; ...)

One slice from a `Lines`, `Stairs`, `Series`, `Band`, or `Density`, or from a vector of those.
See [`SliceInteractable`](@ref) for the series constructor. `covers=nothing` (the default)
covers the `:lines` and `:polygons` layers these plots became in the `masque` call, looked up
by plot, so their ids don't matter. A plot with no layer in the call (`auto = false`) covers
nothing. `orientation=nothing` follows the plot: a `Density` uses its own `direction`, and
a `Band` uses its `direction`; `:y` is `:horizontal` and everything else is `:vertical`.
A vector that mixes those raises `ArgumentError` unless `orientation` is passed.
"""
function SliceInteractable(
        ax, plots::AbstractVector;
        orientation = nothing, crosshair = true, id = :slice, covers = nothing, tooltip = nothing,
    )
    isempty(plots) && throw(ArgumentError("SliceInteractable: plots is empty"))
    series = NamedTuple[]
    orients = Symbol[]
    auto_n = 0
    for p in plots
        orient, parts = _slice_parts(p)
        push!(orients, orient)
        for part in parts
            sid = part.id
            if sid === nothing
                auto_n += 1
                sid = Symbol("s", auto_n)
            end
            plateau = hasproperty(part, :plateau) && part.plateau === true
            push!(series, (; id = sid, label = part.label, color = part.color, x = part.x, y = part.y, plateau))
        end
    end
    uniq = unique(orients)
    orient = if orientation === nothing
        length(uniq) == 1 || throw(
            ArgumentError(
                "SliceInteractable: plots mix $(join(string.(uniq), " and ")) orientations; pass orientation=",
            )
        )
        only(uniq)
    else
        orientation
    end
    for s in series
        _flip_if_decreasing!(s.x, s.y, orient)
    end
    sl = SliceInteractable(ax; series, orientation = orient, crosshair, id, covers = something(covers, ()), tooltip)
    covers === nothing || return sl
    return SliceInteractable(sl.ax, sl.orientation, sl.series, sl.id, sl.covers, sl.tooltip, sl.crosshair, collect(Any, plots))
end

function SliceInteractable(ax, p; orientation = nothing, crosshair = true, id = :slice, covers = nothing, tooltip = nothing)
    return SliceInteractable(ax, [p]; orientation, crosshair, id, covers, tooltip)
end

# The axis of a slice built from plots alone. `masque` finds it once it has the figure, as it
# does for `interactables(plot)`, since a plot does not know which block draws it.
# It keeps its own copy of the plots: `cover_plots` is empty when the caller passes `covers`.
struct _AxisOf
    plots::Vector{Any}
end
Base.show(io::IO, ::_AxisOf) = print(io, "(the plots' axis)")

# The plot constructor without the axis, documented on `SliceInteractable`.
SliceInteractable(plots::AbstractVector; kwargs...) = SliceInteractable(_AxisOf(collect(Any, plots)), plots; kwargs...)
SliceInteractable(p::Makie.AbstractPlot; kwargs...) = SliceInteractable([p]; kwargs...)
