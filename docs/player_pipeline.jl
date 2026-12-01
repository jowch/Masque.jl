# String pipeline for the cell-series player. No Pluto — Core tests include this
# file; harvest (`export_embeds.jl`) includes it too.

using Base64
using SHA
using TOML

include("player_segments.jl")

# JSON3 1.14.3 calls Parsers.typeparser / neededdigits (Parsers 2). Documenter's
# JSON.jl 1.9 loads Parsers 3 into this process, and Julia can only bind one
# Parsers per UUID, so harvest writes through JSON.jl instead.
const _JSON = Base.require(Base.PkgId(Base.UUID("682c06a0-de6a-54ab-a142-c8b1cf79cde6"), "JSON"))
# `allownan` writes a bare `NaN` (contour paths break with it). That is safe in the payloads
# inlined into the player's `<script>`, which JavaScript parses, but not in a state file the
# player loads with `r.json()`, where `NaN` is a parse error: keep `NaN` out of state files.
json_write(x) = _JSON.json(x; allownan = true)
json_read(s::AbstractString) = _JSON.parse(s)

const PLAYER_TOML_RE = r"PLUTO_PLAYER_TOML_CONTENTS\s*=\s*\"\"\"(.*?)\"\"\""s
const GETPUB_RE = r"getPublishedObject\(\"([^\"]+)\"\)"
const SCRIPT_RE = r"<script([^>]*)>(.*?)</script>"s

function parse_player_toml(path::AbstractString)
    src = read(path, String)
    m = match(PLAYER_TOML_RE, src)
    m === nothing && error("no PLUTO_PLAYER_TOML_CONTENTS cell in $path")
    parsed = TOML.parse(String(m.captures[1]))
    haskey(parsed, "player") || error("player TOML in $path has no [player] table")
    return parsed["player"]
end

function js_shape_from_toml(state::AbstractDict)
    haskey(state, "value") || return nothing
    return _string_keys(state["value"])
end

function _string_keys(x)
    x isa AbstractDict || return x
    return Dict{String, Any}(string(k) => _string_keys(v) for (k, v) in x)
end

# Key one field's envelope, the pre-transform JS shape the overlay posts for it.
# Must stay in lockstep with `envKey` in `PLAYER_LOOKUP_JS` below.
function snapshot_key(v)
    v === nothing && return "null"
    d = v isa AbstractDict ? _string_keys(v) : Dict{String, Any}("value" => v)
    if haskey(d, "items")
        return "items:" * join((_item_key(it) for it in d["items"]), ",")
    end
    (haskey(d, "layer") && haskey(d, "index")) && return _pick_key(d)
    return json_write(jsonable(d))
end

# `layer:index`, and `@sample` for a point picked on a line.
function _pick_key(d)
    k = string(d["layer"], ":", Int(d["index"]))
    s = get(d, "sample", nothing)
    return s === nothing ? k : string(k, "@", Int(s))
end

# A grid brush item carries its cell window (`i0:i1`, `j0:j1`, 0-based inclusive) in the
# payload, and every grid brush on a layer has index 0, so the window is what tells two
# brushes apart. A point brush item is just `layer:index`.
function _item_key(it)
    k = _pick_key(it)
    p = get(it, "payload", nothing)
    (p isa AbstractDict && haskey(p, "i0")) || return k
    return string(k, "@", Int(p["i0"]), "-", Int(p["i1"]), "/", Int(p["j0"]), "-", Int(p["j1"]))
end

# The starting value and the fields a player keys on, from the widget's manifest. A control's
# envelope is always index 0, so it keys on its payload (`controls`).
function player_keying(manifest::AbstractDict)
    boxes = Set(string(l["id"]) for l in manifest["layers"] if get(l, "selects", nothing) !== nothing)
    return Dict{String, Any}(
        "initial" => jsonable(get(manifest, "initial", Dict{String, Any}())),
        "keyed" => String[string(f) for f in get(manifest, "fields", Any[]) if !(string(f) in boxes)],
        "controls" => String[string(l["id"]) for l in manifest["layers"] if string(l["kind"]) == "control"],
    )
end

# The key `keyOf` in `PLAYER_LOOKUP_JS` gives a whole value: each field that differs from the
# starting value, in `keyed` order, joined by `+`.
function state_key(keying::AbstractDict, v::AbstractDict)
    init = keying["initial"]
    parts = String[]
    key(f, x) = x === nothing ? "null@" * f : f in keying["controls"] ? f * "=" * json_write(x["payload"]) : snapshot_key(x)
    for f in keying["keyed"]
        cur = jsonable(get(v, f, nothing))
        start = get(init, f, nothing)
        (cur == start || key(f, cur) == key(f, start)) && continue
        push!(parts, key(f, cur))
    end
    return isempty(parts) ? "null" : join(parts, "+")
end

# Most control settings a player records: each is one notebook run and one redrawn figure at
# build time.
const CONTROL_STATES_MAX = 200

