import { describe, it, expect } from "vitest"
import {
    distToSegment, pointInPolygon, findBin, invertAxis, projectAxis, sampleSlice, viewportUnder,
    hitLayer, hitTest, hitTestAt, resolvePayload, panLimits, matrixLimits, orbitAngles, zoomLimits3, zoomAnchor3, panLimits3, mark3, markAt3,
    anchorFor, axisFrame, computeAnchoredPlacement, layerPoint, occludedAt, previewWindows, lineReadout, readoutAt, samplePoint,
    closestPointOnPath, slopScale, innermostView,
} from "../src/geometry"
import { begin as beginThreshold, end as endThreshold, move as moveThreshold } from "../src/drag/threshold"
import { begin as beginView, tip as viewTip, limitsTip, view3Base, rememberView3, seedView3Homes, zoom3 } from "../src/drag/view"
import { createOverlayState } from "../src/state"
import { IDENTITY } from "../src/photo"
import type { AxisTransform, GridGeometry, Hit, HitLayer, Limits3, Manifest, ThresholdGeometry } from "../src/types"

describe("primitives", () => {
    it("distToSegment", () => {
        expect(distToSegment(0, 5, 0, 0, 10, 0)).toBeCloseTo(5)
        expect(distToSegment(-3, 0, 0, 0, 10, 0)).toBeCloseTo(3) // clamps to endpoint
    })
    it("pointInPolygon (even-odd square)", () => {
        const sq = [0, 0, 10, 0, 10, 10, 0, 10]
        expect(pointInPolygon(5, 5, sq)).toBe(true)
        expect(pointInPolygon(15, 5, sq)).toBe(false)
    })
    it("findBin asc + desc", () => {
        expect(findBin([0, 10, 20, 30], 12)).toBe(1)
        expect(findBin([30, 20, 10, 0], 12)).toBe(1) // descending (image y)
        expect(findBin([0, 10], 99)).toBe(-1)
    })
    it("findBin on an interior edge picks the smaller-index bin (both directions)", () => {
        // v==10 brackets bin0=[0,10] and bin1=[10,20]; the old linear scan tested bins in
        // increasing k order with inclusive comparisons on both ends, so bin0 won first.
        expect(findBin([0, 10, 20, 30], 10)).toBe(0)
        expect(findBin([0, 10, 20, 30], 20)).toBe(1)
        // same convention holds for descending edges (image-space y)
        expect(findBin([30, 20, 10, 0], 20)).toBe(0)
        expect(findBin([30, 20, 10, 0], 10)).toBe(1)
    })
    it("findBin: exactly on the outer edges is in range, one step beyond is not", () => {
        expect(findBin([0, 10, 20], 0)).toBe(0)
        expect(findBin([0, 10, 20], 20)).toBe(1)
        expect(findBin([0, 10, 20], -0.001)).toBe(-1)
        expect(findBin([0, 10, 20], 20.001)).toBe(-1)
        expect(findBin([20, 10, 0], 20)).toBe(0)
        expect(findBin([20, 10, 0], 0)).toBe(1)
    })
    it("findBin: NaN query point never hits", () => {
        expect(findBin([0, 10, 20, 30], NaN)).toBe(-1)
    })
    it("findBin: fewer than 2 edges has no bins", () => {
        expect(findBin([], 5)).toBe(-1)
        expect(findBin([5], 5)).toBe(-1)
    })
    it("findBin: duplicate edges (sub-pixel grid, edges collapse under Int quantization)", () => {
        // Masque quantizes edges to Int pixels; a grid with more columns than screen px produces
        // duplicate adjacent edges on the wire. Equivalence with the old linear scan holds here
        // (verified against the linear oracle below), including the zero-width bin[1]=[5,5].
        expect(findBin([0, 5, 5, 10], 3)).toBe(0)
        expect(findBin([0, 5, 5, 10], 5)).toBe(0) // ties still prefer the smaller-index bin
        expect(findBin([0, 5, 5, 10], 7)).toBe(2)
        expect(findBin([10, 5, 5, 0], 3)).toBe(2)
        expect(findBin([10, 5, 5, 0], 7)).toBe(0)
        expect(findBin([5, 5, 5], 5)).toBe(0)
        expect(findBin([5, 5, 5], 4)).toBe(-1)
        expect(findBin([5, 5], 5)).toBe(0)
    })
    it("findBin: a NaN endpoint is a documented, endpoint-only guard — not full oracle equivalence", () => {
        // Precondition (see the findBin doc comment): finite, monotonic edges. Julia's
        // RectInteractable enforces this before a :grid layer ships, so these inputs aren't
        // reachable from it — this pins the defense-in-depth fallback for a hand-built HitLayer
        // that skips that validation, so a future change can't silently regress it to a bogus
        // hit. The guard fires whenever edges[0] or edges[n-1] is non-finite, so all three
        // inputs below return -1 — but only the first matches the old linear scan's answer.
        // The other two are genuine divergences the guard doesn't paper over: [0,10,NaN] has a
        // real bin at v=5 (old scan returns 0 — the NaN only poisons the bin touching it, and v
        // never reaches that bin), and [NaN,10,20] has a real bin at v=15 for the same reason
        // (old scan returns 1). Both are only reachable via a hand-built HitLayer.
        expect(findBin([NaN, NaN, NaN], 5)).toBe(-1) // matches old (-1)
        expect(findBin([0, 10, NaN], 5)).toBe(-1) // diverges from old (0)
        expect(findBin([NaN, 10, 20], 15)).toBe(-1) // diverges from old (1)
    })
})

describe("findBin: binary search matches the old linear scan (oracle)", () => {
    // The oracle is the pre-optimization implementation this replaces: scan bins in increasing
    // k order, inclusive on both ends, return the first match. Kept here (not in src/) purely
    // as a reference for the property comparison below.
    function findBinLinear(edges: number[], v: number): number {
        for (let k = 0; k < edges.length - 1; k++) {
            const a = edges[k], b = edges[k + 1]
            if (v >= Math.min(a, b) && v <= Math.max(a, b)) return k
        }
        return -1
    }

    // Deterministic PRNG (mulberry32) so failures are reproducible without a fixed fixture list.
    function mulberry32(seed: number): () => number {
        let a = seed
        return () => {
            a |= 0; a = (a + 0x6D2B79F5) | 0
            let t = Math.imul(a ^ (a >>> 15), 1 | a)
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296
        }
    }

    it("agrees with the linear oracle over random monotonic edges and query points", () => {
        const rng = mulberry32(20260914)
        for (let trial = 0; trial < 500; trial++) {
            const n = 2 + Math.floor(rng() * 30) // 2..31 edges → 1..30 bins
            const ascending = rng() < 0.5
            // Non-decreasing, occasionally with duplicate adjacent edges (~30% of gaps) — Int
            // quantization of a sub-pixel grid collapses edges on the wire (see the dedicated
            // duplicate-edge unit test above); a plain "always distinct" generator would never
            // exercise that.
            const raw = Array.from({ length: n }, () => rng() * 1000)
            raw.sort((a, b) => a - b)
            for (let k = 1; k < raw.length; k++) {
                if (raw[k] < raw[k - 1]) raw[k] = raw[k - 1]
                else if (raw[k] === raw[k - 1]) { /* keep: exercise the duplicate-edge path */ }
                else if (rng() < 0.3) raw[k] = raw[k - 1] // force an occasional duplicate
            }
            const edges = ascending ? raw : raw.slice().reverse()

            // exercise: random points spanning well outside both ends, at every edge exactly
            // (the tie case), and at bin midpoints.
            const queries: number[] = [edges[0] - 50, edges[n - 1] + 50]
            for (const e of edges) queries.push(e)
            for (let k = 0; k < n - 1; k++) queries.push((edges[k] + edges[k + 1]) / 2)
            for (let q = 0; q < 20; q++) queries.push(edges[0] + (edges[n - 1] - edges[0]) * rng() * 1.4 - (edges[n - 1] - edges[0]) * 0.2)

            for (const v of queries) {
                expect(findBin(edges, v)).toBe(findBinLinear(edges, v))
            }
        }
    })
})

describe("invertAxis", () => {
    const linear: AxisTransform = { xlims: [0, 10], ylims: [0, 100], xscale: "identity", yscale: "identity",
        viewport: [0, 0, 200, 400], xreversed: false, yreversed: false }
    it("linear maps viewport center to mid-data", () => {
        const v = invertAxis(linear, 100, 200)
        expect(v.x).toBeCloseTo(5)
        expect(v.y).toBeCloseTo(50) // y flips: image-mid → data-mid
    })
    it("log scale", () => {
        const t: AxisTransform = { ...linear, xlims: [1, 1000], xscale: "log10" }
        expect(invertAxis(t, 100, 0).x).toBeCloseTo(31.6227, 2) // 10^1.5
    })
    it("log (non-10) scale is treated the same as log10", () => {
        const t: AxisTransform = { ...linear, xlims: [1, 1000], xscale: "log" }
        expect(invertAxis(t, 100, 0).x).toBeCloseTo(31.6227, 2)
    })
    it("categorical x returns a label", () => {
        const t: AxisTransform = { ...linear, xlims: [1, 3], xcats: ["a", "b", "c"] }
        expect(invertAxis(t, 0, 200).x).toBe("a")
        expect(invertAxis(t, 200, 200).x).toBe("c")
    })
    it("reversed x flips the fraction before mapping to data", () => {
        const t: AxisTransform = { ...linear, xreversed: true }
        // left edge (px=0) would normally map to xmin=0; reversed maps it to xmax=10
        expect(invertAxis(t, 0, 200).x).toBeCloseTo(10)
        expect(invertAxis(t, 200, 200).x).toBeCloseTo(0)
    })
    it("reversed y flips the fraction before mapping to data", () => {
        const t: AxisTransform = { ...linear, yreversed: true }
        // top edge (py=0) normally maps to ymax=100 (fy=1); reversed maps it to ymin=0
        expect(invertAxis(t, 100, 0).y).toBeCloseTo(0)
        expect(invertAxis(t, 100, 400).y).toBeCloseTo(100)
    })
})

describe("invertAxis / projectAxis on a polar axis", () => {
    // A 400×200 viewport over the Cartesian window [-4, 4] × [-2, 2]: uniform scale, letterboxed.
    const frame = { theta_as_x: true, direction: 1, theta_0: 0, r0: 0, branch: [0, 2 * Math.PI] as [number, number] }
    const polar: AxisTransform = { xlims: [-4, 4], ylims: [-2, 2], xscale: "identity", yscale: "identity",
        viewport: [10, 20, 400, 200], xreversed: false, yreversed: false, ispolar: true, polar: frame }
    it("reads θ counterclockwise from +x with y up, and r from the centre", () => {
        const right = invertAxis(polar, 10 + 300, 20 + 100) // Cartesian (2, 0)
        expect(right.x).toBeCloseTo(0); expect(right.y).toBeCloseTo(2)
        const up = invertAxis(polar, 10 + 200, 20 + 50) // Cartesian (0, 1): image up is +y
        expect(up.x).toBeCloseTo(Math.PI / 2); expect(up.y).toBeCloseTo(1)
        const down = invertAxis(polar, 10 + 200, 20 + 150) // (0, -1) folds into 0..2π
        expect(down.x).toBeCloseTo(3 * Math.PI / 2)
    })
    it("the origin reads θ = 0 and r = r0", () => {
        const o = invertAxis({ ...polar, polar: { ...frame, r0: 0.5 } }, 10 + 200, 20 + 100)
        expect(o.x).toBe(0); expect(o.y).toBeCloseTo(0.5)
    })
    it("keeps extrapolating past the disc, in the letterbox", () => {
        const c = invertAxis(polar, 10, 20) // top-left corner = Cartesian (-4, 2)
        expect(c.y).toBeCloseTo(Math.hypot(4, 2))
        expect(c.x).toBeCloseTo(Math.atan2(2, -4))
    })
    it("applies direction, theta_0, r0, and the sector branch", () => {
        const f = { ...frame, direction: -1, theta_0: 0.3, r0: 1, branch: [-Math.PI, Math.PI] as [number, number] }
        const t: AxisTransform = { ...polar, polar: f }
        for (const [theta, r] of [[-0.2, 2], [0.4, 3.5], [-2.9, 1.5], [3.0, 2.5]]) {
            const p = projectAxis(t, theta, r)
            const v = invertAxis(t, p.x, p.y)
            expect(v.x).toBeCloseTo(theta, 9); expect(v.y).toBeCloseTo(r, 9)
        }
    })
    it("swaps the pair when theta_as_x is false", () => {
        const t: AxisTransform = { ...polar, polar: { ...frame, theta_as_x: false } }
        const v = invertAxis(t, 10 + 200, 20 + 50)
        expect(v.x).toBeCloseTo(1); expect(v.y).toBeCloseTo(Math.PI / 2)
        const p = projectAxis(t, 1, Math.PI / 2)
        expect(p.x).toBeCloseTo(210); expect(p.y).toBeCloseTo(70)
    })
})

