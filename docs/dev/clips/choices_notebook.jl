### A Pluto.jl notebook ###
# v1.0.3

using Markdown
using InteractiveUtils

# This Pluto notebook uses @bind for interactivity. When running this notebook outside of Pluto, the following 'mock version' of @bind gives bound variables a default value (instead of an error).
macro bind(def, element)
    #! format: off
    return quote
        local iv = try Base.loaded_modules[Base.PkgId(Base.UUID("6e696c72-6542-2067-7265-42206c756150"), "AbstractPlutoDingetjes")].Bonds.initial_value catch; b -> missing; end
        local el = $(esc(element))
        global $(esc(def)) = Core.applicable(Base.get, el) ? Base.get(el) : iv(el)
        el
    end
    #! format: on
end

# ╔═╡ c1d50023-0001-4000-8000-000000000001
begin
    import Pkg
    dev = get(ENV, "MASQUE_DEV_ENV", "")
    if !isempty(dev)
        Pkg.activate(dev)
    else
        Pkg.activate(; temp = true)
        Pkg.add(["CairoMakie", "JSON3"])
        Pkg.develop(path = joinpath(@__DIR__, "..", "..", ".."))
        Pkg.instantiate()
    end
    using Masque
    using CairoMakie
    import JSON3
end

# ╔═╡ c1d50023-0001-4000-8000-000000000002
begin
    xs = 1:20
    fig = Figure(size = (560, 380))
    ax = Axis(fig[1, 1]; title = "pick a scale, tick the series")
    plots = [lines!(ax, xs, k .* xs; label = name) for (k, name) in enumerate(["a", "b", "c"])]
    scale = RadioGroup(
        fig[1, 2];
        options = ["linear", ("sqrt", sqrt), ("log", log1p)],
        tellheight = false,
    )
    series = CheckboxGroup(
        fig[2, 1];
        options = ["a", "b", "c"],
        default = ["a", "b"],
        orientation = :horizontal,
        tellwidth = false,
    )
    # Redraw from the controls: the radio group's scale, and only the ticked series.
    function redraw(state)
        f = state.scale == "linear" ? identity : state.scale
        for (k, (p, name)) in enumerate(zip(plots, ["a", "b", "c"]))
            update!(p, xs, f.(k .* xs); visible = name in state.series)
        end
        reset_limits!(ax)
        return
    end
    redraw((scale = "linear", series = ["a", "b"]))
    wid = masque(fig, (; scale, series); onchange = redraw)
end;

# ╔═╡ c1d50023-0001-4000-8000-000000000003
@bind opts wid

# ╔═╡ c1d50023-0001-4000-8000-000000000004
Base.Text("opts.scale  = $(opts.scale)\nopts.series = $(repr(opts.series))")

# ╔═╡ c1d50023-0001-4000-8000-000000000005
HTML(
    "<span id=\"clip_manifest\" style=\"display:none\">" *
        JSON3.write((; width = wid.manifest["width"], height = wid.manifest["height"], layers = wid.manifest["layers"], transforms = wid.manifest["transforms"])) *
        "</span>"
)

# ╔═╡ Cell order:
# ╠═c1d50023-0001-4000-8000-000000000001
# ╠═c1d50023-0001-4000-8000-000000000002
# ╠═c1d50023-0001-4000-8000-000000000003
# ╠═c1d50023-0001-4000-8000-000000000004
# ╠═c1d50023-0001-4000-8000-000000000005