"""
    control_states(manifest) -> Vector{Dict{String, Any}}

Every combination of the widget's controls, each as the starting value with the controls
set: a `Slider` or `Menu` at each of its stops, an `IntervalSlider` at each pair of stops, a
`Toggle` or `Checkbox` off and on. Picks keep their starting value. More than
`CONTROL_STATES_MAX` fails the harvest: fewer stops (a coarser `range`), or a clip.
"""
function control_states(manifest::AbstractDict)
    init = Dict{String, Any}(string(k) => v for (k, v) in get(manifest, "initial", Dict{String, Any}()))
    ids = String[]
    choices = Vector{Vector{Any}}()
    for L in manifest["layers"]
        string(L["kind"]) == "control" || continue
        g = L["geometry"]
        c = string(_field(g, "control"))
        n = c in ("slider", "intervalslider", "menu") ? Int(_field(g, "n")) : 0
        vals = c in ("toggle", "checkbox") ? Any[false, true] :
            c in ("slider", "menu") ? Any[0:(n - 1)...] :
            c == "intervalslider" ? Any[[i, j] for i in 0:(n - 1) for j in i:(n - 1)] :
            error("control :$(L["id"]) is a $c, which the player cannot list")
        push!(ids, string(L["id"]))
        push!(choices, vals)
    end
    isempty(ids) && return Dict{String, Any}[]
    total = prod(length, choices)
    total > CONTROL_STATES_MAX && error(
        "the widget's controls have $total settings, more than the player records ($CONTROL_STATES_MAX): " *
            "give a slider fewer stops, or show this interaction as a recorded clip"
    )
    return [
        merge(init, Dict{String, Any}(id => Dict{String, Any}("layer" => id, "index" => 0, "payload" => p) for (id, p) in zip(ids, combo)))
            for combo in Iterators.product(choices...)
    ]
end

"""
    PLAYER_LOOKUP_JS

The docs players' snapshot lookup, shared by the static player (`emit_player`) and the
Pluto export (`PLUTO_EXPORT_SIM_JS`). `lookup(table, v)` returns the snapshot for the value
the overlay posted, or `null`. The harvest records every click and every brush release
(`discrete_states`, `brush_states`) one field at a time, and with `pairs = true` also each
click on one field with each click on another, and every setting of the widget's controls
(`control_states`). When the reader has changed two fields and no pair was recorded,
`lookup` shows the snapshot of the latest change alone, unless a control has moved: then
it is a miss, and the player says the setting wasn't computed. Both players also load
each state's file with `jsonFiles()` and show only the latest value with `latestOnly`.
"""
const PLAYER_LOOKUP_JS = raw"""
function layerIndexKey(layer, index) {
  return String(layer) + ":" + String(Number(index));
}
function pickKey(v) {
  const k = layerIndexKey(v.layer, v.index);
  return v.sample == null ? k : k + "@" + String(Number(v.sample));
}
function itemKey(it) {
  const k = pickKey(it);
  const p = it.payload;
  if (!p || p.i0 == null) return k;
  return k + "@" + p.i0 + "-" + p.i1 + "/" + p.j0 + "-" + p.j1;
}
function envKey(v) {
  if (v == null) return "null";
  if (Array.isArray(v.items)) return "items:" + v.items.map(itemKey).join(",");
  if (v.layer != null && v.index != null && v.index !== "") {
    return pickKey(v);
  }
  return JSON.stringify(v);
}
function stable(x) {
  if (x === undefined) x = null;
  if (x === null || typeof x !== "object") return JSON.stringify(x);
  if (Array.isArray(x)) return "[" + x.map(stable).join(",") + "]";
  return "{" + Object.keys(x).sort().map(function (k) { return JSON.stringify(k) + ":" + stable(x[k]); }).join(",") + "}";
}
// A field keys the same as its starting value when it shows the same thing: a box released
// where it started keeps its cells though its edges differ in the last float digit.
function changed(table, v) {
  const out = [];
  const init = table.initial || {};
  (table.keyed || []).forEach(function (f) {
    const cur = v[f] === undefined ? null : v[f];
    const start = init[f] === undefined ? null : init[f];
    if (stable(cur) !== stable(start) && fieldKey(table, f, cur) !== fieldKey(table, f, start)) out.push([f, cur]);
  });
  return out;
}
function fieldKey(table, f, cur) {
  if (cur == null) return "null@" + f;
  if ((table.controls || []).indexOf(f) !== -1) return f + "=" + JSON.stringify(cur.payload);
  return envKey(cur);
}
function keyOf(table, v) {
  if (v == null) return "null";
  const d = changed(table, v);
  if (!d.length) return "null";
  return d.map(function (p) { return fieldKey(table, p[0], p[1]); }).join("+");
}
function keysFor(table, v) {
  const keys = [keyOf(table, v)];
  const d = v == null ? [] : changed(table, v);
  const one = d.length === 1 ? d[0][1] : null;
  if (one && one.layer != null && one.index != null && one.index !== "") {
    keys.push(String(one.layer) + ":" + String(one.index));
    keys.push(String(one.layer) + ":" + String(one.index | 0));
  }
  return keys;
}
function find(table, keys) {
  for (let i = 0; i < keys.length; i++) {
    if (Object.prototype.hasOwnProperty.call(table.keys, keys[i])) {
      return table.snaps[table.keys[keys[i]]];
    }
  }
  return null;
}
// Fetches each state file once and keeps it; a failed fetch is tried again next time.
function jsonFiles() {
  const loaded = new Map();
  return function (file) {
    if (!loaded.has(file)) {
      loaded.set(file, fetch(file).then(function (r) {
        if (!r.ok) throw new Error(file + ": " + r.status);
        return r.json();
      }).catch(function (e) {
        loaded.delete(file);
        throw e;
      }));
    }
    return loaded.get(file);
  };
}
// Shows each value's cells once its file loads, unless the reader reached a newer value first,
// a miss included: a slow file never lands over a newer value's cells or its note.
function latestOnly(load, apply, miss) {
  let latest = 0;
  return function (file) {
    const n = ++latest;
    miss(!file);
    if (!file) return;
    load(file).then(function (snap) {
      if (n === latest) apply(snap);
    }, function (e) {
      console.warn("masque player: snapshot", e);
      if (n === latest) miss(true);
    });
  };
}
// A reader who clicks one plot and then another changes two fields, a value the harvest never
// recorded. Show the latest change on its own: the field that differs from the last value.
function lookup(table, v) {
  const prev = table.last_;
  table.last_ = v;
  let hit = find(table, keysFor(table, v));
  // A moved control changes what every other field's snapshot would show, so a value the
  // harvest skipped stays a miss rather than showing a snapshot taken at other settings.
  const controlMoved = v != null && changed(table, v).some(function (p) { return (table.controls || []).indexOf(p[0]) !== -1; });
  if (!hit && v != null && prev != null && !controlMoved) {
    const moved = (table.keyed || []).filter(function (f) { return stable(v[f]) !== stable(prev[f]); });
    if (moved.length === 0) return table.shown_ || null;
    if (moved.length === 1) {
      const alone = Object.assign({}, table.initial || {});
      alone[moved[0]] = v[moved[0]];
      hit = find(table, keysFor(table, alone));
    }
  }
  if (hit) table.shown_ = hit;
  return hit;
}
"""