describe("hitLayer + hitTest", () => {
    const circles: HitLayer = { id: "pts", kind: "circles", geometry: [100, 100, 10, 300, 300, 10],
        payloads: [{ i: 0 }, { i: 1 }], axis: "ax1", events: ["click", "hover"] }
    it("hits a circle, misses empty space", () => {
        expect(hitLayer(circles, 100, 100)?.index).toBe(0)
        expect(hitLayer(circles, 305, 300)?.index).toBe(1) // within radius+tol
        expect(hitLayer(circles, 500, 500)).toBeNull()
    })
    it("circle tolerance boundary: exactly r+HIT_TOL hits, one px beyond misses", () => {
        // HIT_TOL = 4px slack; r=10 → hit radius 14
        const one: HitLayer = { ...circles, geometry: [0, 0, 10] }
        expect(hitLayer(one, 14, 0)).not.toBeNull()
        expect(hitLayer(one, 15, 0)).toBeNull()
    })
    it("zero-radius circle still hits at its own tolerance ring, misses beyond it", () => {
        const zero: HitLayer = { ...circles, geometry: [50, 50, 0] }
        expect(hitLayer(zero, 50, 50)).not.toBeNull()   // dead center
        expect(hitLayer(zero, 54, 50)).not.toBeNull()   // within HIT_TOL
        expect(hitLayer(zero, 55, 50)).toBeNull()       // just beyond
    })
    it("non-finite circle coordinates never match (no crash)", () => {
        const nan: HitLayer = { ...circles, geometry: [NaN, NaN, 10] }
        expect(hitLayer(nan, 0, 0)).toBeNull()
    })
    it("rects hit-test: inside the half-extents hits, outside misses", () => {
        const rects: HitLayer = { id: "bars", kind: "rects", geometry: [100, 100, 40, 20], payloads: [{ i: 0 }], axis: "ax1", events: ["click"] }
        expect(hitLayer(rects, 100, 100)).toMatchObject({ index: 0 })
        expect(hitLayer(rects, 119, 109)).toMatchObject({ index: 0 }) // just inside half-extents (20,10)
        expect(hitLayer(rects, 121, 100)).toBeNull()                  // just outside half-width
        expect(hitLayer(rects, 500, 500)).toBeNull()
    })
    it("rects with labels: a value label answers as its bar (#698)", () => {
        // two bars, each with its label 15 px above it
        const rects: HitLayer = {
            id: "bars", kind: "rects", geometry: [100, 100, 40, 20, 200, 100, 40, 20], payloads: [{}, {}],
            axis: "ax1", events: ["click", "hover"], labels: [100, 75, 20, 10, 200, 75, 20, 10],
        }
        expect(hitLayer(rects, 105, 72)).toMatchObject({ index: 0, geom_: ["rect", 100, 100, 40, 20] })
        expect(hitLayer(rects, 195, 78)).toMatchObject({ index: 1, geom_: ["rect", 200, 100, 40, 20] })
        expect(hitLayer(rects, 150, 75)).toBeNull()      // between the labels
        expect(hitLayer({ ...rects, labels: undefined }, 105, 72)).toBeNull()
        // a label with no box (NaN) never answers
        expect(hitLayer({ ...rects, labels: [NaN, NaN, NaN, NaN, 200, 75, 20, 10] }, 100, 75)).toBeNull()
        // stacked: segment 0's label is printed over segment 1, drawn on top, so it answers as 0
        const stack: HitLayer = {
            id: "bars", kind: "rects", geometry: [100, 100, 40, 20, 100, 80, 40, 20], payloads: [{}, {}],
            axis: "ax1", events: ["click", "hover"], labels: [100, 85, 20, 8, 100, 65, 20, 8],
        }
        expect(hitLayer(stack, 100, 85)).toMatchObject({ index: 0, geom_: ["rect", 100, 100, 40, 20] })
        expect(hitLayer(stack, 100, 75)).toMatchObject({ index: 1 })  // segment 1 off its neighbour's label
    })
    it("rects with tol: the outline reach responds, inside a neighbour still wins", () => {
        // two touching bars, 40 wide, with a 4 px outline reach
        const rects: HitLayer = {
            id: "bars", kind: "rects", geometry: [100, 100, 40, 20, 140, 100, 40, 20], tol: 4,
            payloads: [{ i: 0 }, { i: 1 }], axis: "ax1", events: ["click"],
        }
        expect(hitLayer(rects, 100, 113)).toMatchObject({ index: 0 })   // 3 px below the edge
        expect(hitLayer(rects, 100, 115)).toBeNull()                     // 5 px below
        expect(hitLayer(rects, 77, 112)).toMatchObject({ index: 0 })     // corner: hypot(3, 2) <= 4
        expect(hitLayer(rects, 77, 113)).toBeNull()                      // hypot(3, 3) > 4
        expect(hitLayer(rects, 122, 100)).toMatchObject({ index: 1 })   // inside bar 1, in bar 0's reach
        expect(hitLayer(rects, 100, 113)?.geom_).toEqual(["rect", 100, 100, 40, 20])   // highlight is the bar itself
    })
    it("rects with order: the first in order wins an overlap, and one left out never hits", () => {
        // three overlapping labels; 2 is nearest the camera, 0 is not drawn
        const rects: HitLayer = {
            id: "text", kind: "rects", geometry: [100, 100, 40, 20, 110, 100, 40, 20, 120, 100, 40, 20], order: [2, 1],
            payloads: [{ i: 0 }, { i: 1 }, { i: 2 }], axis: "ax1", events: ["click"],
        }
        expect(hitLayer(rects, 115, 100)).toMatchObject({ index: 2 })   // inside all three
        expect(hitLayer(rects, 95, 100)).toMatchObject({ index: 1 })    // inside 0 and 1
        expect(hitLayer(rects, 82, 100)).toBeNull()                     // inside 0 only
        // no order: the last one listed is drawn on top (#340)
        expect(hitLayer({ ...rects, order: undefined }, 115, 100)).toMatchObject({ index: 2 })
        expect(hitLayer({ ...rects, order: undefined }, 95, 100)).toMatchObject({ index: 1 })
        expect(hitLayer({ ...rects, order: undefined }, 82, 100)).toMatchObject({ index: 0 })
    })
    it("overlapping circles: the last listed wins, or the first in order (#331)", () => {
        const pair: HitLayer = { ...circles, geometry: [100, 100, 10, 110, 100, 10, 300, 300, 10], payloads: [{}, {}, {}] }
        expect(hitLayer(pair, 105, 100)?.index).toBe(1)    // inside both: 1 is drawn over 0
        expect(hitLayer(pair, 92, 100)?.index).toBe(0)     // inside 0 only
        expect(hitLayer(pair, 300, 300)?.index).toBe(2)
        // nearest first on an Axis3; 2 is not drawn
        const deep: HitLayer = { ...pair, order: [0, 1] }
        expect(hitLayer(deep, 105, 100)?.index).toBe(0)
        expect(hitLayer(deep, 118, 100)?.index).toBe(1)
        expect(hitLayer(deep, 300, 300)).toBeNull()
    })
    it("neighbouring circles: inside one beats the other's reach", () => {
        // radius 5 at x = 0 and x = 12: they don't overlap, but each one's 4 px reach covers
        // the other's edge
        const pair: HitLayer = { ...circles, geometry: [0, 0, 5, 12, 0, 5], payloads: [{}, {}] }
        expect(hitLayer(pair, 3, 0)?.index).toBe(0)    // inside 0, in 1's reach
        expect(hitLayer(pair, 8, 0)?.index).toBe(1)    // inside 1, in 0's reach
        expect(hitLayer(pair, 6, 0)?.index).toBe(1)    // in both reaches: the top one, 1
        expect(hitLayer({ ...pair, order: [0, 1] }, 6, 0)?.index).toBe(0)
        expect(hitLayer({ ...pair, order: [0, 1] }, 8, 0)?.index).toBe(1)
    })
    it("overlapping spheres: the top one drawn under the pointer wins before a circle's reach (#331)", () => {
        // 0 is in front: a wide, flat ellipse (40 × 10 px semi-axes) whose hit circle (r 40)
        // reaches over 1, a round sphere just below it.
        const spheres: HitLayer = {
            ...circles, geometry: [100, 100, 40, 100, 130, 15], payloads: [{}, {}], order: [0, 1],
            ellipses: [1600, 0, 100, 225, 0, 225],
        }
        expect(hitLayer(spheres, 100, 105)?.index).toBe(0)    // inside 0's ellipse
        expect(hitLayer(spheres, 100, 125)?.index).toBe(1)    // 0's circle, but 1 is drawn there
        expect(hitLayer({ ...spheres, ellipses: undefined }, 100, 125)?.index).toBe(0)
        expect(hitLayer(spheres, 135, 100)?.index).toBe(0)    // inside 0's ellipse only
        expect(hitLayer(spheres, 100, 75)?.index).toBe(0)     // outside both ellipses: 0's reach
        // a clipped sphere (no outline) still never hits
        const clipped: HitLayer = { ...spheres, geometry: [NaN, NaN, 0, 100, 130, 15], ellipses: [0, 0, 0, 225, 0, 225] }
        expect(hitLayer(clipped, 100, 100)).toBeNull()
        expect(hitLayer(clipped, 100, 130)?.index).toBe(1)
    })
    it("overlapping polygons: the last listed wins", () => {
        const polys: HitLayer = {
            id: "polys", kind: "polygons", axis: "ax1", events: ["click"], payloads: [{}, {}],
            geometry: [[0, 0, 20, 0, 20, 20, 0, 20], [10, 10, 30, 10, 30, 30, 10, 30]],
        }
        expect(hitLayer(polys, 15, 15)?.index).toBe(1)
        expect(hitLayer(polys, 5, 5)?.index).toBe(0)
    })
    it("polygons with tol: the outline reach responds, inside a neighbour still wins", () => {
        const polys: HitLayer = {
            id: "polys", kind: "polygons", axis: "ax1", events: ["click"], payloads: [{ i: 0 }, { i: 1 }], tol: 4,
            geometry: [[0, 0, 10, 0, 10, 10, 0, 10], [10, 0, 20, 0, 20, 10, 10, 10]],
        }
        expect(hitLayer(polys, 5, 13)).toMatchObject({ index: 0 })
        expect(hitLayer(polys, 5, 15)).toBeNull()
        expect(hitLayer(polys, 12, 5)).toMatchObject({ index: 1 })
        expect(hitLayer({ ...polys, tol: undefined }, 5, 13)).toBeNull()
    })
    it("between two outlines, the nearer one wins", () => {
        // a 6 px gap with a 4 px reach: a point 4 px from the first and 2 px from the second
        const rects: HitLayer = {
            id: "bars", kind: "rects", geometry: [100, 100, 40, 20, 146, 100, 40, 20], tol: 4,
            payloads: [{ i: 0 }, { i: 1 }], axis: "ax1", events: ["click"],
        }
        expect(hitLayer(rects, 124, 100)).toMatchObject({ index: 1 })
        expect(hitLayer(rects, 122, 100)).toMatchObject({ index: 0 })
        const polys: HitLayer = {
            id: "polys", kind: "polygons", axis: "ax1", events: ["click"], payloads: [{ i: 0 }, { i: 1 }], tol: 4,
            geometry: [[0, 0, 10, 0, 10, 10, 0, 10], [16, 0, 26, 0, 26, 10, 16, 10]],
        }
        expect(hitLayer(polys, 14, 5)).toMatchObject({ index: 1 })
        expect(hitLayer(polys, 12, 5)).toMatchObject({ index: 0 })
    })
    it("polyline: nearest segment wins, NaN vertices create a gap that's skipped, tolerance applies", () => {
        // three sub-lines: [0,0]-[10,0], a NaN gap, [20,0]-[30,0], another gap, [40,0]-[50,10]
        const pl: HitLayer = {
            id: "line", kind: "polyline", axis: "ax1", events: ["hover"], payloads: [],
            geometry: [0, 0, 10, 0, NaN, NaN, 20, 0, 30, 0, NaN, NaN, 40, 0, 50, 10],
        }
        // near the first sub-segment
        expect(hitLayer(pl, 5, 1)).toMatchObject({ index: 0 })
        // near the second sub-segment (index 3, after the NaN-bounded segments are skipped)
        expect(hitLayer(pl, 25, 1)).toMatchObject({ index: 3 })
        // far from every real segment → miss (the NaN-adjacent virtual segments must not match)
        expect(hitLayer(pl, 15, 20)).toBeNull()
        // beyond SEG_TOL (8px) from the nearest real segment
        expect(hitLayer(pl, 5, 20)).toBeNull()
    })
    it("lines: any edge of a path is the same element, and a second path is the next index", () => {
        const lines: HitLayer = {
            id: "curves", kind: "lines", axis: "ax1", events: ["hover"], payloads: [{}, {}],
            geometry: [[0, 0, 10, 0, NaN, NaN, 20, 0, 30, 0], [0, 40, 30, 40]],
        }
        const a = hitLayer(lines, 5, 1)
        const b = hitLayer(lines, 25, 1)
        expect(a).toMatchObject({ index: 0 })
        expect(b).toMatchObject({ index: 0 })
        expect(a?.geom_).toEqual(["path", [0, 0, 10, 0, NaN, NaN, 20, 0, 30, 0]])
        expect(b?.geom_).toEqual(a?.geom_)
        expect(hitLayer(lines, 15, 40)).toMatchObject({ index: 1, geom_: ["path", [0, 40, 30, 40]] })
        expect(hitLayer(lines, 5, 20)).toBeNull()
    })
    it("segments: nearest of several disjoint segments wins; non-finite endpoints just don't match", () => {
        const segs: HitLayer = {
            id: "segs", kind: "segments", axis: "ax1", events: ["hover"], payloads: [],
            geometry: [0, 0, 10, 0, 100, 100, 110, 100],
        }
        expect(hitLayer(segs, 5, 1)).toMatchObject({ index: 0 })
        expect(hitLayer(segs, 105, 101)).toMatchObject({ index: 1 })
        expect(hitLayer(segs, 50, 50)).toBeNull() // equidistant-ish but beyond tolerance either way
        const nanSegs: HitLayer = { ...segs, geometry: [NaN, NaN, NaN, NaN, 5, 0, 15, 0] }
        expect(hitLayer(nanSegs, 10, 2)).toMatchObject({ index: 1 }) // NaN segment never wins, no crash
    })
    it("polygons: even-odd hit-tests each ring independently, first containing ring wins", () => {
        const square = [0, 0, 10, 0, 10, 10, 0, 10]
        const triangle = [20, 0, 30, 0, 25, 10]
        const polys: HitLayer = { id: "polys", kind: "polygons", axis: "ax1", events: ["click"], payloads: [{ i: 0 }, { i: 1 }],
            geometry: [square, triangle] }
        expect(hitLayer(polys, 5, 5)).toMatchObject({ index: 0 })
        expect(hitLayer(polys, 25, 3)).toMatchObject({ index: 1 })
        expect(hitLayer(polys, 100, 100)).toBeNull()
    })
    it("polygons: a ring group excludes each hole, and the element drawn there can still win", () => {
        const outer = [0, 0, 100, 0, 100, 100, 0, 100]
        const holeA = [10, 10, 30, 10, 30, 30, 10, 30]
        const holeB = [60, 60, 80, 60, 80, 80, 60, 80]
        const disk = [10, 10, 30, 10, 30, 30, 10, 30] // fills hole A; hole B stays empty
        const polys: HitLayer = {
            id: "polys", kind: "polygons", axis: "ax1", events: ["hover"],
            payloads: [{ low: 0 }, { low: 1 }],
            geometry: [[outer, holeA, holeB], disk],
        }
        expect(hitLayer(polys, 50, 50)).toMatchObject({ index: 0 })  // filled region between the holes
        expect(hitLayer(polys, 20, 20)).toMatchObject({ index: 1 })  // hole A → the inner disk
        expect(hitLayer(polys, 70, 70)).toBeNull()                   // hole B, nothing drawn there
        expect(hitLayer(polys, 200, 200)).toBeNull()
        // Centroid of this exterior sits in its hole, so the pointer path uses the cursor.
        const annulus = [0, 0, 40, 0, 40, 40, 0, 40]
        const mid = [10, 10, 30, 10, 30, 30, 10, 30]
        const holed: Hit = { layer: polys, index: 0, geom_: ["poly", [annulus, mid]] }
        expect(anchorFor(holed, { x: 5, y: 5 })).toEqual({ x: 5, y: 5, top: 5 })
        expect(anchorFor(holed, null)).toEqual({ x: 20, y: 20, top: 20 })
    })
    it("polygons: an even-odd ring with a bridged hole excludes the hole's interior", () => {
        // Outer 0..10 square, bridged out-and-back to an inner 3..7 hole: the bridge edge is
        // traversed twice (there and back), so its ray-crossings cancel and even-odd only "sees"
        // the outer boundary XOR the hole boundary — the hole's interior reads as outside.
        const ring = [0, 0, 10, 0, 10, 10, 0, 10, 0, 0, 3, 3, 7, 3, 7, 7, 3, 7, 3, 3, 0, 0]
        expect(pointInPolygon(5, 5, ring)).toBe(false)   // inside the hole → excluded
        expect(pointInPolygon(1, 1, ring)).toBe(true)    // in the annulus between hole and outer edge
        expect(pointInPolygon(20, 20, ring)).toBe(false) // outside entirely
    })
    it("empty layer geometry never hits", () => {
        const emptyCircles: HitLayer = { id: "pts", kind: "circles", geometry: [], payloads: [], axis: "ax1", events: ["hover"] }
        expect(hitLayer(emptyCircles, 0, 0)).toBeNull()
        const emptyPolys: HitLayer = { id: "polys", kind: "polygons", geometry: [], payloads: [], axis: "ax1", events: ["hover"] }
        expect(hitLayer(emptyPolys, 0, 0)).toBeNull()
    })
    it("grid inverts pixel to (i,j) + value", () => {
        const grid: HitLayer = { id: "hm", kind: "grid", axis: "ax1", events: ["hover"], payloads: [],
            geometry: { xedges: [0, 10, 20], yedges: [0, 10, 20], ncols: 2, nrows: 2, values: [11, 12, 21, 22] } }
        const h = hitLayer(grid, 15, 5)
        expect(h?.grid_).toEqual([1, 0, 12]) // i=1, j=0, values[0*2+1]
    })
    it("grid misses outside every bin on either axis", () => {
        const grid: HitLayer = { id: "hm", kind: "grid", axis: "ax1", events: ["hover"], payloads: [],
            geometry: { xedges: [0, 10, 20], yedges: [0, 10, 20], ncols: 2, nrows: 2, values: [11, 12, 21, 22] } }
        expect(hitLayer(grid, 99, 5)).toBeNull()  // x outside every bin
        expect(hitLayer(grid, 5, 99)).toBeNull()  // y outside every bin
    })
    it("grid still hits (i,j) when values[] was dropped", () => {
        const grid: HitLayer = { id: "hm", kind: "grid", axis: "ax1", events: ["hover"], payloads: [],
            geometry: { xedges: [0, 10, 20], yedges: [0, 10, 20], ncols: 2, nrows: 2 } } // no values
        const h = hitLayer(grid, 15, 5)
        expect(h?.grid_).toEqual([1, 0, undefined]) // index found; value absent, no crash
    })
    it("grid sample reports the pixel-center cell and highlights that screen pixel", () => {
        const grid: HitLayer = { id: "hm", kind: "grid", axis: "ax1", events: ["hover"], payloads: [],
            geometry: {
                xedges: [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20], yedges: [0, 10],
                ncols: 10, nrows: 1,
                sample: [3.5, NaN], sncols: 2, snrows: 1,
                sample_origin: [0, 0], sample_span: [20, 10], sample_px: 10,
            } }
        // (5, 5) is sample (0, 0). Its center is (5, 5), source bin i=2 (between 4 and 6).
        const h = hitLayer(grid, 5, 5)
        expect(h?.grid_).toEqual([2, 0, 3.5])
        expect(h?.geom_).toEqual(["rect", 5, 5, 10, 10])
        // Sample 1 is NaN, but its center (15, 5) sits in source bin i=7. That cell is still a hit.
        const nanHit = hitLayer(grid, 15, 5)
        expect(nanHit?.grid_).toEqual([7, 0, NaN])
        expect(nanHit?.geom_).toEqual(["rect", 15, 5, 10, 10])
        expect(hitLayer(grid, 25, 5)).toBeNull() // outside the sampled viewport
        // Same NaN sample, but the source edges stop at 10, so center 15 misses. No hit.
        const margin: HitLayer = { ...grid, geometry: { ...(grid.geometry as GridGeometry), xedges: [0, 10], ncols: 1 } }
        expect(hitLayer(margin, 5, 5)?.grid_).toEqual([0, 0, 3.5])
        expect(hitLayer(margin, 15, 5)).toBeNull()
        const infGrid: HitLayer = { ...grid, geometry: { ...(grid.geometry as GridGeometry), sample: [Infinity, 1] } }
        expect(hitLayer(infGrid, 5, 5)?.grid_).toEqual([2, 0, Infinity])
    })
    it("grid sample's last bin is the remainder, and the far edge still hits", () => {
        const grid: HitLayer = { id: "hm", kind: "grid", axis: "ax1", events: ["hover"], payloads: [],
            geometry: {
                xedges: [0, 15], yedges: [0, 10], ncols: 1, nrows: 1,
                sample: [1, 2], sncols: 2, snrows: 1,
                sample_origin: [0, 0], sample_span: [15, 10], sample_px: 10,
            } }
        const h = hitLayer(grid, 12, 5)
        expect(h?.grid_).toEqual([0, 0, 2])
        expect(h?.geom_).toEqual(["rect", 12.5, 5, 5, 10])
        const edge: HitLayer = { id: "hm", kind: "grid", axis: "ax1", events: ["hover"], payloads: [],
            geometry: {
                xedges: [0, 20], yedges: [0, 10], ncols: 1, nrows: 1,
                sample: [1, 2], sncols: 2, snrows: 1,
                sample_origin: [0, 0], sample_span: [20, 10], sample_px: 10,
            } }
        expect(hitLayer(edge, 20, 5)?.grid_).toEqual([0, 0, 2])
        expect(hitLayer(edge, 20.001, 5)).toBeNull()
    })
    it("hitTest respects the event filter and manifest order", () => {
        const m: Manifest = { width: 400, height: 400, scaling: 2, transforms: {},
            layers: [{ ...circles, events: ["hover"] }] }
        expect(hitTest(m, 100, 100, "hover")?.layer.id).toBe("pts")
        expect(hitTest(m, 100, 100, "click")).toBeNull() // not a click layer
    })
    it("two axis readouts each answer their own panel (#287)", () => {
        const tf = (viewport: number[]) => ({ viewport }) as unknown as AxisTransform
        const axis = (id: string, ax: string): HitLayer =>
            ({ id, kind: "axis", axis: ax, events: ["click", "hover"], payloads: [], geometry: null })
        const m = {
            width: 400, height: 200, scaling: 1,
            transforms: { a1: tf([10, 10, 170, 180]), a2: tf([210, 10, 170, 180]), cb: tf([385, 10, 10, 180]) },
            layers: [
                axis("axis", "a1"), axis("axis_2", "a2"),
                { id: "cb", kind: "axis", bond: "colorbar", axis: "cb", events: ["hover"], payloads: [], geometry: [385, 10, 10, 180] },
            ],
        } as unknown as Manifest
        expect(hitTest(m, 50, 100, "click")?.layer.id).toBe("axis")
        expect(hitTest(m, 300, 100, "click")?.layer.id).toBe("axis_2")
        expect(hitTestAt(m, 300, 100, { s: 1, tx: 0, ty: 0 }, "hover")?.layer.id).toBe("axis_2")
        // Outside every axis the first readout still answers, as a single one does.
        expect(hitTest(m, 195, 100, "click")?.layer.id).toBe("axis")
        expect(hitTest(m, 390, 100, "hover")?.layer.id).toBe("axis")
        // A readout that doesn't listen for the event doesn't take the panel.
        const hoverOnly = { ...m, layers: [axis("axis", "a1"), { ...axis("axis_2", "a2"), events: ["hover"] }] }
        expect(hitTest(hoverOnly, 300, 100, "click")?.layer.id).toBe("axis")
        // A readout whose axis has no transform claims no panel.
        const orphan = { ...m, layers: [axis("axis", "a1"), axis("axis_2", "gone")] }
        expect(hitTest(orphan, 300, 100, "click")?.layer.id).toBe("axis")
    })
    it("hitTestAt unmaps data layers and keeps legend, colorbar, and view in layout pixels", () => {
        const photo = { s: 2, tx: -100, ty: -50 }
        const m: Manifest = {
            width: 400, height: 400, scaling: 1, transforms: {},
            layers: [
                { id: "pts", kind: "circles", axis: "ax", events: ["hover"], payloads: [{}], geometry: [50, 40, 5] },
                { id: "legend", kind: "rects", bond: "legend", axis: "ax", events: ["hover"], payloads: [{}], geometry: [10, 10, 8, 8] },
                { id: "cb", kind: "axis", bond: "colorbar", axis: "ax", events: ["hover"], payloads: [], geometry: [300, 20, 40, 80] },
                { id: "view", kind: "view", axis: "ax", events: ["drag"], payloads: [], geometry: { x: 0, y: 0, w: 400, h: 400, mode: "pan" } },
            ],
        }
        // circle content (50, 40) is drawn at layout (0, 30). The pre-slide point is a miss.
        expect(hitTestAt(m, 0, 30, photo, "hover")?.layer.id).toBe("pts")
        expect(hitTestAt(m, 50, 40, photo, "hover")?.layer.id).not.toBe("pts")
        // legend center (10, 10) did not move. Unmapping it would test content (55, 30) and miss.
        expect(hitTestAt(m, 10, 10, photo, "hover")?.layer.id).toBe("legend")
        expect(hitTestAt(m, 320, 60, photo, "hover")?.layer.id).toBe("cb")
        expect(hitTestAt(m, 10, 10, photo, "drag")?.layer.id).toBe("view")
    })
    it("hitTestAt skips clipped data so a colorbar outside the pan view still wins", () => {
        // Viewport ends at x = 800. Zoom s = 2 about x = 400 gives tx = -400.
        // unmap(840) = 620, inside the grid, but that cell is drawn outside the clip.
        const photo = { s: 2, tx: -400, ty: 0 }
        const m: Manifest = {
            width: 1200, height: 400, scaling: 1, transforms: {},
            layers: [
                { id: "cells", kind: "grid", axis: "ax", events: ["click", "hover"], payloads: [],
                    geometry: { xedges: [0, 800], yedges: [0, 400], ncols: 1, nrows: 1 } },
                { id: "cb", kind: "axis", bond: "colorbar", axis: "ax", events: ["click", "hover"], payloads: [],
                    geometry: [820, 40, 80, 200] },
                { id: "view", kind: "view", axis: "ax", events: ["drag"], payloads: [],
                    geometry: { x: 0, y: 0, w: 800, h: 400, mode: "pan" } },
            ],
        }
        expect(hitTestAt(m, 840, 100, photo, "click", "view")?.layer.id).toBe("cb")
        expect(hitTestAt(m, 400, 100, photo, "click", "view")?.layer.id).toBe("cells")
    })
    it("resolvePayload returns the element payload", () => {
        const m: Manifest = { width: 400, height: 400, scaling: 2, transforms: {}, layers: [circles] }
        const hit = hitTest(m, 300, 300, "click")!
        expect(resolvePayload(hit, m, 300, 300)).toEqual({ i: 1 })
    })
    it("resolvePayload omits value entirely when values[] was dropped", () => {
        const grid: HitLayer = { id: "hm", kind: "grid", axis: "ax1", events: ["click"], payloads: [],
            geometry: { xedges: [0, 10, 20], yedges: [0, 10, 20], ncols: 2, nrows: 2 } } // no values
        const m: Manifest = { width: 20, height: 20, scaling: 1, transforms: {}, layers: [grid] }
        const hit = hitTest(m, 15, 5, "click")!
        const pl = resolvePayload(hit, m, 15, 5)
        expect(pl).toEqual({ i: 1, j: 0 }) // {i,j} only — no `value` key, not value:undefined
        expect("value" in (pl as object)).toBe(false)
    })
    it("resolvePayload includes value when values[] is present", () => {
        const grid: HitLayer = { id: "hm", kind: "grid", axis: "ax1", events: ["click"], payloads: [],
            geometry: { xedges: [0, 10, 20], yedges: [0, 10, 20], ncols: 2, nrows: 2, values: [11, 12, 21, 22] } }
        const m: Manifest = { width: 20, height: 20, scaling: 1, transforms: {}, layers: [grid] }
        const hit = hitTest(m, 15, 5, "click")!
        expect(resolvePayload(hit, m, 15, 5)).toEqual({ i: 1, j: 0, value: 12 })
    })
})

