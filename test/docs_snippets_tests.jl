# The `julia` code blocks in the user docs and the README never run: only the publish page's
# `@example` blocks and the embed notebooks execute in the docs build (#670). Most depend on
# variables an earlier block set, so running them is out of reach; this checks what can drift
# without running them. Every block must parse, every function or macro a block calls must
# exist (in Masque, Makie, Base, or the page itself), and every keyword passed to a Masque
# function or type must be one it takes.
using Test
using Masque
using CairoMakie

const _DOCS_ROOT = normpath(joinpath(@__DIR__, ".."))

# Names a snippet may use that come from neither Masque, Makie nor a standard library: Pluto
# and PlutoUI, which the docs run in, packages a page uses for one example (none of them is a
# test dependency), and recipes a page defines in an embed rather than a `julia` block.
const _SNIPPET_EXTERNAL = Set(
    [
        Symbol("@bind"), Symbol("@htl"), Symbol("@md_str"),  # Pluto, PlutoUI, HypertextLiteral
        :Slider, :Select, :CheckBox, :TextField,             # PlutoUI widgets
        :DataFrame, :nrow, :eachrow,                         # DataFrames
        :set_preferences!,                                   # Preferences
        :label_components,                                   # ImageMorphology
        :makedocs, :deploydocs,                              # Documenter
        :dumbbell!, :Dumbbell, :MyPlot,                      # recipes the pages define
    ],
)

"""
    _julia_blocks(path) -> Vector{Tuple{Int, String}}

The fenced ```` ```julia ```` blocks of a Markdown file, each with the line its code starts on.
Blocks indented under a list item lose that indent.
"""
function _julia_blocks(path)
    blocks = Tuple{Int, String}[]
    lines = readlines(path)
    i = 1
    while i <= length(lines)
        m = match(r"^(\s*)```julia\s*$", lines[i])
        if m === nothing
            i += 1
            continue
        end
        indent = length(m.captures[1])
        start = i + 1
        j = start
        while j <= length(lines) && !occursin(r"^\s*```\s*$", lines[j])
            j += 1
        end
        body = [chop(l; head = min(indent, length(l) - length(lstrip(l))), tail = 0) for l in lines[start:(j - 1)]]
        push!(blocks, (start, join(body, "\n")))
        i = j + 1
    end
    return blocks
end

_snippet_files() = vcat(
    [joinpath(_DOCS_ROOT, "README.md")],
    sort!(
        [
            joinpath(dir, f) for (dir, _, files) in walkdir(joinpath(_DOCS_ROOT, "docs", "src"))
                for f in files if endswith(f, ".md")
        ],
    ),
)

# Every expression in `ex`, depth first.
function _walk(f, ex)
    f(ex)
    ex isa Expr && foreach(a -> _walk(f, a), ex.args)
    return nothing
end

# The plain names a binding form introduces: `x`, `(a, b)`, `x::T`, `x = default`, `xs...`.
_bound(ex::Symbol) = Symbol[ex]
function _bound(ex::Expr)
    ex.head in (:tuple, :parameters, :vect) && return reduce(vcat, map(_bound, ex.args); init = Symbol[])
    ex.head in (:(::), :kw, :(=), :..., :macrocall) && !isempty(ex.args) &&
        return _bound(ex.args[ex.head === :macrocall ? end : 1])
    ex.head === :call && return vcat(_bound(ex.args[1]), reduce(vcat, map(_bound, ex.args[2:end]); init = Symbol[]))
    ex.head in (:where, :<:) && return _bound(ex.args[1])
    ex.head === :curly && return _bound(ex.args[1])
    return Symbol[]
end
_bound(_) = Symbol[]