jsonable(::Nothing) = nothing
jsonable(x::Bool) = x
jsonable(x::Integer) = Int(x)
jsonable(x::AbstractFloat) = Float64(x)
jsonable(x::AbstractString) = String(x)
jsonable(x::Symbol) = String(x)
jsonable(x::AbstractVector) = Any[jsonable(v) for v in x]
jsonable(x::Tuple) = Any[jsonable(v) for v in x]
jsonable(x::NamedTuple) = Dict{String, Any}(string(k) => jsonable(v) for (k, v) in pairs(x))
jsonable(x::AbstractDict) = Dict{String, Any}(string(k) => jsonable(v) for (k, v) in x)
jsonable(x) = string(x)

# A manifest field on a published geometry: a Dict once JSON round-tripped, a NamedTuple
# straight from the widget.
_field(g::AbstractDict, k::String) = get(g, k, get(g, Symbol(k), nothing))
_field(g, k::String) = hasproperty(g, Symbol(k)) ? getproperty(g, Symbol(k)) : nothing

"""
    discrete_states(manifest) -> Vector{Dict{String, Any}}

Every single-click `@bind` value the overlay can post, in its wire shape: one
`{layer, index}` per element of each `element`/`legend` layer (`{layer, index, sample}` per
data point of a line), and one
`{layer, index, payload = {i, j, value}}` per cell of each `gridcell` layer, the payload
built the way `resolvePayload` (frontend/src/geometry.ts) builds it. A grid whose cells are
under a screen pixel ships no `values`, so its clicks cannot be listed: that fails, and the
notebook needs a coarser grid. A `select = :many` element or legend layer is skipped: its
value holds every pick so far, so a player shows its overlay live and its cells at idle. A grid that a `selects` box brushes is skipped, since the
box owns that bond. Drags (`items`, axis, threshold, bounds) are continuous and stay
hand-listed in the player TOML. `snapshot_key` keys an axis, threshold, or bounds value on
`layer:index` and drops its payload (an axis hit is index `-1`, a threshold or bounds
commit index `0`), so such a layer can list one position only. Brushes are enumerated by
[`brush_states`](@ref); a grid brush keys on its cell window (`items:<layer>:0@i0-i1/j0-j1`).
"""
function discrete_states(manifest::AbstractDict)
    states = Dict{String, Any}[]
    for L in manifest["layers"]
        id = string(L["id"])
        "click" in string.(L["events"]) || continue
        haskey(L, "brush") && continue
        # A member of a `linked(...)` group posts its group's rows: `group_states`.
        get(L, "group", nothing) === nothing || continue
        bond = get(L, "bond", "none")
        # A `select = :many` scatter, bar or legend posts every pick it holds, so its value after
        # a click depends on the picks before it and can't be listed one click at a time.
        get(L, "many", false) === true && bond in ("element", "legend") && continue
        pts = get(L, "points", nothing)
        if bond == "element" && string(L["kind"]) == "lines" && pts !== nothing
            # A line's click picks one of its data points.
            for k in 0:(length(pts) - 1), s in 0:(length(pts[k + 1]) ÷ 2 - 1)
                push!(states, Dict{String, Any}("layer" => id, "index" => k, "sample" => s))
            end
        elseif bond == "element" || bond == "legend"
            for k in 0:(length(L["payloads"]) - 1)
                push!(states, Dict{String, Any}("layer" => id, "index" => k))
            end
        elseif bond == "gridcell"
            g = L["geometry"]
            vals = _field(g, "values")
            vals === nothing && error(
                "grid layer :$id has cells under a screen pixel, so the player cannot list its clicks; coarsen the grid"
            )
            nc = Int(_field(g, "ncols"))
            nr = Int(_field(g, "nrows"))
            for j in 0:(nr - 1), i in 0:(nc - 1)
                idx = j * nc + i
                payload = Dict{String, Any}("i" => i, "j" => j, "value" => vals[idx + 1])
                push!(states, Dict{String, Any}("layer" => id, "index" => idx, "payload" => payload))
            end
        end
    end
    return states
