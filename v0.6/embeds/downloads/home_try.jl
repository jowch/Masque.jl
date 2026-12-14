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

# ╔═╡ c0ffee01-0001-4000-8000-000000000001
using CairoMakie, Masque

# ╔═╡ c0ffee01-0001-4000-8000-000000000002
begin
    sugar = [10.4, 12.2, 8.0, 16.3, 2.5, 13.7]
    kcal = [52, 89, 50, 69, 29, 60]
    fruit = [
        (name = "apple",),
        (name = "banana",),
        (name = "cherry",),
        (name = "grape",),
        (name = "lemon",),
        (name = "mango",),
    ]
    fig = Figure(size = (560, 340))
    ax = Axis(fig[1, 1]; xlabel = "Sugar (g)", ylabel = "Calories (kcal)")
    s = scatter!(ax, sugar, kcal; markersize = 18)
    nothing
end

# ╔═╡ c0ffee01-0001-4000-8000-000000000009
md"""
Hover over a fruit to see its name, sugar and calories. Click it, and the last cell, which uses `sel`, responds.
"""

# ╔═╡ c0ffee01-0001-4000-8000-000000000003
@bind sel masque(fig, interactables(s; payloads = fruit))

# ╔═╡ c0ffee01-0001-4000-8000-000000000004
if isnothing(sel.scatter)
    "Click a fruit"
else
    "The $(sel.scatter.name) has $(kcal[sel.scatter]) kcal per 100 g"
end

# ╔═╡ 00000000-0000-0000-0000-000000000001
PLUTO_PROJECT_TOML_CONTENTS = """
[deps]
CairoMakie = "13f3f980-e62b-5c42-98c6-ff1f3baf88f0"
Masque = "82b01fb5-7eeb-4559-83ea-8d75f85d4328"
"""

# ╔═╡ Cell order:
# ╠═c0ffee01-0001-4000-8000-000000000001
# ╠═c0ffee01-0001-4000-8000-000000000002
# ╟─c0ffee01-0001-4000-8000-000000000009
# ╠═c0ffee01-0001-4000-8000-000000000003
# ╠═c0ffee01-0001-4000-8000-000000000004
# ╟─00000000-0000-0000-0000-000000000001