# The names a page defines anywhere: assignments, functions, arguments, loop variables,
# `@bind` targets, types. One block often uses a name another block on the page sets.
function _page_names(exprs)
    names = Set{Symbol}()
    for ex in exprs
        _walk(ex) do e
            e isa Expr || return
            if e.head === :struct
                union!(names, _bound(e.args[2]))
            elseif e.head in (:(=), :function, :(->), :const, :local, :global, :let, :abstract, :macro)
                union!(names, _bound(e.args[1]))
            elseif e.head === :for || e.head === :generator || e.head === :filter
                for a in (e.head === :for ? e.args[1:1] : e.args[2:end])
                    a isa Expr && a.head === :block ? foreach(b -> union!(names, _bound(b)), a.args) : union!(names, _bound(a))
                end
            elseif e.head === :do
                union!(names, _bound(e.args[2]))
            elseif e.head === :macrocall && e.args[1] === Symbol("@bind") && length(e.args) >= 3
                union!(names, _bound(e.args[3]))
            end
        end
    end
    return names
end

const _SNIPPET_SANDBOX = let m = Module(:DocsSnippetSandbox)
    Core.eval(m, :(using Masque, CairoMakie, LinearAlgebra, Statistics, Dates, Random))
    m
end

_known(name::Symbol, page) =
    name in page || name in _SNIPPET_EXTERNAL || isdefined(_SNIPPET_SANDBOX, name)

# A callee as the object it names in Masque, or `nothing` for one Masque doesn't own.
function _masque_callee(f)
    obj = if f isa Symbol
        isdefined(Masque, f) ? getfield(Masque, f) : nothing
    elseif f isa Expr && f.head === :. && length(f.args) == 2 && f.args[1] === :Masque && f.args[2] isa QuoteNode
        isdefined(Masque, f.args[2].value) ? getfield(Masque, f.args[2].value) : nothing
    else
        nothing
    end
    obj === nothing && return nothing
    (obj isa Function || obj isa Type) || return nothing
    owner = obj isa Type ? parentmodule(obj) : parentmodule(typeof(obj))
    Base.moduleroot(owner) === Masque || return nothing  # also `Masque.Choices`
    return obj
end

_declared(f) = reduce(vcat, (Base.kwarg_decl(m) for m in methods(f)); init = Symbol[])
_slurps(f) = any(k -> endswith(string(k), "..."), _declared(f))

# The keywords a Masque function or type takes. A method that slurps (`kwargs...`) passes
# them on: `masque` checks its own against `_MASQUE_KWARGS`, and `interactables` and the
# interactable types hand them to a type's constructor, which one depends on the plot, so
# those take the keywords of any interactable type.
const _INTERACTABLE_KWARGS = let ks = Set{Symbol}(Masque._PLOT_KWARGS)
    for n in names(Masque)
        T = getfield(Masque, n)
        T isa Type && T <: Masque.AbstractInteractable && union!(ks, _declared(T))
    end
    union!(ks, _declared(Masque.interactables))
    ks
end

function _accepted_kwargs(f)
    # A block (`RadioGroup`) takes its Makie attributes.
    f isa Type && f <: Makie.Block && return Set{Symbol}([_declared(f); collect(Makie.attribute_names(f))])
    f === Masque.masque && return Set{Symbol}([_declared(f); collect(Masque._MASQUE_KWARGS)])
    _slurps(f) || return Set{Symbol}(_declared(f))
    # This is a superset: a keyword passes if any interactable type takes it, so renaming one
    # that several types share (`select`) still passes for `interactables(p; select = …)`. A
    # direct constructor call is checked against that type's own keywords.
    return Set{Symbol}([_declared(f); collect(_INTERACTABLE_KWARGS)])
end

# The keywords passed in a call, each with its value (`nothing` for `f(; x)`), leaving out
# splats (`kw...`), which can't be checked.
function _call_kwargs(ex::Expr)
    ks = Pair{Symbol, Any}[]
    for a in ex.args[2:end]
        if a isa Expr && a.head === :kw && a.args[1] isa Symbol
            push!(ks, a.args[1] => a.args[2])
        elseif a isa Expr && a.head === :parameters
            for p in a.args
                if p isa Expr && p.head === :kw && p.args[1] isa Symbol
                    push!(ks, p.args[1] => p.args[2])
                elseif p isa Symbol  # `f(; x)` passes `x = x`
                    push!(ks, p => nothing)
                end
            end
        end
    end
    return filter(kv -> !endswith(string(first(kv)), "..."), ks)