end

"""
    group_states(manifest) -> Vector{Pair{String, Dict{String, Any}}}

Every single-click value of each `linked(...)` group, as `field => envelope` in the shape
`groupEnvelope` (frontend/src/linked.ts) posts: `{row}` for each row, or `{rows = [row]}`
for a group that holds several. A click on any member's mark of that row posts the same.
"""
function group_states(manifest::AbstractDict)
    out = Pair{String, Dict{String, Any}}[]
    groups = get(manifest, "groups", Any[])
    # The player keys an envelope without its field, so two groups' rows would collide.
    length(groups) > 1 && error("a player records one `linked(...)` group; this widget has $(length(groups))")
    for g in groups
        id = string(_field(g, "id"))
        many = _field(g, "many") === true
        for r in 0:(Int(_field(g, "n")) - 1)
            push!(out, id => (many ? Dict{String, Any}("rows" => [r]) : Dict{String, Any}("row" => r)))
        end
    end
    return out
end

# Largest brush state space a player may enumerate. Each state is one Julia evaluation at
# build time and one snapshot key; past this, shrink the example (fewer points, a coarser
# grid) or show the interaction as a recorded clip instead.
const BRUSH_STATES_MAX = 2000

# Data coordinate of an image-px position, the way `invertAxis` (frontend/src/geometry.ts)
# computes it: viewport fraction, flipped for a reversed axis (y is also flipped because
# image y grows down), then linear or log10 interpolation between the axis limits.
function _invert_axis(t::AbstractDict, px::Real, py::Real)
    vx, vy, vw, vh = t["viewport"]
    fx = (px - vx) / vw
    t["xreversed"] && (fx = 1 - fx)
    fy = 1 - (py - vy) / vh
    t["yreversed"] && (fy = 1 - fy)
    return _map_axis(t["xlims"], string(t["xscale"]), fx), _map_axis(t["ylims"], string(t["yscale"]), fy)
end

function _map_axis(lims, scale::AbstractString, f)
    if scale in ("log10", "log")
        a, b = log10(lims[1]), log10(lims[2])
        return 10^(a + f * (b - a))
    end
    return lims[1] + f * (lims[2] - lims[1])
end

"""
    brush_states(manifest) -> Vector{Dict{String, Any}}

Every value a `selects` box can commit on release, in its wire shape, so the player records
every box a reader can draw. Over points, a release is the set of point centres inside the
box (`computeSelection`, frontend/src/selection.ts): each distinct set comes from one choice
of left, right, bottom, and top point among the centres the box can reach, plus the empty
set. Over a grid, a release is one cell window `i0:i1` × `j0:j1` (`cellRange`), so every
window is reachable. A space larger than `BRUSH_STATES_MAX` fails the harvest: shrink the
example or record a clip.
"""
function brush_states(manifest::AbstractDict)
    out = Dict{String, Any}[]
    for L in manifest["layers"]
        haskey(L, "brush") && append!(out, _brush_states(manifest, L))
    end
    return out
end

function _brush_states(manifest::AbstractDict, L)
    target = string(L["id"])
    kind = string(L["kind"])
    t = manifest["transforms"][string(L["axis"])]
    out = Dict{String, Any}[Dict{String, Any}("items" => Any[])]
    if kind == "circles"
        g = haskey(L, "q") ? L["geometry"] ./ L["q"] : L["geometry"]   # quarter px on the wire (#588)
        vx, vy, vw, vh = t["viewport"]
        pts = [(k - 1, Float64(g[3k - 2]), Float64(g[3k - 1])) for k in 1:(length(g) ÷ 3)]
        filter!(p -> vx <= p[2] <= vx + vw && vy <= p[3] <= vy + vh, pts)
        xs = sort!(unique(p[2] for p in pts))
        ys = sort!(unique(p[3] for p in pts))
        seen = Set{Vector{Int}}([Int[]])
        for a in eachindex(xs), b in a:lastindex(xs), c in eachindex(ys), d in c:lastindex(ys)
            inside = Int[p[1] for p in pts if xs[a] <= p[2] <= xs[b] && ys[c] <= p[3] <= ys[d]]
            inside in seen && continue
            push!(seen, inside)
            length(seen) > BRUSH_STATES_MAX && _too_many(target, "point sets")
            push!(out, Dict{String, Any}("items" => Any[Dict{String, Any}("layer" => target, "index" => k) for k in inside]))
        end
    elseif kind == "grid"
        g = L["geometry"]
        xe = Float64.(_field(g, "xedges"))
        ye = Float64.(_field(g, "yedges"))
        nc, nr = Int(_field(g, "ncols")), Int(_field(g, "nrows"))
        # Windows plus the empty box, counted the same way as the point sets.
        (nc * (nc + 1) ÷ 2) * (nr * (nr + 1) ÷ 2) + 1 > BRUSH_STATES_MAX && _too_many(target, "cell windows")
        mid(e, k) = (e[k + 1] + e[k + 2]) / 2
        for i0 in 0:(nc - 1), i1 in i0:(nc - 1), j0 in 0:(nr - 1), j1 in j0:(nr - 1)
            # A box from the centre of cell (i0, j0) to the centre of cell (i1, j1): a release
            # the overlay would actually post for this window. A box on the cell edges would
            # not, since `findBin` gives an interior edge to the lower cell.
            x0, y0 = _invert_axis(t, mid(xe, i0), mid(ye, j0))
            x1, y1 = _invert_axis(t, mid(xe, i1), mid(ye, j1))
            payload = Dict{String, Any}(
                "i0" => i0, "i1" => i1, "j0" => j0, "j1" => j1,
                "xmin" => min(x0, x1), "xmax" => max(x0, x1), "ymin" => min(y0, y1), "ymax" => max(y0, y1),
            )
            push!(out, Dict{String, Any}("items" => Any[Dict{String, Any}("layer" => target, "index" => 0, "payload" => payload)]))
        end
    else
        error("brush target :$target is a $kind layer; the player can only enumerate points and grids")
    end
    return out
