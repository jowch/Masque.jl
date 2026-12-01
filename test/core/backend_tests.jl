using Test, Masque, CairoMakie, Makie, JSON3
include(joinpath(@__DIR__, "..", "testutils.jl"))

@testset "Backend" begin
    @testset "DPI from layout fact" begin
        (; ppu, ctx) = default_fixture()
        @test ppu == 2.0                              # 600 ≤ 700 column → render at 2×
        @test ctx.scaling == 2.0
        # a figure wider than the column renders at ~2× the column, not 2× itself
        fw = Figure(size = (1400, 400)); Axis(fw[1, 1])
        _, ppw, _ = ctx_for(fw)
        @test ppw == 2 * 700 / 1400                   # = 1.0  → output 1400 px = 2× column
    end

    @testset "masque takes what scatter(x, y) returns (#501)" begin
        fap = scatter(1:3, 1:3)
        w = masque(fap)
        @test w isa MasqueWidget && any(l -> l["kind"] == "circles", w.manifest["layers"])
        f = Figure(); ap = lines(f[1, 1], 1:3, 1:3)
        @test ap isa Makie.AxisPlot
        @test masque(ap) isa MasqueWidget
        err = (@test_throws ArgumentError masque(Axis(Figure()[1, 1]))).value
        @test occursin("must be a Figure", err.msg)
    end

    @testset "circles ship in quarter pixels, centred on the drawn marker (#588)" begin
        f = Figure(size = (640, 320)); ax = Axis(f[1, 1])
        xs, ys = [1.0, 2.0, 3.0, 1.37], [1.0, 4.0, 9.0, 6.21]
        scatter!(ax, xs, ys; markersize = 20)
        _, ppu, ctx = ctx_for(f)
        w = masque(f)
        l = only(l for l in w.manifest["layers"] if l["kind"] == "circles")
        @test l["q"] == IP.CIRCLE_QUANTUM == 4 && all(v -> v isa Integer, l["geometry"])
        g = IP._geometry_px(l)
        # The overlay draws the ring from these numbers: within an eighth of an image px of
        # the projected centre, where CairoMakie paints the marker.
        for (k, p) in enumerate(zip(xs, ys))
            q = ctx.project(ax, p)
            @test abs(g[3k - 2] - q[1]) <= 1 / 8 && abs(g[3k - 1] - q[2]) <= 1 / 8
        end
        # A brush's starting value reads the shipped quarters as image px.
        @test IP._contained_indices(Dict("x" => 0, "y" => 0, "w" => 1280, "h" => 640), g) == 0:3
        @test isempty(IP._contained_indices(Dict("x" => 0, "y" => 0, "w" => 1, "h" => 1), g))
    end

    @testset "backend = symbol, max_width and px_per_unit keywords (#236)" begin
        f = Figure(size = (600, 400)); scatter!(Axis(f[1, 1]), 1:3, 1:3)
        @test IP._resolve_backend(nothing) isa _CairoExt.CairoBackend      # the one loaded
        @test IP._resolve_backend(:cairo) isa _CairoExt.CairoBackend
        w = masque(f; backend = :cairo)
        @test w isa MasqueWidget && w.manifest["scaling"] == 2.0 && w.display_css == 600 == w.manifest["cssWidth"]
        err = (@test_throws ArgumentError masque(f; backend = :webgl)).value
        @test occursin("using WGLMakie", err.msg)
        err = (@test_throws ArgumentError masque(f; backend = :svg)).value
        @test occursin(":cairo", err.msg) && occursin(":webgl", err.msg)

        # max_width sets the display width and, by default, the density
        w = masque(f; max_width = 300)
        @test w.display_css == 300 == w.manifest["cssWidth"]   # hit slack's design width (#527)
        @test w.manifest["scaling"] == 2 * 300 / 600 && w.manifest["width"] == 600
        # px_per_unit sets the density on Cairo too, independent of max_width
        w = masque(f; px_per_unit = 3)
        @test w.manifest["scaling"] == 3.0 && w.manifest["width"] == 1800 && w.display_css == 600
        png = parentmodule(Masque.base64encode).base64decode(w.b64)   # IHDR: width, height
        @test ntoh.(reinterpret(UInt32, png[17:24])) == [1800, 1200]
        w = masque(f; px_per_unit = 3, max_width = 300)
        @test w.manifest["scaling"] == 3.0 && w.display_css == 300 == w.manifest["cssWidth"]
        @test_throws ArgumentError masque(f; px_per_unit = 0)
        @test_throws ArgumentError masque(f; px_per_unit = :big)
        @test_throws ArgumentError masque(f; max_width = -1)
        @test_throws ArgumentError masque(f; max_width = 0.4)            # rounds to a 0 px box
        @test_throws ArgumentError masque(f; px_per_unit = 1.0e-4)       # a 0 px picture
        w = masque(f; max_width = 300.6)                                 # one rounded width throughout
        @test w.display_css == 301 && w.manifest["scaling"] == 2 * 301 / 600
    end

    @testset "CairoBackend(; max_width) is removed (#299)" begin
        @test_throws MethodError _CairoExt.CairoBackend(; max_width = 300)
    end

    @testset "context / transforms" begin
        (; ctx) = default_fixture()
        t = ctx.transforms[:ax1]
        @test t.xscale == :identity && t.yscale == :identity
        @test t.viewport[3] > 0 && t.viewport[4] > 0
        @test t.xcats === nothing
    end

    @testset "categorical axis ships a category map" begin
        fc = Figure(); axc = Axis(fc[1, 1]; dim1_conversion = Makie.CategoricalConversion())
        scatter!(axc, ["a", "b", "c"], [1.0, 2.0, 3.0])
        _, _, ctxc = ctx_for(fc)
        @test ctxc.transforms[:ax1].xcats == ["a", "b", "c"]
    end

    @testset "PointInteractable lands on markers" begin
        (; fig, ax, pts, ppu, ctx) = default_fixture()
        pin = PointInteractable(ax, pts; id = :scatter)
        @test validate(pin, ctx) === nothing
        L = only(hitlayers(pin, ctx))
        @test L.kind === :circles && length(L.geometry) == 9
        img = Makie.colorbuffer(fig; px_per_unit = ppu)
        for k in 0:2
            @test drawn_near(img, L.geometry[3k + 1], L.geometry[3k + 2])
        end
    end

    @testset "log-scale axes: element geometry lands on markers" begin
        # The 2-arg Makie.project(scene, p) expects TRANSFORMED coords — it does NOT apply the
        # scene's transform_func (verified empirically, Makie 0.24.12). The project closure must
        # apply the axis transform first; feeding raw data mis-places every element hit-region on
        # any non-identity-scale axis (regression: 0/5 on-marker on a log axis). Red markers +
        # red-pixel assert so gridlines/decorations can't false-pass drawn_near's notwhite check.
        fl = Figure(size = (600, 400))
        axl = Axis(fl[1, 1]; yscale = log10)
        lpts = [(1.0, 0.1), (2.0, 10.0), (3.0, 1000.0)]
        scatter!(axl, first.(lpts), last.(lpts); color = :red, markersize = 14)
        axb = Axis(fl[1, 2]; xscale = log10, yscale = log10)
        bpts = [(0.1, 0.5), (1.0, 5.0), (10.0, 50.0)]
        scatter!(axb, first.(bpts), last.(bpts); color = :red, markersize = 14)
        _, ppul, ctxl = ctx_for(fl)
        img = Makie.colorbuffer(fl; px_per_unit = ppul)
        isred(c) = Float64(Makie.red(c)) > 0.6 && Float64(Makie.green(c)) < 0.4 && Float64(Makie.blue(c)) < 0.4
        function red_near(cx, cy; tol = 6)
            ih, iw = size(img)
            x, y = round(Int, cx), round(Int, cy)
            for dy in -tol:tol, dx in -tol:tol
                xx, yy = x + dx, y + dy
                (1 <= xx <= iw && 1 <= yy <= ih) || continue
                isred(img[yy, xx]) && return true
            end
            return false
        end
        for (axk, pp) in ((axl, lpts), (axb, bpts))
            L = only(hitlayers(PointInteractable(axk, pp), ctxl))
            for k in 0:2
                @test red_near(L.geometry[3k + 1], L.geometry[3k + 2])
            end
        end
        # out-of-domain log input degrades to non-finite geometry (apply_transform throws
        # DomainError; the closure NaN-guards it) — never a crash, never a finite wrong pixel
        Lo = only(hitlayers(PointInteractable(axl, [(1.0, -5.0)]), ctxl))
        @test !isfinite(Lo.geometry[1]) && !isfinite(Lo.geometry[2])
        # log10(0.0) = -Inf does NOT throw — same non-finite degrade via plain propagation
        Lz = only(hitlayers(PointInteractable(axl, [(1.0, 0.0)]), ctxl))
        @test !isfinite(Lz.geometry[2])
    end

    @testset "log-scale axes: Float64-precision transform + grid edges" begin
        # transform runs in Float64 (input precision): x=1e39 overflows Float32 to Inf
        # (losing the marker) but is an ordinary log-axis value in Float64 (log10 → 39)
        fh = Figure(size = (600, 400))
        axh = Axis(fh[1, 1]; xscale = log10)
        hpts = [(1.0e10, 1.0), (1.0e39, 2.0)]
        scatter!(axh, first.(hpts), last.(hpts); color = :red, markersize = 14)
        # grid on a log axis: the per-edge companion-coordinate projection path. Centers
        # chosen so Makie's LINEAR edge expansion stays positive (centers [1,10,100] would
        # give a -3.5 edge → Makie itself throws log10(-3.5) in its boundingbox pass).
        axg = Axis(fh[1, 2]; yscale = log10)
        hm = heatmap!(axg, [1.0, 2.0, 3.0], [10.0, 20.0, 30.0], rand(3, 3))
        _, ppuh, ctxh = ctx_for(fh)
        img = Makie.colorbuffer(fh; px_per_unit = ppuh)
        isred(c) = Float64(Makie.red(c)) > 0.6 && Float64(Makie.green(c)) < 0.4 && Float64(Makie.blue(c)) < 0.4
        function red_near(cx, cy; tol = 6)
            ih, iw = size(img)
            x, y = round(Int, cx), round(Int, cy)
            for dy in -tol:tol, dx in -tol:tol
                xx, yy = x + dx, y + dy
                (1 <= xx <= iw && 1 <= yy <= ih) || continue
                isred(img[yy, xx]) && return true
            end
            return false
        end
        L = only(hitlayers(PointInteractable(axh, [hpts[1]]), ctxh))
        @test red_near(L.geometry[1], L.geometry[2])
        # The closure transforms in Float64: 1e39 — Inf32 if cast to Float32 first — projects
        # to a finite pixel on its rendered marker via the direct projection contract.
        # (PointInteractable STORAGE is Point2f, so the struct-mediated path keeps a
        # floatmax(Float32) ceiling; the closure no longer adds its own. Storage widening
        # is WS-3D scope, where those fields are already being touched.)
        q = data_to_image_px(ctxh, axh, (1.0e39, 2.0))
        @test all(isfinite, q)
        @test red_near(q[1], q[2])
        # grid edges: finite, monotonic in image px (y flips: data ↑ → image y ↓), inside viewport
        Lg = only(hitlayers(GridInteractable(axg, hm), ctxh))
        ye = Lg.geometry["yedges"]
        vp = ctxh.transforms[:ax2].viewport
        @test all(isfinite, ye) && issorted(ye; rev = true)
        @test all(vp[2] - 1 <= y <= vp[2] + vp[4] + 1 for y in ye)
    end

    @testset "geometry quantized to integer pixels" begin
        # finite per-element geometry ships as Int (1–3 B/coord in MsgPack vs Float32's 5) —
        # docs/dev/architecture/09-wire-encoding.md §9.
        # Containers are Real[] (so non-finite coords can pass through), so assert the *values*, not eltype.
        (; ax, pts, ctx) = default_fixture()
        allint(g) = all(x -> !isfinite(x) || x isa Integer, g)   # finite coords are Int
        # Circles keep quarter pixels (#588): the manifest ships them as Int quarters.
        allquarter(g) = all(x -> !isfinite(x) || isinteger(4x), g)
        L = only(hitlayers(PointInteractable(ax, pts), ctx))
        @test allquarter(L.geometry)
        q = data_to_image_px(ctx, ax, pts[1])
        @test L.geometry[1] == round(Int, 4q[1]) / 4 && L.geometry[2] == round(Int, 4q[2]) / 4  # within ≤⅛ px of the projection
        @test allint(only(hitlayers(SegmentInteractable(ax, pts), ctx)).geometry)
        @test allint(only(hitlayers(RectInteractable(ax, [(2.0, 5.0, 1.0, 2.0)]), ctx)).geometry)
        @test allint(only(hitlayers(PolygonInteractable(ax, [[(1.0, 1.0), (2.0, 4.0), (3.0, 1.0)]]), ctx)).geometry[1])
        # grid edges are quantized too — the sub-pixel cap math reads these Int edges
        gridL = only(hitlayers(GridInteractable(ax, 0.5:1:3.5, 0.5:1:3.5, rand(3, 3)), ctx))
        @test allint(gridL.geometry["xedges"]) && allint(gridL.geometry["yedges"])
        # AxisTransform stays Float64 — the drag path inverts pixel→data through it (must not quantize)
        @test ctx.transforms[:ax1].viewport[3] isa Float64
    end

    @testset "non-finite projection degrades, never crashes" begin
        # element layers are un-gated on scale (docs/dev/architecture/03-interactables.md §3); a
        # log out-of-domain point projects to NaN/±Inf. `_q` must pass it through (round(Int, NaN)
        # throws) so masque degrades, not crashes.
        (; ax, ctx) = default_fixture()
        finite_int(g) = all(x -> !isfinite(x) || x isa Integer, g)
        flog = Figure(); axlog = Axis(flog[1, 1]; xscale = log10)
        scatter!(axlog, [1.0, 10.0], [1.0, 10.0])
        _, _, clog = ctx_for(flog)
        L = only(hitlayers(PointInteractable(axlog, [(-5.0, 1.0), (1.0, 1.0)]), clog))  # x=-5 out of log domain
        @test length(L.geometry) == 6      # reaching here = no InexactError crash (the regression)
        @test all(x -> !isfinite(x) || isinteger(4x), L.geometry)   # the in-domain point still quantizes (quarter px, #588)
        # :polyline NaN-gap sentinel (types.ts) survives quantization — stays NaN, doesn't crash/round
        seg = only(hitlayers(SegmentInteractable(ax, [(1.0, 1.0), (NaN, NaN), (3.0, 3.0)]), ctx))
        @test any(isnan, seg.geometry) && finite_int(seg.geometry)
    end

    @testset "validate is per-capability" begin
        pts = DEFAULT_PTS
        fl = Figure(); axl = Axis(fl[1, 1]; xscale = sqrt)   # sqrt: not JS-invertible
        scatter!(axl, [1.0, 2.0, 3.0], [1.0, 2.0, 3.0])
        _, _, ctxl = ctx_for(fl)
        @test validate(PointInteractable(axl, pts), ctxl) === nothing    # element type: no gate
        @test validate(AxisInteractable(axl), ctxl) isa String          # axis readout: gated, fails loud
        fg = Figure(); axg = Axis(fg[1, 1]; yscale = log10); scatter!(axg, [1.0, 2.0], [1.0, 10.0])
        _, _, ctxg = ctx_for(fg)
        @test validate(AxisInteractable(axg), ctxg) === nothing          # log is invertible
    end

    @testset "fail loud on unsupported axis types" begin
        # LScene is a non-goal on every backend (#172): refused, with no backend steer.
        fu = Figure(); LScene(fu[1, 1])
        err = (@test_throws ArgumentError ctx_for(fu)).value
        @test occursin("supports `Makie.Axis`, `Makie.Axis3`, and `Makie.PolarAxis`", err.msg)
        @test occursin("scoping guard", err.msg)  # framing: Masque scoping, not a backend capability limit
        @test occursin("LScene", err.msg)
        @test occursin("Axis3", err.msg)          # names the supported 3D block
        @test occursin("axis = (; type = Axis3)", err.msg)  # and how a plain 3D call gets one
        @test !occursin("WGLMakie", err.msg)      # no longer recommends another backend
        # A mixed figure is refused too, not silently narrowed to its Axis.
        fm = Figure(); Axis(fm[1, 1]); LScene(fm[1, 2])
        @test_throws ArgumentError ctx_for(fm)
        # Zero-config masque(fig) refuses before auto-extraction, so it does not first warn
        # that it is overlaying nothing on a static image.
        fz = Figure(); LScene(fz[1, 1])
        @test_logs min_level = Base.CoreLogging.Warn (@test_throws ArgumentError masque(fz))
    end