end

# The keys of a NamedTuple literal, `(; a = 1, b)` or `(a = 1,)`; empty for anything else.
function _namedtuple_keys(ex)
    ex isa Expr && ex.head === :tuple || return Symbol[]
    items = isempty(ex.args) ? Any[] :
        ex.args[1] isa Expr && ex.args[1].head === :parameters ? ex.args[1].args : ex.args
    return Symbol[
        it isa Symbol ? it : it.args[1] for it in items
            if it isa Symbol || (it isa Expr && it.head in (:(=), :kw) && it.args[1] isa Symbol)
    ]
end

# `masque`'s style keywords take a NamedTuple whose keys are API too (renamed in 0.3).
const _STYLE_KEYS = Dict(
    :tooltipstyle => keys(Masque._TOOLTIP_STYLE_KEYS),
    :overlaystyle => keys(Masque._OVERLAY_STYLE_KEYS),
)

# The type names in a type position (`x::T`, `T <: S`, `isa(x, T)`, `Vector{T}`).
function _type_names(e::Expr)
    ts = if e.head === :(::)
        e.args[end:end]
    elseif e.head === :<: || (e.head === :call && e.args[1] in (:isa, :<:))
        e.args[end:end]
    elseif e.head === :curly
        e.args
    else
        Any[]
    end
    return [t for t in ts if t isa Symbol && isuppercase(first(string(t)))]
end

function _check_snippet(ex, page, loc)
    problems = String[]
    _walk(ex) do e
        e isa Expr || return
        for t in _type_names(e)
            _known(t, page) || push!(problems, "$loc: type `$t` is not defined in Masque, Makie or Base")
        end
        if e.head === :. && length(e.args) == 2 && e.args[1] === :Masque && e.args[2] isa QuoteNode
            n = e.args[2].value
            isdefined(Masque, n) || push!(problems, "$loc: `Masque.$n` does not exist")
        elseif e.head === :macrocall && e.args[1] isa Symbol
            n = e.args[1]
            _known(n, page) || push!(problems, "$loc: macro `$n` is not defined")
        elseif e.head === :call
            f = e.args[1]
            if f isa Symbol && !Base.isoperator(f) && !_known(f, page)
                push!(problems, "$loc: `$f` is not defined in Masque, Makie or Base")
            end
            obj = _masque_callee(f)
            if obj !== nothing
                ok = _accepted_kwargs(obj)
                for (k, v) in _call_kwargs(e)
                    k in ok || push!(problems, "$loc: `$(e.args[1])` takes no keyword `$k`")
                    obj === Masque.masque && haskey(_STYLE_KEYS, k) || continue
                    for sk in _namedtuple_keys(v)
                        sk in _STYLE_KEYS[k] || push!(problems, "$loc: `$k` has no key `$sk`")
                    end
                end
            end
        end
    end
    return problems
end

@testset "docs snippets match the API" begin
    nblocks = 0
    for file in _snippet_files()
        rel = relpath(file, _DOCS_ROOT)
        parsed = Tuple{String, Any}[]
        for (line, code) in _julia_blocks(file)
            nblocks += 1
            loc = "$rel:$line"
            # `...` standing for code left out, as in `f(a, ...)` or `[(x, y), ...]`, isn't
            # Julia; a splat (`xs...`) follows a name or a bracket and stays.
            code = replace(code, r"(?<![\w)\]}])\.\.\." => "nothing")
            ex = Meta.parseall(code; filename = loc)
            err = Ref{Any}(nothing)
            _walk(ex) do e
                e isa Expr && e.head in (:error, :incomplete) && err[] === nothing && (err[] = e)
            end
            if err[] !== nothing
                @error "docs snippet does not parse" loc err[]
                @test err[] === nothing
                continue
            end
            push!(parsed, (loc, ex))
        end
        page = _page_names(last.(parsed))
        for (loc, ex) in parsed
            problems = _check_snippet(ex, page, loc)
            for p in problems
                @error p
            end
            @test isempty(problems)
        end
    end
    @test nblocks > 100  # the walk found the docs (about 130 blocks today)
end