end

_too_many(target, what) = error(
    "brush over :$target has more than $BRUSH_STATES_MAX $what, so the player cannot record every box: " *
        "shrink the example, or show this interaction as a recorded clip"
)

"""
    player_states(player, manifest) -> Vector{NamedTuple{(:key, :value)}}

Idle first, then every click from [`discrete_states`](@ref) and every brush release from
[`brush_states`](@ref), then the TOML's hand-listed `[[player.states]]` (axis, threshold,
and bounds positions only). A hand-listed click or brush fails: the harvest already records
it. Each state changes one field: its `value` is the widget's starting value with that
field's envelope in place, and its `key` is that envelope's [`snapshot_key`](@ref). With
`pairs = true` in the TOML, it also returns every click on one field with every click on a
later field, keyed as the two keys joined by `+`. Every setting of the widget's controls
([`control_states`](@ref)) follows, keyed by `state_key` on the controls that moved.
"""
function player_states(player::AbstractDict, manifest::AbstractDict)
    out = NamedTuple{(:key, :value), Tuple{String, Any}}[(; key = "null", value = nothing)]
    seen = Set(["null"])
    init = Dict{String, Any}(string(k) => v for (k, v) in get(manifest, "initial", Dict{String, Any}()))
    whole(f, env) = merge(init, Dict{String, Any}(f => env))
    for v in discrete_states(manifest)
        k = snapshot_key(v)
        k in seen && continue
        push!(seen, k)
        push!(out, (; key = k, value = whole(string(v["layer"]), v)))
    end
    for (f, v) in group_states(manifest)
        k = snapshot_key(v)
        k in seen && continue
        push!(seen, k)
        push!(out, (; key = k, value = whole(f, v)))
    end
    # `pairs = true`: a reader who clicks one plot and then another holds two picks, so
    # record every click on one field with every click on another, keyed the way `keyOf`
    # joins the changed fields (in `keyed` order) with "+".
    if get(player, "pairs", false) === true
        keyed = player_keying(manifest)["keyed"]
        ds = discrete_states(manifest)
        for a in ds, b in ds
            ia = findfirst(==(string(a["layer"])), keyed)
            ib = findfirst(==(string(b["layer"])), keyed)
            (isnothing(ia) || isnothing(ib) || ia >= ib) && continue
            k = snapshot_key(a) * "+" * snapshot_key(b)
            k in seen && continue
            push!(seen, k)
            push!(out, (; key = k, value = merge(init, Dict{String, Any}(keyed[ia] => a, keyed[ib] => b))))
        end
    end
    for L in manifest["layers"]
        haskey(L, "brush") || continue
        for v in _brush_states(manifest, L)
            k = snapshot_key(v)
            k in seen && continue
            push!(seen, k)
            push!(out, (; key = k, value = whole(string(L["id"]), v)))
        end
    end
    # A pick `selected=` seeds can be clicked off: record that field cleared. A control always
    # holds a value.
    for L in manifest["layers"]
        f = string(L["id"])
        (haskey(L, "brush") || string(get(L, "bond", "none")) in (_CONTINUOUS_BONDS..., "control")) && continue
        get(init, f, nothing) === nothing && continue
        k = "null@" * f
        push!(seen, k)
        push!(out, (; key = k, value = whole(f, nothing)))
    end
    # Every setting of the controls, keyed on the controls that moved.
    keying = player_keying(manifest)
    for v in control_states(manifest)
        k = state_key(keying, v)
        k in seen && continue
        push!(seen, k)
        push!(out, (; key = k, value = v))
    end
    clicks = copy(seen)
    for row in get(player, "states", Any[])
        v = js_shape_from_toml(row)
        v === nothing && error("player TOML lists an idle state; idle is always recorded")
        v isa AbstractDict && haskey(v, "items") && error(
            "player TOML lists a brush ($(snapshot_key(v))); brushes are enumerated by `brush_states`, so drop that row"
        )
        k = snapshot_key(v)
        k in clicks && error("player TOML lists $k, a click the harvest already records; drop that row")
        k in seen && error(
            "player TOML lists $k twice: an axis, threshold, or bounds key drops its value, so such a layer " *
                "can list one position only"
        )
        push!(seen, k)
        push!(out, (; key = k, value = whole(string(v["layer"]), v)))
    end
    check_reachable(player, manifest, [r.key for r in out])
    return out