describe("segments/polyline per-layer tol", () => {
    const seg: HitLayer = { id: "segs", kind: "segments", geometry: [0, 0, 100, 0], payloads: [{}], axis: "ax1", events: ["hover"] }
    it("a per-layer tol overrides SEG_TOL in both directions (tighter and looser)", () => {
        // 6px from the line: outside a tight custom tol=2, but inside a loose custom
        // tol=20 — both bracket the default SEG_TOL=8, so this only passes if `tol` is
        // actually read from the layer instead of falling back to SEG_TOL.
        const tight = { ...seg, tol: 2 }
        const loose = { ...seg, tol: 20 }
        expect(hitLayer(tight, 50, 6)).toBeNull()          // 6px > tol=2
        expect(hitLayer(loose, 50, 6)).toMatchObject({ index: 0 }) // 6px <= tol=20
    })
    it("missing tol falls back to SEG_TOL", () => {
        expect(hitLayer(seg, 50, 7)).toMatchObject({ index: 0 })  // 7px <= SEG_TOL=8
        expect(hitLayer(seg, 50, 9)).toBeNull()                   // 9px > SEG_TOL=8
    })
    it("polyline honors the same per-layer tol", () => {
        const line: HitLayer = { ...seg, kind: "polyline", geometry: [0, 0, 100, 0], tol: 3 }
        expect(hitLayer(line, 50, 2)).toMatchObject({ index: 0 }) // 2px <= tol=3
        expect(hitLayer(line, 50, 5)).toBeNull()                  // 5px > tol=3
    })
})

