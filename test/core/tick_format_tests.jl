using Test, Masque, CairoMakie, Makie
include(joinpath(@__DIR__, "..", "testutils.jl"))

# Default tooltips follow the axis's tick format (#510): each axis dimension ships a display
# format read from its tick settings, and a layer of Masque's own payloads is flagged `coords`.
@testset "tick-format tooltips" begin
    fs = IP._format_string
    @testset "format strings" begin
        @test fs("{:.1f} mV") == Dict("suffix" => " mV", "spec" => ".1f")
        @test fs("{:.0%}") == Dict("scale" => 100.0, "suffix" => "%", "spec" => ".0f")
        @test fs("\${:,.2f}") == Dict("prefix" => "\$", "group" => true, "spec" => ",.2f")
        @test fs("{:.3e}") == Dict("exp" => true, "spec" => ".3e")
        @test fs("{:e}") == Dict("exp" => true, "spec" => "e")
        @test fs("{:.2g} s") == Dict("suffix" => " s", "spec" => ".2g")
        @test fs("{:d}") == Dict("spec" => "d")
        @test fs("{:.2}") == Dict("spec" => ".2")
        @test fs("{:>10.1f}°C") == Dict("suffix" => "°C", "spec" => ".1f")   # width/alignment dropped
        @test fs("{1:.1f}") == Dict("spec" => ".1f")
        @test fs("{:,}") == Dict("group" => true)                            # no precision: rule 4
        @test fs("{} kg") == Dict("suffix" => " kg")
        @test fs("{:x} id") == Dict("suffix" => " id")                       # outside the subset: affixes only
        @test fs("{:_.1f}") === nothing                                      # `_` grouping: not d3's
        @test fs("{{{:.1f}}}") == Dict("prefix" => "{", "suffix" => "}", "spec" => ".1f")
        @test fs("{:.1f}") == Dict("spec" => ".1f")
        @test fs("plain") === nothing                                       # no placeholder
        @test fs("{:.1f} to {:.1f}") === nothing                            # two
        @test fs("{:.1f") === nothing                                       # unclosed
        # Makie prints the same as the frontend would for these, through Format.jl.
        @test Makie.get_ticklabels("{:.1f} mV", [0.437]) == ["0.4 mV"]
        @test Makie.get_ticklabels("{:.0%}", [0.437]) == ["44%"]
    end

    @testset "tick objects, functions, scales, conversions" begin
        cf = IP._coord_format
        f = cf(Makie.AngularTicks(180 / π, "°"), Makie.automatic)
        @test f["scale"] ≈ 180 / π && f["suffix"] == "°"
        f = cf(Makie.MultiplesTicks(4, π, "π"), Makie.automatic)
        @test f["scale"] ≈ 1 / π && f["suffix"] == "π"
        @test cf(Makie.automatic, Makie.automatic) === nothing
        @test cf(Makie.LinearTicks(4), Makie.automatic) === nothing
        @test cf(Makie.automatic, vs -> string.(vs) .* "%") === nothing    # a function: not followed
        # Hand-placed labels: a value on a tick prints its label (#606); LaTeX labels are left out.
        @test cf(([1, 2], ["a", "b"]), "{:.1f}") == Dict("ticks" => Any[Any[1.0, "a"], Any[2.0, "b"]])
        @test cf(([1, 2], [L"\alpha", "b"]), Makie.automatic) == Dict("ticks" => Any[Any[2.0, "b"]])
        @test cf(([1], [L"\alpha"]), Makie.automatic) === nothing
        @test cf(([1, 2], ["a", "b"]), Makie.automatic; scale = log10) === nothing
        # A raincloud whose category ticks carry labels: its box and violin tooltips name them,
        # while the `@bind` value keeps the number. (Makie places string categories at 1, 2, …
        # but leaves the ticks numeric, so the labels are set by hand.)
        figr = Figure(); axr = Axis(figr[1, 1]; xticks = (1:2, ["a", "b"]))
        rainclouds!(axr, repeat(["a", "b"], inner = 20), randn(40))
        wr = masque(figr)
        @test only(values(wr.manifest["transforms"]))["xfmt"]["ticks"] == Any[Any[1.0, "a"], Any[2.0, "b"]]
        box = only(filter(i -> i.id === Symbol("boxplot.box"), Masque.interactables(figr)))
        @test [pl.x for pl in box.payloads] == [1.0, 2.0]
        @test cf(Makie.automatic, "{:.1f}"; scale = log10) === nothing      # log scale
        @test cf(Makie.automatic, "{:.1f}"; conv = Makie.CategoricalConversion()) === nothing
        @test cf(Makie.automatic, Makie.automatic; label = "r") == Dict("label" => "r")
        @test cf(Makie.automatic, "{:.1f} m"; label = "r") == Dict("suffix" => " m", "spec" => ".1f", "label" => "r")
    end

    @testset "transforms carry the formats" begin
        fig = Figure(size = (900, 700))
        ax = Axis(fig[1, 1]; ytickformat = "{:.1f} mV", xticks = MultiplesTicks(4, π, "π"))
        scatter!(ax, [1.0, 2.0], [3.47, 4.1])
        axf = Axis(fig[1, 2]; ytickformat = vs -> string.(vs) .* "!")
        scatter!(axf, [1.0], [1.0])
        pax = PolarAxis(fig[2, 1])
        scatter!(pax, [π / 2], [2.0])
        a3 = Axis3(fig[2, 2]; ztickformat = "{:.2f} K")
        scatter!(a3, [1.0], [2.0], [3.0])
        hm = heatmap!(Axis(fig[3, 1]), rand(3, 3))
        cb = Colorbar(fig[3, 2], hm; tickformat = "{:.1f} dB")
        _, _, ctx = ctx_for(fig)
        td(a) = IP._transform_dict(ctx.transforms[IP.axis_id(ctx, a)])

        d = td(ax)
        @test d["yfmt"] == Dict("suffix" => " mV", "spec" => ".1f")
        @test d["xfmt"]["suffix"] == "π" && d["xfmt"]["scale"] ≈ 1 / π
        @test !haskey(d, "zfmt")
        df = td(axf)
        @test !haskey(df, "xfmt") && !haskey(df, "yfmt")                     # a function format: plain

        dp = td(pax)
        @test dp["xfmt"]["label"] == "θ" && dp["xfmt"]["suffix"] == "°" && dp["xfmt"]["scale"] ≈ 180 / π
        @test dp["yfmt"] == Dict("label" => "r")

        d3 = td(a3)
        @test d3["zfmt"] == Dict("suffix" => " K", "spec" => ".2f")
        @test !haskey(d3, "xfmt")

        dc = td(cb)
        @test dc["valueaxis"] == "y" && dc["yfmt"] == Dict("suffix" => " dB", "spec" => ".1f")

        # θ is the plot's y when `theta_as_x = false`.
        fig2 = Figure(); pax2 = PolarAxis(fig2[1, 1]; theta_as_x = false)
        scatter!(pax2, [2.0], [π / 2])
        _, _, ctx2 = ctx_for(fig2)
        d2 = IP._transform_dict(ctx2.transforms[IP.axis_id(ctx2, pax2)])
        @test d2["yfmt"]["label"] == "θ" && d2["xfmt"] == Dict("label" => "r")

        # An axis with no tick settings sends nothing new: the wire stays as it was.
        fig3 = Figure(); ax3 = Axis(fig3[1, 1]); scatter!(ax3, [1.0], [1.0])
        _, _, ctx3 = ctx_for(fig3)
        d0 = IP._transform_dict(ctx3.transforms[IP.axis_id(ctx3, ax3)])
        @test !any(haskey(d0, k) for k in ("xfmt", "yfmt", "zfmt"))
    end

    @testset "axis labels name the coordinates" begin
        fig = Figure(size = (900, 900))
        td(ctx, a) = IP._transform_dict(ctx.transforms[IP.axis_id(ctx, a)])
        ax = Axis(fig[1, 1]; xlabel = "Time (s)", ylabel = "Voltage (mV)", ytickformat = "{:.1f} mV")
        scatter!(ax, [1.0], [1.0])
        # LaTeX sends its source and rich text its markup, each with a plain twin; whitespace
        # counts as no label
        axr = Axis(fig[1, 2]; xlabel = L"\omega_0\ (\mathrm{rad/s})", ylabel = rich("T", subscript("e"; color = :red), " <K>"))
        scatter!(axr, [1.0], [1.0])
        axw = Axis(fig[1, 3]; xlabel = "  ", ylabel = " Depth ")
        scatter!(axw, [1.0], [1.0])
        # stacked panels: the top one borrows the bottom one's x label, and only an agreed one
        top = Axis(fig[2, 1]; ylabel = "Voltage (mV)")
        bot = Axis(fig[3, 1]; xlabel = "Time (s)", ylabel = "Current (nA)")
        linkxaxes!(top, bot)
        hidexdecorations!(top)
        scatter!(top, [1.0], [1.0]); scatter!(bot, [1.0], [1.0])
        a, b, c = Axis(fig[2, 2]), Axis(fig[2, 3]; xlabel = "Time (s)"), Axis(fig[3, 2]; xlabel = "Time (ms)")
        linkxaxes!(a, b, c)
        foreach(x -> scatter!(x, [1.0], [1.0]), (a, b, c))
        ltop = Axis(fig[4, 3]); lbot = Axis(fig[5, 3]; xlabel = L"t")
        linkxaxes!(ltop, lbot)
        scatter!(ltop, [1.0], [1.0]); scatter!(lbot, [1.0], [1.0])
        # a hidden label still counts
        hid = Axis(fig[3, 3]; xlabel = "Mass (kg)", xlabelvisible = false)
        scatter!(hid, [1.0], [1.0])
        a3 = Axis3(fig[4, 1]; zlabel = "Depth (m)")
        scatter!(a3, [1.0], [2.0], [3.0])
        pax = PolarAxis(fig[4, 2])
        scatter!(pax, [π / 2], [2.0])
        _, _, ctx = ctx_for(fig)

        d = td(ctx, ax)
        @test d["xfmt"] == Dict("label" => "Time (s)")
        @test d["yfmt"] == Dict("suffix" => " mV", "spec" => ".1f", "label" => "Voltage (mV)")
        dr = td(ctx, axr)
        @test dr["xfmt"] == Dict("label" => "omega_0 (rad/s)", "tex" => "\$\\omega_0\\ (\\mathrm{rad/s})\$")
        @test dr["yfmt"]["label"] == "T_e <K>"
        # Pluto shares only plain `String`s with the page, never a `SubString` from `strip`
        @test all(v isa String for f in values(dr) if f isa AbstractDict for v in values(f))
        @test dr["yfmt"]["html"] == "T<span style=\"color:rgba(255,0,0,1.0)\"><sub>e</sub></span> &lt;K&gt;"
        dw = td(ctx, axw)
        @test !haskey(dw, "xfmt") && dw["yfmt"] == Dict("label" => "Depth")
        @test td(ctx, top)["xfmt"] == Dict("label" => "Time (s)")
        @test !haskey(td(ctx, a), "xfmt")                                   # linked labels disagree
        @test td(ctx, ltop)["xfmt"]["tex"] == "\$t\$"                        # a borrowed LaTeX label
        @test td(ctx, hid)["xfmt"] == Dict("label" => "Mass (kg)")
        d3 = td(ctx, a3)                                                    # Axis3's default "x"/"y" add nothing
        @test !haskey(d3, "xfmt") && !haskey(d3, "yfmt") && d3["zfmt"] == Dict("label" => "Depth (m)")
        @test td(ctx, pax)["yfmt"] == Dict("label" => "r")
        # a label on a categorical axis is sent though the values stay text
        fc = Figure(); axc = Axis(fc[1, 1]; xlabel = "Fruit"); scatter!(axc, Makie.Categorical(["a", "b"]), [1.0, 2.0])
        _, _, ctxc = ctx_for(fc)
        @test td(ctxc, axc)["xfmt"] == Dict("label" => "Fruit")
    end

    @testset "rich labels as markup and as plain text" begin
        h(r) = IP._rich_html(r)
        pl(r) = IP._rich_plain(r)
        ss = rich("A", subsup("i", "2"))
        @test h(ss) == "A<span class=\"masque-subsup\"><sup>2</sup><sub>i</sub></span>"
        @test pl(ss) == "A_i^2"
        ls = rich(left_subsup("92", "238"), "U")
        @test h(ls) == "<span class=\"masque-subsup\"><sup>238</sup><sub>92</sub></span>U"
        @test pl(ls) == "_92^238U"
        @test h(rich("B"; font = :bold)) == "<span style=\"font-weight:bold\">B</span>"
        @test h(rich("I"; font = :bold_italic)) == "<span style=\"font-weight:bold;font-style:italic\">I</span>"
        @test h(rich("C"; color = :not_a_colour)) == "C"                   # a colour Makie can't read is left out
        nested = rich("x", superscript("a", subscript("<b>"; color = :blue)))
        @test h(nested) == "x<sup>a<span style=\"color:rgba(0,0,255,1.0)\"><sub>&lt;b&gt;</sub></span></sup>"
        @test pl(nested) == "x^a_<b>"
    end

    @testset "the coordinate fields Masque fills in are listed" begin
        fig = Figure(); ax = Axis(fig[1, 1]; ytickformat = "{:.1f} mV")
        sc = scatter!(ax, [1.0, 2.0], [3.47, 4.1])
        tx = text!(ax, [1.0], [2.0]; text = ["a"])
        ar = arrows2d!(ax, [1.0], [1.0], [0.5], [0.5])
        _, _, ctx = ctx_for(fig)
        coords(i) = get(build_manifest([i], ctx)["layers"][1], "coords", Dict{String, String}())
        xy = Dict("x" => "x", "y" => "y")
        none = Dict{String, String}()
        @test coords(PointInteractable(ax, sc)) == xy
        @test coords(TextInteractable(ax, tx)) == xy
        @test coords(SegmentInteractable(ax, ar)) == xy       # u/v are offsets: plain
        # Beside a user's own fields, the x/y Masque merged in still follow the axis.
        @test coords(PointInteractable(ax, sc; payloads = [(; name = "a"), (; name = "b")])) == xy
        @test coords(PointInteractable(ax, sc; payloads = [Dict("name" => "a"), Dict("name" => "b")])) == xy
        # A field the user sets is theirs, in any element.
        @test coords(PointInteractable(ax, sc; payloads = [(; x = "left"), (; name = "b")])) == Dict("y" => "y")
        @test coords(PointInteractable(ax, sc; payloads = [(; x = 1, y = 2), (; x = 3, y = 4)])) == none
        @test coords(PointInteractable(ax, sc; payloads = ["a", "b"])) == none  # not key-value
        @test coords(RectInteractable(ax, [(0.0, 0.0, 1.0, 1.0)])) == none        # (; index) only
        @test coords(SegmentInteractable(ax, lines!(ax, [1, 2], [1, 2]))) == none  # its readout is browser-side
        # The record is per vector: a copy of Masque's payloads is the user's own.
        p = PointInteractable(ax, sc)
        @test IP._coord_keys(p.payloads) == [:x => :x, :y => :y]
        @test IP._coord_keys(copy(p.payloads)) == Pair{Symbol, Symbol}[]
    end

    @testset "bar and statistic fields follow the axis they are measured along (#543)" begin
        fig = Figure()
        ax = Axis(fig[1, 1]; xtickformat = "{:.2f} s", ytickformat = "{:.1f} mV")
        coords(i) = get(build_manifest([i], ctx_for(fig)[3])["layers"][1], "coords", Dict{String, String}())
        on(dim, ks...) = Dict(string(k) => string(dim) for k in ks)
        @test coords(RectInteractable(ax, barplot!(ax, [1, 2], [3.0, 4.0]))) == merge(on(:x, :x), on(:y, :low, :high, :value))
        @test coords(RectInteractable(ax, barplot!(ax, [1, 2], [3.0, 4.0]; direction = :x))) == merge(on(:y, :y), on(:x, :low, :high, :value))
        # A hist's low/high are its bin edges, on the other axis from its value.
        @test coords(RectInteractable(ax, hist!(ax, randn(50)))) == merge(on(:y, :value), on(:x, :low, :high))
        @test coords(RectInteractable(ax, hist!(ax, randn(50); direction = :x))) == merge(on(:x, :value), on(:y, :low, :high))
        @test coords(RectInteractable(ax, waterfall!(ax, [1, 2], [1.0, -0.5]))) == merge(on(:x, :x), on(:y, :low, :high, :value))
        @test coords(RectInteractable(ax, hspan!(ax, [1.0], [2.0]))) == on(:y, :low, :high)
        @test coords(RectInteractable(ax, vspan!(ax, [1.0], [2.0]))) == on(:x, :low, :high)
        @test coords(RectInteractable(ax, crossbar!(ax, [1], [2.0], [1.0], [3.0]))) == on(:y, :midpoint, :low, :high)
        @test coords(RectInteractable(ax, crossbar!(ax, [1], [2.0], [1.0], [3.0]; orientation = :horizontal))) == on(:x, :midpoint, :low, :high)
        g = repeat([1, 2], 10)
        bv = IP._construct_unplaced(ax, boxplot!(ax, g, [randn(19); 50.0]), :box)
        @test coords(bv[1]) == merge(on(:x, :x), on(:y, :q1, :median, :q3))
        @test coords(bv[2]) == merge(on(:x, :x), on(:y, :low, :high))
        @test coords(bv[3]) == merge(on(:x, :x), on(:y, :y))
        bhz = IP._construct_unplaced(ax, boxplot!(ax, g, [randn(19); 50.0]; orientation = :horizontal), :box)
        @test coords(bhz[1]) == merge(on(:y, :y), on(:x, :q1, :median, :q3))
        @test coords(bhz[2]) == merge(on(:y, :y), on(:x, :low, :high))
        # A boxplot sets `NoDimConversion` on its axes; their formats still reach the browser.
        figb = Figure(); axb = Axis(figb[1, 1]; xtickformat = "{:.1f} kg")
        boxplot!(axb, fill(1, 5), [1.0, 2.0, 3.0, 4.0, 5.0]; orientation = :horizontal)
        @test axb.dim1_conversion[] isa Makie.NoDimConversion
        tb = masque(figb).manifest["transforms"]
        @test only(values(tb))["xfmt"] == Dict("suffix" => " kg", "spec" => ".1f")
        notched = first(IP._construct_unplaced(ax, boxplot!(ax, repeat([1, 2], 100), Float64.(1:200); show_notch = true), :box))
        @test notched isa PolygonInteractable
        @test coords(notched) == merge(on(:x, :x), on(:y, :q1, :median, :q3))
        # A field the user sets stays plain; the rest still follow the axis.
        bp = barplot!(ax, [1, 2], [3.0, 4.0])
        @test coords(RectInteractable(ax, bp; payloads = [(; value = 1), (; name = "b")])) == merge(on(:x, :x), on(:y, :low, :high))
        @test coords(RectInteractable(ax, bp; payloads = [Dict("value" => 1), Dict("name" => "b")])) == merge(on(:x, :x), on(:y, :low, :high))
        @test coords(RectInteractable(ax, bp; payloads = [Dict(:high => 1), Dict(:name => "b")])) == merge(on(:x, :x), on(:y, :low, :value))
        # Segment plots (#619): positions follow their axis; a slope is a ratio, plain.
        @test coords(SegmentInteractable(ax, errorbars!(ax, [1.0], [2.0], [0.5]))) == merge(on(:x, :x), on(:y, :y, :low, :high))
        @test coords(SegmentInteractable(ax, errorbars!(ax, [1.0], [2.0], [0.5]; direction = :x))) == merge(on(:x, :x, :low, :high), on(:y, :y))
        @test coords(SegmentInteractable(ax, rangebars!(ax, [1.0], [0.5], [1.5]))) == merge(on(:x, :x), on(:y, :low, :high))
        @test coords(SegmentInteractable(ax, rangebars!(ax, [1.0], [0.5], [1.5]; direction = :x))) == merge(on(:y, :y), on(:x, :low, :high))
        @test coords(SegmentInteractable(ax, hlines!(ax, [1.0]))) == on(:y, :y)
        @test coords(SegmentInteractable(ax, vlines!(ax, [1.0]))) == on(:x, :x)
        @test coords(SegmentInteractable(ax, linesegments!(ax, [Point2f(0, 0), Point2f(1, 1)]))) == merge(on(:x, :x1, :x2), on(:y, :y1, :y2))
        @test coords(SegmentInteractable(ax, ablines!(ax, 0.0, 1.0))) == on(:y, :intercept)
        @test coords(SegmentInteractable(ax, hlines!(ax, [1.0]); payloads = [(; y = 3)])) == Dict{String, String}()
        # Colour values are read off a colorbar, not an axis: plain.
        @test coords(PolygonInteractable(ax, contourf!(ax, rand(5, 5)))) == Dict{String, String}()
    end

    @testset "tooltip_sigdigits is sent only when set" begin
        fig = Figure(); ax = Axis(fig[1, 1]); scatter!(ax, [1.0], [1.0])
        @test !haskey(masque(fig).manifest, "tipDigits")
        @test masque(fig; tooltip_sigdigits = 4).manifest["tipDigits"] == 4  # set: outranks a format's precision
    end
end