end

# Bonds whose value is a position, not a listed mark: the harvest can record at most the
# positions a TOML hand-lists, so a reader's click or drag almost never lands on one.
const _CONTINUOUS_BONDS = ("axis", "colorbar", "threshold", "bounds")

"""
    check_reachable(player, manifest, keys)

Fail the harvest when a reader can do something in the player that no recording answers,
so the page would silently not update. Clicks and brushes are enumerated, so this is about
positions: a layer that commits one (axis, colorbar, threshold, bounds box) with no listed
state must run with `chip = false`, and its page must say that clicks need a live notebook.
"""
function check_reachable(player::AbstractDict, manifest::AbstractDict, keys)
    get(player, "chip", true) === false && return nothing
    keyed = Set(player_keying(manifest)["keyed"])
    for L in manifest["layers"]
        string(get(L, "bond", "none")) in _CONTINUOUS_BONDS || continue
        id = string(L["id"])
        id in keyed || continue
        any(k -> startswith(k, id * ":"), keys) && continue
        error(
            "layer :$id commits a position the player cannot record, and the chip says clicks are simulated: " *
                "set `chip = false` and say on the page that clicks need a live notebook"
        )
    end
    return nothing
end

"""
    changing_cells(states) -> states

Each state's cells without the ones that are the same in every state, such as a second
widget that doesn't use the bond. The page already shows those, and the player leaves a cell
it has no snapshot for as it is, so a notebook can hold several widgets and stay small.
"""
function changing_cells(states::AbstractVector{<:AbstractDict})
    isempty(states) && return states
    same = Set(id for (id, v) in first(states) if all(st -> haskey(st, id) && json_write(jsonable(st[id])) == json_write(jsonable(v)), states))
    return [filter(p -> !(first(p) in same), st) for st in states]
end

"""
    snapshot_table(keyed) -> (table, extra_bytes)

`keyed` is `key => snapshot` pairs, idle (`"null"`) first. Identical snapshots are stored
once: a plot below the widget that reads only part of the bond (a legend, a cluster)
repeats itself across many clicks. `table` is `{snaps, keys}` with `keys[key]` a 0-based
index into `snaps`. `extra_bytes` is what the table ships beyond the idle snapshot.
"""
function snapshot_table(keyed; manifest = nothing)
    snaps = Any[]
    index = Dict{String, Int}()
    keys = Dict{String, Int}()
    for (k, snap) in keyed
        s = json_write(jsonable(snap))
        i = get!(index, s) do
            push!(snaps, snap)
            length(snaps) - 1
        end
        # A value that keys the same as an earlier one (a control moved back to its start keys
        # "null") would show that one's cells anyway: the first stays.
        haskey(keys, k) || (keys[k] = i)
    end
    idle = sizeof(json_write(jsonable(first(snaps))))
    extra = sizeof(json_write(jsonable(snaps))) - idle + sizeof(json_write(keys))
    table = Dict{String, Any}("snaps" => snaps, "keys" => keys)
    manifest === nothing || merge!(table, player_keying(manifest))
    return table, extra
end

# The notebook a reader downloads: the embed without the player's TOML cell and without its
# package manifest, which points Masque at this checkout. Pluto resolves the registered
# packages instead.
function download_notebook(src::AbstractString)
    out = src
    for marker in ("PLUTO_PLAYER_TOML_CONTENTS", "PLUTO_MANIFEST_TOML_CONTENTS")
        m = match(Regex("# ╔═╡ ([0-9a-f-]{36})\\n$marker = \"\"\".*?\"\"\"\\n\\n", "s"), out)
        m === nothing && continue
        id = m.captures[1]
        out = replace(out, m.match => ""; count = 1)
        out = replace(out, Regex("# (╟─|╠═)$id\\n") => ""; count = 1)
    end
    occursin("PLUTO_PLAYER_TOML_CONTENTS", out) && error("download copy still has the player TOML")
    occursin("PLUTO_MANIFEST_TOML_CONTENTS", out) && error("download copy still has the manifest")
    return out
end

function html_escape(s::AbstractString)
    s = replace(s, '&' => "&amp;")
    s = replace(s, '<' => "&lt;")
    s = replace(s, '>' => "&gt;")
    s = replace(s, '"' => "&quot;")
    return s
end

# Pluto's editor colors tokens with `--cm-color-*`. Static players have no CodeMirror,
# so unfolded source is highlighted into the same classes `highlightjs.css` maps onto
# those variables.
const _JULIA_KEYWORDS = Set{String}(
    [
        "abstract", "baremodule", "begin", "break", "catch", "const", "continue", "do",
        "else", "elseif", "end", "export", "false", "finally", "for", "function", "global",
        "if", "import", "let", "local", "macro", "module", "mutable", "nothing", "primitive",
        "quote", "return", "struct", "true", "try", "type", "using", "where", "while",
    ]
)

function _hljs(class, text)
    return "<span class=\"hljs-$class\">$(html_escape(text))</span>"
end