end

@testset "AxisTransform valueaxis field + serialization" begin
    using Masque: AxisTransform, _transform_dict
    # a normal axis transform defaults valueaxis = nothing → serializes to nothing
    t = AxisTransform(
        :ax1, (0.0, 1.0), (0.0, 2.0), :identity, :identity,
        (0.0, 0.0, 10.0, 20.0), false, false, nothing, nothing, nothing, false, false
    )
    @test t.valueaxis === nothing
    d = _transform_dict(t)
    @test haskey(d, "valueaxis")
    @test d["valueaxis"] === nothing
    @test d["is3d"] === false
    @test d["ispolar"] === false
    # a colorbar-style transform tags the value axis
    tc = AxisTransform(
        :cb1, (0.0, 1.0), (0.0, 2.0), :identity, :log10,
        (0.0, 0.0, 10.0, 20.0), false, false, nothing, nothing, :y, false, false
    )
    @test _transform_dict(tc)["valueaxis"] == "y"
end

@testset "Colorbar transform in context" begin
    using Masque: axis_id, build_manifest
    fig = Figure()
    ax = Axis(fig[1, 1])
    hm = heatmap!(ax, rand(10, 10))
    cb = Colorbar(fig[1, 2], hm)
    Makie.update_state_before_display!(fig)
    _, _, ctx = ctx_for(fig)                          # helper: render + build context
    tid = axis_id(ctx, cb)
    @test haskey(ctx.transforms, tid)
    t = ctx.transforms[tid]
    @test t.valueaxis === :y                          # vertical colorbar → value on y
    @test t.ylims == (Float64(cb.limits[][1]), Float64(cb.limits[][2]))
    @test t.yscale === :identity                      # default heatmap colorbar is identity
    # the colorbar viewport (image px) sits to the right of the axis viewport and has the bar's aspect
    axt = ctx.transforms[axis_id(ctx, ax)]
    @test t.viewport[1] > axt.viewport[1]             # colorbar is right of the axis
    @test t.viewport[3] < t.viewport[4]               # a vertical bar: width < height
    # the transform survives serialization into the JS-facing manifest
    m = build_manifest([], ctx)
    @test haskey(m["transforms"], string(tid))
    @test m["transforms"][string(tid)]["valueaxis"] == "y"

    # horizontal colorbar → value runs along x
    figh = Figure()
    axh = Axis(figh[1, 1])
    hmh = heatmap!(axh, rand(10, 10))
    cbh = Colorbar(figh[2, 1], hmh; vertical = false)
    Makie.update_state_before_display!(figh)
    _, _, ctxh = ctx_for(figh)
    th = ctxh.transforms[axis_id(ctxh, cbh)]
    @test th.valueaxis === :x
    @test th.xlims == (Float64(cbh.limits[][1]), Float64(cbh.limits[][2]))
    @test th.xscale === :identity
    @test th.viewport[3] > th.viewport[4]             # a horizontal bar: width > height