describe("threshold hit-test", () => {
    const h: HitLayer = { id: "thr", kind: "threshold", axis: "ax1", events: ["drag"], payloads: [],
        geometry: { orientation: "h", pos: 100, span: [0, 200] } }
    it("hits within SEG_TOL of a horizontal line, misses beyond", () => {
        expect(hitLayer(h, 50, 102)).toMatchObject({ index: 0 })       // 2px ≤ 8
        expect(hitLayer(h, 50, 120)).toBeNull()                        // 20px
        expect(hitLayer(h, 50, 100)?.geom_).toEqual(["seg", 0, 100, 200, 100])
    })
    it("vertical line hits along x", () => {
        const v: HitLayer = { ...h, geometry: { orientation: "v", pos: 80, span: [0, 400] } }
        expect(hitLayer(v, 83, 200)).toMatchObject({ index: 0 })
        expect(hitLayer(v, 130, 200)).toBeNull()
    })
})

describe("roi hit-test", () => {
    const roi: HitLayer = { id: "roi", kind: "roi", axis: "ax1", events: ["drag"], payloads: [],
        geometry: { x: 100, y: 50, w: 200, h: 120, handle: 8 } }
    it("corners take precedence, then edges, then interior, else miss", () => {
        expect(hitLayer(roi, 100, 50)).toMatchObject({ roiPart_: { corner: 0 } })   // TL
        expect(hitLayer(roi, 300, 170)).toMatchObject({ roiPart_: { corner: 2 } })  // BR (x+w, y+h)
        expect(hitLayer(roi, 200, 50)).toMatchObject({ roiPart_: { edge: "n" } })   // top midpoint
        expect(hitLayer(roi, 200, 170)).toMatchObject({ roiPart_: { edge: "s" } })  // bottom midpoint
        expect(hitLayer(roi, 100, 110)).toMatchObject({ roiPart_: { edge: "w" } })  // left midpoint
        expect(hitLayer(roi, 300, 110)).toMatchObject({ roiPart_: { edge: "e" } })  // right midpoint
        expect(hitLayer(roi, 200, 110)).toMatchObject({ roiPart_: { move: true } }) // interior
        expect(hitLayer(roi, 50, 50)).toBeNull()                                    // outside
    })
    it("hit half-size is max(2 * handle, 6px); handle is the hit size, not the drawn grip", () => {
        const tiny: HitLayer = { ...roi, geometry: { x: 100, y: 50, w: 200, h: 120, handle: 1 } }
        // handle=1 is the manifest hit size. The painted grip is HANDLE_CSS. The hit
        // half-size floors at 6px.
        expect(hitLayer(tiny, 100, 56)).toMatchObject({ roiPart_: { corner: 0 } }) // 6px from the TL corner
        expect(hitLayer(tiny, 100, 40)).toBeNull() // 10px away (and outside the box entirely) → miss
    })
    it("on a small ROI where corner and edge hit boxes overlap, the corner wins (checked first)", () => {
        // 20x20 ROI with handle=8 → hit half-size 16px; corner (0,0) and edge midpoints (10,0)/(0,10)
        // are all within 16px of each other, so a point roughly between them must still resolve
        // to the two-axis corner drag, not a one-axis edge drag.
        const small: HitLayer = { id: "roi", kind: "roi", axis: "ax1", events: ["drag"], payloads: [],
            geometry: { x: 0, y: 0, w: 20, h: 20, handle: 8 } }
        expect(hitLayer(small, 3, 3)).toMatchObject({ roiPart_: { corner: 0 } })
    })
})

describe("hit slack keeps its on-screen size when the figure is shown narrower (#527)", () => {
    const m = (cssWidth?: number): Manifest => ({ width: 1200, height: 800, scaling: 2, cssWidth, layers: [], transforms: {} })
    it("slopScale is the design width over the live width, never below 1", () => {
        expect(slopScale(m(600), 600)).toBe(1)        // Pluto at full column width: unchanged
        expect(slopScale(m(600), 300)).toBe(2)        // shown at half width: slack doubles
        expect(slopScale(m(600), 900)).toBe(1)        // shown larger: today's slack, not less
        expect(slopScale(m(600), 0)).toBe(1)          // not laid out yet
        expect(slopScale(m(undefined), 300)).toBe(1)  // no design width sent
    })
    const circles: HitLayer = { id: "pts", kind: "circles", axis: "ax1", events: ["hover"], payloads: [{}], geometry: [100, 100, 6] }
    const seg: HitLayer = { id: "segs", kind: "segments", axis: "ax1", events: ["hover"], payloads: [{}], geometry: [0, 0, 100, 0], tol: 6 }
    const thr: HitLayer = { id: "thr", kind: "threshold", axis: "ax1", events: ["drag"], payloads: [],
        geometry: { orientation: "h", pos: 100, span: [0, 200] } }
    const roi: HitLayer = { id: "roi", kind: "roi", axis: "ax1", events: ["drag"], payloads: [],
        geometry: { x: 100, y: 50, w: 200, h: 120, handle: 8 } }
    it("every slack scales with slop: circle reach, line tol, threshold band, ROI grip", () => {
        // circle: the hit circle r 6 + HIT_TOL 4 = 10 at slop 1, (6 + 4) × 2 = 20 at slop 2, the
        // size it has on screen at the design width
        expect(hitLayer(circles, 112, 100)).toBeNull()
        expect(hitLayer(circles, 119, 100, undefined, 2)).toMatchObject({ index: 0 })
        expect(hitLayer(circles, 121, 100, undefined, 2)).toBeNull()
        // segments: tol 6 → 12
        expect(hitLayer(seg, 50, 10)).toBeNull()
        expect(hitLayer(seg, 50, 10, undefined, 2)).toMatchObject({ index: 0 })
        // threshold: SEG_TOL 8 → 16
        expect(hitLayer(thr, 50, 112)).toBeNull()
        expect(hitLayer(thr, 50, 112, undefined, 2)).toMatchObject({ index: 0 })
        // ROI: grip half-size 16 → 32; (70, 20) is 30 px from the TL corner on both axes
        expect(hitLayer(roi, 70, 20)).toBeNull()
        expect(hitLayer(roi, 70, 20, undefined, 2)).toMatchObject({ roiPart_: { corner: 0 } })
    })
    it("an inside hit still wins over a neighbour's grown reach", () => {
        // Two dots 20 px apart: at slop 3 the second dot's hit circle ((6 + 4) × 3 = 30) covers
        // the first, but a pointer inside the first keeps it.
        const two: HitLayer = { ...circles, payloads: [{}, {}], geometry: [120, 100, 6, 100, 100, 6] }
        expect(hitLayer(two, 118, 100, undefined, 3)).toMatchObject({ index: 0 })
        // Outside both, the nearer dot wins, whichever is drawn on top.
        expect(hitLayer(two, 112, 100, undefined, 3)).toMatchObject({ index: 0 })
        expect(hitLayer(two, 108, 100, undefined, 3)).toMatchObject({ index: 1 })
    })
    it("a top-drawn dot's grown reach never takes the pointer from a nearer dot", () => {
        // Two r = 9 dots 30 px apart, the second drawn on top; the pointer is 12 px from the
        // lower dot and 18 px from the top one. Both reaches cover it at the docs-on-a-phone
        // slop, and the nearer, lower dot wins there as it does at slop 1.
        const two: HitLayer = { ...circles, payloads: [{}, {}], geometry: [100, 100, 9, 130, 100, 9] }
        expect(hitLayer(two, 112, 100, undefined, 1)).toMatchObject({ index: 0 })
        expect(hitLayer(two, 112, 100, undefined, 1.97)).toMatchObject({ index: 0 })
        // Equally far from both edges: the top-drawn one wins.
        expect(hitLayer(two, 115, 100, undefined, 1.97)).toMatchObject({ index: 1 })
    })
    it("hitTestAt passes slop to every layer", () => {
        const mm: Manifest = { ...m(600), layers: [seg] }
        expect(hitTestAt(mm, 50, 10, IDENTITY, "hover")).toBeNull()
        expect(hitTestAt(mm, 50, 10, IDENTITY, "hover", null, 2)).toMatchObject({ index: 0 })
    })
})