function _scan_string(code, i, n, q)
    # `i + 2` is a byte offset. A string whose first character is multibyte
    # (`"π"`) makes that index invalid.
    i2 = nextind(code, i)
    i3 = i2 <= n ? nextind(code, i2) : n + 1
    triple = i3 <= n && code[i] == q && code[i2] == q && code[i3] == q
    delim = triple ? q^3 : string(q)
    j = triple ? nextind(code, i3) : i2
    while j <= n
        if code[j] == '\\'
            j = nextind(code, j)
            j <= n && (j = nextind(code, j))
            continue
        end
        if !triple && code[j] == '\n'
            break
        end
        if startswith(SubString(code, j), delim)
            j += ncodeunits(delim)
            break
        end
        j = nextind(code, j)
    end
    return j
end

function _scan_word(code, i, n)
    j = i
    while j <= n
        c = code[j]
        (isletter(c) || isdigit(c) || c == '_' || c == '!') || break
        j = nextind(code, j)
    end
    return j
end

# `:name` is a symbol. `1:n` and `a:b` are ranges, and `::T` is a type assert.
function _colon_is_symbol(code, i, n)
    i < n || return false
    nxt = code[nextind(code, i)]
    (isletter(nxt) || nxt == '_') || return false
    i == 1 && return true
    prev = code[prevind(code, i)]
    prev == ':' && return false
    return !(isletter(prev) || isdigit(prev) || prev in ('_', '!', ')', ']', '}'))
end

function _scan_number(code, i, n)
    j = i
    if code[j] == '.'
        j = nextind(code, j)
    end
    while j <= n
        c = code[j]
        (isdigit(c) || c == '_') || break
        j = nextind(code, j)
    end
    if j <= n && code[j] == '.' && (j == n || code[nextind(code, j)] != '.')
        j = nextind(code, j)
        while j <= n && (isdigit(code[j]) || code[j] == '_')
            j = nextind(code, j)
        end
    end
    if j <= n && (code[j] == 'e' || code[j] == 'E')
        k = nextind(code, j)
        if k <= n && (code[k] == '+' || code[k] == '-')
            k = nextind(code, k)
        end
        if k <= n && isdigit(code[k])
            j = k
            while j <= n && (isdigit(code[j]) || code[j] == '_')
                j = nextind(code, j)
            end
        end
    end
    return j
end

# Highlight a Julia cell the way Pluto's markdown code blocks do: keyword, string,
# comment, number, macro, and symbol spans. Colors come from the Pluto theme.
function highlight_julia_html(code::AbstractString)
    io = IOBuffer()
    i = 1
    n = ncodeunits(code)
    while i <= n
        c = code[i]
        if c == '#'
            j = findnext('\n', code, i)
            j = j === nothing ? n + 1 : j
            write(io, _hljs("comment", code[i:prevind(code, j)]))
            i = j
        elseif c == '"' || c == '\''
            j = _scan_string(code, i, n, c)
            write(io, _hljs("string", code[i:prevind(code, j)]))
            i = j
        elseif c == '@'
            j = _scan_word(code, nextind(code, i), n)
            write(io, _hljs("meta", code[i:prevind(code, j)]))
            i = j
        elseif c == ':' && _colon_is_symbol(code, i, n)
            j = _scan_word(code, nextind(code, i), n)
            write(io, _hljs("symbol", code[i:prevind(code, j)]))
            i = j
        elseif isdigit(c) || (c == '.' && i < n && isdigit(code[nextind(code, i)]))
            j = _scan_number(code, i, n)
            write(io, _hljs("number", code[i:prevind(code, j)]))
            i = j
        elseif isletter(c) || c == '_'
            j = _scan_word(code, i, n)
            word = code[i:prevind(code, j)]
            if word in _JULIA_KEYWORDS
                write(io, _hljs("keyword", word))
            else
                write(io, html_escape(word))
            end
            i = j
        else
            write(io, html_escape(string(c)))
            i = nextind(code, i)
        end
    end
    return String(take!(io))
end

# Cairo widget HTML inlines one `data:image/png;base64,…` on `<img>`. Listed states
# that remount the figure (e.g. a `@bind` cell that changes `alpha`) carry a
# different URL; the player swaps `img.src` so the PNG matches the snapshot.
function png_data_url(html::AbstractString)
    m = match(r"data:image/png;base64,\s*([A-Za-z0-9+/=]+)", html)
    return m === nothing ? nothing : "data:image/png;base64," * m.captures[1]
end

function rewrite_published_to_js(html::AbstractString, published::AbstractDict)
    n = Ref(0)
    rewritten = replace(
        html, GETPUB_RE => function (m)
            id = match(GETPUB_RE, m).captures[1]
            haskey(published, id) || error("published object $id missing from cell")
            n[] += 1
            return json_write(jsonable(published[id]))
        end
    )
    return rewritten, n[]
end

function wrap_scripts_for_static(html::AbstractString)
    return replace(
        html, SCRIPT_RE => function (m)
            mm = match(SCRIPT_RE, m)
            attrs, body = mm.captures
            occursin("src=", attrs) && return m
            return string(
                "<script", attrs, ">\n",
                "{\n",
                "const currentScript = document.currentScript;\n",
                "const invalidation = new Promise(() => {});\n",
                body, "\n",
                "if (typeof manifest !== \"undefined\" && currentScript && currentScript.parentElement) {\n",
                "  currentScript.parentElement.masqueManifest = manifest;\n",
                "}\n",
                "}\n",
                "</script>",
            )
        end
    )
end