end

@testset "ColorbarInteractable" begin
    using Masque: ColorbarInteractable, hitlayers, validate
    fig = Figure(); ax = Axis(fig[1, 1]); hm = heatmap!(ax, rand(10, 10))
    cb = Colorbar(fig[1, 2], hm)
    Makie.update_state_before_display!(fig)
    _, _, ctx = ctx_for(fig)
    ci = ColorbarInteractable(cb; id = :colorbar)
    @test validate(ci, ctx) === nothing                     # identity scale is invertible
    ls = hitlayers(ci, ctx)
    @test length(ls) == 1
    L = ls[1]
    @test L.kind === :axis
    @test L.id === :colorbar
    @test L.geometry isa AbstractVector && length(L.geometry) == 4   # bbox rect [x,y,w,h] (bounded)
    @test L.axis == Masque.axis_id(ctx, cb)                   # references the colorbar transform
    @test isempty(L.payloads)                               # value computed client-side

    # non-invertible scale fails loud (colorscale on the heatmap propagates to cb.scale[])
    fig2 = Figure(); ax2 = Axis(fig2[1, 1])
    hm2 = heatmap!(ax2, rand(10, 10); colorscale = Makie.pseudolog10)
    cb2 = Colorbar(fig2[1, 2], hm2)
    Makie.update_state_before_display!(fig2)
    _, _, ctx2 = ctx_for(fig2)
    ci2 = ColorbarInteractable(cb2; id = :colorbar)
    @test validate(ci2, ctx2) isa String                    # rejected with a message