describe("view pan / orbit math", () => {
    const t: AxisTransform = {
        xlims: [0, 10], ylims: [0, 100], xscale: "identity", yscale: "identity",
        viewport: [0, 0, 1000, 500], xreversed: false, yreversed: false,
    }
    it("panLimits shifts lims opposite the drag (grab metaphor)", () => {
        // drag right by 100 image-px (= 0.1 of viewport) → xlims move left by 1
        const lim = panLimits(t, 100, 250, 200, 250)
        expect(lim.xmin).toBeCloseTo(-1)
        expect(lim.xmax).toBeCloseTo(9)
        expect(lim.ymin).toBeCloseTo(0)
        expect(lim.ymax).toBeCloseTo(100)
    })
    it("panLimits respects log scales in fractional space", () => {
        const logT: AxisTransform = { ...t, xlims: [1, 100], xscale: "log10" }
        const lim = panLimits(logT, 0, 250, 500, 250) // half viewport → one decade
        expect(lim.xmin).toBeCloseTo(0.1, 6)
        expect(lim.xmax).toBeCloseTo(10, 6)
    })
    it("panLimits on a reversed axis flips the drag direction back", () => {
        const revT: AxisTransform = { ...t, xreversed: true, yreversed: true }
        const rev = panLimits(revT, 100, 100, 200, 300)
        expect(rev.xmin).toBeCloseTo(1)
        expect(rev.xmax).toBeCloseTo(11)
        expect(rev.ymin).toBeCloseTo(-40)
        expect(rev.ymax).toBeCloseTo(60)
    })
    it("matrixLimits matches panLimits for a pure translate", () => {
        const cases: [AxisTransform, number, number, number, number][] = [
            [t, 100, 250, 200, 250],
            [{ ...t, xlims: [1, 100], xscale: "log10" }, 0, 250, 500, 250],
            [{ ...t, xreversed: true, yreversed: true }, 100, 100, 200, 300],
        ]
        for (const [tr, x0, y0, x1, y1] of cases) {
            const m = { s: 1, tx: x1 - x0, ty: y1 - y0 }
            const lim = matrixLimits(tr, m)
            const pan = panLimits(tr, x0, y0, x1, y1)
            expect(lim).not.toBeNull()
            expect(lim!.xmin).toBeCloseTo(pan.xmin)
            expect(lim!.xmax).toBeCloseTo(pan.xmax)
            expect(lim!.ymin).toBeCloseTo(pan.ymin)
            expect(lim!.ymax).toBeCloseTo(pan.ymax)
        }
    })
    it("matrixLimits is the visible pixel window of a zoom about the cursor", () => {
        // Spike: 500×320 image, scale 2 about (200, 140), linear lims [0, 10] × [0, 8].
        // Data window shrinks to x 2…7, y 2.25…6.25. Log [1, 1000]² shares the pixel window.
        const zoom = { s: 2, tx: (1 - 2) * 200, ty: (1 - 2) * 140 }
        const linear: AxisTransform = {
            xlims: [0, 10], ylims: [0, 8], xscale: "identity", yscale: "identity",
            viewport: [0, 0, 500, 320], xreversed: false, yreversed: false,
        }
        const lin = matrixLimits(linear, zoom)
        expect(lin!.xmin).toBeCloseTo(2)
        expect(lin!.xmax).toBeCloseTo(7)
        expect(lin!.ymin).toBeCloseTo(2.25)
        expect(lin!.ymax).toBeCloseTo(6.25)
        const logT: AxisTransform = {
            ...linear, xlims: [1, 1000], ylims: [1, 1000], xscale: "log10", yscale: "log10",
        }
        const log = matrixLimits(logT, zoom)
        const fx = 200 / 500
        const fy = 1 - 140 / 320
        const edge = (a: number, b: number, f: number) => {
            const la = Math.log10(a), lb = Math.log10(b), lc = la + f * (lb - la)
            const factor = 0.5
            return [10 ** (lc - (lc - la) * factor), 10 ** (lc + (lb - lc) * factor)]
        }
        const [xmin, xmax] = edge(1, 1000, fx)
        const [ymin, ymax] = edge(1, 1000, fy)
        expect(log!.xmin).toBeCloseTo(xmin)
        expect(log!.xmax).toBeCloseTo(xmax)
        expect(log!.ymin).toBeCloseTo(ymin)
        expect(log!.ymax).toBeCloseTo(ymax)
        expect(Math.abs(log!.xmax - xmax)).toBeLessThan(1e-9)
    })
    it("matrixLimits rejects a non-positive scale", () => {
        expect(matrixLimits(t, { s: 0, tx: 0, ty: 0 })).toBeNull()
    })
    it("orbitAngles maps dx/dy to azimuth/elevation and clamps elevation", () => {
        const g = { x: 0, y: 0, w: 1000, h: 500, mode: "orbit" as const, azimuth: 1.0, elevation: 0.5 }
        const o = orbitAngles(g, 0, 0, 1000, 0) // full-width drag right → −π azimuth
        expect(o.azimuth).toBeCloseTo(1.0 - Math.PI)
        expect(o.elevation).toBeCloseTo(0.5)
        const clamped = orbitAngles(g, 0, 0, 0, 1e6)
        expect(clamped.elevation).toBeLessThan(Math.PI / 2)
        expect(clamped.elevation).toBeGreaterThan(-Math.PI / 2)
    })
    it("zoomLimits3 scales Axis3 limits about their center and stays within 64x of home", () => {
        const l: [number, number, number, number, number, number] = [0, 10, -1, 1, 100, 200]
        const z = zoomLimits3(l, 2)
        expect(z).toEqual([2.5, 7.5, -0.5, 0.5, 125, 175])
        expect(zoomLimits3(z, 0.5)).toEqual(l)
        const deep = zoomLimits3(l, 1e6, l)
        expect(deep[1] - deep[0]).toBeCloseTo(10 / 64)
        expect(zoomLimits3(l, 0)).toEqual(l)
    })
    it("zoomLimits3 about an anchor keeps the anchor's share of each range (#641)", () => {
        const l: [number, number, number, number, number, number] = [0, 10, -1, 1, 100, 200]
        const a = [8, 0.5, 150]
        const z = zoomLimits3(l, 2, undefined, a)
        expect(z).toEqual([4, 9, -0.25, 0.75, 125, 175])
        for (let i = 0; i < 3; i++) {
            expect((a[i] - z[2 * i]) / (z[2 * i + 1] - z[2 * i])).toBeCloseTo((a[i] - l[2 * i]) / (l[2 * i + 1] - l[2 * i]))
        }
        // The home bound still caps the width; the anchor keeps its share.
        const deep = zoomLimits3(l, 1e6, l, a)
        expect(deep[1] - deep[0]).toBeCloseTo(10 / 64)
        expect((8 - deep[0]) / (deep[1] - deep[0])).toBeCloseTo(0.8)
        // A non-finite anchor coordinate falls back to the center on that axis.
        expect(zoomLimits3(l, 2, undefined, [NaN, 0.5, 150])[0]).toBe(2.5)
    })
    it("zoomAnchor3 finds the data under a pixel in the plane through the center (#641)", () => {
        const g = {
            x: 0, y: 0, w: 1000, h: 500, mode: "orbit" as const,
            limits: [0, 10, 0, 10, 0, 10] as [number, number, number, number, number, number],
            panx: [0.01, 0, 0] as [number, number, number], pany: [0, 0, -0.02] as [number, number, number],
            center: [500, 250] as [number, number],
        }
        expect(zoomAnchor3(g, g.limits, 500, 250)).toEqual([5, 5, 5])
        const a = zoomAnchor3(g, g.limits, 600, 200) as number[]
        expect(a[0]).toBeCloseTo(6); expect(a[1]).toBeCloseTo(5); expect(a[2]).toBeCloseTo(6)
        // Limits asked for since the frame: the same pixel, at the same share of the new ranges.
        const b = zoomAnchor3(g, [10, 20, 0, 10, 0, 20], 600, 200) as number[]
        expect(b[0]).toBeCloseTo(16); expect(b[2]).toBeCloseTo(12)
        expect(zoomAnchor3({ ...g, center: undefined }, g.limits, 600, 200)).toBeUndefined()
    })
    it("zoomAnchor3 with a mark finds the data under a pixel at the mark's depth (#643)", () => {
        const g = {
            x: 0, y: 0, w: 1000, h: 500, mode: "orbit" as const,
            limits: [0, 10, 0, 10, 0, 10] as [number, number, number, number, number, number],
            panx: [0.01, 0, 0] as [number, number, number], pany: [0, 0, -0.02] as [number, number, number],
            center: [500, 250] as [number, number],
        }
        // A mark in front of the center plane (y = 2, not 5), drawn at (700, 150).
        const mark = { p: [7, 2, 7] as [number, number, number], at: [700, 150] as [number, number] }
        expect(zoomAnchor3(g, g.limits, 700, 150, mark)).toEqual([7, 2, 7])
        const a = zoomAnchor3(g, g.limits, 704, 148, mark) as number[]
        expect(a[0]).toBeCloseTo(7.04); expect(a[1]).toBeCloseTo(2); expect(a[2]).toBeCloseTo(7.04)
        // The same share of limits asked for since the frame.
        const b = zoomAnchor3(g, [10, 20, 0, 20, 0, 10], 700, 150, mark) as number[]
        expect(b[0]).toBeCloseTo(17); expect(b[1]).toBeCloseTo(4); expect(b[2]).toBeCloseTo(7)
        // A mark needs no center; without either there is no anchor.
        expect(zoomAnchor3({ ...g, center: undefined }, g.limits, 700, 150, mark)).toEqual([7, 2, 7])
        expect(zoomAnchor3({ ...g, center: undefined }, g.limits, 700, 150, null)).toBeUndefined()
        // Zooming about it keeps the mark at its share of every range, so it stays put on screen.
        const z = zoomLimits3(g.limits, 4, g.limits, zoomAnchor3(g, g.limits, 700, 150, mark))
        for (let i = 0; i < 3; i++) expect((mark.p[i] - z[2 * i]) / (z[2 * i + 1] - z[2 * i])).toBeCloseTo((mark.p[i] - 0) / 10)
    })
    it("mark3 reads a point's, a line sample's and a surface vertex's data position (#643)", () => {
        const base = { axis: "ax", events: ["hover"] }
        // A point: from `xyz`, else from the payload fields Masque filled (`coords`).
        const pts: HitLayer = { ...base, id: "p", kind: "circles", geometry: [10, 20, 5, 30, 40, 5], payloads: [{}, {}], xyz: [1, 2, 3, 4, 5, 6] }
        expect(mark3({ layer: pts, index: 1 })).toEqual({ p: [4, 5, 6], at: [30, 40] })
        const byPayload: HitLayer = {
            ...base, id: "p", kind: "circles", geometry: [10, 20, 5], payloads: [{ a: 1, b: 2, c: 3, name: "q" }],
            coords: { a: "x", b: "y", c: "z" },
        }
        expect(mark3({ layer: byPayload, index: 0 })).toEqual({ p: [1, 2, 3], at: [10, 20] })
        // The field named for the axis wins over another one measured along it.
        const named: HitLayer = { ...byPayload, payloads: [{ v: 9, x: 1, y: 2, z: 3 }], coords: { v: "x", x: "x", y: "y", z: "z" } }
        expect(mark3({ layer: named, index: 0 })).toEqual({ p: [1, 2, 3], at: [10, 20] })
        // A user's own payload, no z: no mark, so the zoom falls back to the center plane.
        const user: HitLayer = { ...base, id: "p", kind: "circles", geometry: [10, 20, 5], payloads: [{ x: 1, y: 2 }], coords: { x: "x", y: "y" } }
        expect(mark3({ layer: user, index: 0 })).toBeNull()
        expect(mark3({ layer: { ...pts, xyz: [NaN, 0, 0, 0, 0, 0] }, index: 0 })).toBeNull()
        // A line on an Axis3: the sample its readout snapped to, where it is drawn.
        const line: HitLayer = {
            ...base, id: "l", kind: "lines", geometry: [[0, 0, 100, 0]], payloads: [{}],
            points: [[1, 2, 3, 4]], zpoints: [[5, 6]],
        }
        expect(mark3({ layer: line, index: 0, pt_: [1, 3, 4, 6] })).toEqual({ p: [3, 4, 6], at: [100, 0] })
        expect(mark3({ layer: line, index: 0, pt_: [1, 3, 4] })).toBeNull()
        // A surface vertex.
        const surf: HitLayer = {
            ...base, id: "s", kind: "surface", payloads: [],
            geometry: { ni: 2, nj: 1, i: [0, 1], j: [0], xy: [5, 6, 7, 8], order: [], x: [10, 11], y: [20], z: [30, 31] },
        }
        expect(mark3({ layer: surf, index: 1 })).toEqual({ p: [11, 20, 31], at: [7, 8] })
        // markAt3: only a mark on the named axis.
        const m: Manifest = { width: 100, height: 100, scaling: 1, layers: [pts], transforms: {} }
        expect(markAt3(m, "ax", 31, 41, IDENTITY, null)).toEqual({ p: [4, 5, 6], at: [30, 40] })
        expect(markAt3(m, "other", 31, 41, IDENTITY, null)).toBeNull()
        expect(markAt3(m, "ax", 90, 90, IDENTITY, null)).toBeNull()
    })
    it("panLimits3 moves the limits against the drag, scaled by any zoom since the basis", () => {
        const g = {
            x: 0, y: 0, w: 1000, h: 500, mode: "orbit" as const,
            limits: [0, 10, 0, 10, 0, 10] as [number, number, number, number, number, number],
            panx: [0.01, 0, 0] as [number, number, number], pany: [0, 0, -0.02] as [number, number, number],
        }
        // 100 px right shows data 1 unit further left; 50 px down shows z 1 unit higher.
        expect(panLimits3(g, g.limits, 100, 50)).toEqual([-1, 9, 0, 10, 1, 11])
        // Zoomed 2x in x: the same drag covers half the data.
        const p = panLimits3(g, [2.5, 7.5, 0, 10, 0, 10], 100, 0)
        expect(p[0]).toBeCloseTo(2)
        expect(p[1]).toBeCloseTo(7)
        expect(panLimits3({ ...g, panx: undefined }, g.limits, 100, 0)).toEqual(g.limits)
        // A basis measured at flat limits does not rescale.
        const flat = { ...g, limits: [0, 10, 0, 10, 5, 5] as [number, number, number, number, number, number] }
        expect(panLimits3(flat, g.limits, 0, 50)[4]).toBeCloseTo(1)
        // A non-finite basis step leaves that axis where it was.
        expect(panLimits3({ ...g, pany: [0, 0, NaN] }, g.limits, 0, 50)).toEqual(g.limits)
    })
    it("orbitAngles defaults azimuth/elevation to 0 when the geometry omits them", () => {
        const g = { x: 0, y: 0, w: 1000, h: 500, mode: "orbit" as const }
        const o = orbitAngles(g, 0, 0, 1000, 0)
        expect(o.azimuth).toBeCloseTo(0 - Math.PI)
        expect(o.elevation).toBeCloseTo(0)
    })
    it("view hit-test is the viewport bbox", () => {
        const layer: HitLayer = {
            id: "view", kind: "view", axis: "ax1", events: ["drag"], payloads: [],
            geometry: { x: 100, y: 50, w: 200, h: 120, mode: "pan" },
        }
        expect(hitLayer(layer, 150, 100)).toMatchObject({ index: 0 })
        expect(hitLayer(layer, 10, 10)).toBeNull()
    })
})

// Julia's `_decategorize` (src/bond.jl) reads these exact payloads: the category label as `x`/`y`
// for an axis click, and the bare label for a threshold release. A change here breaks the bond.
describe("Axis3 zoom base across linked views (#362)", () => {
    const home: Limits3 = [0, 10, 0, 10, 0, 10]
    const layers = ["v1", "v2"].map((id) => ({ id, kind: "view", geometry: { x: 0, y: 0, w: 1, h: 1, mode: "orbit", limits: home } }))

    it("a view starts from the frame on screen once another view has asked since", () => {
        // `linkcameras!(a1, a2; limits = true)`: every request moves both panels, so each frame
        // shows both at the latest request's limits.
        const state = createOverlayState()
        seedView3Homes(state, layers)
        const l1 = zoom3(state, "v1", home, 2)               // wheel on a1
        expect(l1).toEqual([2.5, 7.5, 2.5, 7.5, 2.5, 7.5])
        const l2 = zoom3(state, "v2", l1, 2)                 // wheel on a2, shown = l1
        expect(l2).toEqual([3.75, 6.25, 3.75, 6.25, 3.75, 6.25])
        const l3 = zoom3(state, "v1", l2, 2)                 // wheel on a1 again, shown = l2
        expect(l3[1] - l3[0]).toBeCloseTo(1.25)            // a2's zoom kept, not a1's own l1
        // Pan goes through the same base.
        rememberView3(state, "v2", l3, [1, 2, 1, 2, 1, 2])
        expect(view3Base(state, "v1", l3)).toEqual(l3)
        expect(view3Base(state, "v2", l3)).toEqual([1, 2, 1, 2, 1, 2])
    })

    it("a view's own requests still win over a frame that trails them", () => {
        const state = createOverlayState()
        seedView3Homes(state, layers)
        const l1 = zoom3(state, "v1", home, 2)
        expect(zoom3(state, "v1", home, 2)).toEqual([3.75, 6.25, 3.75, 6.25, 3.75, 6.25])
        expect(view3Base(state, "v1", home)).not.toEqual(l1)
    })

    it("the zoom is bounded around each view's mount limits, not where a linked view had zoomed", () => {
        const state = createOverlayState()
        seedView3Homes(state, layers)
        let shown = home
        for (let i = 0; i < 20; i++) shown = zoom3(state, "v1", shown, 2)
        const out = zoom3(state, "v2", shown, 1 / 1e6)     // zoom a2 all the way out
        expect(out).toEqual(zoom3(createOverlayState(), "x", home, 1 / 1e6))
    })
})

describe("axisFrame (#368)", () => {
    const m = {
        width: 400, height: 300, transforms: {},
        layers: [{
            id: "v", kind: "view", axis: "ax1", events: ["drag"], payloads: [],
            geometry: {
                x: 40, y: 30, w: 150, h: 200, mode: "pan", clip: [42, 32, 146, 196],
                links: [{ axis: "ax2", clip: [222, 32, 146, 196], y: [100, 120, 2] }],
            },
        }],
    } as unknown as Manifest
    const photo = { s: 2, tx: -50, ty: -80 }
    it("moves the pan axis by the matrix, in the pan window", () => {
        expect(axisFrame(m, photo, "v", "ax1")).toEqual({ sx: 2, sy: 2, tx: -50, ty: -80, clip: [42, 32, 146, 196] })
    })
    it("moves a linked axis on the dimension it shares, in its own window", () => {
        // y: q0*(1 - s) + r*(t + p0*(s - 1)) = 120*(-1) + 2*(-80 + 100) = -80
        expect(axisFrame(m, photo, "v", "ax2")).toEqual({ sx: 1, sy: 2, tx: 0, ty: -80, clip: [222, 32, 146, 196] })
    })
    it("leaves any other axis put, and every axis at identity", () => {
        expect(axisFrame(m, photo, "v", "ax3")).toBeNull()
        expect(axisFrame(m, { s: 1, tx: 0, ty: 0 }, "v", "ax1")).toBeNull()
    })
})

