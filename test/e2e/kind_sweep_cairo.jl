### A Pluto.jl notebook ###
# v0.20.28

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

# ╔═╡ c1000000-0000-0000-0000-000000000001
begin
    import Pkg
    dev = get(ENV, "MASQUE_DEV_ENV", "")
    if !isempty(dev)
        Pkg.activate(dev)
    else
        Pkg.activate(; temp = true)
        Pkg.add(["CairoMakie", "JSON3"])   # before the develop, so Parsers is not downgraded (JSON3 caps it at 2.x)
        Pkg.develop(path = joinpath(@__DIR__, "..", ".."))
        Pkg.instantiate()
    end
    using Masque
    using CairoMakie
    import JSON3
end

# ╔═╡ c1000000-0000-0000-0000-000000000003
include(joinpath(@__DIR__, "kind_sweep_figures.jl"))  # kind-sweep figures v2

# ╔═╡ c1000000-0000-0000-0000-000000000002
md"""
# Kind sweep — `:cairo` (agent live-verify)

One widget per interactable kind. Agents drive this with `test/e2e/kind_sweep.mjs`
and `test/e2e/polish_verify.mjs` (interaction **and** visual). Not a human Try Live notebook.
"""

# ╔═╡ c1000000-0000-0000-0000-000000000004
begin
    sweep = build_kind_sweep()
    nothing
end

# ╔═╡ c1000000-0000-0000-0000-000000000010
@bind ev_scatter sweep.scatter