end

@testset "masque(fig) auto-detects Colorbar" begin
    using Masque: interactables, ColorbarInteractable
    fig = Figure(); ax = Axis(fig[1, 1]); hm = heatmap!(ax, rand(10, 10))
    Colorbar(fig[1, 2], hm)
    Makie.update_state_before_display!(fig)
    ints = interactables(fig)
    cbs = filter(i -> i isa ColorbarInteractable, ints)
    @test length(cbs) == 1
    @test cbs[1].id === :colorbar
    # end-to-end: the emitted layer round-trips through the context
    _, _, ctx = ctx_for(fig)
    L = only(hitlayers(cbs[1], ctx))
    @test L.kind === :axis && length(L.geometry) == 4
    # two colorbars → two ColorbarInteractables with distinct ids
    fig2 = Figure()
    ax2 = Axis(fig2[1, 1])
    hm2a = heatmap!(ax2, rand(10, 10))
    ax2b = Axis(fig2[2, 1])
    hm2b = heatmap!(ax2b, rand(5, 5))
    Colorbar(fig2[1, 2], hm2a)
    Colorbar(fig2[2, 2], hm2b)
    Makie.update_state_before_display!(fig2)
    cbs2 = filter(i -> i isa ColorbarInteractable, interactables(fig2))
    @test length(cbs2) == 2
    @test Set(c.id for c in cbs2) == Set([:colorbar, :colorbar_2])