describe("hitTestAt through each axis's own frame (#379)", () => {
    // Same frames as the axisFrame tests: ax1 pans by the matrix, ax2 is linked on y at twice
    // the pan axis's px per data unit (y' = 2y - 80, x unmoved), ax3 is not linked.
    const view: HitLayer = {
        id: "v", kind: "view", axis: "ax1", events: ["drag"], payloads: [],
        geometry: {
            x: 40, y: 30, w: 150, h: 200, mode: "pan", clip: [42, 32, 146, 196],
            links: [{ axis: "ax2", clip: [222, 32, 146, 196], y: [100, 120, 2] }],
        },
    } as unknown as HitLayer
    const dot = (id: string, axis: string, x: number, y: number): HitLayer =>
        ({ id, kind: "circles", axis, events: ["click", "hover"], payloads: [{ id }], geometry: [x, y, 5] }) as HitLayer
    const m = (...layers: HitLayer[]): Manifest => ({ width: 400, height: 300, transforms: {}, layers: [...layers, view] }) as unknown as Manifest
    const photo = { s: 2, tx: -50, ty: -80 }
    it("hits a linked axis's mark where its own frame draws it", () => {
        const man = m(dot("a", "ax1", 175, 100), dot("b", "ax2", 300, 100))
        // b is drawn at (300, 2*100 - 80). The pan matrix would test (175, 100), a's content point.
        expect(hitTestAt(man, 300, 120, photo, "hover", "v")?.layer.id).toBe("b")
        expect(layerPoint(man, photo, "v", man.layers[1], { x: 300, y: 120 })).toEqual({ x: 300, y: 100 })
    })
    it("skips a linked axis's mark outside its own window", () => {
        // Drawn at y = 240, below the linked window's bottom edge (228).
        expect(hitTestAt(m(dot("b", "ax2", 300, 160)), 300, 240, photo, "click", "v")).toBeNull()
    })
    it("hits an unlinked axis's mark where it sits, outside the pan window", () => {
        const man = m(dot("c", "ax3", 100, 270))
        expect(hitTestAt(man, 100, 270, photo, "click", "v")?.layer.id).toBe("c")
        expect(layerPoint(man, photo, "v", man.layers[0], { x: 100, y: 270 })).toEqual({ x: 100, y: 270 })
    })
    it("tests a threshold line through its own axis's frame, which draws it (#391)", () => {
        const thr = { id: "thr", kind: "threshold", axis: "ax2", events: ["drag"], payloads: [],
            geometry: { orientation: "v", pos: 300, span: [40, 130] } } as unknown as HitLayer
        // ax2 moves y only: content (300, 100) is drawn at (300, 120). The pan matrix would
        // draw the line at x = 2*300 - 50 = 550, outside every window.
        expect(hitTestAt(m(thr), 300, 120, photo, "drag", "v")?.layer.id).toBe("thr")
        expect(hitTestAt(m(thr), 550, 120, photo, "drag", "v")?.layer.id).not.toBe("thr")
    })
})

describe("a legend Makie draws over the marks (#472)", () => {
    // An opaque legend's box [80, 0, 40, 40] hides the dot at (100, 20) and half of the one at (120, 20).
    const dot = (id: string, x: number, y: number): HitLayer =>
        ({ id, kind: "circles", axis: "ax", events: ["click", "hover"], payloads: [{ id }], geometry: [x, y, 6] }) as HitLayer
    const entry = { id: "leg", kind: "rects", axis: "legend", bond: "legend", events: ["click", "hover"], payloads: [{}],
        geometry: [100, 20, 30, 10] } as unknown as HitLayer
    const thr = { id: "thr", kind: "threshold", axis: "ax", events: ["drag"], payloads: [],
        geometry: { orientation: "v", pos: 100, span: [0, 100] } } as unknown as HitLayer
    const m = (...layers: HitLayer[]): Manifest =>
        ({ width: 200, height: 100, transforms: {}, layers, occluders: [[80, 0, 40, 40]] }) as unknown as Manifest
    const still = { s: 1, tx: 0, ty: 0 }

    it("takes no hover or click for a mark under the legend's box", () => {
        for (const ev of ["hover", "click"]) {
            expect(hitTestAt(m(dot("a", 100, 20)), 100, 20, still, ev)).toBeNull()
            expect(hitTest(m(dot("a", 100, 20)), 100, 20, ev)).toBeNull()
        }
        expect(occludedAt(m(), dot("a", 100, 20), 100, 20)).toBe(true)
    })
    it("still hits the part of a mark that shows outside the box", () => {
        expect(hitTestAt(m(dot("b", 120, 20)), 124, 20, still, "hover")?.layer.id).toBe("b")
        expect(hitTestAt(m(dot("b", 120, 20)), 118, 20, still, "hover")).toBeNull()
    })
    it("hits the legend's own entries and Masque's tools inside the box", () => {
        expect(hitTestAt(m(dot("a", 100, 20), entry), 100, 20, still, "hover")?.layer.id).toBe("leg")
        expect(hitTestAt(m(thr), 100, 20, still, "drag")?.layer.id).toBe("thr")
    })
    it("reads no axis readout inside the box: the pointer is on the legend", () => {
        const readout = { id: "ro", kind: "axis", axis: "ax", events: ["click", "hover"], payloads: [], geometry: null } as unknown as HitLayer
        expect(hitTestAt(m(readout), 100, 20, still, "hover")).toBeNull()
        expect(hitTestAt(m(readout), 100, 60, still, "hover")?.layer.id).toBe("ro")
    })
    it("hits everything when the manifest has no occluders", () => {
        const man = { ...m(dot("a", 100, 20)), occluders: undefined } as Manifest
        expect(hitTestAt(man, 100, 20, still, "hover")?.layer.id).toBe("a")
    })
})

describe("axisFrame follows the window an axis's pixels are in (#391)", () => {
    const T = (viewport: [number, number, number, number]) =>
        ({ xlims: [0, 1], ylims: [0, 1], xscale: "identity", yscale: "identity", viewport, xreversed: false, yreversed: false })
    const photo = { s: 2, tx: -50, ty: -80 }
    const panClip: [number, number, number, number] = [42, 32, 146, 196]
    const man = (links: unknown[], transforms: Record<string, unknown>): Manifest => ({
        width: 400, height: 300, transforms: { ax1: T([40, 30, 150, 200]), ...transforms },
        layers: [{ id: "v", kind: "view", axis: "ax1", events: ["drag"], payloads: [],
            geometry: { x: 40, y: 30, w: 150, h: 200, mode: "pan", clip: panClip, links } }],
    }) as unknown as Manifest
    const pan = { sx: 2, sy: 2, tx: -50, ty: -80, clip: panClip }

    it("moves an unlinked twin axis in the same cell with the pan axis's pixels", () => {
        const m = man([], { twin: T([40, 30, 150, 200]) })
        expect(axisFrame(m, photo, "v", "twin")).toEqual(pan)
    })
    it("moves an unlinked inset inside the pan window with the pan axis's pixels", () => {
        const m = man([], { inset: T([120, 40, 60, 60]) })
        expect(axisFrame(m, photo, "v", "inset")).toEqual(pan)
        const thr = { id: "thr", kind: "threshold", axis: "inset", events: ["drag"], payloads: [],
            geometry: { orientation: "v", pos: 150, span: [50, 90] } } as unknown as HitLayer
        m.layers.unshift(thr)
        // Drawn where the pan matrix puts it: x = 2*150 - 50 = 250 is outside the pan window,
        // so it is not hit there, and not at 150 where the stale manifest has it either.
        expect(hitTestAt(m, 150, 60, photo, "drag", "v")?.layer.id).not.toBe("thr")
        expect(layerPoint(m, photo, "v", thr, { x: 150, y: 60 })).toEqual({ x: 100, y: 70 })
    })
    it("puts the pan window over a twin linked on one dimension, so both axes move with the pan", () => {
        const links = [{ axis: "twin", clip: panClip, x: [40, 40, 1] }]
        const m = man(links, { twin: T([40, 30, 150, 200]) })
        expect(previewWindows(m, photo, "v").map((w) => w.axis)).toEqual(["twin", "ax1"])
        expect(axisFrame(m, photo, "v", "twin")).toEqual(pan)
        expect(axisFrame(m, photo, "v", "ax1")).toEqual(pan)
    })
    it("puts a linked inset's own window over the pan window, and leaves the pan axis on its own", () => {
        const insetClip: [number, number, number, number] = [92, 102, 56, 56]
        const links = [{ axis: "inset", clip: insetClip, x: [100, 120, 0.5], y: [100, 130, 0.5] }]
        const m = man(links, { inset: T([90, 100, 60, 60]) })
        expect(previewWindows(m, photo, "v").map((w) => w.axis)).toEqual(["ax1", "inset"])
        expect(axisFrame(m, photo, "v", "inset")?.clip).toEqual(insetClip)
        // The inset covers the pan axis's centre but is too small to hold its pixels.
        expect(axisFrame(m, photo, "v", "ax1")).toEqual(pan)
    })
    it("keeps the pan axis on the pan window under a linked inset of over half its size", () => {
        const insetClip: [number, number, number, number] = [42, 32, 120, 196]
        const links = [{ axis: "inset", clip: insetClip, x: [100, 120, 0.5], y: [100, 130, 0.5] }]
        const m = man(links, { inset: T([40, 30, 124, 200]) })
        expect(previewWindows(m, photo, "v").map((w) => w.axis)).toEqual(["ax1", "inset"])
        expect(axisFrame(m, photo, "v", "ax1")).toEqual(pan)
    })
    it("leaves an axis outside every window put", () => {
        const m = man([], { side: T([220, 30, 150, 200]) })
        expect(axisFrame(m, photo, "v", "side")).toBeNull()
    })
})

describe("categorical wire payloads", () => {
    const catT: AxisTransform = { xlims: [0.5, 3.5], ylims: [0, 10], xscale: "identity", yscale: "identity",
        viewport: [0, 0, 300, 100], xreversed: false, yreversed: false, xcats: ["a", "b", "c"] }
    const manifest = { transforms: { ax1: catT } } as unknown as Manifest
    const axisLayer: HitLayer = { id: "axis", kind: "axis", geometry: null, payloads: [], axis: "ax1", events: ["hover", "click"] }

    it("an axis click sends the category label on the categorical dimension", () => {
        // px=150 is the middle of the viewport → data x = 2 → "b"; py=50 → data y = 5.
        const p = resolvePayload({ layer: axisLayer, index: -1, axis_: "ax1" } as any, manifest, 150, 50) as { x: unknown; y: unknown }
        expect(p.x).toBe("b")
        expect(p.y).toBeCloseTo(5, 6)
    })
    // Records the attributes `setLine` writes, so a test can read where the line was drawn.
    const fakeLine = () => {
        const attrs: Record<string, string> = {}
        return { attrs, line: { setAttribute: (k: string, v: string) => { attrs[k] = v } } as unknown as SVGLineElement }
    }
    it("a vertical threshold release sends the bare category label and snaps the line onto it", () => {
        const tg: ThresholdGeometry = { orientation: "v", pos: 50, span: [0, 100] }
        const { attrs, line } = fakeLine()
        const d = beginThreshold("threshold", line, tg, catT, 1)
        // px=230 → data x = 2.8 → "c". Category 3 sits at data 3 → px (3 - 0.5) / 3 * 300 = 250.
        expect(endThreshold(d as any, { x: 230, y: 50 })).toEqual({ layer: "threshold", index: 0, payload: "c" })
        expect(tg.pos).toBeCloseTo(250, 6)
        expect(Number(attrs.x1)).toBeCloseTo(250, 6)
    })
    it("a horizontal threshold on a categorical y sends that axis's label and snaps onto it", () => {
        const yT: AxisTransform = { ...catT, xcats: null, xlims: [0, 10], ylims: [0.5, 3.5], ycats: ["lo", "mid", "hi"] }
        const tg: ThresholdGeometry = { orientation: "h", pos: 50, span: [0, 300] }
        const { attrs, line } = fakeLine()
        const d = beginThreshold("threshold", line, tg, yT, 1)
        // py=10 is near the top → fy = 0.9 → data y = 3.2 → "hi". Category 3 → fy 5/6 → py 100/6.
        expect(endThreshold(d as any, { x: 150, y: 10 }).payload).toBe("hi")
        expect(tg.pos).toBeCloseTo(100 / 6, 6)
        expect(Number(attrs.y1)).toBeCloseTo(100 / 6, 6)
    })
    it("a numeric threshold release does not snap", () => {
        const numT: AxisTransform = { ...catT, xcats: null, xlims: [0, 10] }
        const tg: ThresholdGeometry = { orientation: "v", pos: 50, span: [0, 100] }
        const { line } = fakeLine()
        const d = beginThreshold("threshold", line, tg, numT, 1)
        expect(endThreshold(d as any, { x: 230, y: 50 }).payload).toBeCloseTo(230 / 30, 6)
        expect(tg.pos).toBe(50) // `end` leaves the line where the last move put it
    })
})

describe("colorbar axis hit-test", () => {
    const bar: HitLayer = { id: "colorbar", kind: "axis", geometry: [100, 50, 12, 200], payloads: [], axis: "cb1", events: ["hover", "click"] }
    const cbT: AxisTransform = { xlims: [0, 1], ylims: [0, 10], xscale: "identity", yscale: "identity", viewport: [100, 50, 12, 200], xreversed: false, yreversed: false, valueaxis: "y" }
    const manifest = { transforms: { cb1: cbT } } as unknown as Manifest

    it("bounded axis hit: inside bbox hits, outside misses", () => {
        expect(hitLayer(bar, 106, 150)).not.toBeNull()          // inside the bar
        expect(hitLayer(bar, 300, 150)).toBeNull()              // outside → no hit
    })
    it("unbounded axis (no geometry) is a catch-all", () => {
        const axisLayer: HitLayer = { ...bar, id: "axis", geometry: null, axis: "ax1" }
        expect(hitLayer(axisLayer, 999, 999)).not.toBeNull()
    })
    it("valueaxis payload returns a scalar value", () => {
        const hit = { layer: bar, index: -1, axis_: "cb1" }
        const p = resolvePayload(hit as any, manifest, 106, 150) as { value: number }
        // py=150 is the vertical midpoint (viewport y=50..250) → fy=0.5 → value=5 on ylims [0,10]
        expect(p.value).toBeCloseTo(5, 6)
    })
})