function extract_json_object(s::AbstractString, start::Int)
    i = start
    n = ncodeunits(s)
    while i <= n && s[i] != '{'
        i = nextind(s, i)
    end
    i > n && error("no JSON object at $start")
    depth = 0
    in_str = false
    esc = false
    j = i
    while j <= n
        c = s[j]
        if in_str
            if esc
                esc = false
            elseif c == '\\'
                esc = true
            elseif c == '"'
                in_str = false
            end
        elseif c == '"'
            in_str = true
        elseif c == '{'
            depth += 1
        elseif c == '}'
            depth -= 1
            depth == 0 && return (SubString(s, i, j), i, j)
        end
        j = nextind(s, j)
    end
    return error("unterminated JSON object")
end

# Put the `snapshot_table` on the same manifest object the overlay mounts, not a
# side-channel SNAPSHOTS table. Lookup is still host.value (overlay's existing bond).
function inject_manifest_snapshots(html::AbstractString, snapshots)
    needle = "const manifest = "
    start = findfirst(needle, html)
    start === nothing && error("no inlined manifest to attach snapshots")
    json, j0, j1 = extract_json_object(html, last(start))
    obj = json_read(String(json))
    obj["snapshots"] = jsonable(snapshots)
    # A snapshot can be another widget, whose HTML contains `</script>`. Inside this
    # script element that sequence ends the tag, so escape every `<`.
    payload = replace(json_write(obj), "<" => "\\u003c")
    return html[1:(j0 - 1)] * payload * html[(j1 + 1):end]
end

# Files every Pluto-export player loads instead of carrying its own copy: the overlay script,
# each picture, and each recorded state's cells. Named by content, so a file two states or two
# players share is written and downloaded once, and the browser caches it across pages.
const SHARED_DIR = "shared"

function write_shared(dir::AbstractString, bytes::AbstractVector{UInt8}, ext::AbstractString)
    name = bytes2hex(sha1(bytes))[1:20] * ext
    path = joinpath(dir, SHARED_DIR, name)
    isfile(path) || (mkpath(dirname(path)); write(path, bytes))
    return SHARED_DIR * "/" * name
end

# CairoMakie's own `text/html` output puts a space after the comma.
const DATA_IMAGE_RE = r"data:image/(png|jpeg|gif|webp);base64,\s*([A-Za-z0-9+/=]+)"

# A cell's HTML without the overlay script (the page loads it once) and with each inlined
# picture written to `shared/` and named by its path there, relative to the player's page.
function externalize_html(html::AbstractString, dir::AbstractString; overlay::AbstractString)
    html = replace(html, overlay => "")
    return replace(
        html, DATA_IMAGE_RE => function (m)
            mm = match(DATA_IMAGE_RE, m)
            ext = mm.captures[1] == "jpeg" ? ".jpg" : "." * mm.captures[1]
            return write_shared(dir, base64decode(mm.captures[2]), ext)
        end
    )
end

# Every string in a recorded state (a Pluto cell payload, a static player's cell HTML, a
# remounted picture), with the overlay script and pictures moved out as in `externalize_html`.
# Every string, not only HTML bodies, on purpose: Pluto tree leaves hold rich HTML too, and a
# cell printing a `data:image` URL as text is not something the docs embeds do.
externalize_strings(x::AbstractString, dir; overlay) = externalize_html(x, dir; overlay)
externalize_strings(x::AbstractDict, dir; overlay) =
    Dict{String, Any}(string(k) => externalize_strings(v, dir; overlay) for (k, v) in x)
externalize_strings(x::AbstractVector, dir; overlay) = Any[externalize_strings(v, dir; overlay) for v in x]
externalize_strings(x, dir; overlay) = x

# The table a page ships: each state's cells become a file under `shared/`, fetched when the
# reader reaches that state, and `snaps` lists those files.
function externalize_table(table::AbstractDict, dir::AbstractString; overlay::AbstractString)
    snaps = String[
        write_shared(dir, Vector{UInt8}(json_write(jsonable(externalize_strings(s, dir; overlay)))), ".json")
            for s in table["snaps"]
    ]
    return merge(table, Dict{String, Any}("snaps" => snaps))
end

# The same MathJax build and settings Pluto loads on every notebook page
# (`frontend/common/SetupMathJax.js`), so a LaTeX axis label typesets in a docs player's tooltip
# as it does in Pluto. Loaded only on a player whose widget has such a label (`needs_mathjax`).
# Keep the page typeset on: with `fontCache: "global"`, MathJax puts its glyphs on the page only
# when it typesets the page.
const MATHJAX_HEAD = raw"""
<script>
window.MathJax = {
  options: { ignoreHtmlClass: "no-MαθJax", processHtmlClass: "tex" },
  tex: { inlineMath: [["$", "$"], ["\\(", "\\)"]] },
  svg: { fontCache: "global" },
};
</script>
<script defer src="https://cdn.jsdelivr.net/npm/mathjax@3.2.2/es5/tex-svg-full.js"></script>"""

# Whether a widget's manifest names a coordinate with LaTeX (`CoordFormat.tex`).
function needs_mathjax(manifest::AbstractDict)
    ts = get(manifest, "transforms", nothing)
    ts === nothing && return false
    return any(values(ts isa AbstractDict ? ts : Dict(enumerate(ts)))) do t
        t isa AbstractDict && any(get(t, k, nothing) isa AbstractDict && haskey(t[k], "tex") for k in ("xfmt", "yfmt", "zfmt"))
    end
end