end

@testset "outside Pluto, show inlines the manifest for hover (#288, #298)" begin
    (; fig, ax, pts) = default_fixture()
    w = masque(fig, [PointInteractable(ax, pts)]; auto = false)
    html = sprint(show, MIME"text/html"(), w)
    @test occursin("<img src=\"data:image/png;base64,$(w.b64)\"", html)
    @test occursin("max-width:$(w.display_css)px", html)
    @test occursin("Masque.mount(img, ", html)
    # A git checkout (this test run) inlines the bundle in each widget.
    @test Masque._OVERLAY_CDN[] === nothing
    @test occursin(Masque._OVERLAY_JS[], html)
    # The script finds its own host by id, so it mounts even when it runs from `<head>`.
    id = match(r"<div class=\"ip-host\" id=\"([^\"]+)\"", html).captures[1]
    @test occursin("document.getElementById(\"$(id)\")", html)
    @test id != match(r"id=\"([^\"]+)\"", sprint(show, MIME"text/html"(), w)).captures[1]
    @test !occursin("published_to_js", html) && !occursin("getPublishedObject", html)
    # The overlay script sits in a block, so two widgets on one page don't redeclare `const`s.
    script = match(r"<script>(.*?)</script>"s, html).captures[1]
    @test startswith(strip(script), "{") && endswith(strip(script), "}")
    # The inlined manifest reads back as the widget's own manifest.
    lit = match(r"mount\(img, (.*), new Promise"s, html).captures[1]
    @test JSON3.read(lit; allow_inf = true)["layers"][1]["id"] == w.manifest["layers"][1]["id"]
    @test length(JSON3.read(lit; allow_inf = true)["layers"]) == length(w.manifest["layers"])
    # A display that publishes to JS still gets the Pluto widget.
    buf = IOBuffer()
    io = IOContext(buf, :pluto_published_to_js => (io, x) -> print(io, "null"))
    show(io, MIME"text/html"(), w)
    live = String(take!(buf))
    @test occursin("window.Masque.mount(currentScript, manifest, invalidation, requestFrame)", live)
    @test occursin("<img src=\"data:image/png;base64,$(w.b64)\"", live)