# ╔═╡ c1000000-0000-0000-0000-000000000011
HTML(
    "<span id=\"out_scatter\">SCATTER=$(sweep_field("scatter", ev_scatter))</span>" *
        "<span id=\"bond_scatter\" style=\"display:none\">$(repr(ev_scatter))</span>" *
        "<span id=\"coords_scatter\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.scatter)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-00000000a548
@bind ev_scatter_low sweep.scatter_low

# ╔═╡ c1000000-0000-0000-0000-00000000a549
HTML(
    "<span id=\"out_scatter_low\">SCATTER_LOW=$(sweep_field("scatter_low", ev_scatter_low))</span>" *
        "<span id=\"bond_scatter_low\" style=\"display:none\">$(repr(ev_scatter_low))</span>" *
        "<span id=\"coords_scatter_low\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.scatter_low)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000012
@bind ev_lines sweep.lines

# ╔═╡ c1000000-0000-0000-0000-000000000013
HTML(
    "<span id=\"out_lines\">LINES=$(sweep_field("lines", ev_lines))</span>" *
        "<span id=\"bond_lines\" style=\"display:none\">$(repr(ev_lines))</span>" *
        "<span id=\"coords_lines\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.lines)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000045
@bind ev_series sweep.series

# ╔═╡ c1000000-0000-0000-0000-000000000046
HTML(
    "<span id=\"out_series\">SERIES=$(sweep_field("series", ev_series))</span>" *
        "<span id=\"bond_series\" style=\"display:none\">$(repr(ev_series))</span>" *
        "<span id=\"coords_series\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.series)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000014
@bind ev_segments sweep.segments

# ╔═╡ c1000000-0000-0000-0000-000000000015
HTML(
    "<span id=\"out_segments\">SEGMENTS=$(sweep_field("segments", ev_segments))</span>" *
        "<span id=\"bond_segments\" style=\"display:none\">$(repr(ev_segments))</span>" *
        "<span id=\"coords_segments\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.segments)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000016
@bind ev_heatmap sweep.heatmap

# ╔═╡ c1000000-0000-0000-0000-000000000017
HTML(
    "<span id=\"out_heatmap\">HEATMAP=$(sweep_field("heatmap", ev_heatmap))</span>" *
        "<span id=\"bond_heatmap\" style=\"display:none\">$(repr(ev_heatmap))</span>" *
        "<span id=\"coords_heatmap\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.heatmap)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000018
@bind ev_image sweep.image

# ╔═╡ c1000000-0000-0000-0000-000000000019
HTML(
    "<span id=\"out_image\">IMAGE=$(sweep_field("image", ev_image))</span>" *
        "<span id=\"bond_image\" style=\"display:none\">$(repr(ev_image))</span>" *
        "<span id=\"coords_image\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.image)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000060
@bind ev_image_rgb sweep.image_rgb

# ╔═╡ c1000000-0000-0000-0000-000000000061
HTML(
    "<span id=\"out_image_rgb\">IMAGE_RGB=$(sweep_field("image_rgb", ev_image_rgb))</span>" *
        "<span id=\"bond_image_rgb\" style=\"display:none\">$(repr(ev_image_rgb))</span>" *
        "<span id=\"coords_image_rgb\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.image_rgb)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-0000000000e3
@bind ev_heatmap_labels sweep.heatmap_labels

# ╔═╡ c1000000-0000-0000-0000-0000000000e4
HTML(
    "<span id=\"out_heatmap_labels\">HEATMAP_LABELS=$(sweep_field("heatmap_labels", ev_heatmap_labels))</span>" *
        "<span id=\"bond_heatmap_labels\" style=\"display:none\">$(repr(ev_heatmap_labels))</span>" *
        "<span id=\"coords_heatmap_labels\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.heatmap_labels)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000020
@bind ev_barplot sweep.barplot

# ╔═╡ c1000000-0000-0000-0000-000000000021
HTML(
    "<span id=\"out_barplot\">BARPLOT=$(sweep_field("barplot", ev_barplot))</span>" *
        "<span id=\"bond_barplot\" style=\"display:none\">$(repr(ev_barplot))</span>" *
        "<span id=\"coords_barplot\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.barplot)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000022
@bind ev_poly sweep.poly

# ╔═╡ c1000000-0000-0000-0000-000000000023
HTML(
    "<span id=\"out_poly\">POLY=$(sweep_field("poly", ev_poly))</span>" *
        "<span id=\"bond_poly\" style=\"display:none\">$(repr(ev_poly))</span>" *
        "<span id=\"coords_poly\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.poly)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000066
@bind ev_regions sweep.regions

# ╔═╡ c1000000-0000-0000-0000-000000000067
HTML(
    "<span id=\"out_regions\">REGIONS=$(sweep_field("regions", ev_regions))</span>" *
        "<span id=\"bond_regions\" style=\"display:none\">$(repr(ev_regions))</span>" *
        "<span id=\"coords_regions\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.regions)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000024
@bind ev_polar sweep.polar

# ╔═╡ c1000000-0000-0000-0000-000000000025
HTML(
    "<span id=\"out_polar\">POLAR=$(sweep_field("polar", ev_polar))</span>" *
        "<span id=\"bond_polar\" style=\"display:none\">$(repr(ev_polar))</span>" *
        "<span id=\"coords_polar\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.polar)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000074
@bind ev_axis_polar sweep.axis_polar

# ╔═╡ c1000000-0000-0000-0000-000000000075
HTML(
    "<span id=\"out_axis_polar\">AXIS_POLAR=$(sweep_field("axis_polar", ev_axis_polar))</span>" *
        "<span id=\"bond_axis_polar\" style=\"display:none\">$(repr(ev_axis_polar))</span>" *
        "<span id=\"coords_axis_polar\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.axis_polar)))</span>" *
        "<span id=\"axes_axis_polar\" style=\"display:none\">$(JSON3.write(sweep.axis_polar.manifest["transforms"]))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000186
@bind ev_tick_units sweep.tick_units

# ╔═╡ c1000000-0000-0000-0000-000000000187
HTML(
    "<span id=\"out_tick_units\">TICK_UNITS=$(sweep_field("tick_units", ev_tick_units))</span>" *
        "<span id=\"bond_tick_units\" style=\"display:none\">$(repr(ev_tick_units))</span>" *
        "<span id=\"coords_tick_units\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.tick_units)))</span>" *
        "<span id=\"axes_tick_units\" style=\"display:none\">$(JSON3.write(sweep.tick_units.manifest["transforms"]))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000036
@bind ev_scatter_dark sweep.scatter_dark

# ╔═╡ c1000000-0000-0000-0000-000000000037
HTML(
    "<span id=\"out_scatter_dark\">SCATTER_DARK=$(sweep_field("scatter_dark", ev_scatter_dark))</span>" *
        "<span id=\"bond_scatter_dark\" style=\"display:none\">$(repr(ev_scatter_dark))</span>" *
        "<span id=\"coords_scatter_dark\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.scatter_dark)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000068
@bind ev_scatter_sizes sweep.scatter_sizes

# ╔═╡ c1000000-0000-0000-0000-000000000069
HTML(
    "<span id=\"out_scatter_sizes\">SCATTER_SIZES=$(sweep_field("scatter_sizes", ev_scatter_sizes))</span>" *
        "<span id=\"bond_scatter_sizes\" style=\"display:none\">$(repr(ev_scatter_sizes))</span>" *
        "<span id=\"coords_scatter_sizes\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.scatter_sizes)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000070
@bind ev_scatter_styled sweep.scatter_styled

# ╔═╡ c1000000-0000-0000-0000-000000000071
HTML(
    "<span id=\"out_scatter_styled\">SCATTER_STYLED=$(sweep_field("scatter_styled", ev_scatter_styled))</span>" *
        "<span id=\"bond_scatter_styled\" style=\"display:none\">$(repr(ev_scatter_styled))</span>" *
        "<span id=\"coords_scatter_styled\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.scatter_styled)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-0000000000e5
@bind ev_fade_pan sweep.fade_pan

# ╔═╡ c1000000-0000-0000-0000-0000000000e6
HTML(
    "<span id=\"out_fade_pan\">FADE_PAN=$(sweep_field("fade_pan", ev_fade_pan))</span>" *
        "<span id=\"bond_fade_pan\" style=\"display:none\">$(repr(ev_fade_pan))</span>" *
        "<span id=\"coords_fade_pan\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.fade_pan)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-0000000000e7
@bind ev_legend_hidden sweep.legend_hidden

# ╔═╡ c1000000-0000-0000-0000-0000000000e8
HTML(
    "<span id=\"out_legend_hidden\">LEGEND_HIDDEN=$(sweep_field("legend_hidden", ev_legend_hidden))</span>" *
        "<span id=\"bond_legend_hidden\" style=\"display:none\">$(repr(ev_legend_hidden))</span>" *
        "<span id=\"coords_legend_hidden\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.legend_hidden)))</span>" *
        "<span id=\"occluders_legend_hidden\" style=\"display:none\">$(JSON3.write(get(sweep.legend_hidden.manifest, "occluders", [])))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-00000000019a
@bind ev_box_hidden sweep.box_hidden

# ╔═╡ c1000000-0000-0000-0000-00000000019b
HTML(
    "<span id=\"out_box_hidden\">BOX_HIDDEN=$(sweep_field("box_hidden", ev_box_hidden))</span>" *
        "<span id=\"coords_box_hidden\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.box_hidden)))</span>" *
        "<span id=\"occluders_box_hidden\" style=\"display:none\">$(JSON3.write(get(sweep.box_hidden.manifest, "occluders", [])))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-00000000019c
@bind ev_box_axes sweep.box_axes

# ╔═╡ c1000000-0000-0000-0000-00000000019d
HTML(
    "<span id=\"out_box_axes\">BOX_AXES=$(sweep_field("box_axes", ev_box_axes))</span>" *
        "<span id=\"coords_box_axes\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.box_axes)))</span>" *
        "<span id=\"occluders_box_axes\" style=\"display:none\">$(JSON3.write(get(sweep.box_axes.manifest, "occluders", [])))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-0000000000e9
@bind ev_hidden_plot sweep.hidden_plot

# ╔═╡ c1000000-0000-0000-0000-0000000000ea
HTML(
    "<span id=\"out_hidden_plot\">HIDDEN_PLOT=$(sweep_field("hidden_plot", ev_hidden_plot))</span>" *
        "<span id=\"bond_hidden_plot\" style=\"display:none\">$(repr(ev_hidden_plot))</span>" *
        "<span id=\"coords_hidden_plot\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.hidden_plot)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000182
@bind ev_added_plot sweep.added_plot

# ╔═╡ c1000000-0000-0000-0000-000000000183
HTML(
    "<span id=\"out_added_plot\">ADDED_PLOT=$(sweep_field("added_plot", ev_added_plot))</span>" *
        "<span id=\"bond_added_plot\" style=\"display:none\">$(repr(ev_added_plot))</span>" *
        "<span id=\"coords_added_plot\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.added_plot)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000072
@bind ev_poly_shapes sweep.poly_shapes

# ╔═╡ c1000000-0000-0000-0000-000000000073
HTML(
    "<span id=\"out_poly_shapes\">POLY_SHAPES=$(sweep_field("poly_shapes", ev_poly_shapes))</span>" *
        "<span id=\"bond_poly_shapes\" style=\"display:none\">$(repr(ev_poly_shapes))</span>" *
        "<span id=\"coords_poly_shapes\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.poly_shapes)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000026
@bind ev_arrows3d sweep.arrows3d

# ╔═╡ c1000000-0000-0000-0000-000000000027
HTML(
    "<span id=\"out_arrows3d\">ARROWS3D=$(sweep_field("arrows3d", ev_arrows3d))</span>" *
        "<span id=\"bond_arrows3d\" style=\"display:none\">$(repr(ev_arrows3d))</span>" *
        "<span id=\"coords_arrows3d\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.arrows3d)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-00000000006c
@bind ev_arrows3d_shared sweep.arrows3d_shared

# ╔═╡ c1000000-0000-0000-0000-00000000006d
HTML(
    "<span id=\"out_arrows3d_shared\">ARROWS3D_SHARED=$(sweep_field("arrows3d_shared", ev_arrows3d_shared))</span>" *
        "<span id=\"bond_arrows3d_shared\" style=\"display:none\">$(repr(ev_arrows3d_shared))</span>" *
        "<span id=\"coords_arrows3d_shared\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.arrows3d_shared)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-0000000000b3
@bind ev_scatterlines3d sweep.scatterlines3d

# ╔═╡ c1000000-0000-0000-0000-0000000000b4
HTML(
    "<span id=\"out_scatterlines3d\">SCATTERLINES3D=$(sweep_field("scatterlines3d", ev_scatterlines3d))</span>" *
        "<span id=\"bond_scatterlines3d\" style=\"display:none\">$(repr(ev_scatterlines3d))</span>" *
        "<span id=\"coords_scatterlines3d\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.scatterlines3d)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000101
@bind ev_scatter3d sweep.scatter3d

# ╔═╡ c1000000-0000-0000-0000-000000000102
HTML(
    "<span id=\"out_scatter3d\">SCATTER3D=$(sweep_field("scatter3d", ev_scatter3d))</span>" *
        "<span id=\"bond_scatter3d\" style=\"display:none\">$(repr(ev_scatter3d))</span>" *
        "<span id=\"coords_scatter3d\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.scatter3d)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000184
@bind ev_scatter3d_data sweep.scatter3d_data

# ╔═╡ c1000000-0000-0000-0000-000000000185
HTML(
    "<span id=\"out_scatter3d_data\">SCATTER3D_DATA=$(sweep_field("scatter3d_data", ev_scatter3d_data))</span>" *
        "<span id=\"bond_scatter3d_data\" style=\"display:none\">$(repr(ev_scatter3d_data))</span>" *
        "<span id=\"coords_scatter3d_data\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.scatter3d_data)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000103
@bind ev_lines3d sweep.lines3d

# ╔═╡ c1000000-0000-0000-0000-000000000104
HTML(
    "<span id=\"out_lines3d\">LINES3D=$(sweep_field("lines3d", ev_lines3d))</span>" *
        "<span id=\"bond_lines3d\" style=\"display:none\">$(repr(ev_lines3d))</span>" *
        "<span id=\"coords_lines3d\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.lines3d)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000105
@bind ev_meshscatter3d sweep.meshscatter3d

# ╔═╡ c1000000-0000-0000-0000-000000000106
HTML(
    "<span id=\"out_meshscatter3d\">MESHSCATTER3D=$(sweep_field("meshscatter3d", ev_meshscatter3d))</span>" *
        "<span id=\"bond_meshscatter3d\" style=\"display:none\">$(repr(ev_meshscatter3d))</span>" *
        "<span id=\"coords_meshscatter3d\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.meshscatter3d)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000107
@bind ev_wireframe3d sweep.wireframe3d

# ╔═╡ c1000000-0000-0000-0000-000000000108
HTML(
    "<span id=\"out_wireframe3d\">WIREFRAME3D=$(sweep_field("wireframe3d", ev_wireframe3d))</span>" *
        "<span id=\"bond_wireframe3d\" style=\"display:none\">$(repr(ev_wireframe3d))</span>" *
        "<span id=\"coords_wireframe3d\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.wireframe3d)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000109
@bind ev_overlap3d sweep.overlap3d

# ╔═╡ c1000000-0000-0000-0000-00000000010a
HTML(
    "<span id=\"out_overlap3d\">OVERLAP3D=$(sweep_field("overlap3d", ev_overlap3d))</span>" *
        "<span id=\"bond_overlap3d\" style=\"display:none\">$(repr(ev_overlap3d))</span>" *
        "<span id=\"coords_overlap3d\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.overlap3d)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000123
@bind ev_surface3d sweep.surface3d

# ╔═╡ c1000000-0000-0000-0000-000000000124
HTML(
    "<span id=\"out_surface3d\">SURFACE3D=$(sweep_field("surface3d", ev_surface3d))</span>" *
        "<span id=\"bond_surface3d\" style=\"display:none\">$(repr(ev_surface3d))</span>" *
        "<span id=\"coords_surface3d\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.surface3d)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-00000000a550
@bind ev_surface3d_low sweep.surface3d_low

# ╔═╡ c1000000-0000-0000-0000-00000000a551
HTML(
    "<span id=\"out_surface3d_low\">SURFACE3D_LOW=$(sweep_field("surface3d_low", ev_surface3d_low))</span>" *
        "<span id=\"bond_surface3d_low\" style=\"display:none\">$(repr(ev_surface3d_low))</span>" *
        "<span id=\"coords_surface3d_low\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.surface3d_low)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000200
@bind ev_surface_polar sweep.surface_polar

# ╔═╡ c1000000-0000-0000-0000-000000000201
HTML(
    "<span id=\"out_surface_polar\">SURFACE_POLAR=$(sweep_field("surface_polar", ev_surface_polar))</span>" *
        "<span id=\"bond_surface_polar\" style=\"display:none\">$(repr(ev_surface_polar))</span>" *
        "<span id=\"coords_surface_polar\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.surface_polar)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000188
@bind ev_surface_sector sweep.surface_sector

# ╔═╡ c1000000-0000-0000-0000-000000000189
HTML(
    "<span id=\"out_surface_sector\">SURFACE_SECTOR=$(sweep_field("surface_sector", ev_surface_sector))</span>" *
        "<span id=\"bond_surface_sector\" style=\"display:none\">$(repr(ev_surface_sector))</span>" *
        "<span id=\"coords_surface_sector\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.surface_sector)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000125
@bind ev_text3d sweep.text3d

# ╔═╡ c1000000-0000-0000-0000-000000000126
HTML(
    "<span id=\"out_text3d\">TEXT3D=$(sweep_field("text3d", ev_text3d))</span>" *
        "<span id=\"bond_text3d\" style=\"display:none\">$(repr(ev_text3d))</span>" *
        "<span id=\"coords_text3d\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.text3d)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-00000000010b
@bind ev_text sweep.text

# ╔═╡ c1000000-0000-0000-0000-00000000010c
HTML(
    "<span id=\"out_text\">TEXT=$(sweep_field("text", ev_text))</span>" *
        "<span id=\"bond_text\" style=\"display:none\">$(repr(ev_text))</span>" *
        "<span id=\"coords_text\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.text)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-00000000014a
@bind ev_scatter_overlap sweep.scatter_overlap

# ╔═╡ c1000000-0000-0000-0000-00000000014b
HTML(
    "<span id=\"out_scatter_overlap\">SCATTER_OVERLAP=$(sweep_field("scatter_overlap", ev_scatter_overlap))</span>" *
        "<span id=\"bond_scatter_overlap\" style=\"display:none\">$(repr(ev_scatter_overlap))</span>" *
        "<span id=\"coords_scatter_overlap\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.scatter_overlap)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-00000000014c
@bind ev_text_overlap sweep.text_overlap

# ╔═╡ c1000000-0000-0000-0000-00000000014d
HTML(
    "<span id=\"out_text_overlap\">TEXT_OVERLAP=$(sweep_field("text_overlap", ev_text_overlap))</span>" *
        "<span id=\"bond_text_overlap\" style=\"display:none\">$(repr(ev_text_overlap))</span>" *
        "<span id=\"coords_text_overlap\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.text_overlap)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000150
@bind ev_poly_overlap sweep.poly_overlap

# ╔═╡ c1000000-0000-0000-0000-000000000151
HTML(
    "<span id=\"out_poly_overlap\">POLY_OVERLAP=$(sweep_field("poly_overlap", ev_poly_overlap))</span>" *
        "<span id=\"bond_poly_overlap\" style=\"display:none\">$(repr(ev_poly_overlap))</span>" *
        "<span id=\"coords_poly_overlap\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.poly_overlap)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-00000000014e
@bind ev_spheres3d sweep.spheres3d

# ╔═╡ c1000000-0000-0000-0000-00000000014f
HTML(
    "<span id=\"out_spheres3d\">SPHERES3D=$(sweep_field("spheres3d", ev_spheres3d))</span>" *
        "<span id=\"bond_spheres3d\" style=\"display:none\">$(repr(ev_spheres3d))</span>" *
        "<span id=\"coords_spheres3d\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.spheres3d)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-00000000010d
@bind ev_datashader sweep.datashader

# ╔═╡ c1000000-0000-0000-0000-00000000010e
HTML(
    "<span id=\"out_datashader\">DATASHADER=$(sweep_field("datashader", ev_datashader))</span>" *
        "<span id=\"bond_datashader\" style=\"display:none\">$(repr(ev_datashader))</span>" *
        "<span id=\"coords_datashader\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.datashader)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-00000000010f
@bind ev_violin sweep.violin

# ╔═╡ c1000000-0000-0000-0000-000000000110
HTML(
    "<span id=\"out_violin\">VIOLIN=$(sweep_field("violin", ev_violin))</span>" *
        "<span id=\"bond_violin\" style=\"display:none\">$(repr(ev_violin))</span>" *
        "<span id=\"coords_violin\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.violin)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000549
@bind ev_violin_h sweep.violin_h

# ╔═╡ c1000000-0000-0000-0000-00000000054a
HTML(
    "<span id=\"out_violin_h\">VIOLIN_H=$(sweep_field("violin_h", ev_violin_h))</span>" *
        "<span id=\"bond_violin_h\" style=\"display:none\">$(repr(ev_violin_h))</span>" *
        "<span id=\"coords_violin_h\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.violin_h)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-00000000054b
@bind ev_raincloud sweep.raincloud

# ╔═╡ c1000000-0000-0000-0000-00000000054c
HTML(
    "<span id=\"out_raincloud\">RAINCLOUD=$(sweep_field("raincloud", ev_raincloud))</span>" *
        "<span id=\"bond_raincloud\" style=\"display:none\">$(repr(ev_raincloud))</span>" *
        "<span id=\"coords_raincloud\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.raincloud)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-00000000054d
@bind ev_boxplot sweep.boxplot

# ╔═╡ c1000000-0000-0000-0000-00000000054e
HTML(
    "<span id=\"out_boxplot\">BOXPLOT=$(sweep_field("boxplot", ev_boxplot))</span>" *
        "<span id=\"bond_boxplot\" style=\"display:none\">$(repr(ev_boxplot))</span>" *
        "<span id=\"coords_boxplot\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.boxplot)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-00000000054f
@bind ev_raincloud_box sweep.raincloud_box

# ╔═╡ c1000000-0000-0000-0000-000000000550
HTML(
    "<span id=\"out_raincloud_box\">RAINCLOUD_BOX=$(sweep_field("raincloud_box", ev_raincloud_box))</span>" *
        "<span id=\"bond_raincloud_box\" style=\"display:none\">$(repr(ev_raincloud_box))</span>" *
        "<span id=\"coords_raincloud_box\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.raincloud_box)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-00000000a638
@bind ev_boxplot_outliers sweep.boxplot_outliers

# ╔═╡ c1000000-0000-0000-0000-00000000a639
HTML(
    "<span id=\"out_boxplot_outliers\">BOXPLOT_OUTLIERS=$(sweep_field("boxplot_outliers", ev_boxplot_outliers))</span>" *
        "<span id=\"bond_boxplot_outliers\" style=\"display:none\">$(repr(ev_boxplot_outliers))</span>" *
        "<span id=\"coords_boxplot_outliers\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.boxplot_outliers)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-00000000a63a
@bind ev_boxplot_whiskers sweep.boxplot_whiskers

# ╔═╡ c1000000-0000-0000-0000-00000000a63b
HTML(
    "<span id=\"out_boxplot_whiskers\">BOXPLOT_WHISKERS=$(sweep_field("boxplot_whiskers", ev_boxplot_whiskers))</span>" *
        "<span id=\"bond_boxplot_whiskers\" style=\"display:none\">$(repr(ev_boxplot_whiskers))</span>" *
        "<span id=\"coords_boxplot_whiskers\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.boxplot_whiskers)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000551
@bind ev_barplot_cat sweep.barplot_cat

# ╔═╡ c1000000-0000-0000-0000-000000000552
HTML(
    "<span id=\"out_barplot_cat\">BARPLOT_CAT=$(sweep_field("barplot_cat", ev_barplot_cat))</span>" *
        "<span id=\"bond_barplot_cat\" style=\"display:none\">$(repr(ev_barplot_cat))</span>" *
        "<span id=\"coords_barplot_cat\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.barplot_cat)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000698
@bind ev_bar_labels sweep.bar_labels

# ╔═╡ c1000000-0000-0000-0000-000000000699
HTML(
    "<span id=\"out_bar_labels\">BAR_LABELS=$(sweep_field("bar_labels", ev_bar_labels))</span>" *
        "<span id=\"bond_bar_labels\" style=\"display:none\">$(repr(ev_bar_labels))</span>" *
        "<span id=\"coords_bar_labels\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.bar_labels)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000624
@bind ev_waterfall_total sweep.waterfall_total

# ╔═╡ c1000000-0000-0000-0000-000000000625
HTML(
    "<span id=\"out_waterfall_total\">WATERFALL_TOTAL=$(sweep_field("waterfall_total", ev_waterfall_total))</span>" *
        "<span id=\"bond_waterfall_total\" style=\"display:none\">$(repr(ev_waterfall_total))</span>" *
        "<span id=\"coords_waterfall_total\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.waterfall_total)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000616
@bind ev_qq_tip sweep.qq_tip

# ╔═╡ c1000000-0000-0000-0000-000000000617
HTML(
    "<span id=\"out_qq_tip\">QQ_TIP=$(sweep_field("qq_tip", ev_qq_tip))</span>" *
        "<span id=\"bond_qq_tip\" style=\"display:none\">$(repr(ev_qq_tip))</span>" *
        "<span id=\"coords_qq_tip\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.qq_tip)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000111
@bind ev_stairs sweep.stairs

# ╔═╡ c1000000-0000-0000-0000-000000000112
HTML(
    "<span id=\"out_stairs\">STAIRS=$(sweep_field("stairs", ev_stairs))</span>" *
        "<span id=\"bond_stairs\" style=\"display:none\">$(repr(ev_stairs))</span>" *
        "<span id=\"coords_stairs\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.stairs)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-00000000a619
@bind ev_errorbars sweep.errorbars

# ╔═╡ c1000000-0000-0000-0000-00000000a620
HTML(
    "<span id=\"out_errorbars\">ERRORBARS=$(sweep_field("errorbars", ev_errorbars))</span>" *
        "<span id=\"bond_errorbars\" style=\"display:none\">$(repr(ev_errorbars))</span>" *
        "<span id=\"coords_errorbars\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.errorbars)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-00000000a621
@bind ev_spy sweep.spy

# ╔═╡ c1000000-0000-0000-0000-00000000a622
HTML(
    "<span id=\"out_spy\">SPY=$(sweep_field("spy", ev_spy))</span>" *
        "<span id=\"bond_spy\" style=\"display:none\">$(repr(ev_spy))</span>" *
        "<span id=\"coords_spy\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.spy)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-00000000a630
@bind ev_pie sweep.pie

# ╔═╡ c1000000-0000-0000-0000-00000000a631
HTML(
    "<span id=\"out_pie\">PIE=$(sweep_field("pie", ev_pie))</span>" *
        "<span id=\"bond_pie\" style=\"display:none\">$(repr(ev_pie))</span>" *
        "<span id=\"coords_pie\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.pie)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-00000000a632
@bind ev_voronoi sweep.voronoi

# ╔═╡ c1000000-0000-0000-0000-00000000a633
HTML(
    "<span id=\"out_voronoi\">VORONOI=$(sweep_field("voronoi", ev_voronoi))</span>" *
        "<span id=\"bond_voronoi\" style=\"display:none\">$(repr(ev_voronoi))</span>" *
        "<span id=\"coords_voronoi\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.voronoi)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-00000000a634
@bind ev_triplot sweep.triplot

# ╔═╡ c1000000-0000-0000-0000-00000000a635
HTML(
    "<span id=\"out_triplot\">TRIPLOT=$(sweep_field("triplot", ev_triplot))</span>" *
        "<span id=\"bond_triplot\" style=\"display:none\">$(repr(ev_triplot))</span>" *
        "<span id=\"coords_triplot\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.triplot)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-00000000a636
@bind ev_tricontourf sweep.tricontourf

# ╔═╡ c1000000-0000-0000-0000-00000000a637
HTML(
    "<span id=\"out_tricontourf\">TRICONTOURF=$(sweep_field("tricontourf", ev_tricontourf))</span>" *
        "<span id=\"bond_tricontourf\" style=\"display:none\">$(repr(ev_tricontourf))</span>" *
        "<span id=\"coords_tricontourf\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.tricontourf)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-00000000a61a
@bind ev_ablines sweep.ablines

# ╔═╡ c1000000-0000-0000-0000-00000000a61f
HTML(
    "<span id=\"out_ablines\">ABLINES=$(sweep_field("ablines", ev_ablines))</span>" *
        "<span id=\"bond_ablines\" style=\"display:none\">$(repr(ev_ablines))</span>" *
        "<span id=\"coords_ablines\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.ablines)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-0000000000b5
@bind ev_arrows2d sweep.arrows2d

# ╔═╡ c1000000-0000-0000-0000-0000000000b6
HTML(
    "<span id=\"out_arrows2d\">ARROWS2D=$(sweep_field("arrows2d", ev_arrows2d))</span>" *
        "<span id=\"bond_arrows2d\" style=\"display:none\">$(repr(ev_arrows2d))</span>" *
        "<span id=\"coords_arrows2d\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.arrows2d)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-00000000006a
@bind ev_band_y sweep.band_y

# ╔═╡ c1000000-0000-0000-0000-00000000006b
HTML(
    "<span id=\"out_band_y\">BAND_Y=$(sweep_field("band_y", ev_band_y))</span>" *
        "<span id=\"bond_band_y\" style=\"display:none\">$(repr(ev_band_y))</span>" *
        "<span id=\"coords_band_y\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.band_y)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-0000000000a0
@bind ev_hexbin sweep.hexbin

# ╔═╡ c1000000-0000-0000-0000-0000000000a1
HTML(
    "<span id=\"out_hexbin\">HEXBIN=$(sweep_field("hexbin", ev_hexbin))</span>" *
        "<span id=\"bond_hexbin\" style=\"display:none\">$(repr(ev_hexbin))</span>" *
        "<span id=\"coords_hexbin\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.hexbin)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-0000000000e1
@bind ev_scatter_data sweep.scatter_data

# ╔═╡ c1000000-0000-0000-0000-0000000000e2
HTML(
    "<span id=\"out_scatter_data\">SCATTER_DATA=$(sweep_field("scatter_data", ev_scatter_data))</span>" *
        "<span id=\"bond_scatter_data\" style=\"display:none\">$(repr(ev_scatter_data))</span>" *
        "<span id=\"coords_scatter_data\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.scatter_data)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000076
@bind ev_scatter_moved sweep.scatter_moved

# ╔═╡ c1000000-0000-0000-0000-000000000077
HTML(
    "<span id=\"out_scatter_moved\">SCATTER_MOVED=$(sweep_field("scatter_moved", ev_scatter_moved))</span>" *
        "<span id=\"bond_scatter_moved\" style=\"display:none\">$(repr(ev_scatter_moved))</span>" *
        "<span id=\"coords_scatter_moved\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.scatter_moved)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000078
@bind ev_bar_stroke sweep.bar_stroke

# ╔═╡ c1000000-0000-0000-0000-000000000079
HTML(
    "<span id=\"out_bar_stroke\">BAR_STROKE=$(sweep_field("bar_stroke", ev_bar_stroke))</span>" *
        "<span id=\"bond_bar_stroke\" style=\"display:none\">$(repr(ev_bar_stroke))</span>" *
        "<span id=\"coords_bar_stroke\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.bar_stroke)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-00000000007a
@bind ev_scatter_dates sweep.scatter_dates

# ╔═╡ c1000000-0000-0000-0000-00000000007b
HTML(
    "<span id=\"out_scatter_dates\">SCATTER_DATES=$(sweep_field("scatter_dates", ev_scatter_dates))</span>" *
        "<span id=\"bond_scatter_dates\" style=\"display:none\">$(repr(ev_scatter_dates))</span>" *
        "<span id=\"coords_scatter_dates\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.scatter_dates)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000028
@bind ev_hlines sweep.hlines

# ╔═╡ c1000000-0000-0000-0000-000000000029
HTML(
    "<span id=\"out_hlines\">HLINES=$(sweep_field("hlines", ev_hlines))</span>" *
        "<span id=\"bond_hlines\" style=\"display:none\">$(repr(ev_hlines))</span>" *
        "<span id=\"coords_hlines\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.hlines)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000030
@bind ev_threshold sweep.threshold

# ╔═╡ c1000000-0000-0000-0000-000000000031
HTML(
    "<span id=\"out_threshold\">THRESHOLD=$(sweep_field("threshold", ev_threshold))</span>" *
        "<span id=\"bond_threshold\" style=\"display:none\">$(repr(ev_threshold))</span>" *
        "<span id=\"coords_threshold\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.threshold)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000062
@bind ev_threshold_cat sweep.threshold_cat

# ╔═╡ c1000000-0000-0000-0000-000000000063
HTML(
    "<span id=\"out_threshold_cat\">THRESHOLD_CAT=$(sweep_field("threshold_cat", ev_threshold_cat))</span>" *
        "<span id=\"bond_threshold_cat\" style=\"display:none\">$(repr(ev_threshold_cat))</span>" *
        "<span id=\"coords_threshold_cat\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.threshold_cat)))</span>" *
        "<span id=\"axes_threshold_cat\" style=\"display:none\">$(JSON3.write(sweep.threshold_cat.manifest["transforms"]))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000190
@bind ev_threshold_colorbar sweep.threshold_colorbar

# ╔═╡ c1000000-0000-0000-0000-000000000191
HTML(
    "<span id=\"out_threshold_colorbar\">THRESHOLD_COLORBAR=$(sweep_field("threshold_colorbar", ev_threshold_colorbar))</span>" *
        "<span id=\"bond_threshold_colorbar\" style=\"display:none\">$(repr(ev_threshold_colorbar))</span>" *
        "<span id=\"coords_threshold_colorbar\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.threshold_colorbar)))</span>" *
        "<span id=\"axes_threshold_colorbar\" style=\"display:none\">$(JSON3.write(sweep.threshold_colorbar.manifest["transforms"]))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000192
@bind ev_threshold_colorbar_h sweep.threshold_colorbar_h

# ╔═╡ c1000000-0000-0000-0000-000000000193
HTML(
    "<span id=\"out_threshold_colorbar_h\">THRESHOLD_COLORBAR_H=$(sweep_field("threshold_colorbar_h", ev_threshold_colorbar_h))</span>" *
        "<span id=\"bond_threshold_colorbar_h\" style=\"display:none\">$(repr(ev_threshold_colorbar_h))</span>" *
        "<span id=\"coords_threshold_colorbar_h\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.threshold_colorbar_h)))</span>" *
        "<span id=\"axes_threshold_colorbar_h\" style=\"display:none\">$(JSON3.write(sweep.threshold_colorbar_h.manifest["transforms"]))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000206
@bind ev_span_axis sweep.span_axis

# ╔═╡ c1000000-0000-0000-0000-000000000207
HTML(
    "<span id=\"out_span_axis\">SPAN_AXIS=$(sweep_field("span_axis", ev_span_axis))</span>" *
        "<span id=\"bond_span_axis\" style=\"display:none\">$(repr(ev_span_axis))</span>" *
        "<span id=\"coords_span_axis\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.span_axis)))</span>" *
        "<span id=\"axes_span_axis\" style=\"display:none\">$(JSON3.write(sweep.span_axis.manifest["transforms"]))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000208
@bind ev_span_colorbar sweep.span_colorbar

# ╔═╡ c1000000-0000-0000-0000-000000000209
HTML(
    "<span id=\"out_span_colorbar\">SPAN_COLORBAR=$(sweep_field("span_colorbar", ev_span_colorbar))</span>" *
        "<span id=\"bond_span_colorbar\" style=\"display:none\">$(repr(ev_span_colorbar))</span>" *
        "<span id=\"coords_span_colorbar\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.span_colorbar)))</span>" *
        "<span id=\"axes_span_colorbar\" style=\"display:none\">$(JSON3.write(sweep.span_colorbar.manifest["transforms"]))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000204
@bind ev_span_colorbar_h sweep.span_colorbar_h

# ╔═╡ c1000000-0000-0000-0000-000000000205
HTML(
    "<span id=\"out_span_colorbar_h\">SPAN_COLORBAR_H=$(sweep_field("span_colorbar_h", ev_span_colorbar_h))</span>" *
        "<span id=\"bond_span_colorbar_h\" style=\"display:none\">$(repr(ev_span_colorbar_h))</span>" *
        "<span id=\"coords_span_colorbar_h\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.span_colorbar_h)))</span>" *
        "<span id=\"axes_span_colorbar_h\" style=\"display:none\">$(JSON3.write(sweep.span_colorbar_h.manifest["transforms"]))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000194
@bind ev_onchange_colorbar sweep.onchange_colorbar

# ╔═╡ c1000000-0000-0000-0000-000000000195
HTML(
    "<span id=\"out_onchange_colorbar\">ONCHANGE_COLORBAR=$(sweep_field("onchange_colorbar", ev_onchange_colorbar))</span>" *
        "<span id=\"bond_onchange_colorbar\" style=\"display:none\">$(repr(ev_onchange_colorbar))</span>" *
        "<span id=\"coords_onchange_colorbar\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.onchange_colorbar)))</span>" *
        "<span id=\"axes_onchange_colorbar\" style=\"display:none\">$(JSON3.write(sweep.onchange_colorbar.manifest["transforms"]))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000119
@bind ev_colorbar_owner sweep.colorbar_owner

# ╔═╡ c1000000-0000-0000-0000-000000000120
HTML(
    "<span id=\"out_colorbar_owner\">COLORBAR_OWNER=$(sweep_field("colorbar_owner", ev_colorbar_owner))</span>" *
        "<span id=\"bond_colorbar_owner\" style=\"display:none\">$(repr(ev_colorbar_owner))</span>" *
        "<span id=\"coords_colorbar_owner\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.colorbar_owner)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000121
@bind ev_roi_bounds sweep.roi_bounds

# ╔═╡ c1000000-0000-0000-0000-000000000122
HTML(
    "<span id=\"out_roi_bounds\">ROI_BOUNDS=$(sweep_field("roi_bounds", ev_roi_bounds))</span>" *
        "<span id=\"bond_roi_bounds\" style=\"display:none\">$(repr(ev_roi_bounds))</span>" *
        "<span id=\"coords_roi_bounds\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.roi_bounds)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000196
@bind ev_threshold_default sweep.threshold_default

# ╔═╡ c1000000-0000-0000-0000-000000000197
HTML(
    "<span id=\"out_threshold_default\">THRESHOLD_DEFAULT=$(sweep_field("threshold_default", ev_threshold_default))</span>" *
        "<span id=\"bond_threshold_default\" style=\"display:none\">$(repr(ev_threshold_default))</span>" *
        "<span id=\"coords_threshold_default\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.threshold_default)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000198
@bind ev_roi_default sweep.roi_default

# ╔═╡ c1000000-0000-0000-0000-000000000199
HTML(
    "<span id=\"out_roi_default\">ROI_DEFAULT=$(sweep_field("roi_default", ev_roi_default))</span>" *
        "<span id=\"bond_roi_default\" style=\"display:none\">$(repr(ev_roi_default))</span>" *
        "<span id=\"coords_roi_default\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.roi_default)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000064
@bind ev_axis_cat sweep.axis_cat

# ╔═╡ c1000000-0000-0000-0000-000000000065
HTML(
    "<span id=\"out_axis_cat\">AXIS_CAT=$(sweep_field("axis_cat", ev_axis_cat))</span>" *
        "<span id=\"bond_axis_cat\" style=\"display:none\">$(repr(ev_axis_cat))</span>" *
        "<span id=\"coords_axis_cat\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.axis_cat)))</span>" *
        "<span id=\"axes_axis_cat\" style=\"display:none\">$(JSON3.write(sweep.axis_cat.manifest["transforms"]))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000032
@bind ev_roi sweep.roi

# ╔═╡ c1000000-0000-0000-0000-000000000033
HTML(
    "<span id=\"out_roi\">ROI=$(sweep_field("roi", ev_roi))</span>" *
        "<span id=\"bond_roi\" style=\"display:none\">$(repr(ev_roi))</span>" *
        "<span id=\"coords_roi\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.roi)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-0000000000c0
@bind ev_roi_grid sweep.roi_grid

# ╔═╡ c1000000-0000-0000-0000-0000000000c1
HTML(
    "<span id=\"out_roi_grid\">ROI_GRID=$(sweep_field("roi_grid", ev_roi_grid))</span>" *
        "<span id=\"bond_roi_grid\" style=\"display:none\">$(repr(ev_roi_grid))</span>" *
        "<span id=\"coords_roi_grid\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.roi_grid)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000034
@bind ev_view sweep.view

# ╔═╡ c1000000-0000-0000-0000-000000000035
HTML(
    "<span id=\"out_view\">VIEW=$(sweep_field("view", ev_view))</span>" *
        "<span id=\"bond_view\" style=\"display:none\">$(repr(ev_view))</span>" *
        "<span id=\"coords_view\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.view)))</span>" *
        "<span id=\"axes_view\" style=\"display:none\">$(JSON3.write(sweep.view.manifest["transforms"]))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000146
@bind ev_view_linked sweep.view_linked

# ╔═╡ c1000000-0000-0000-0000-000000000147
HTML(
    "<span id=\"out_view_linked\">VIEW_LINKED=$(sweep_field("view_linked", ev_view_linked))</span>" *
        "<span id=\"bond_view_linked\" style=\"display:none\">$(repr(ev_view_linked))</span>" *
        "<span id=\"coords_view_linked\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.view_linked)))</span>" *
        "<span id=\"axes_view_linked\" style=\"display:none\">$(JSON3.write(sweep.view_linked.manifest["transforms"]))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000172
@bind ev_view_twin sweep.view_twin

# ╔═╡ c1000000-0000-0000-0000-000000000173
HTML(
    "<span id=\"out_view_twin\">VIEW_TWIN=$(sweep_field("view_twin", ev_view_twin))</span>" *
        "<span id=\"bond_view_twin\" style=\"display:none\">$(repr(ev_view_twin))</span>" *
        "<span id=\"coords_view_twin\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.view_twin)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000174
@bind ev_view_twin_linked sweep.view_twin_linked

# ╔═╡ c1000000-0000-0000-0000-000000000175
HTML(
    "<span id=\"out_view_twin_linked\">VIEW_TWIN_LINKED=$(sweep_field("view_twin_linked", ev_view_twin_linked))</span>" *
        "<span id=\"bond_view_twin_linked\" style=\"display:none\">$(repr(ev_view_twin_linked))</span>" *
        "<span id=\"coords_view_twin_linked\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.view_twin_linked)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000115
@bind ev_view3d sweep.view3d

# ╔═╡ c1000000-0000-0000-0000-000000000116
HTML(
    "<span id=\"out_view3d\">VIEW3D=$(sweep_field("view3d", ev_view3d))</span>" *
        "<span id=\"bond_view3d\" style=\"display:none\">$(repr(ev_view3d))</span>" *
        "<span id=\"coords_view3d\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.view3d)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000525
@bind ev_view_dark sweep.view_dark

# ╔═╡ c1000000-0000-0000-0000-000000000526
HTML(
    "<span id=\"out_view_dark\">VIEW_DARK=$(sweep_field("view_dark", ev_view_dark))</span>" *
        "<span id=\"bond_view_dark\" style=\"display:none\">$(repr(ev_view_dark))</span>" *
        "<span id=\"coords_view_dark\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.view_dark)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000580
@bind ev_view_data_corner sweep.view_data_corner

# ╔═╡ c1000000-0000-0000-0000-000000000581
HTML(
    "<span id=\"out_view_data_corner\">VIEW_DATA_CORNER=$(sweep_field("view_data_corner", ev_view_data_corner))</span>" *
        "<span id=\"bond_view_data_corner\" style=\"display:none\">$(repr(ev_view_data_corner))</span>" *
        "<span id=\"coords_view_data_corner\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.view_data_corner)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000152
@bind ev_view3d_linked sweep.view3d_linked

# ╔═╡ c1000000-0000-0000-0000-000000000153
HTML(
    "<span id=\"out_view3d_linked\">VIEW3D_LINKED=$(sweep_field("view3d_linked", ev_view3d_linked))</span>" *
        "<span id=\"bond_view3d_linked\" style=\"display:none\">$(repr(ev_view3d_linked))</span>" *
        "<span id=\"coords_view3d_linked\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.view3d_linked)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000202
@bind ev_view_wheel sweep.view_wheel

# ╔═╡ c1000000-0000-0000-0000-000000000203
HTML(
    "<span id=\"out_view_wheel\">VIEW_WHEEL=$(sweep_field("view_wheel", ev_view_wheel))</span>" *
        "<span id=\"bond_view_wheel\" style=\"display:none\">$(repr(ev_view_wheel))</span>" *
        "<span id=\"coords_view_wheel\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.view_wheel)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000559
@bind ev_view_nested sweep.view_nested

# ╔═╡ c1000000-0000-0000-0000-000000000560
HTML(
    "<span id=\"out_view_nested\">VIEW_NESTED=$(sweep_field("view_nested", ev_view_nested))</span>" *
        "<span id=\"bond_view_nested\" style=\"display:none\">$(repr(ev_view_nested))</span>" *
        "<span id=\"coords_view_nested\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.view_nested)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000546
@bind ev_view_resized sweep.view_resized

# ╔═╡ c1000000-0000-0000-0000-000000000547
HTML(
    "<span id=\"out_view_resized\">VIEW_RESIZED=$(sweep_field("view_resized", ev_view_resized))</span>" *
        "<span id=\"bond_view_resized\" style=\"display:none\">$(repr(ev_view_resized))</span>" *
        "<span id=\"coords_view_resized\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.view_resized)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000548
# After the widget is shown (#546): the next pan draws the figure at its new size.
let
    ev_view_resized
    sleep(1)
    resized = resize_view_resized!(sweep.view_resized.manifest["scaling"])
    HTML("<span id=\"resized_view_resized\" style=\"display:none\">$(JSON3.write(resized))</span>")
end

# ╔═╡ c1000000-0000-0000-0000-000000000038
@bind ev_legend sweep.legend

# ╔═╡ c1000000-0000-0000-0000-000000000039
HTML(
    "<span id=\"out_legend\">LEGEND=$(sweep_field("legend", ev_legend))</span>" *
        "<span id=\"bond_legend\" style=\"display:none\">$(repr(ev_legend))</span>" *
        "<span id=\"coords_legend\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.legend)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000047
@bind ev_series_legend sweep.series_legend

# ╔═╡ c1000000-0000-0000-0000-000000000048
HTML(
    "<span id=\"out_series_legend\">SERIES_LEGEND=$(sweep_field("series_legend", ev_series_legend))</span>" *
        "<span id=\"bond_series_legend\" style=\"display:none\">$(repr(ev_series_legend))</span>" *
        "<span id=\"coords_series_legend\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.series_legend)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000041
@bind ev_legend_overlap sweep.legend_overlap

# ╔═╡ c1000000-0000-0000-0000-000000000042
HTML(
    "<span id=\"out_legend_overlap\">LEGEND_OVERLAP=$(sweep_field("legend_overlap", ev_legend_overlap))</span>" *
        "<span id=\"bond_legend_overlap\" style=\"display:none\">$(repr(ev_legend_overlap))</span>" *
        "<span id=\"coords_legend_overlap\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.legend_overlap)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000049
@bind ev_legend_template sweep.legend_template

# ╔═╡ c1000000-0000-0000-0000-00000000004a
HTML(
    "<span id=\"out_legend_template\">LEGEND_TEMPLATE=$(sweep_field("legend_template", ev_legend_template))</span>" *
        "<span id=\"bond_legend_template\" style=\"display:none\">$(repr(ev_legend_template))</span>" *
        "<span id=\"coords_legend_template\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.legend_template)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000043
@bind ev_axis sweep.axis

# ╔═╡ c1000000-0000-0000-0000-000000000044
HTML(
    "<span id=\"out_axis\">AXIS=$(sweep_field("axis", ev_axis))</span>" *
        "<span id=\"bond_axis\" style=\"display:none\">$(repr(ev_axis))</span>" *
        "<span id=\"coords_axis\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.axis)))</span>" *
        "<span id=\"axes_axis\" style=\"display:none\">$(JSON3.write(sweep.axis.manifest["transforms"]))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000127
@bind ev_composite sweep.composite

# ╔═╡ c1000000-0000-0000-0000-000000000128
HTML(
    "<span id=\"out_composite\">COMPOSITE=$(sweep_field("composite", ev_composite))</span>" *
        "<span id=\"bond_composite\" style=\"display:none\">$(repr(ev_composite))</span>" *
        "<span id=\"coords_composite\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.composite)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000160
@bind ev_onchange sweep.onchange

# ╔═╡ c1000000-0000-0000-0000-000000000161
HTML(
    "<span id=\"out_onchange\">ONCHANGE=$(sweep_field("onchange", ev_onchange))</span>" *
        "<span id=\"bond_onchange\" style=\"display:none\">$(repr(ev_onchange))</span>" *
        "<span id=\"coords_onchange\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.onchange)))</span>" *
        "<span id=\"axes_onchange\" style=\"display:none\">$(JSON3.write(sweep.onchange.manifest["transforms"]))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000535
# How many times the cell reading the controls' bond has run: a control commit must run it
# once (#458). It has no inputs, so Pluto never runs it again. The count shows in a span named
# `count_controls`: Pluto already gives the page an element with the variable's own name.
runs_controls = Ref(0)

# ╔═╡ c1000000-0000-0000-0000-000000000170
@bind ev_controls sweep.controls

# ╔═╡ c1000000-0000-0000-0000-000000000171
HTML(
    "<span id=\"out_controls\">CONTROLS=$(sweep_field("controls", ev_controls))</span>" *
        "<span id=\"bond_controls\" style=\"display:none\">$(repr(ev_controls))</span>" *
        "<span id=\"coords_controls\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.controls)))</span>" *
        "<span id=\"axes_controls\" style=\"display:none\">$(JSON3.write(sweep.controls.manifest["transforms"]))</span>" *
        "<span id=\"ran_controls\" style=\"display:none\">$(time_ns())</span>" *
        "<span id=\"count_controls\" style=\"display:none\">$(runs_controls[] += 1)</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000592
@bind ev_choices sweep.choices

# ╔═╡ c1000000-0000-0000-0000-000000000593
HTML(
    "<span id=\"out_choices\">CHOICES=$(sweep_field("choices", ev_choices))</span>" *
        "<span id=\"bond_choices\" style=\"display:none\">$(repr(ev_choices))</span>" *
        "<span id=\"coords_choices\" style=\"display:none\">$(JSON3.write(sweep.choices.manifest["layers"]))</span>" *
        "<span id=\"axes_choices\" style=\"display:none\">$(JSON3.write(sweep.choices.manifest["transforms"]))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000590
@bind ev_menu_view sweep.menu_view

# ╔═╡ c1000000-0000-0000-0000-000000000591
HTML(
    "<span id=\"out_menu_view\">MENU_VIEW=$(sweep_field("menu_view", ev_menu_view))</span>" *
        "<span id=\"bond_menu_view\" style=\"display:none\">$(repr(ev_menu_view))</span>" *
        "<span id=\"coords_menu_view\" style=\"display:none\">$(JSON3.write(sweep.menu_view.manifest["layers"]))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000129
@bind ev_many sweep.many

# ╔═╡ c1000000-0000-0000-0000-000000000130
HTML(
    "<span id=\"out_many\">MANY=$(sweep_field("many", ev_many))</span>" *
        "<span id=\"bond_many\" style=\"display:none\">$(repr(ev_many))</span>" *
        "<span id=\"coords_many\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.many)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000131
@bind ev_marquee sweep.marquee

# ╔═╡ c1000000-0000-0000-0000-000000000132
HTML(
    "<span id=\"out_marquee\">MARQUEE=$(sweep_field("marquee", ev_marquee))</span>" *
        "<span id=\"bond_marquee\" style=\"display:none\">$(repr(ev_marquee))</span>" *
        "<span id=\"coords_marquee\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.marquee)))</span>" *
        "<span id=\"axes_marquee\" style=\"display:none\">$(JSON3.write(sweep.marquee.manifest["transforms"]))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000140
@bind ev_many_grid sweep.many_grid

# ╔═╡ c1000000-0000-0000-0000-000000000141
HTML(
    "<span id=\"out_many_grid\">MANY_GRID=$(sweep_field("many_grid", ev_many_grid))</span>" *
        "<span id=\"bond_many_grid\" style=\"display:none\">$(repr(ev_many_grid))</span>" *
        "<span id=\"coords_many_grid\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.many_grid)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000142
@bind ev_many_grid_seeded sweep.many_grid_seeded

# ╔═╡ c1000000-0000-0000-0000-000000000143
HTML(
    "<span id=\"out_many_grid_seeded\">MANY_GRID_SEEDED=$(sweep_field("many_grid_seeded", ev_many_grid_seeded))</span>" *
        "<span id=\"bond_many_grid_seeded\" style=\"display:none\">$(repr(ev_many_grid_seeded))</span>" *
        "<span id=\"coords_many_grid_seeded\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.many_grid_seeded)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000144
@bind ev_many_grid_regions sweep.many_grid_regions

# ╔═╡ c1000000-0000-0000-0000-000000000145
HTML(
    "<span id=\"out_many_grid_regions\">MANY_GRID_REGIONS=$(sweep_field("many_grid_regions", ev_many_grid_regions))</span>" *
        "<span id=\"bond_many_grid_regions\" style=\"display:none\">$(repr(ev_many_grid_regions))</span>" *
        "<span id=\"coords_many_grid_regions\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.many_grid_regions)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000176
@bind ev_linked_pos sweep.linked_pos

# ╔═╡ c1000000-0000-0000-0000-000000000177
HTML(
    "<span id=\"out_linked_pos\">LINKED_POS=$(sweep_field("linked_pos", ev_linked_pos))</span>" *
        "<span id=\"bond_linked_pos\" style=\"display:none\">$(repr(ev_linked_pos))</span>" *
        "<span id=\"coords_linked_pos\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.linked_pos)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000178
@bind ev_linked_keys sweep.linked_keys

# ╔═╡ c1000000-0000-0000-0000-000000000179
HTML(
    "<span id=\"out_linked_keys\">LINKED_KEYS=$(sweep_field("linked_keys", ev_linked_keys))</span>" *
        "<span id=\"bond_linked_keys\" style=\"display:none\">$(repr(ev_linked_keys))</span>" *
        "<span id=\"coords_linked_keys\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.linked_keys)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000180
@bind ev_linked_one sweep.linked_one

# ╔═╡ c1000000-0000-0000-0000-000000000181
HTML(
    "<span id=\"out_linked_one\">LINKED_ONE=$(sweep_field("linked_one", ev_linked_one))</span>" *
        "<span id=\"bond_linked_one\" style=\"display:none\">$(repr(ev_linked_one))</span>" *
        "<span id=\"coords_linked_one\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.linked_one)))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000050
@bind ev_slice_lines sweep.slice_lines

# ╔═╡ c1000000-0000-0000-0000-000000000051
HTML(
    "<span id=\"out_slice_lines\">SLICE_LINES=$(sweep_field("slice_lines", ev_slice_lines))</span>" *
        "<span id=\"bond_slice_lines\" style=\"display:none\">$(repr(ev_slice_lines))</span>" *
        "<span id=\"coords_slice_lines\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.slice_lines)))</span>" *
        "<span id=\"axes_slice_lines\" style=\"display:none\">$(JSON3.write(sweep.slice_lines.manifest["transforms"]))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000052
@bind ev_slice_density sweep.slice_density

# ╔═╡ c1000000-0000-0000-0000-000000000053
HTML(
    "<span id=\"out_slice_density\">SLICE_DENSITY=$(sweep_field("slice_density", ev_slice_density))</span>" *
        "<span id=\"bond_slice_density\" style=\"display:none\">$(repr(ev_slice_density))</span>" *
        "<span id=\"coords_slice_density\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.slice_density)))</span>" *
        "<span id=\"axes_slice_density\" style=\"display:none\">$(JSON3.write(sweep.slice_density.manifest["transforms"]))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-0000000000b0
@bind ev_slice_auto sweep.slice_auto

# ╔═╡ c1000000-0000-0000-0000-0000000000b1
HTML(
    "<span id=\"out_slice_auto\">SLICE_AUTO=$(sweep_field("slice_auto", ev_slice_auto))</span>" *
        "<span id=\"bond_slice_auto\" style=\"display:none\">$(repr(ev_slice_auto))</span>" *
        "<span id=\"coords_slice_auto\" style=\"display:none\">$(JSON3.write(coords_layers(sweep.slice_auto)))</span>" *
        "<span id=\"axes_slice_auto\" style=\"display:none\">$(JSON3.write(sweep.slice_auto.manifest["transforms"]))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000113
@bind ev_slice_gap sweep.slice_gap

# ╔═╡ c1000000-0000-0000-0000-000000000114
HTML(
    "<span id=\"out_slice_gap\">SLICE_GAP=$(sweep_field("slice_gap", ev_slice_gap))</span>" *
        "<span id=\"bond_slice_gap\" style=\"display:none\">$(repr(ev_slice_gap))</span>" *
        # The gap is NaN, which JSON can't spell; the driver reads it as null.
        "<span id=\"coords_slice_gap\" style=\"display:none\">$(replace(JSON3.write(sweep.slice_gap.manifest["layers"]; allow_inf = true), "NaN" => "null"))</span>" *
        "<span id=\"axes_slice_gap\" style=\"display:none\">$(JSON3.write(sweep.slice_gap.manifest["transforms"]))</span>",
)

# ╔═╡ c1000000-0000-0000-0000-000000000040
HTML(
    "<span id=\"kind_meta\" style=\"display:none\">$(JSON3.write(kind_sweep_meta()))</span>" *
        "<span id=\"kind_backend\">cairo</span>" *
        "<span id=\"kind_env\" style=\"display:none\">$(!isempty(dev))</span>",
)

# ╔═╡ Cell order:
# ╠═c1000000-0000-0000-0000-000000000001
# ╟─c1000000-0000-0000-0000-000000000002
# ╠═c1000000-0000-0000-0000-000000000003
# ╠═c1000000-0000-0000-0000-000000000004
# ╠═c1000000-0000-0000-0000-000000000010
# ╠═c1000000-0000-0000-0000-000000000011
# ╠═c1000000-0000-0000-0000-00000000a548
# ╠═c1000000-0000-0000-0000-00000000a549
# ╠═c1000000-0000-0000-0000-000000000012
# ╠═c1000000-0000-0000-0000-000000000013
# ╠═c1000000-0000-0000-0000-000000000045
# ╠═c1000000-0000-0000-0000-000000000046
# ╠═c1000000-0000-0000-0000-000000000014
# ╠═c1000000-0000-0000-0000-000000000015
# ╠═c1000000-0000-0000-0000-000000000016
# ╠═c1000000-0000-0000-0000-000000000017
# ╠═c1000000-0000-0000-0000-000000000018
# ╠═c1000000-0000-0000-0000-000000000019
# ╠═c1000000-0000-0000-0000-000000000060
# ╠═c1000000-0000-0000-0000-000000000061
# ╠═c1000000-0000-0000-0000-0000000000e3
# ╟─c1000000-0000-0000-0000-0000000000e4
# ╠═c1000000-0000-0000-0000-000000000020
# ╠═c1000000-0000-0000-0000-000000000021
# ╠═c1000000-0000-0000-0000-000000000022
# ╠═c1000000-0000-0000-0000-000000000023
# ╠═c1000000-0000-0000-0000-000000000066
# ╠═c1000000-0000-0000-0000-000000000067
# ╠═c1000000-0000-0000-0000-000000000024
# ╠═c1000000-0000-0000-0000-000000000025
# ╠═c1000000-0000-0000-0000-000000000074
# ╠═c1000000-0000-0000-0000-000000000075
# ╠═c1000000-0000-0000-0000-000000000186
# ╠═c1000000-0000-0000-0000-000000000187
# ╠═c1000000-0000-0000-0000-000000000036
# ╠═c1000000-0000-0000-0000-000000000037
# ╠═c1000000-0000-0000-0000-000000000068
# ╟─c1000000-0000-0000-0000-000000000069
# ╠═c1000000-0000-0000-0000-000000000070
# ╟─c1000000-0000-0000-0000-000000000071
# ╠═c1000000-0000-0000-0000-0000000000e5
# ╟─c1000000-0000-0000-0000-0000000000e6
# ╠═c1000000-0000-0000-0000-0000000000e7
# ╟─c1000000-0000-0000-0000-0000000000e8
# ╠═c1000000-0000-0000-0000-00000000019a
# ╟─c1000000-0000-0000-0000-00000000019b
# ╠═c1000000-0000-0000-0000-00000000019c
# ╟─c1000000-0000-0000-0000-00000000019d
# ╠═c1000000-0000-0000-0000-0000000000e9
# ╟─c1000000-0000-0000-0000-0000000000ea
# ╠═c1000000-0000-0000-0000-000000000182
# ╟─c1000000-0000-0000-0000-000000000183
# ╠═c1000000-0000-0000-0000-000000000072
# ╟─c1000000-0000-0000-0000-000000000073
# ╠═c1000000-0000-0000-0000-000000000026
# ╠═c1000000-0000-0000-0000-000000000027
# ╠═c1000000-0000-0000-0000-00000000006c
# ╠═c1000000-0000-0000-0000-00000000006d
# ╠═c1000000-0000-0000-0000-0000000000b3
# ╠═c1000000-0000-0000-0000-0000000000b4
# ╠═c1000000-0000-0000-0000-000000000101
# ╠═c1000000-0000-0000-0000-000000000102
# ╠═c1000000-0000-0000-0000-000000000184
# ╟─c1000000-0000-0000-0000-000000000185
# ╠═c1000000-0000-0000-0000-000000000103
# ╠═c1000000-0000-0000-0000-000000000104
# ╠═c1000000-0000-0000-0000-000000000105
# ╠═c1000000-0000-0000-0000-000000000106
# ╠═c1000000-0000-0000-0000-000000000107
# ╠═c1000000-0000-0000-0000-000000000108
# ╠═c1000000-0000-0000-0000-000000000109
# ╠═c1000000-0000-0000-0000-00000000010a
# ╠═c1000000-0000-0000-0000-000000000123
# ╠═c1000000-0000-0000-0000-000000000124
# ╠═c1000000-0000-0000-0000-00000000a550
# ╠═c1000000-0000-0000-0000-00000000a551
# ╠═c1000000-0000-0000-0000-000000000200
# ╠═c1000000-0000-0000-0000-000000000201
# ╠═c1000000-0000-0000-0000-000000000188
# ╠═c1000000-0000-0000-0000-000000000189
# ╠═c1000000-0000-0000-0000-000000000125
# ╠═c1000000-0000-0000-0000-000000000126
# ╠═c1000000-0000-0000-0000-00000000010b
# ╠═c1000000-0000-0000-0000-00000000010c
# ╠═c1000000-0000-0000-0000-00000000014a
# ╠═c1000000-0000-0000-0000-00000000014b
# ╠═c1000000-0000-0000-0000-00000000014c
# ╠═c1000000-0000-0000-0000-00000000014d
# ╠═c1000000-0000-0000-0000-000000000150
# ╠═c1000000-0000-0000-0000-000000000151
# ╠═c1000000-0000-0000-0000-00000000014e
# ╠═c1000000-0000-0000-0000-00000000014f
# ╠═c1000000-0000-0000-0000-00000000010d
# ╠═c1000000-0000-0000-0000-00000000010e
# ╠═c1000000-0000-0000-0000-00000000010f
# ╠═c1000000-0000-0000-0000-000000000110
# ╠═c1000000-0000-0000-0000-000000000549
# ╠═c1000000-0000-0000-0000-00000000054a
# ╠═c1000000-0000-0000-0000-00000000054b
# ╠═c1000000-0000-0000-0000-00000000054c
# ╠═c1000000-0000-0000-0000-00000000054d
# ╠═c1000000-0000-0000-0000-00000000054e
# ╠═c1000000-0000-0000-0000-00000000054f
# ╠═c1000000-0000-0000-0000-000000000550
# ╠═c1000000-0000-0000-0000-00000000a638
# ╠═c1000000-0000-0000-0000-00000000a639
# ╠═c1000000-0000-0000-0000-00000000a63a
# ╠═c1000000-0000-0000-0000-00000000a63b
# ╠═c1000000-0000-0000-0000-000000000551
# ╠═c1000000-0000-0000-0000-000000000552
# ╠═c1000000-0000-0000-0000-000000000698
# ╠═c1000000-0000-0000-0000-000000000699
# ╠═c1000000-0000-0000-0000-000000000624
# ╠═c1000000-0000-0000-0000-000000000625
# ╠═c1000000-0000-0000-0000-000000000616
# ╠═c1000000-0000-0000-0000-000000000617
# ╠═c1000000-0000-0000-0000-000000000111
# ╠═c1000000-0000-0000-0000-000000000112
# ╠═c1000000-0000-0000-0000-00000000a619
# ╟─c1000000-0000-0000-0000-00000000a620
# ╠═c1000000-0000-0000-0000-00000000a621
# ╟─c1000000-0000-0000-0000-00000000a622
# ╠═c1000000-0000-0000-0000-00000000a630
# ╟─c1000000-0000-0000-0000-00000000a631
# ╠═c1000000-0000-0000-0000-00000000a632
# ╟─c1000000-0000-0000-0000-00000000a633
# ╠═c1000000-0000-0000-0000-00000000a634
# ╟─c1000000-0000-0000-0000-00000000a635
# ╠═c1000000-0000-0000-0000-00000000a636
# ╟─c1000000-0000-0000-0000-00000000a637
# ╠═c1000000-0000-0000-0000-00000000a61a
# ╟─c1000000-0000-0000-0000-00000000a61f
# ╠═c1000000-0000-0000-0000-0000000000b5
# ╠═c1000000-0000-0000-0000-0000000000b6
# ╠═c1000000-0000-0000-0000-00000000006a
# ╠═c1000000-0000-0000-0000-00000000006b
# ╠═c1000000-0000-0000-0000-0000000000a0
# ╠═c1000000-0000-0000-0000-0000000000a1
# ╠═c1000000-0000-0000-0000-0000000000e1
# ╠═c1000000-0000-0000-0000-0000000000e2
# ╠═c1000000-0000-0000-0000-000000000076
# ╠═c1000000-0000-0000-0000-000000000077
# ╠═c1000000-0000-0000-0000-000000000078
# ╠═c1000000-0000-0000-0000-000000000079
# ╠═c1000000-0000-0000-0000-00000000007a
# ╠═c1000000-0000-0000-0000-00000000007b
# ╠═c1000000-0000-0000-0000-000000000028
# ╠═c1000000-0000-0000-0000-000000000029
# ╠═c1000000-0000-0000-0000-000000000030
# ╠═c1000000-0000-0000-0000-000000000031
# ╠═c1000000-0000-0000-0000-000000000062
# ╠═c1000000-0000-0000-0000-000000000063
# ╠═c1000000-0000-0000-0000-000000000190
# ╟─c1000000-0000-0000-0000-000000000191
# ╠═c1000000-0000-0000-0000-000000000192
# ╟─c1000000-0000-0000-0000-000000000193
# ╠═c1000000-0000-0000-0000-000000000206
# ╟─c1000000-0000-0000-0000-000000000207
# ╠═c1000000-0000-0000-0000-000000000208
# ╟─c1000000-0000-0000-0000-000000000209
# ╠═c1000000-0000-0000-0000-000000000204
# ╟─c1000000-0000-0000-0000-000000000205
# ╠═c1000000-0000-0000-0000-000000000119
# ╟─c1000000-0000-0000-0000-000000000120
# ╠═c1000000-0000-0000-0000-000000000121
# ╟─c1000000-0000-0000-0000-000000000122
# ╠═c1000000-0000-0000-0000-000000000196
# ╟─c1000000-0000-0000-0000-000000000197
# ╠═c1000000-0000-0000-0000-000000000198
# ╟─c1000000-0000-0000-0000-000000000199
# ╠═c1000000-0000-0000-0000-000000000064
# ╠═c1000000-0000-0000-0000-000000000065
# ╠═c1000000-0000-0000-0000-000000000032
# ╠═c1000000-0000-0000-0000-000000000033
# ╠═c1000000-0000-0000-0000-0000000000c0
# ╠═c1000000-0000-0000-0000-0000000000c1
# ╠═c1000000-0000-0000-0000-000000000034
# ╠═c1000000-0000-0000-0000-000000000035
# ╠═c1000000-0000-0000-0000-000000000146
# ╠═c1000000-0000-0000-0000-000000000147
# ╠═c1000000-0000-0000-0000-000000000172
# ╠═c1000000-0000-0000-0000-000000000173
# ╠═c1000000-0000-0000-0000-000000000174
# ╠═c1000000-0000-0000-0000-000000000175
# ╠═c1000000-0000-0000-0000-000000000115
# ╠═c1000000-0000-0000-0000-000000000116
# ╠═c1000000-0000-0000-0000-000000000525
# ╟─c1000000-0000-0000-0000-000000000526
# ╠═c1000000-0000-0000-0000-000000000580
# ╟─c1000000-0000-0000-0000-000000000581
# ╠═c1000000-0000-0000-0000-000000000152
# ╠═c1000000-0000-0000-0000-000000000153
# ╠═c1000000-0000-0000-0000-000000000202
# ╠═c1000000-0000-0000-0000-000000000203
# ╠═c1000000-0000-0000-0000-000000000559
# ╠═c1000000-0000-0000-0000-000000000560
# ╠═c1000000-0000-0000-0000-000000000546
# ╠═c1000000-0000-0000-0000-000000000547
# ╠═c1000000-0000-0000-0000-000000000548
# ╠═c1000000-0000-0000-0000-000000000038
# ╠═c1000000-0000-0000-0000-000000000039
# ╠═c1000000-0000-0000-0000-000000000047
# ╠═c1000000-0000-0000-0000-000000000048
# ╠═c1000000-0000-0000-0000-000000000041
# ╠═c1000000-0000-0000-0000-000000000042
# ╠═c1000000-0000-0000-0000-000000000049
# ╠═c1000000-0000-0000-0000-00000000004a
# ╠═c1000000-0000-0000-0000-000000000043
# ╠═c1000000-0000-0000-0000-000000000044
# ╠═c1000000-0000-0000-0000-000000000127
# ╠═c1000000-0000-0000-0000-000000000128
# ╠═c1000000-0000-0000-0000-000000000194
# ╟─c1000000-0000-0000-0000-000000000195
# ╠═c1000000-0000-0000-0000-000000000160
# ╠═c1000000-0000-0000-0000-000000000161
# ╠═c1000000-0000-0000-0000-000000000535
# ╠═c1000000-0000-0000-0000-000000000170
# ╠═c1000000-0000-0000-0000-000000000171
# ╠═c1000000-0000-0000-0000-000000000592
# ╟─c1000000-0000-0000-0000-000000000593
# ╠═c1000000-0000-0000-0000-000000000590
# ╟─c1000000-0000-0000-0000-000000000591
# ╠═c1000000-0000-0000-0000-000000000129
# ╠═c1000000-0000-0000-0000-000000000130
# ╠═c1000000-0000-0000-0000-000000000131
# ╠═c1000000-0000-0000-0000-000000000132
# ╠═c1000000-0000-0000-0000-000000000140
# ╠═c1000000-0000-0000-0000-000000000141
# ╠═c1000000-0000-0000-0000-000000000142
# ╠═c1000000-0000-0000-0000-000000000143
# ╠═c1000000-0000-0000-0000-000000000144
# ╠═c1000000-0000-0000-0000-000000000145
# ╠═c1000000-0000-0000-0000-000000000176
# ╠═c1000000-0000-0000-0000-000000000177
# ╠═c1000000-0000-0000-0000-000000000178
# ╠═c1000000-0000-0000-0000-000000000179
# ╠═c1000000-0000-0000-0000-000000000180
# ╠═c1000000-0000-0000-0000-000000000181
# ╠═c1000000-0000-0000-0000-000000000050
# ╠═c1000000-0000-0000-0000-000000000051
# ╠═c1000000-0000-0000-0000-000000000052
# ╠═c1000000-0000-0000-0000-000000000053
# ╠═c1000000-0000-0000-0000-0000000000b0
# ╠═c1000000-0000-0000-0000-0000000000b1
# ╠═c1000000-0000-0000-0000-000000000113
# ╠═c1000000-0000-0000-0000-000000000114
# ╠═c1000000-0000-0000-0000-000000000040
