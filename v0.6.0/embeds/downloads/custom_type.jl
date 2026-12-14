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

# ╔═╡ c17e0000-0000-4000-8000-000000000001
using Masque, CairoMakie

# ╔═╡ c17e0000-0000-4000-8000-000000000002
md"""
Click a city. The click returns a `CityPick`, a type the notebook defines, and the last cell shows it.
"""

# ╔═╡ c17e0000-0000-4000-8000-000000000003
begin
    struct CityPick <: InteractionEvent
        layer::Symbol
        index::Int
        city::String
        pop::Int
    end

    struct Cities <: AbstractInteractable
        ax
        pts
        rows
        id::Symbol
    end

    Masque.bondtype(::Cities) = CityPick

    function Masque.hitlayers(i::Cities, ctx)
        geom = Float64[]
        for p in i.pts
            q = data_to_image_px(ctx, i.ax, p)
            r = 8 * ctx.scaling
            push!(geom, q[1], q[2], r)
        end
        return [
            HitLayer(
                i.id,
                :circles,
                geom,
                Vector{Any}(i.rows),
                Masque.axis_id(ctx, i.ax),
                (:click, :hover),
            ),
        ]
    end

    function Masque.transform_bond(i::Cities, layer::HitLayer, index, js_payload)
        row = i.rows[index]
        return CityPick(i.id, index, row.city, row.pop)
    end
end

# ╔═╡ c17e0000-0000-4000-8000-000000000004
begin
    fig = Figure(size = (560, 360))
    ax = Axis(fig[1, 1]; xlabel = "lon", ylabel = "lat")
    rows = [
        (; city = "Tokyo", pop = 37),
        (; city = "Delhi", pop = 32),
        (; city = "Shanghai", pop = 27),
    ]
    pts = [(139.7, 35.7), (77.2, 28.6), (121.5, 31.2)]
    scatter!(ax, [139.7, 77.2, 121.5], [35.7, 28.6, 31.2]; markersize = 16)
    cities = Cities(ax, pts, rows, :cities)
    nothing
end

# ╔═╡ c17e0000-0000-4000-8000-000000000005
md"""
`auto = false` leaves out the layer `masque` would add for the scatter itself, so a click on a city reaches `cities` and returns a `CityPick`. `bind = cities` makes the value that `CityPick`, or `nothing` before the first click.
"""

# ╔═╡ c17e0000-0000-4000-8000-000000000006
@bind pick masque(fig, cities; auto = false, bind = cities)

# ╔═╡ c17e0000-0000-4000-8000-000000000007
isnothing(pick) ? "click a city" : pick

# ╔═╡ 00000000-0000-0000-0000-000000000001
PLUTO_PROJECT_TOML_CONTENTS = """
[deps]
CairoMakie = "13f3f980-e62b-5c42-98c6-ff1f3baf88f0"
Masque = "82b01fb5-7eeb-4559-83ea-8d75f85d4328"
"""

# ╔═╡ Cell order:
# ╠═c17e0000-0000-4000-8000-000000000001
# ╟─c17e0000-0000-4000-8000-000000000002
# ╠═c17e0000-0000-4000-8000-000000000003
# ╠═c17e0000-0000-4000-8000-000000000004
# ╟─c17e0000-0000-4000-8000-000000000005
# ╠═c17e0000-0000-4000-8000-000000000006
# ╠═c17e0000-0000-4000-8000-000000000007
# ╟─00000000-0000-0000-0000-000000000001