describe("anchorFor: mark-anchored tooltip placement", () => {
    const layer = (kind: HitLayer["kind"]): HitLayer =>
        ({ id: "l", kind, axis: "ax1", events: ["hover"], payloads: [], geometry: null })

    it("circle: anchor at centre, top edge above by r", () => {
        const hit: Hit = { layer: layer("circles"), index: 0, geom_: ["circle", 50, 60, 10] }
        expect(anchorFor(hit, { x: 50, y: 60 })).toEqual({ x: 50, y: 60, top: 50 })
    })
    it("rect (bar): anchor at top-centre — already its own top edge", () => {
        const hit: Hit = { layer: layer("rects"), index: 0, geom_: ["rect", 100, 200, 40, 80] }
        expect(anchorFor(hit, { x: 100, y: 200 })).toEqual({ x: 100, y: 160, top: 160 }) // cy(200) - h/2(40)
    })
    it("grid cell: anchor at the cell centre, top edge separate (not collapsed like a bar's)", () => {
        // hitLayer reports a :grid cell with the same ["rect", cx, cy, w, h] geom tag as :rects,
        // but hit.grid_ (set only for :grid) distinguishes them: the cell's anchor is its centre,
        // not its own top edge — collapsing the two would put the flip-below case on the wrong
        // side of the cell (see the computeAnchoredPlacement test below).
        const hit: Hit = { layer: layer("grid"), index: 0, geom_: ["rect", 15, 25, 10, 10], grid_: [0, 0, 5] }
        expect(anchorFor(hit, { x: 15, y: 25 })).toEqual({ x: 15, y: 25, top: 20 })
    })
    it("segment: nearest point on the segment to the cursor — the tooltip slides along the line", () => {
        const hit: Hit = { layer: layer("segments"), index: 0, geom_: ["seg", 0, 0, 100, 0] }
        expect(anchorFor(hit, { x: 30, y: 5 })).toEqual({ x: 30, y: 0, top: 0 }) // projects onto the line
        expect(anchorFor(hit, { x: -20, y: 0 })).toEqual({ x: 0, y: 0, top: 0 }) // clamped to the endpoint
    })
    it("segment with no cursor (keyboard focus): falls back to the midpoint", () => {
        const hit: Hit = { layer: layer("polyline"), index: 0, geom_: ["seg", 0, 0, 100, 100] }
        expect(anchorFor(hit, null)).toEqual({ x: 50, y: 50, top: 50 })
    })
    it("path: tooltip slides along the nearest point, and keyboard focus uses the arc-length midpoint", () => {
        const verts = [0, 0, 100, 0, 100, 100]
        const hit: Hit = { layer: layer("lines"), index: 0, geom_: ["path", verts] }
        expect(anchorFor(hit, { x: 40, y: 8 })).toEqual({ x: 40, y: 0, top: 0 })
        expect(anchorFor(hit, null)).toEqual({ x: 100, y: 0, top: 0 }) // 200px of path, halfway is the corner
    })
    it("polygon: centroid when it lies inside the polygon", () => {
        const hit: Hit = { layer: layer("polygons"), index: 0, geom_: ["poly", [0, 0, 10, 0, 10, 10, 0, 10]] }
        expect(anchorFor(hit, { x: 3, y: 3 })).toEqual({ x: 5, y: 5, top: 5 })
    })
    it("polygon: cursor point when the vertex-mean centroid falls outside (e.g. a concave notch)", () => {
        // a "C"-shaped ring with a rectangular notch cut into x:[3,10] y:[3,7] on the right side —
        // the vertex-mean centroid sits inside that notch, i.e. outside the polygon.
        const ring = [0, 0, 10, 0, 10, 3, 3, 3, 3, 7, 10, 7, 10, 10, 0, 10]
        expect(pointInPolygon(5.75, 5, ring)).toBe(false) // confirms the fixture's premise
        const hit: Hit = { layer: layer("polygons"), index: 0, geom_: ["poly", ring] }
        expect(anchorFor(hit, { x: 1, y: 5 })).toEqual({ x: 1, y: 5, top: 5 })
    })
    it("polygon: keyboard focus (no cursor) with an off-centroid centroid falls back to the centroid anyway", () => {
        // Same concave "C" ring as above, but from the keyboard path (no cursor to fall back to) —
        // keyboard.ts's focusTo calls anchorFor(hit, null), which must still return a usable anchor.
        const ring = [0, 0, 10, 0, 10, 3, 3, 3, 3, 7, 10, 7, 10, 10, 0, 10]
        const hit: Hit = { layer: layer("polygons"), index: 0, geom_: ["poly", ring] }
        expect(anchorFor(hit, null)).toEqual({ x: 5.75, y: 5, top: 5 })
    })
    it("axis/threshold/roi/view: cursor-following, never anchored to geom (checked by layer.kind first)", () => {
        for (const kind of ["axis", "threshold", "roi", "view"] as const) {
            // geom tagged "seg" deliberately — same shape as :segments/:threshold — to prove the
            // kind check runs before any geom-tag dispatch.
            const hit: Hit = { layer: layer(kind), index: 0, geom_: ["seg", 0, 0, 100, 100] }
            expect(anchorFor(hit, { x: 42, y: 17 })).toEqual({ x: 42, y: 17, top: 17 })
        }
    })
})

describe("computeAnchoredPlacement", () => {
    it("default: box centred on the anchor, placed above the mark's top edge with a 10px gap", () => {
        const p = computeAnchoredPlacement({ x: 100, y: 100, top: 80 }, 60, 20, 400, 300)
        expect(p.left).toBe(70)   // 100 - 60/2
        expect(p.top).toBe(50)    // 80 - 10 (gap) - 20 (height)
        expect(p.caretX).toBe(30) // centred: anchor.x - left
        expect(p.below).toBe(false)
    })
    it("flips below the mark when the box would clip the surface's top edge", () => {
        const p = computeAnchoredPlacement({ x: 100, y: 20, top: 10 }, 60, 20, 400, 300)
        // above would need top = 10 - 10 - 20 = -20 (< the 8px edge gap) → flips below;
        // bottom = y + (y - top) = 30; below-top = 30 + 10 (gap) = 40
        expect(p.top).toBe(40)
        expect(p.below).toBe(true)
    })
    it("shifts the box inside the surface and moves the caret to stay over the anchor, near a side", () => {
        const p = computeAnchoredPlacement({ x: 5, y: 100, top: 80 }, 60, 20, 400, 300)
        expect(p.left).toBe(8) // edge-gap clamp (unclamped left would be 5 - 30 = -25)
        expect(p.caretX).toBe(6) // clamped to the caret's own min inset, not the literal x-left(-3)
    })
    it("flip-below on a grid cell (y != top) lands clear of the cell, not on top of it", () => {
        // A grid cell 20px tall centred at y=20 (top=10, bottom=30) near the surface's top edge —
        // contrast with a rect/bar anchor (y === top) directly above, whose flip-below has no
        // headroom to clear a mark at all since half-extent is 0.
        const cell = computeAnchoredPlacement({ x: 50, y: 20, top: 10 }, 60, 20, 400, 300)
        expect(cell.below).toBe(true)
        expect(cell.top).toBe(40) // bottom(30) + gap(10) — below the cell's bottom edge
        const bar = computeAnchoredPlacement({ x: 50, y: 10, top: 10 }, 60, 20, 400, 300)
        expect(bar.below).toBe(true)
        expect(bar.top).toBe(20) // bottom === top(10) + gap(10) — starts right at the anchor
    })
})

describe("projectAxis / sampleSlice", () => {
    const identity: AxisTransform = {
        xlims: [0, 10], ylims: [0, 10], xscale: "identity", yscale: "identity",
        viewport: [0, 0, 100, 50], xreversed: false, yreversed: false,
    }
    const logY: AxisTransform = {
        xlims: [0, 10], ylims: [1, 100], xscale: "identity", yscale: "log10",
        viewport: [10, 20, 200, 100], xreversed: false, yreversed: false,
    }
    it("projectAxis round-trips invertAxis on identity and log", () => {
        for (const t of [identity, logY]) {
            const data = t === identity ? { x: 4, y: 2.5 } : { x: 4, y: 10 }
            const px = projectAxis(t, data.x, data.y)
            const back = invertAxis(t, px.x, px.y)
            expect(back.x).toBeCloseTo(data.x)
            expect(back.y).toBeCloseTo(data.y)
        }
    })
    it("sampleSlice lerps in data space, omits outside support and a NaN gap", () => {
        const geom = {
            orientation: "v" as const, covers: [],
            series: [
                { id: "a", xy: [0, 0, 1, 10] },
                { id: "b", xy: [2, 0, 3, 10] },
                { id: "c", xy: [0, 0, 1, 1, NaN, NaN, 3, 0, 4, 2] },
            ],
        }
        const at = (x: number) => sampleSlice(geom, identity, x, 0)!
        expect(at(0.5).samples.map((s) => s.id)).toEqual(["a", "c"])
        expect(at(0.5).samples[0].value).toBeCloseTo(5)
        expect(at(0.5).probe).toBeCloseTo(0.5)
        expect(at(2.5).samples.find((s) => s.id === "b")!.value).toBeCloseTo(5)
        expect(at(2).samples.find((s) => s.id === "c")).toBeUndefined()
        expect(at(3.5).samples.find((s) => s.id === "c")!.value).toBeCloseTo(1)
        expect(at(-1).samples).toEqual([])
    })
    it("sampleSlice holds a stair tread when the riser repeats the probe", () => {
        // :pre steppoints of (0,0), (1,2), (2,1), (3,3)
        const geom = {
            orientation: "v" as const, covers: [],
            series: [{ id: "s", xy: [0, 0, 0, 2, 1, 2, 1, 1, 2, 1, 2, 3, 3, 3] }],
        }
        const at = (x: number) => sampleSlice(geom, identity, x, 0)!.samples[0].value
        expect(at(0.5)).toBeCloseTo(2)
        expect(at(1.5)).toBeCloseTo(1)
        expect(at(2.5)).toBeCloseTo(3)
        expect(at(1)).toBeCloseTo(2)
    })
    it("a slice layer is not a hit target", () => {
        const layer: HitLayer = {
            id: "s", kind: "slice", axis: "ax1", events: ["hover"], payloads: [],
            geometry: { orientation: "v", covers: ["density"], series: [{ id: "a", xy: [0, 0, 1, 1] }] },
        }
        expect(hitLayer(layer, 0, 0)).toBeNull()
    })
    it("viewportUnder picks the smallest non-3d viewport that contains the point", () => {
        const m: Manifest = {
            width: 100, height: 100, scaling: 1,
            transforms: {
                plot: { ...identity, viewport: [0, 0, 100, 100] },
                bar: { ...identity, viewport: [40, 40, 10, 10] },
                ax3: { ...identity, viewport: [0, 0, 20, 20], is3d: true },
            },
            layers: [],
        }
        expect(viewportUnder(m, 45, 45)!.id).toBe("bar")
        expect(viewportUnder(m, 10, 10)!.id).toBe("plot")
        expect(viewportUnder(m, 200, 200)).toBeNull()
    })
})

describe("drag labels follow tooltip_sigdigits and keep trailing zeros", () => {
    const t: AxisTransform = {
        xlims: [0, 10], ylims: [0, 100], xscale: "identity", yscale: "identity",
        viewport: [0, 0, 1000, 500], xreversed: false, yreversed: false,
    }
    const line = { setAttribute: () => {} } as unknown as SVGLineElement
    it("a vertical threshold labels data x, a horizontal one data y", () => {
        const v = beginThreshold("th", line, { orientation: "v", pos: 0, span: [0, 500] }, t, 1)
        expect(moveThreshold(v as any, { x: 250, y: 100 }, 4)).toBe("2.500")
        expect(moveThreshold(v as any, { x: 250, y: 100 }, 2)).toBe("2.5")
        const h = beginThreshold("th", line, { orientation: "h", pos: 0, span: [0, 1000] }, t, 1)
        expect(moveThreshold(h as any, { x: 0, y: 125 }, 3)).toBe("75.0")
    })
    it("a pan label shows the limits; an orbit label the angles", () => {
        const pan = beginView("view", { x: 0, y: 0, w: 1000, h: 500, mode: "pan" } as any, t, 100, 250, 1)
        expect(viewTip(pan as any, { x: 200, y: 250 }, 3)).toBe("x:[-1.00, 9.00] y:[0.00, 100]")
        const orbit = beginView("view", { x: 0, y: 0, w: 1000, h: 500, mode: "orbit", azimuth: 0, elevation: 0 } as any, t, 0, 0, 1)
        expect(viewTip(orbit as any, { x: 0, y: 0 }, 2)).toBe("az=0.0 el=0.0")
    })
    it("limitsTip formats each bound at the given digits", () => {
        expect(limitsTip({ xmin: 0.123456, xmax: 2, ymin: -3.5, ymax: 40 }, 2)).toBe("x:[0.12, 2.0] y:[-3.5, 40]")
    })
})