end

@testset "a registered install loads the overlay script once per page (#311)" begin
    js = Masque._OVERLAY_JS[]
    depot = mktempdir()
    pkg = joinpath(depot, "packages", "Masque", "AbCd1")
    mkpath(pkg)
    pushfirst!(DEPOT_PATH, depot)
    cdn = try
        Masque._overlay_cdn(pkg, v"0.2.2", js)
    finally
        popfirst!(DEPOT_PATH)
    end
    @test cdn.url == "https://cdn.jsdelivr.net/gh/jowch/Masque.jl@v0.2.2/assets/overlay.js"
    @test cdn.integrity == "sha384-" * Masque.base64encode(Masque.sha384(js))
    # A git checkout, a folder outside every depot, or no version inlines instead.
    @test Masque._overlay_cdn(pkgdir(Masque), v"0.2.2", js) === nothing
    @test Masque._overlay_cdn(mktempdir(), v"0.2.2", js) === nothing

    (; fig, ax, pts) = default_fixture()
    w = masque(fig, [PointInteractable(ax, pts)]; auto = false)
    old = Masque._OVERLAY_CDN[]
    Masque._OVERLAY_CDN[] = cdn
    html = try
        sprint(show, MIME"text/html"(), w)
    finally
        Masque._OVERLAY_CDN[] = old
    end
    @test occursin(cdn.url, html) && occursin(cdn.integrity, html)
    @test !occursin(js, html)
    @test sizeof(html) < sizeof(w.b64) + 8_000
    @test occursin("Masque.mount(img, ", html)
    lit = match(r"mount\(img, (.*), new Promise"s, html).captures[1]
    @test length(JSON3.read(lit; allow_inf = true)["layers"]) == length(w.manifest["layers"])
    # The Pluto widget still inlines the bundle.
    buf = IOBuffer()
    Masque._OVERLAY_CDN[] = cdn
    try
        show(IOContext(buf, :pluto_published_to_js => (io, x) -> print(io, "null")), MIME"text/html"(), w)
    finally
        Masque._OVERLAY_CDN[] = old
    end
    @test occursin(js, String(take!(buf)))
