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

# ╔═╡ a1b2c3d4-0007-4000-8000-000000000101
using Masque, CairoMakie

# ╔═╡ a1b2c3d4-0007-4000-8000-000000000110
md"""
Six points start selected. Each keeps its color and gets a thin outline, and the other points fade. Click more points, or drag a box, and see the outline go when two picks sit close together.
"""

# ╔═╡ a1b2c3d4-0007-4000-8000-000000000111
begin
    # Six clusters of points around a ring.
    k, n = 6, 200
    centers = [(3cos(2π * c / k), 3sin(2π * c / k)) for c in 1:k]
    cluster = repeat(1:k; inner = n)
    j = repeat(1:n; outer = k)
    r = @. 1.2 * sqrt(j / n) * (1 + 0.25sin(7j))
    θ = @. 2.39996j + 0.4cos(3j)
    x = @. first(centers[cluster]) + r * cos(θ)
    y = @. last(centers[cluster]) + r * sin(θ)
    fig = Figure(size = (520, 460))
    ax = Axis(fig[1, 1]; aspect = DataAspect())
    s = scatter!(
        ax, x, y;
        color = cluster,
        colormap = :tab10,
        colorrange = (1, 10),
        markersize = 8,
    )
    pts = interactables(s; select = :many)
    nothing
end

# ╔═╡ a1b2c3d4-0007-4000-8000-000000000112
md"""
`select = :many` lets a click add a point, and `selected` names the points to start with, one in each cluster.
"""

# ╔═╡ a1b2c3d4-0007-4000-8000-000000000113
@bind sel masque(fig, pts; selected = [c * n - 190 for c in 1:k])

# ╔═╡ 00000000-0000-0000-0000-000000000001
PLUTO_PROJECT_TOML_CONTENTS = """
[deps]
CairoMakie = "13f3f980-e62b-5c42-98c6-ff1f3baf88f0"
Masque = "82b01fb5-7eeb-4559-83ea-8d75f85d4328"
"""

# ╔═╡ Cell order:
# ╠═a1b2c3d4-0007-4000-8000-000000000101
# ╟─a1b2c3d4-0007-4000-8000-000000000110
# ╠═a1b2c3d4-0007-4000-8000-000000000111
# ╟─a1b2c3d4-0007-4000-8000-000000000112
# ╠═a1b2c3d4-0007-4000-8000-000000000113
# ╟─00000000-0000-0000-0000-000000000001