describe("closestPointOnPath: runs of edges skipped by their box match the full scan (#469)", () => {
    // The oracle is the scan this replaces: every finite edge, the first of equally near ones.
    function closestLinear(px: number, py: number, v: number[]): { dist: number; edge: number } | null {
        let best: { dist: number; edge: number } | null = null
        for (let i = 0; i < v.length / 2 - 1; i++) {
            const [x0, y0, x1, y1] = [v[2 * i], v[2 * i + 1], v[2 * i + 2], v[2 * i + 3]]
            if (![x0, y0, x1, y1].every(Number.isFinite)) continue
            const d = distToSegment(px, py, x0, y0, x1, y1)
            if (!best || d < best.dist) best = { dist: d, edge: i }
        }
        return best
    }
    function mulberry32(seed: number): () => number {
        let a = seed
        return () => {
            a |= 0; a = (a + 0x6D2B79F5) | 0
            let t = Math.imul(a ^ (a >>> 15), 1 | a)
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296
        }
    }
    // A random walk across the plot, with NaN gaps and a few runs that are all gap.
    function walk(rng: () => number, n: number): number[] {
        const v: number[] = []
        let y = rng() * 400
        for (let i = 0; i < n; i++) {
            y += (rng() - 0.5) * 20
            const gap = rng() < 0.03 || (i >= 60 && i < 200 && n > 400)
            v.push(gap ? NaN : (i * 600) / n, gap ? NaN : y)
        }
        return v
    }

    it("finds the same nearest edge as the full scan", () => {
        const rng = mulberry32(469)
        for (let trial = 0; trial < 60; trial++) {
            const v = walk(rng, 2 + Math.floor(rng() * 1000))
            for (let q = 0; q < 40; q++) {
                const px = rng() * 700 - 50, py = rng() * 500 - 50
                const want = closestLinear(px, py, v), got = closestPointOnPath(px, py, v)
                if (!want) { expect(got).toBeNull(); continue }
                expect(got?.edge).toBe(want.edge)
                expect(got?.dist).toBeCloseTo(want.dist, 9)
            }
        }
    })

    it("with a cut, still finds the nearest edge whenever it lies within the cut", () => {
        const rng = mulberry32(4690)
        for (let trial = 0; trial < 60; trial++) {
            const v = walk(rng, 2 + Math.floor(rng() * 1000))
            for (let q = 0; q < 40; q++) {
                const px = rng() * 700 - 50, py = rng() * 500 - 50, cut = rng() * 30
                const want = closestLinear(px, py, v), got = closestPointOnPath(px, py, v, cut)
                if (want && want.dist <= cut) {
                    expect(got?.edge).toBe(want.edge)
                } else if (got) expect(got.dist).toBeGreaterThan(cut)
            }
        }
    })

    it("keeps the first of equally near edges, across runs", () => {
        // 200 edges along y = 0, then the same 200 edges again: every point is as near to both.
        const once = Array.from({ length: 201 }, (_, i) => [i, 0]).flat()
        const v = [...once, NaN, NaN, ...once]
        expect(closestPointOnPath(150.5, 3, v)?.edge).toBe(150)
        expect(closestPointOnPath(150.5, 3, v, 5)?.edge).toBe(150)
    })

    it("a :lines hover picks the same line as the full scan", () => {
        const rng = mulberry32(46900)
        const paths = Array.from({ length: 40 }, () => walk(rng, 300))
        const L: HitLayer = { id: "l", kind: "lines", geometry: paths, payloads: paths.map(() => ({})), axis: "ax1", events: ["hover"], tol: 6 }
        for (let q = 0; q < 400; q++) {
            const px = rng() * 600, py = rng() * 400
            let best = -1, bd = Infinity
            paths.forEach((p, k) => { const h = closestLinear(px, py, p); if (h && h.dist < bd) { bd = h.dist; best = k } })
            expect(hitLayer(L, px, py)?.index ?? -1).toBe(bd <= 6 ? best : -1)
        }
    })
})

// #262: a line hover reads out the nearest real sample, never an interpolated point.
describe("lineReadout", () => {
    const layer = (geometry: number[][], points: number[][], step?: HitLayer["step"]): HitLayer => ({
        id: "l", kind: "lines", geometry, payloads: [{ index: 1 }], axis: "ax1", events: ["hover"], points, ...(step ? { step } : {}),
    })

    it("takes the nearer end of the edge under the cursor", () => {
        const L = layer([[0, 100, 100, 100, 200, 100]], [[1, 5, 2, 6, 3, 7]])
        expect(lineReadout(L, 0, 40, 95)).toEqual([0, 1, 5])
        expect(lineReadout(L, 0, 60, 95)).toEqual([1, 2, 6])
        expect(lineReadout(L, 0, 190, 105)).toEqual([2, 3, 7])
    })

    it("follows the path, so a curve that doubles back in x keeps the branch under the cursor", () => {
        // Out along y = 0 to x = 100, then back along y = 50. A cursor near the upper branch at
        // x = 10 reads the return trip's last sample, though the first sample is nearer in x.
        const L = layer([[0, 0, 100, 0, 100, 50, 0, 50]], [[0, 0, 10, 0, 10, 5, 0, 5]])
        expect(lineReadout(L, 0, 10, 48)).toEqual([3, 0, 5])
    })

    it("skips gaps and returns null without points", () => {
        const L = layer([[0, 0, 100, 0, NaN, NaN, 200, 0, 300, 0]], [[0, 0, 1, 0, NaN, NaN, 2, 0, 3, 0]])
        expect(lineReadout(L, 0, 290, 0)).toEqual([4, 3, 0])
        expect(lineReadout({ ...L, points: undefined }, 0, 290, 0)).toBeNull()
    })

    // Makie's step points for samples (0,0), (1,1), (2,2), image px = 100·data with y down.
    it("snaps a staircase to its samples, not its corners", () => {
        const samples = [0, 0, 1, 1, 2, 2]
        // pre: the riser comes first, so a plateau ends on its own sample.
        const pre = layer([[0, 0, 0, -100, 100, -100, 100, -200, 200, -200]], [samples], "pre")
        expect(lineReadout(pre, 0, 10, -100)).toEqual([1, 1, 1]) // plateau start: corner 1 → sample 1
        expect(lineReadout(pre, 0, 0, -20)).toEqual([0, 0, 0])   // low on the first riser
        // post: the plateau comes first, so it starts on its own sample.
        const post = layer([[0, 0, 100, 0, 100, -100, 200, -100, 200, -200]], [samples], "post")
        expect(lineReadout(post, 0, 90, 0)).toEqual([0, 0, 0])   // plateau end: corner 1 → sample 0
        expect(lineReadout(post, 0, 100, -90)).toEqual([1, 1, 1]) // high on the riser
        // center: the risers sit halfway between samples, and the ends are samples.
        const center = layer([[0, 0, 50, 0, 50, -100, 150, -100, 150, -200, 200, -200]], [samples], "center")
        expect(lineReadout(center, 0, 140, -100)).toEqual([1, 1, 1])
        expect(lineReadout(center, 0, 190, -200)).toEqual([2, 2, 2])
    })

    // The path runs on past the axis limits, where Makie draws nothing (#335 review): a sample
    // there is never the one read, even when the cursor is nearer it.
    it("reads only samples inside the plot area", () => {
        const t = { xlims: [0, 10], ylims: [0, 8], xscale: "identity", yscale: "identity",
            viewport: [0, 0, 1000, 800], xreversed: false, yreversed: false } as AxisTransform
        // Samples at x = 100 (inside), 1300 (past the right limit) and 1500 (past it too).
        const L = layer([[100, 400, 1300, 400, 1500, 400]], [[1, 4, 13, 4, 15, 4]])
        expect(lineReadout(L, 0, 900, 400)).toEqual([1, 13, 4]) // without the axis, the nearer end
        expect(lineReadout(L, 0, 900, 400, t)).toEqual([0, 1, 4])
        expect(lineReadout(L, 0, 1400, 400, t)).toBeNull() // an edge wholly outside reads nothing
        expect(hitLayer(L, 900, 402, t)?.pt_).toEqual([0, 1, 4])
        expect(samplePoint(L, 0, 1, t)).toEqual({ x: 1300, y: 400 }) // where it is drawn, for a pick it holds
        expect(samplePoint(L, 0, 1, t, true)).toBeNull() // but not shown
    })

    it("returns null when the path has no edge or the samples run short", () => {
        expect(lineReadout(layer([[50, 50]], [[1, 1]]), 0, 50, 50)).toBeNull()
        expect(lineReadout(layer([[0, 0, 100, 0]], [[1, 1]]), 0, 95, 0)).toBeNull()
        expect(lineReadout(layer([[0, 0, 100, 0]], [[1, 1, NaN, 2]]), 0, 95, 0)).toBeNull()
    })

    it("a hover hit carries the readout", () => {
        const L = layer([[0, 100, 100, 100, 200, 100]], [[1, 5, 2, 6, 3, 7]])
        expect(hitLayer(L, 95, 102)?.pt_).toEqual([1, 2, 6])
        expect(hitLayer({ ...L, points: undefined }, 95, 102)?.pt_).toBeUndefined()
    })

    // A line on an Axis3 (#502): a pixel is a ray, so each sample's z ships beside x and y.
    it("adds z on an Axis3", () => {
        const L = { ...layer([[0, 100, 100, 100, 200, 100]], [[1, 5, 2, 6, 3, 7]]), zpoints: [[10, 20, 30]] }
        expect(lineReadout(L, 0, 60, 95)).toEqual([1, 2, 6, 20])
        expect(hitLayer(L, 195, 102)?.pt_).toEqual([2, 3, 7, 30])
        expect(lineReadout({ ...L, zpoints: [[10, NaN, 30]] }, 0, 60, 95)).toBeNull()
        expect(readoutAt(L, 0, 0)).toEqual([0, 1, 5, 10])
    })

    // A zoomed Axis3 cuts the path at its limits (#502). Samples at x = 0, 100, 200, 300 px; the
    // limits cut the first edge at x = 50 and the last at x = 250, so the drawn path is
    // 50, 100, 200, 250: a cut, sample 1, sample 2, a cut.
    it("maps a cut path's vertices to its samples", () => {
        const L: HitLayer = {
            ...layer([[50, 0, 100, 0, 200, 0, 250, 0]], [[0, 0, 1, 0, 2, 0, 3, 0]]),
            zpoints: [[0, 1, 2, 3]], drawn: [[1, 2, 4, 5]],
        }
        expect(samplePoint(L, 0, 0)).toBeNull() // cut away
        expect(samplePoint(L, 0, 1)).toEqual({ x: 100, y: 0 })
        expect(samplePoint(L, 0, 2)).toEqual({ x: 200, y: 0 })
        expect(lineReadout(L, 0, 60, 0)).toEqual([1, 1, 0, 1]) // the cut stub: the sample still drawn
        expect(lineReadout(L, 0, 140, 0)).toEqual([1, 1, 0, 1])
        expect(lineReadout(L, 0, 160, 0)).toEqual([2, 2, 0, 2])
        expect(lineReadout(L, 0, 245, 0)).toEqual([2, 2, 0, 2])
        // The edge from sample 0 cut on both ends, a gap, then the edge from sample 1 cut on
        // entry: the first piece has no drawn sample to read, the second reads sample 2.
        const gap: HitLayer = { ...L, geometry: [[20, 0, 40, 0, NaN, NaN, 150, 0, 200, 0, 300, 0]], drawn: [[1, 1, -1, 3, 4, 6]] }
        expect(lineReadout(gap, 0, 30, 0)).toBeNull()
        expect(lineReadout(gap, 0, 160, 0)).toEqual([2, 2, 0, 2])
        expect(samplePoint(gap, 0, 3)).toEqual({ x: 300, y: 0 })
    })
})

// A picked line point is drawn where Makie draws that sample.
describe("samplePoint", () => {
    const layer = (geometry: number[][], points: number[][], step?: HitLayer["step"]): HitLayer => ({
        id: "l", kind: "lines", geometry, payloads: [{ index: 1 }], axis: "ax1", events: ["click"], points, ...(step ? { step } : {}),
    })
    const samples = [0, 0, 1, 1, 2, 2]

    it("a plain line's sample is its own vertex", () => {
        const L = layer([[0, 100, 100, 50, 200, 0]], [samples])
        expect(samplePoint(L, 0, 1)).toEqual({ x: 100, y: 50 })
        expect(samplePoint(L, 0, 3)).toBeNull()
        expect(samplePoint(L, 1, 0)).toBeNull()
        expect(samplePoint({ ...L, points: undefined }, 0, 0)).toBeNull()
        expect(samplePoint(layer([[0, 0, NaN, NaN, 200, 0]], [samples]), 0, 1)).toBeNull()
    })

    it("a pre or post staircase draws sample k at vertex 2k", () => {
        const pre = layer([[0, 0, 0, -100, 100, -100, 100, -200, 200, -200]], [samples], "pre")
        expect(samplePoint(pre, 0, 1)).toEqual({ x: 100, y: -100 })
        const post = layer([[0, 0, 100, 0, 100, -100, 200, -100, 200, -200]], [samples], "post")
        expect(samplePoint(post, 0, 2)).toEqual({ x: 200, y: -200 })
    })

    it("a center staircase puts an inner sample on its tread, at its own x when the axis can place it", () => {
        // Samples (0,0), (1,1), (4,2): the middle tread runs from x = 50 to 250, its sample at 100.
        const center = layer([[0, 0, 50, 0, 50, -100, 250, -100, 250, -200, 400, -200]], [[0, 0, 1, 1, 4, 2]], "center")
        expect(samplePoint(center, 0, 0)).toEqual({ x: 0, y: 0 })
        expect(samplePoint(center, 0, 2)).toEqual({ x: 400, y: -200 })
        expect(samplePoint(center, 0, 1)).toEqual({ x: 150, y: -100 }) // no transform: the tread's middle
        const t: AxisTransform = { xlims: [0, 4], ylims: [0, 2], xscale: "identity", yscale: "identity",
            viewport: [0, -200, 400, 200], xreversed: false, yreversed: false }
        expect(samplePoint(center, 0, 1, t)).toEqual({ x: 100, y: -100 })
    })
})

// #559: of nested views, the smallest that holds the point takes it.
describe("innermostView", () => {
    const view = (id: string, x: number, y: number, w: number, h: number): HitLayer =>
        ({ id, kind: "view", axis: id, events: ["drag"], payloads: [], geometry: { x, y, w, h, mode: "pan" } }) as HitLayer
    const m = (layers: HitLayer[]): Manifest => ({ width: 1000, height: 1000, scaling: 1, transforms: {}, layers })

    it("picks the inset over its parent, whichever is listed first", () => {
        for (const layers of [[view("out", 0, 0, 1000, 1000), view("in", 100, 100, 200, 200)],
            [view("in", 100, 100, 200, 200), view("out", 0, 0, 1000, 1000)]]) {
            expect(innermostView(m(layers), 150, 150)?.id).toBe("in")
            expect(innermostView(m(layers), 500, 500)?.id).toBe("out")
            expect(hitTest(m(layers), 150, 150, "drag")?.layer.id).toBe("in")
            expect(hitTestAt(m(layers), 150, 150, IDENTITY, "drag")?.layer.id).toBe("in")
            expect(hitTestAt(m(layers), 500, 500, IDENTITY, "drag")?.layer.id).toBe("out")
        }
    })

    it("gives two views of the same size (twin axes) to the first listed", () => {
        const layers = [view("a", 0, 0, 500, 500), view("b", 0, 0, 500, 500)]
        expect(innermostView(m(layers), 10, 10)?.id).toBe("a")
        expect(hitTest(m(layers), 10, 10, "drag")?.layer.id).toBe("a")
    })

    it("leaves a point to the parent when the inset can't take it", () => {
        const layers = [view("out", 0, 0, 1000, 1000), view("in", 100, 100, 200, 200)]
        expect(innermostView(m(layers), 150, 150, "drag", (l) => l.id !== "in")?.id).toBe("out")
        expect(innermostView(m(layers), 2000, 2000)).toBeNull()
    })
})