end

@testset "the DocumenterVitepress extension's script-free widget (#668)" begin
    (; fig, ax, pts) = default_fixture()
    w = masque(fig, [PointInteractable(ax, pts)]; auto = false)
    unescape(s) = replace(s, "&quot;" => "\"", "&#39;" => "'", "&apos;" => "'", "&lt;" => "<", "&gt;" => ">", "&amp;" => "&")
    attr(html, name) = unescape(match(Regex("\\s$(name)=(['\"])(.*?)\\1", "s"), html).captures[2])
    show_free(w) = try
        Masque._SCRIPT_FREE_HTML[] = true
        (sprint(show, MIME"text/html"(), w), showable(MIME"image/png"(), w))
    finally
        Masque._SCRIPT_FREE_HTML[] = false
    end
    html, png = show_free(w)
    # No PNG to rank above the HTML, and no `<script>` for the site to hold back.
    @test !png && showable(MIME"image/png"(), w)
    @test !occursin("<script", html)
    @test occursin("<img src=\"data:image/png;base64,$(w.b64)\"", html)
    # The manifest is JSON a browser parses as is; NaN and ±Infinity are strings the loader revives.
    manifest = JSON3.read(attr(html, "data-masque-manifest"))
    @test length(manifest["layers"]) == length(w.manifest["layers"])
    @test manifest["layers"][1]["id"] == w.manifest["layers"][1]["id"]
    json(x) = sprint(Masque._js_literal, x; context = :masque_json => true)
    @test json([NaN, Inf, -Inf, 1.5]) == "[\"\\u0000NaN\",\"\\u0000Inf\",\"\\u0000-Inf\",1.5]"
    @test JSON3.read(json([NaN, Inf])) == ["\0NaN", "\0Inf"]
    # The picture runs the loader, which has no comment left to swallow the next line. Its
    # header asks for one statement per line and comments on lines of their own; a `//`
    # inside a string (a URL) would need this check to change.
    onload = attr(html, "onload")
    @test startswith(onload, "if(!window.__masqueMount){") && endswith(onload, "window.__masqueMount(this.parentElement)")
    @test occursin(Masque._LOADER_JS[], onload)
    @test !isempty(Masque._LOADER_JS[]) && !occursin("//", Masque._LOADER_JS[])
    # A git checkout carries its bundle; a registered install names jsDelivr and the hash.
    @test Masque._OVERLAY_CDN[] === nothing
    @test attr(html, "data-masque-code") == Masque._OVERLAY_JS[]
    @test !occursin(r"\sdata-masque-src=", html)
    old = Masque._OVERLAY_CDN[]
    cdn = (; url = "https://cdn.jsdelivr.net/gh/jowch/Masque.jl@v0.2.2/assets/overlay.js", integrity = "sha384-abc")
    Masque._OVERLAY_CDN[] = cdn
    html2 = try
        first(show_free(w))
    finally
        Masque._OVERLAY_CDN[] = old
    end
    @test attr(html2, "data-masque-src") == cdn.url && attr(html2, "data-masque-integrity") == cdn.integrity
    @test !occursin(r"\sdata-masque-code=", html2)
    # Pluto still gets the live widget.
    buf = IOBuffer()
    Masque._SCRIPT_FREE_HTML[] = true
    try
        show(IOContext(buf, :pluto_published_to_js => (io, x) -> print(io, "null")), MIME"text/html"(), w)
    finally
        Masque._SCRIPT_FREE_HTML[] = false
    end
    @test occursin("window.Masque.mount(currentScript, manifest, invalidation, requestFrame)", String(take!(buf)))
end

@testset "the inlined manifest is a JS literal (#298)" begin
    lit(x) = sprint(Masque._js_literal, x)
    @test lit(nothing) == "null"
    @test lit([true, false]) == "[true,false]"
    # Julia versions print Float32 as `0.1` or `0.1f0`; either way it is a JS number.
    @test replace(lit(Float32[0.1, 1.0e-5, NaN, Inf, -Inf]), "e0," => ",") == "[0.1,1.0e-5,NaN,Infinity,-Infinity]"
    @test lit(1.5) == "1.5" && lit(3) == "3" && lit(:a) == "\"a\""
    @test lit((a = 1, b = (2, 3))) == "{\"a\":1,\"b\":[2,3]}"
    @test lit(Dict("k" => "v")) == "{\"k\":\"v\"}"
    # A `</script>` in a tooltip can't end the script element, and quotes and line
    # separators stay inside the string.
    s = lit("</script> \"q\" \\ \n \u2028")
    @test !occursin('<', s)
    @test s == "\"\\u003c/script> \\\"q\\\" \\\\ \\u000a \\u2028\""
    @test JSON3.read(s) == "</script> \"q\" \\ \n \u2028"
end
