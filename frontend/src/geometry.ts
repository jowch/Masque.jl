// All coordinates here are image pixels.
import { isIdentity, type PhotoMatrix } from "./photo"
import { hitSurface, surfaceFields, surfaceVertex } from "./surface"
import { withRegion } from "./regions"
import type { AxisTransform, GridGeometry, Hit, HitLayer, Kind, Manifest, PolarFrame, ThresholdGeometry, SpanGeometry, ROIGeometry, ViewGeometry, SliceGeometry, Limits3, Readout } from "./types"

const HIT_TOL = 4 // px slack for circles/rects
export const SEG_TOL = 8 // px slack for segments/polylines

// How much to grow every hit slack so it keeps its on-screen size when the figure is shown
// narrower than it was drawn for (the docs on a phone, a narrow Pluto window) (#527). The slacks
// above, a layer's `tol` and an ROI's `handle` are image px at the figure's design width
// (`cssWidth`); shown at `liveCss` CSS px, each image px is smaller on screen by
// `cssWidth / liveCss`. Never below 1: a figure shown larger keeps today's slack. 1 before layout
// or when the manifest has no `cssWidth`.
export function slopScale(manifest: Manifest, liveCss: number): number {
    const design = manifest.cssWidth
    if (!design || !(liveCss > 0)) return 1
    return Math.max(1, design / liveCss)
}

// closest point on the clamped segment (x0,y0)-(x1,y1) to (px,py) — the projection distToSegment
// already computes, factored out so anchorFor can reuse the point (not just its distance) for the
// "tooltip slides along the line" placement rule.
export function closestPointOnSegment(px: number, py: number, x0: number, y0: number, x1: number, y1: number): { x: number; y: number } {
    const dx = x1 - x0
    const dy = y1 - y0
    const len2 = dx * dx + dy * dy
    let t = len2 ? ((px - x0) * dx + (py - y0) * dy) / len2 : 0
    t = Math.max(0, Math.min(1, t))
    return { x: x0 + t * dx, y: y0 + t * dy }
}

export function distToSegment(px: number, py: number, x0: number, y0: number, x1: number, y1: number): number {
    const p = closestPointOnSegment(px, py, x0, y0, x1, y1)
    return Math.hypot(px - p.x, py - p.y)
}

function finitePair(x: number, y: number): boolean {
    return Number.isFinite(x) && Number.isFinite(y)
}

// Bounding boxes of a path's runs of RUN edges, [x0, y0, x1, y1] per run, built once per
// vertex array: a run whose box is farther from the pointer than the best edge so far holds no
// nearer edge, so a long path is searched a run at a time (#469). A run with no finite vertex
// gets an empty box (x0 > x1), which every search skips.
const RUN = 64
const runBoxes = new WeakMap<number[], Float64Array>()
function boxesOf(verts: number[]): Float64Array {
    let b = runBoxes.get(verts)
    if (b) return b
    const edges = Math.max(0, verts.length / 2 - 1)
    b = new Float64Array(4 * Math.ceil(edges / RUN))
    for (let r = 0; 4 * r < b.length; r++) {
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
        for (let i = r * RUN, end = Math.min(edges, (r + 1) * RUN); i <= end; i++) {
            const x = verts[2 * i], y = verts[2 * i + 1]
            if (!finitePair(x, y)) continue
            if (x < x0) x0 = x
            if (x > x1) x1 = x
            if (y < y0) y0 = y
            if (y > y1) y1 = y
        }
        b[4 * r] = x0; b[4 * r + 1] = y0; b[4 * r + 2] = x1; b[4 * r + 3] = y1
    }
    runBoxes.set(verts, b)
    return b
}

// Nearest point on a polyline (flat [x,y,…], NaN/Inf = gap). null when the path has no finite edge.
// `edge` is the index of the edge it lies on, from vertex `edge` to vertex `edge + 1`. With `cut`,
// edges farther than `cut` may be skipped: the result is then the nearest point if one lies within
// `cut`, and otherwise some point farther than `cut`, or null. The first of equally near edges wins.
export function closestPointOnPath(px: number, py: number, verts: number[], cut = Infinity): { x: number; y: number; dist: number; edge: number } | null {
    const boxes = boxesOf(verts)
    const edges = verts.length / 2 - 1
    let bx = 0, by = 0, bd2 = Infinity, be = -1
    for (let r = 0; 4 * r < boxes.length; r++) {
        const dx = Math.max(boxes[4 * r] - px, 0, px - boxes[4 * r + 2])
        const dy = Math.max(boxes[4 * r + 1] - py, 0, py - boxes[4 * r + 3])
        const box2 = dx * dx + dy * dy
        // A box as near as the best edge so far holds no edge strictly nearer.
        if (boxes[4 * r] > boxes[4 * r + 2] || box2 > cut * cut || box2 >= bd2) continue
        for (let i = r * RUN, end = Math.min(edges, (r + 1) * RUN); i < end; i++) {
            const x0 = verts[2 * i], y0 = verts[2 * i + 1], x1 = verts[2 * i + 2], y1 = verts[2 * i + 3]
            if (!finitePair(x0, y0) || !finitePair(x1, y1)) continue
            // closestPointOnSegment, inlined: this loop runs for every edge near the pointer.
            const ex = x1 - x0, ey = y1 - y0, len2 = ex * ex + ey * ey
            const t = len2 ? Math.max(0, Math.min(1, ((px - x0) * ex + (py - y0) * ey) / len2)) : 0
            const qx = x0 + t * ex, qy = y0 + t * ey
            const d2 = (px - qx) * (px - qx) + (py - qy) * (py - qy)
            if (d2 < bd2) { bx = qx; by = qy; bd2 = d2; be = i }
        }
    }
    return be < 0 ? null : { x: bx, y: by, dist: Math.sqrt(bd2), edge: be }
}

// The data sample a hover on line `index` of a :lines layer reads out, at image px (px, py):
// the nearest point on the drawn path, then whichever end of its edge is closer on screen.
// Following the path, not the x axis, keeps a curve that doubles back on the branch under the
// cursor. A staircase's corners are not samples: Makie draws sample k at vertex 2k, and a
// corner belongs to the step it sits on (the next sample for `pre`, its own for `post` and
// `center`). On a path an Axis3's limits cut (`drawn`), the edge is the one its drawn piece
// lies on. Returns [0-based sample, x, y] (and z on an Axis3) in data space, or null without
// `points`. With the axis transform `t`, only a sample Makie draws inside the plot area is
// read: the path runs on past the axis limits, unseen, so where an edge leaves the plot its far
// end is not a choice. An edge with neither end inside reads nothing.
export function lineReadout(layer: HitLayer, index: number, px: number, py: number, t?: AxisTransform): Readout | null {
    const pts = layer.points?.[index]
    const verts = (layer.geometry as number[][] | null)?.[index]
    if (!pts || !verts) return null
    const on = closestPointOnPath(px, py, verts)
    if (!on) return null
    const codes = layer.drawn?.[index]
    let near: number[]
    if (codes) {
        // A cut path's vertices aren't its samples: read the two samples of the edge it is on.
        const e = codes[on.edge] >> 1
        const far = (s: number) => {
            const p = samplePoint(layer, index, s)
            return p ? Math.hypot(p.x - on.x, p.y - on.y) : Infinity
        }
        near = far(e + 1) < far(e) ? [e + 1, e] : [e, e + 1]
    } else {
        const a = on.edge, b = a + 1
        const da = Math.hypot(verts[2 * a] - on.x, verts[2 * a + 1] - on.y)
        const db = Math.hypot(verts[2 * b] - on.x, verts[2 * b + 1] - on.y)
        near = (db < da ? [b, a] : [a, b]).map((k) => (layer.step === undefined ? k : layer.step === "pre" ? Math.ceil(k / 2) : Math.floor(k / 2)))
    }
    for (const s of near) { // a tie keeps the earlier vertex
        if ((t || codes) && !samplePoint(layer, index, s, t, true)) continue
        return readoutAt(layer, index, s)
    }
    return null
}

// Sample `s` of line `index` as a readout, or null when a coordinate is missing or not finite.
export function readoutAt(layer: HitLayer, index: number, s: number): Readout | null {
    const pts = layer.points?.[index]
    if (!pts) return null
    const shown = (v: number | string | undefined): v is number | string => typeof v === "string" || Number.isFinite(v)
    const x = pts[2 * s], y = pts[2 * s + 1]
    if (!shown(x) || !shown(y)) return null
    const zs = layer.zpoints?.[index]
    if (!zs) return [s, x, y]
    const z = zs[s]
    return shown(z) ? [s, x, y, z] : null
}

// Whether image px (x, y) is inside axis `t`'s plot area, give or take half a pixel of rounding.
function inPlot(t: AxisTransform, x: number, y: number): boolean {
    const [vx, vy, vw, vh] = t.viewport
    return x >= vx - 0.5 && x <= vx + vw + 0.5 && y >= vy - 0.5 && y <= vy + vh + 0.5
}

// Where sample `s` of line `index` sits on screen, image px: the vertex Makie draws it at. A
// `:center` staircase draws no vertex at an inner sample; it sits on its tread, the edge from
// vertex 2s to 2s + 1, at its own x when the axis can place it, else the tread's middle.
// null when the sample is not on screen (a NaN gap, or out of range), and with `visible`, when
// it lies outside the plot area, past the axis limits.
// Each drawn sample's vertex on a cut path, built once per `drawn` entry: the keyboard walks
// every sample of a line, and a search per sample would be quadratic on a long one.
const drawnVertices = new WeakMap<number[], Map<number, number>>()
function drawnVertexOf(codes: number[]): Map<number, number> {
    let m = drawnVertices.get(codes)
    if (!m) {
        m = new Map()
        codes.forEach((c, k) => { if (c >= 0 && c % 2 === 0) m!.set(c / 2, k) })
        drawnVertices.set(codes, m)
    }
    return m
}

export function samplePoint(layer: HitLayer, index: number, s: number, t?: AxisTransform, visible = false): { x: number; y: number } | null {
    const p = samplePosition(layer, index, s, t)
    return p && visible && t && !inPlot(t, p.x, p.y) ? null : p
}
function samplePosition(layer: HitLayer, index: number, s: number, t?: AxisTransform): { x: number; y: number } | null {
    const verts = (layer.geometry as number[][] | null)?.[index]
    const n = (layer.points?.[index]?.length ?? 0) / 2
    if (!verts || !Number.isInteger(s) || s < 0 || s >= n) return null
    const at = (k: number) => (finitePair(verts[2 * k], verts[2 * k + 1]) ? { x: verts[2 * k], y: verts[2 * k + 1] } : null)
    const codes = layer.drawn?.[index]
    if (codes) { // a path cut by an Axis3's limits: the vertex that is sample s, if it is drawn
        const k = drawnVertexOf(codes).get(s)
        return k === undefined ? null : at(k)
    }
    if (layer.step === undefined) return at(s)
    if (layer.step !== "center") return at(2 * s)
    if (s === 0) return at(0)
    if (s === n - 1) return at(verts.length / 2 - 1)
    const a = at(2 * s), b = at(2 * s + 1)
    if (!a || !b) return null
    const x = layer.points?.[index]?.[2 * s]
    const px = typeof x === "number" && t && !t.polar ? projectAxis(t, x, 0).x : (a.x + b.x) / 2
    return { x: Math.max(Math.min(a.x, b.x), Math.min(Math.max(a.x, b.x), px)), y: a.y }
}

// Keyboard focus has no cursor: sit at the arc-length midpoint, the same idea as a segment's midpoint.
export function pointHalfwayAlong(verts: number[]): { x: number; y: number } {
    const segs: { x0: number; y0: number; x1: number; y1: number; len: number }[] = []
    let total = 0
    for (let i = 0; i < verts.length / 2 - 1; i++) {
        const x0 = verts[2 * i], y0 = verts[2 * i + 1], x1 = verts[2 * i + 2], y1 = verts[2 * i + 3]
        if (!finitePair(x0, y0) || !finitePair(x1, y1)) continue
        const len = Math.hypot(x1 - x0, y1 - y0)
        segs.push({ x0, y0, x1, y1, len })
        total += len
    }
    if (!segs.length) {
        for (let i = 0; i < verts.length; i += 2) {
            if (finitePair(verts[i], verts[i + 1])) return { x: verts[i], y: verts[i + 1] }
        }
        return { x: 0, y: 0 }
    }
    let remain = total / 2
    for (let s = 0; s < segs.length; s++) {
        const seg = segs[s]
        if (remain <= seg.len || s === segs.length - 1) {
            const t = seg.len ? Math.max(0, Math.min(1, remain / seg.len)) : 0
            return { x: seg.x0 + t * (seg.x1 - seg.x0), y: seg.y0 + t * (seg.y1 - seg.y0) }
        }
        remain -= seg.len
    }
    const last = segs[segs.length - 1]
    return { x: last.x1, y: last.y1 }
}

// SVG path data for an open polyline. A non-finite vertex starts a new subpath (NaN gap).
export function pathData(verts: number[]): string {
    let d = ""
    let pen = false
    for (let i = 0; i < verts.length; i += 2) {
        const x = verts[i], y = verts[i + 1]
        if (!finitePair(x, y)) { pen = false; continue }
        d += `${pen ? "L" : "M"}${x} ${y}`
        pen = true
    }
    return d
}

// A polygon element is one flat ring, or a ring group (exterior first, then each hole).
export function polygonRings(elem: number[] | number[][]): number[][] {
    return typeof elem[0] === "number" ? [elem as number[]] : (elem as number[][])
}

// distance from (px,py) to a closed ring's edges (flat [x0,y0,x1,y1,…]); Infinity if empty
export function distToRing(px: number, py: number, ring: number[]): number {
    const n = ring.length / 2
    let d = Infinity
    for (let i = 0; i < n; i++) {
        const j = (i + 1) % n
        d = Math.min(d, distToSegment(px, py, ring[2 * i], ring[2 * i + 1], ring[2 * j], ring[2 * j + 1]))
    }
    return d
}

// even-odd across every ring of one element. A hole ring flips the exterior back to outside.
export function pointInRings(px: number, py: number, rings: number[][]): boolean {
    let inside = false
    for (const ring of rings) if (pointInPolygon(px, py, ring)) inside = !inside
    return inside
}

// SVG path for a ring group. Each ring is its own closed subpath; fill-rule evenodd punches the holes.
export function ringsPathData(rings: number[][]): string {
    let d = ""
    for (const ring of rings) {
        if (ring.length < 4) continue
        d += `M${ring[0]} ${ring[1]}`
        for (let k = 2; k < ring.length; k += 2) d += `L${ring[k]} ${ring[k + 1]}`
        d += "Z"
    }
    return d
}

// even-odd point-in-polygon; ring is a flat [x,y,…]
export function pointInPolygon(px: number, py: number, ring: number[]): boolean {
    let inside = false
    const n = ring.length / 2
    for (let i = 0, j = n - 1; i < n; j = i++) {
        const xi = ring[2 * i], yi = ring[2 * i + 1]
        const xj = ring[2 * j], yj = ring[2 * j + 1]
        if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside
    }
    return inside
}

// index of the bin containing v in a monotonic (asc or desc) edge array; -1 if outside.
// Binary search over edges.length-1 bins (O(log n)) — grid layers can have ~1000 edges per
// axis and this runs twice per hover. On a value that sits exactly on an interior edge, the
// bin bracketed by [edges[k], edges[k+1]] on the smaller-k side wins (matches the linear scan
// this replaces, which tested bins in increasing k order with inclusive comparisons on both
// ends and returned the first match).
//
// Precondition: `edges` is finite and monotonic (asc or desc) — Julia's `RectInteractable`
// enforces this before a `:grid` layer ever ships (monotonicity at construction; finiteness
// of the *projected* edges at `hitlayers` time, since a log-scale axis can turn a finite data
// edge into a non-finite pixel one). Under that precondition this is byte-identical to the old
// linear scan for every input, incl. duplicate edges and points exactly on an edge (pinned by
// a property test, `geometry.test.ts`). Outside the precondition (a NaN edge from a
// hand-built `HitLayer` that bypassed `RectInteractable`) this only guards the two endpoints —
// an interior NaN can still pick a bogus bin — so it's a defense-in-depth fallback, not a
// second guarantee.
export function findBin(edges: number[], v: number): number {
    const n = edges.length
    if (n < 2 || Number.isNaN(v) || !Number.isFinite(edges[0]) || !Number.isFinite(edges[n - 1])) return -1
    const ascending = edges[n - 1] > edges[0]
    if (ascending) {
        if (v < edges[0] || v > edges[n - 1]) return -1
    } else {
        if (v > edges[0] || v < edges[n - 1]) return -1
    }
    let lo = 0, hi = n - 2
    while (lo < hi) {
        const mid = (lo + hi) >> 1
        const bracketsOrBefore = ascending ? v <= edges[mid + 1] : v >= edges[mid + 1]
        if (bracketsOrBefore) hi = mid
        else lo = mid + 1
    }
    return lo
}

// invert image-px → data coords via an axis transform
export function invertAxis(t: AxisTransform, px: number, py: number): { x: number | string; y: number | string } {
    const [vx, vy, vw, vh] = t.viewport
    let fx = (px - vx) / vw
    if (t.xreversed) fx = 1 - fx
    let fy = 1 - (py - vy) / vh
    if (t.yreversed) fy = 1 - fy
    const x = mapAxis(t.xlims, t.xscale, fx, t.xcats), y = mapAxis(t.ylims, t.yscale, fy, t.ycats)
    if (t.polar && typeof x === "number" && typeof y === "number") return cartesianToPolar(t.polar, x, y)
    return { x, y }
}

const TAU = 2 * Math.PI

// Makie's inverse of Polar, folded into the axis's branch instead of 0..2π (#170). The origin
// reads θ as atan2(0, 0) = 0, folded like any other angle.
function cartesianToPolar(p: PolarFrame, x: number, y: number): { x: number; y: number } {
    const lo = p.branch[0]
    const raw = p.direction * Math.atan2(y, x) - p.theta_0
    const theta = lo + (((raw - lo) % TAU) + TAU) % TAU
    const r = Math.hypot(x, y) + p.r0
    return p.theta_as_x ? { x: theta, y: r } : { x: r, y: theta }
}

// Makie's Polar forward map, without clip_r: (θ, r) → the Cartesian point the lims are in.
function polarToCartesian(p: PolarFrame, x: number, y: number): { x: number; y: number } {
    const [theta, r] = p.theta_as_x ? [x, y] : [y, x]
    const phi = p.direction * (theta + p.theta_0), rho = r - p.r0
    return { x: rho * Math.cos(phi), y: rho * Math.sin(phi) }
}

function mapAxis(lims: [number, number], scale: string, f: number, cats?: string[] | null): number | string {
    let v: number
    if (scale === "log10" || scale === "log") {
        const a = Math.log10(lims[0]), b = Math.log10(lims[1])
        v = Math.pow(10, a + f * (b - a))
    } else {
        v = lims[0] + f * (lims[1] - lims[0])
    }
    if (cats && cats.length) {
        // The label, not the position, is what an axis click and a threshold release send to Julia.
        // `_decategorize` in src/bond.jl expects it and maps it back to 1..n; keep the two in step.
        const i = Math.max(0, Math.min(cats.length - 1, Math.round(v) - 1)) // Makie categoricals sit at 1..n
        return cats[i]
    }
    return v
}

// Image-px [start, stop] of sample index `i`. The last bin keeps the remainder of `span`.
function sampleBin(origin: number, i: number, n: number, step: number, span: number): [number, number] {
    const start = origin + i * step
    const end = i === n - 1 ? origin + span : start + step
    return [start, end]
}

// Sub-pixel grid: one stored value per screen pixel. The hit is that pixel, and (i, j) is
// the source cell under the pixel's center. A center that misses the source edges is a miss.
// A non-finite sample whose center lands in a cell is still that cell (tooltip shows the NaN
// or Infinity), same as the full-matrix path.
function hitGridSample(gg: GridGeometry, px: number, py: number): Omit<Hit, "layer"> | null {
    const origin = gg.sample_origin, span = gg.sample_span, step = gg.sample_px
    const sncols = gg.sncols, snrows = gg.snrows, sample = gg.sample
    if (!origin || !span || step === undefined || step <= 0 || !sncols || !snrows || !sample) return null
    const [ox, oy] = origin, [sw, sh] = span
    if (px < ox || py < oy || px > ox + sw || py > oy + sh) return null
    let sx = Math.floor((px - ox) / step), sy = Math.floor((py - oy) / step)
    if (sx === sncols) sx = sncols - 1
    if (sy === snrows) sy = snrows - 1
    if (sx < 0 || sy < 0 || sx >= sncols || sy >= snrows) return null
    const v = sample[sy * sncols + sx]
    const [x0, x1] = sampleBin(ox, sx, sncols, step, sw)
    const [y0, y1] = sampleBin(oy, sy, snrows, step, sh)
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2
    const i = findBin(gg.xedges, cx), j = findBin(gg.yedges, cy)
    if (i < 0 || j < 0) return null
    return {
        index: j * gg.ncols + i,
        grid_: [i, j, v],
        geom_: ["rect", cx, cy, Math.abs(x1 - x0), Math.abs(y1 - y0)],
    }
}

// hit-test one layer at (px,py); null if no element under the point
// The circle (`[cx, cy, r]` triples) whose drawn edge is nearest (px, py), among those whose
// hit circle, `hitRadius(r)` from its centre, reaches it, with that distance past the edge
// (negative inside). A tie goes to the top-drawn circle: `order` lists them top first, else the
// last one listed is on top. null when none reaches.
export function nearestCircle(
    a: number[], order: number[] | undefined, px: number, py: number, hitRadius: (r: number) => number,
): { index: number; edge: number } | null {
    const n = order ? order.length : a.length / 3
    let near = -1, nd = Infinity
    for (let m = 0; m < n; m++) {
        const k = order ? order[m] : n - 1 - m
        const r = a[3 * k + 2], d = Math.hypot(px - a[3 * k], py - a[3 * k + 1])
        if (d <= hitRadius(r) && d - r < nd) { near = k; nd = d - r }
    }
    return near < 0 ? null : { index: near, edge: nd }
}

// `slop` scales every hit slack (see slopScale); 1 hits at the design size.
// `grab`, for a finger (#530): the least reach of a threshold line or band edge (`line_`, each
// side) and the least half-size of an ROI grip's hit square (`box_`), in image px. The drawn
// chrome doesn't change.
export function hitLayer(layer: HitLayer, px: number, py: number, t?: AxisTransform, slop = 1, grab?: Grab): Omit<Hit, "layer"> | null {
    const g = layer.geometry
    switch (layer.kind) {
        case "circles": {
            // The element drawn on top wins an overlap. `order`, when present, lists the
            // elements top first (by depth on an Axis3); absent, the last one listed is on top,
            // since both backends paint a layer's elements in list order.
            // A sphere's drawn outline is an ellipse (`ellipses`) that its hit circle reaches
            // past, so the top sphere drawn under the pointer wins before any circle's reach.
            const a = g as number[]
            const order = layer.order, ell = layer.ellipses
            const n = order ? order.length : a.length / 3
            if (ell) {
                for (let m = 0; m < n; m++) {
                    const k = order ? order[m] : n - 1 - m
                    const sxx = ell[3 * k], sxy = ell[3 * k + 1], syy = ell[3 * k + 2]
                    const det = sxx * syy - sxy * sxy
                    if (!(det > 0)) continue
                    const dx = px - a[3 * k], dy = py - a[3 * k + 1]
                    if (syy * dx * dx - 2 * sxy * dx * dy + sxx * dy * dy <= det) {
                        return { index: k, geom_: ["circle", a[3 * k], a[3 * k + 1], a[3 * k + 2]] }
                    }
                }
            }
            // Inside wins over any circle's `HIT_TOL` reach, so a neighbour's reach never takes
            // the pointer off the marker it is on; inside, the top-drawn one wins.
            for (let m = 0; m < n; m++) {
                const k = order ? order[m] : n - 1 - m
                const cx = a[3 * k], cy = a[3 * k + 1], r = a[3 * k + 2]
                if ((px - cx) ** 2 + (py - cy) ** 2 <= r * r) return { index: k, geom_: ["circle", cx, cy, r] }
            }
            // Outside every marker, the one whose edge is nearest wins, among those whose hit
            // circle (radius plus `HIT_TOL`, grown by `slop` to keep its design-width size)
            // reaches the pointer; a tie goes to the top-drawn one. Nearest, not top-drawn, so
            // a grown reach never lets a farther mark take the pointer from a nearer one.
            const near = nearestCircle(a, order, px, py, (r) => (r + HIT_TOL) * slop)
            return near && { index: near.index, geom_: ["circle", a[3 * near.index], a[3 * near.index + 1], a[3 * near.index + 2]] }
        }
        case "rects": {
            // `tol` reaches past each rect's edge, over its drawn outline (absent → none).
            // Inside wins over any rect's reach, so touching bars split at their edge; between
            // rects, the nearest outline wins. Where rects overlap, the one drawn on top wins:
            // `order`, when present, lists them top first (text on an Axis3), and a rect not in
            // it is not drawn; absent, the last one listed is on top.
            const a = g as number[]
            const tol = (layer.tol ?? 0) * slop
            const order = layer.order
            const n = order ? order.length : a.length / 4
            // A bar's value label answers as its bar (#698). Labels are drawn over the bars, so,
            // as everywhere, the mark on top wins: a stacked segment's label printed over the
            // segment above it answers as its own segment.
            const lb = layer.labels
            if (lb) {
                for (let m = 0; m < n; m++) {
                    const k = order ? order[m] : n - 1 - m
                    const lx = lb[4 * k], ly = lb[4 * k + 1], lw = lb[4 * k + 2], lh = lb[4 * k + 3]
                    if (Math.abs(px - lx) <= lw / 2 && Math.abs(py - ly) <= lh / 2) {
                        return { index: k, geom_: ["rect", a[4 * k], a[4 * k + 1], a[4 * k + 2], a[4 * k + 3]] }
                    }
                }
            }
            let near = -1, nd = tol * tol
            for (let m = 0; m < n; m++) {
                const k = order ? order[m] : n - 1 - m
                const cx = a[4 * k], cy = a[4 * k + 1], w = a[4 * k + 2], h = a[4 * k + 3]
                const dx = Math.max(Math.abs(px - cx) - w / 2, 0), dy = Math.max(Math.abs(py - cy) - h / 2, 0)
                if (dx === 0 && dy === 0) return { index: k, geom_: ["rect", cx, cy, w, h] }
                const d = dx * dx + dy * dy
                if (d <= nd && (near < 0 || d < nd)) { near = k; nd = d }
            }
            if (near >= 0) return { index: near, geom_: ["rect", a[4 * near], a[4 * near + 1], a[4 * near + 2], a[4 * near + 3]] }
            return null
        }
        case "polyline": {
            const a = g as number[]
            const tol = (layer.tol ?? SEG_TOL) * slop
            let best = -1, bd = Infinity
            for (let k = 0; k < a.length / 2 - 1; k++) {
                const x0 = a[2 * k], y0 = a[2 * k + 1], x1 = a[2 * k + 2], y1 = a[2 * k + 3]
                if (Number.isNaN(x0) || Number.isNaN(x1)) continue
                const d = distToSegment(px, py, x0, y0, x1, y1)
                if (d < bd) { bd = d; best = k }
            }
            if (bd <= tol) return { index: best, geom_: ["seg", a[2 * best], a[2 * best + 1], a[2 * best + 2], a[2 * best + 3]] }
            return null
        }
        case "lines": {
            // Each entry is one plotted line. Walk its edges only to decide whether the pointer
            // is on that path; the hit's identity is the line, and its highlight is the full
            // vertex list (NaN gaps stay gaps inside it).
            const paths = g as number[][]
            const tol = (layer.tol ?? SEG_TOL) * slop
            let best = -1, bd = Infinity
            for (let k = 0; k < paths.length; k++) {
                const hit = closestPointOnPath(px, py, paths[k], Math.min(bd, tol))
                if (hit && hit.dist < bd) { bd = hit.dist; best = k }
            }
            if (bd <= tol && best >= 0) {
                const pt = lineReadout(layer, best, px, py, t)
                return pt ? { index: best, geom_: ["path", paths[best]], pt_: pt } : { index: best, geom_: ["path", paths[best]] }
            }
            return null
        }
        case "segments": {
            const a = g as number[]
            const tol = (layer.tol ?? SEG_TOL) * slop
            let best = -1, bd = Infinity
            for (let k = 0; k < a.length / 4; k++) {
                const d = distToSegment(px, py, a[4 * k], a[4 * k + 1], a[4 * k + 2], a[4 * k + 3])
                if (d < bd) { bd = d; best = k }
            }
            if (bd <= tol) return { index: best, geom_: ["seg", a[4 * best], a[4 * best + 1], a[4 * best + 2], a[4 * best + 3]] }
            return null
        }
        case "polygons": {
            // Inside wins over any element's outline reach (`tol`, absent → none); between
            // elements, the nearest outline wins. Where elements overlap, the last one listed
            // is drawn on top and wins.
            const elems = g as (number[] | number[][])[]
            const tol = (layer.tol ?? 0) * slop
            let near = -1, nd = tol
            for (let k = elems.length - 1; k >= 0; k--) {
                const rings = polygonRings(elems[k])
                if (pointInRings(px, py, rings)) return { index: k, geom_: ["poly", rings.length === 1 ? rings[0] : rings] }
                if (tol <= 0) continue
                const d = Math.min(...rings.map((r) => distToRing(px, py, r)))
                if (d <= nd && (near < 0 || d < nd)) { near = k; nd = d }
            }
            if (near >= 0) {
                const rings = polygonRings(elems[near])
                return { index: near, geom_: ["poly", rings.length === 1 ? rings[0] : rings] }
            }
            return null
        }
        case "grid": {
            // A cell in a region (`regions=`) stands for the whole region (regions.ts).
            const gg = g as GridGeometry
            if (gg.sample) {
                const h = hitGridSample(gg, px, py)
                return h && withRegion(layer, h)
            }
            const i = findBin(gg.xedges, px), j = findBin(gg.yedges, py)
            if (i < 0 || j < 0) return null
            const idx = j * gg.ncols + i
            return withRegion(layer, {
                index: idx,
                grid_: [i, j, gg.values?.[idx]],
                geom_: ["rect", (gg.xedges[i] + gg.xedges[i + 1]) / 2, (gg.yedges[j] + gg.yedges[j + 1]) / 2,
                    Math.abs(gg.xedges[i + 1] - gg.xedges[i]), Math.abs(gg.yedges[j + 1] - gg.yedges[j])],
            })
        }
        case "surface":
            return hitSurface(layer, px, py)
        case "threshold": {
            const tg = g as ThresholdGeometry
            const [lo, hi] = tg.span
            const x0 = tg.orientation === "h" ? lo : tg.pos
            const y0 = tg.orientation === "h" ? tg.pos : lo
            const x1 = tg.orientation === "h" ? hi : tg.pos
            const y1 = tg.orientation === "h" ? tg.pos : hi
            if (distToSegment(px, py, x0, y0, x1, y1) <= Math.max(SEG_TOL * slop, grab?.line_ ?? 0)) return { index: 0, geom_: ["seg", x0, y0, x1, y1] }
            return null
        }
        case "span": {
            // An edge, within SEG_TOL of its line and of the line's ends (the grip overhangs a
            // narrow colorbar), the nearer edge when both are; else the inside of the band.
            const sg = g as SpanGeometry
            const h = sg.orientation === "h"
            const along = h ? py : px, across = h ? px : py
            const [s0, s1] = sg.span
            const tol = Math.max(SEG_TOL * slop, grab?.line_ ?? 0)
            if (across < s0 - tol || across > s1 + tol) return null
            const dlo = Math.abs(along - sg.lo), dhi = Math.abs(along - sg.hi)
            if (Math.min(dlo, dhi) <= tol) return { index: 0, spanPart_: { edge: dlo <= dhi ? "lo" : "hi" } }
            if (across < s0 || across > s1) return null
            if (along > Math.min(sg.lo, sg.hi) && along < Math.max(sg.lo, sg.hi)) return { index: 0, spanPart_: { move: true } }
            return null
        }
        case "roi": {
            const rg = g as ROIGeometry
            // `handle` is the manifest hit size, not the painted grip (HANDLE_CSS). The hit
            // square's half-size is max(2 * handle, 6px). Corners are drawn; each side is
            // only this midpoint square (no grip).
            // Corners are checked before edges before the body so a small ROI's overlapping
            // corner/edge hit boxes resolve to the (two-axis) corner, not an edge.
            const halfHit = Math.max(Math.max(2 * rg.handle, 6) * slop, grab?.box_ ?? 0)
            const corners: [number, number][] = [[rg.x, rg.y], [rg.x + rg.w, rg.y], [rg.x + rg.w, rg.y + rg.h], [rg.x, rg.y + rg.h]]
            for (let k = 0; k < 4; k++) {
                if (Math.abs(px - corners[k][0]) <= halfHit && Math.abs(py - corners[k][1]) <= halfHit) return { index: 0, roiPart_: { corner: k } }
            }
            const midX = rg.x + rg.w / 2, midY = rg.y + rg.h / 2
            const edges: ["n" | "s" | "w" | "e", number, number][] = [
                ["n", midX, rg.y], ["s", midX, rg.y + rg.h], ["w", rg.x, midY], ["e", rg.x + rg.w, midY],
            ]
            for (const [edge, ex, ey] of edges) {
                if (Math.abs(px - ex) <= halfHit && Math.abs(py - ey) <= halfHit) return { index: 0, roiPart_: { edge } }
            }
            if (px >= rg.x && px <= rg.x + rg.w && py >= rg.y && py <= rg.y + rg.h) return { index: 0, roiPart_: { move: true } }
            return null
        }
        case "axis": {
            if (g && Array.isArray(g) && g.length === 4) {
                const [x, y, w, h] = g as number[]
                if (px < x || px > x + w || py < y || py > y + h) return null // bounded (colorbar)
            }
            return { index: -1, axis_: layer.axis } // catch-all when no bbox (AxisInteractable)
        }
        case "view": {
            const vg = g as ViewGeometry
            if (px < vg.x || px > vg.x + vg.w || py < vg.y || py > vg.y + vg.h) return null
            return { index: 0 }
        }
        case "slice":
            return null // data for the probe, not a hit target — hitTest stays first-match
        case "control":
            return null // an HTML element over the picture takes its own input (controls.ts)
    }
}

// data → image px. Inverse of invertAxis on the same AxisTransform (no categoricals: a slice
// rejects those at build time; a polar axis goes through its Cartesian point first). Identity and log10/log round-trip; a log axis's straight
// screen segment is not this curve, so a sampled dot can leave the stroke.
export function projectAxis(t: AxisTransform, x: number, y: number): { x: number; y: number } {
    const [vx, vy, vw, vh] = t.viewport
    if (t.polar) ({ x, y } = polarToCartesian(t.polar, x, y))
    let fx = unmapAxis(t.xlims, t.xscale, x)
    let fy = unmapAxis(t.ylims, t.yscale, y)
    if (t.xreversed) fx = 1 - fx
    if (t.yreversed) fy = 1 - fy
    return { x: vx + fx * vw, y: vy + (1 - fy) * vh }
}

function unmapAxis(lims: [number, number], scale: string, v: number): number {
    if (scale === "log10" || scale === "log") {
        const a = Math.log10(lims[0]), b = Math.log10(lims[1])
        return (Math.log10(v) - a) / (b - a)
    }
    return (v - lims[0]) / (lims[1] - lims[0])
}

export interface SliceSample {
    id: string
    label?: string
    color?: string
    value: number
    px: number
    py: number
}

// Piecewise linear in data space, per NaN-separated run of `xy` (probe, value, …).
// Outside every run's support the series is omitted (undefined), not a fake 0.
function lerpProbe(xy: number[], probe: number): number | undefined {
    const n = xy.length
    let i = 0
    while (i + 1 < n) {
        if (!Number.isFinite(xy[i]) || !Number.isFinite(xy[i + 1])) { i += 2; continue }
        let end = i
        while (end + 1 < n && Number.isFinite(xy[end]) && Number.isFinite(xy[end + 1])) end += 2
        const last = end - 2
        if (last >= i + 2 && probe >= xy[i] && probe <= xy[last]) {
            const npair = (last - i) / 2
            let a = 0, b = npair
            while (a < b) {
                const mid = (a + b) >> 1
                if (xy[i + 2 * mid] < probe) a = mid + 1
                else b = mid
            }
            if (a === 0) return xy[i + 1]
            const k = i + 2 * (a - 1)
            const p0 = xy[k], p1 = xy[k + 2]
            if (p1 === p0) return xy[k + 1]
            const t = (probe - p0) / (p1 - p0)
            return xy[k + 1] + t * (xy[k + 3] - xy[k + 1])
        }
        i = end
    }
    return undefined
}

// Sample every series at the probe coordinate (vertical: data x; horizontal: data y).
// Returns the probe and the in-support samples; a series outside its run is absent.
export function sampleSlice(
    geom: SliceGeometry, t: AxisTransform, dataX: number, dataY: number,
): { probe: number; samples: SliceSample[] } | null {
    if (!Number.isFinite(dataX) || !Number.isFinite(dataY)) return null
    const vertical = geom.orientation === "v"
    const probe = vertical ? dataX : dataY
    const samples: SliceSample[] = []
    for (const s of geom.series) {
        const value = lerpProbe(s.xy, probe)
        if (value === undefined) continue
        const dot = projectAxis(t, vertical ? probe : value, vertical ? value : probe)
        samples.push({ id: s.id, label: s.label, color: s.color, value, px: dot.x, py: dot.y })
    }
    return { probe, samples }
}

// Smallest non-3D, non-polar viewport containing the point. A colorbar bbox beats the plot
// axis when the pointer is on the bar; an inset axis beats the outer one. Null in the margin.
export function viewportUnder(manifest: Manifest, px: number, py: number): { id: string; t: AxisTransform } | null {
    let best: { id: string; t: AxisTransform; area: number } | null = null
    for (const [id, t] of Object.entries(manifest.transforms)) {
        if (t.is3d || t.ispolar) continue
        const [x, y, w, h] = t.viewport
        if (!(w > 0) || !(h > 0)) continue
        if (px < x || px > x + w || py < y || py > y + h) continue
        const area = w * h
        if (!best || area < best.area) best = { id, t, area }
    }
    return best ? { id: best.id, t: best.t } : null
}

// Shift axis limits by a fractional viewport delta (grab pan). Works for identity + log scales.
export function shiftLims(lims: [number, number], scale: string, df: number): [number, number] {
    if (scale === "log10" || scale === "log") {
        const a = Math.log10(lims[0]), b = Math.log10(lims[1]), w = b - a
        return [Math.pow(10, a - df * w), Math.pow(10, b - df * w)]
    }
    const w = lims[1] - lims[0]
    return [lims[0] - df * w, lims[1] - df * w]
}

/** 2D pan: keep the point under the cursor fixed → shift lims opposite the drag (fractional). */
export function panLimits(
    t: AxisTransform, x0: number, y0: number, x1: number, y1: number,
): { xmin: number; xmax: number; ymin: number; ymax: number } {
    const [vx, vy, vw, vh] = t.viewport
    let fx0 = (x0 - vx) / vw, fx1 = (x1 - vx) / vw
    let fy0 = 1 - (y0 - vy) / vh, fy1 = 1 - (y1 - vy) / vh
    if (t.xreversed) { fx0 = 1 - fx0; fx1 = 1 - fx1 }
    if (t.yreversed) { fy0 = 1 - fy0; fy1 = 1 - fy1 }
    const [xmin, xmax] = shiftLims(t.xlims, t.xscale, fx1 - fx0)
    const [ymin, ymax] = shiftLims(t.ylims, t.yscale, fy1 - fy0)
    return { xmin, xmax, ymin, ymax }
}

function fracToData(lims: [number, number], scale: string, f: number): number {
    if (scale === "log10" || scale === "log") {
        const a = Math.log10(lims[0]), b = Math.log10(lims[1])
        return 10 ** (a + f * (b - a))
    }
    return lims[0] + f * (lims[1] - lims[0])
}

// Data range of the shown frame's content currently sitting in the layout viewport.
// The matrix is in that frame's image pixels (`photo.ts`). A pure translate matches
// `panLimits`; a scale matches the visible pixel window, linear or log.
export function matrixLimits(
    t: AxisTransform, m: { s: number; tx: number; ty: number },
): { xmin: number; xmax: number; ymin: number; ymax: number } | null {
    const [vx, vy, vw, vh] = t.viewport
    if (!(vw > 0) || !(vh > 0) || !(m.s > 0)) return null
    const ix0 = (vx - m.tx) / m.s
    const ix1 = (vx + vw - m.tx) / m.s
    const iy0 = (vy - m.ty) / m.s
    const iy1 = (vy + vh - m.ty) / m.s
    let fx0 = (ix0 - vx) / vw
    let fx1 = (ix1 - vx) / vw
    let fyBottom = 1 - (iy1 - vy) / vh
    let fyTop = 1 - (iy0 - vy) / vh
    if (t.xreversed) { fx0 = 1 - fx0; fx1 = 1 - fx1 }
    if (t.yreversed) { fyBottom = 1 - fyBottom; fyTop = 1 - fyTop }
    let xmin = fracToData(t.xlims, t.xscale, fx0)
    let xmax = fracToData(t.xlims, t.xscale, fx1)
    let ymin = fracToData(t.ylims, t.yscale, fyBottom)
    let ymax = fracToData(t.ylims, t.yscale, fyTop)
    if (xmin > xmax) { const s = xmin; xmin = xmax; xmax = s }
    if (ymin > ymax) { const s = ymin; ymin = ymax; ymax = s }
    if (!(xmax > xmin) || !(ymax > ymin) || !Number.isFinite(xmin + xmax + ymin + ymax)) return null
    return { xmin, xmax, ymin, ymax }
}

// Axis3 zoom (#321): scale the limits by 1/k about `anchor` (a data point), else about their
// center as Makie's own Axis3 scroll zoom does with `zoommode = :center`. The point at `anchor`
// keeps its place on screen: an Axis3 draws a point where its share of each limit range puts
// it, and scaling about it leaves that share alone. k > 1 zooms in. `home` bounds the total
// zoom both ways.
const ZOOM3_MAX = 64
export function zoomLimits3(l: Limits3, k: number, home?: Limits3, anchor?: readonly number[]): Limits3 {
    const out = [...l] as Limits3
    if (!(k > 0) || !Number.isFinite(k)) return out
    for (let i = 0; i < 3; i++) {
        const lo = l[2 * i], hi = l[2 * i + 1]
        let h = (hi - lo) / 2 / k
        if (home) {
            const hh = (home[2 * i + 1] - home[2 * i]) / 2
            h = Math.min(hh * ZOOM3_MAX, Math.max(hh / ZOOM3_MAX, h))
        }
        const a = anchor?.[i]
        if (a === undefined || !Number.isFinite(a) || !(hi > lo)) {
            const c = (lo + hi) / 2
            out[2 * i] = c - h
            out[2 * i + 1] = c + h
            continue
        }
        const s = 2 * h / (hi - lo)
        out[2 * i] = a + s * (lo - a)
        out[2 * i + 1] = out[2 * i] + 2 * h
    }
    return out
}

// A mark on an Axis3: its data position `p` and where it is drawn, `at` (image px). An Axis3
// zoom keeps the pointer at the mark's depth (#643).
export interface Mark3 {
    p: [number, number, number]
    at: [number, number]
}

// The mark `hit` is on, if its kind knows where it is in data: a point (`:circles`, from the
// layer's `xyz`, else the payload fields Masque filled with its x, y and z), the sample a line's
// readout snapped to, or a surface vertex. Null for any other hit, and for one whose position
// isn't finite.
export function mark3(hit: Hit): Mark3 | null {
    const { layer, index: k } = hit
    let p: unknown[] | undefined, at: [number, number] | null | undefined
    if (layer.kind === "circles") {
        const g = layer.geometry as number[]
        at = [g[3 * k], g[3 * k + 1]]
        if (layer.xyz) p = layer.xyz.slice(3 * k, 3 * k + 3)
        else {
            const pl = layer.payloads[k], c = layer.coords
            if (pl && typeof pl === "object" && c) {
                // The field named for the axis when Masque filled it, else any it filled along it.
                const key = (d: "x" | "y" | "z") => (c[d] === d ? d : Object.keys(c).find((f) => c[f] === d))
                const ks = [key("x"), key("y"), key("z")]
                if (ks.every((f) => f !== undefined)) p = ks.map((f) => (pl as Record<string, unknown>)[f as string])
            }
        }
    } else if (layer.kind === "lines" && hit.pt_?.length === 4) {
        p = hit.pt_.slice(1)
        const s = samplePoint(layer, k, hit.pt_[0])
        at = s && [s.x, s.y]
    } else if (layer.kind === "surface") {
        const f = surfaceFields(layer, k)
        p = [f.x, f.y, f.z]
        at = surfaceVertex(layer, k)
    }
    if (!p || p.length !== 3 || !at || !p.every((v) => typeof v === "number" && Number.isFinite(v))) return null
    if (!Number.isFinite(at[0]) || !Number.isFinite(at[1])) return null
    return { p: p as [number, number, number], at }
}

// The mark under image px (x, y) on the Axis3 `axis`, as `mark3` reads it: what a hover there
// would land on (with `touch`, the nearest mark in a finger's reach). Null off every mark, or on
// a mark another axis owns.
export function markAt3(
    manifest: Manifest, axis: string, x: number, y: number, photo: PhotoMatrix, viewId: string | null, slop = 1,
    touch: TouchReach | null = null,
): Mark3 | null {
    const hit = hitTestAt(manifest, x, y, photo, "hover", viewId, slop, touch)
    return hit && hit.layer.axis === axis ? mark3(hit) : null
}

// The data point under image px (x, y) that an Axis3 zoom keeps in place (#641). Every point on
// the ray under the pointer stays under it, but only the anchor keeps its depth: the rest move
// toward or away from the camera and can leave the box. With `mark`, the anchor is at that
// mark's depth, so the mark stays inside the box (#643), as Makie's `zoommode = :cursor` does
// with what it picks. Otherwise it is on the plane facing the camera through the limits'
// center, Makie's fallback. `panx`/`pany`/`center` were measured at
// `g.limits`, the frame on screen, and `mark` was read off that frame; the point is returned in
// `base`, the limits the zoom starts from, at the same share of each range. Undefined when the
// frame carries no center and there is no mark.
export function zoomAnchor3(g: ViewGeometry, base: Limits3, x: number, y: number, mark?: Mark3 | null): number[] | undefined {
    const ref = g.limits, px = g.panx, py = g.pany, c = g.center
    if (!ref || !px || !py || (!c && !mark)) return undefined
    // `panx`/`pany` step along the plane through the center. With Axis3's default orthographic
    // camera every plane facing it has the same step; with `perspectiveness` above 0 a mark's
    // plane steps a little differently, which only matters a few px from the mark.
    const from = mark ? mark.at : c as [number, number]
    const dx = x - from[0], dy = y - from[1]
    const out: number[] = []
    for (let i = 0; i < 3; i++) {
        const lo = ref[2 * i], w = ref[2 * i + 1] - lo
        const t = (mark ? mark.p[i] : lo + w / 2) + px[i] * dx + py[i] * dy
        const u = w > 0 ? (t - lo) / w : 0.5
        const a = base[2 * i] + u * (base[2 * i + 1] - base[2 * i])
        if (!Number.isFinite(a)) return undefined
        out.push(a)
    }
    return out
}

// Axis3 pan (#321): shift `base` so the data follows a (dx, dy) image-px drag. `panx`/`pany` were
// measured at `g.limits`; a zoom since then scales each data axis's step with its width.
export function panLimits3(g: ViewGeometry, base: Limits3, dx: number, dy: number): Limits3 {
    const out = [...base] as Limits3
    const ref = g.limits, px = g.panx, py = g.pany
    if (!ref || !px || !py) return out
    for (let i = 0; i < 3; i++) {
        const rw = ref[2 * i + 1] - ref[2 * i]
        const k = rw > 0 ? (base[2 * i + 1] - base[2 * i]) / rw : 1
        const d = -(px[i] * dx + py[i] * dy) * k
        if (!Number.isFinite(d)) continue
        out[2 * i] += d
        out[2 * i + 1] += d
    }
    return out
}

/** Axis3 orbit: pixel Δ → azimuth/elevation (radians). Elevation clamped away from ±π/2. */
export function orbitAngles(
    g: ViewGeometry, x0: number, y0: number, x1: number, y1: number,
): { azimuth: number; elevation: number } {
    const sens = Math.PI / Math.max(1, g.w)
    const az0 = g.azimuth ?? 0
    const el0 = g.elevation ?? 0
    const az = az0 - (x1 - x0) * sens
    const elMax = Math.PI / 2 - 0.01
    const el = Math.max(-elMax, Math.min(elMax, el0 + (y1 - y0) * sens))
    return { azimuth: az, elevation: el }
}

// Legend entries, colorbars, and axis readouts stay on the unmoved figure. A legend entry is
// `rects` with `bond: "legend"`; hand-built manifests sometimes omit the stamp and carry `links`.
export function screenFixedLayer(layer: HitLayer): boolean {
    if (layer.kind === "axis" || layer.bond === "legend") return true
    return layer.links != null && layer.links.length > 0
}

// The view rectangle is the axis viewport in layout pixels. It is not drawn as sliding chrome.
export function layoutSpaceLayer(layer: HitLayer): boolean {
    return layer.kind === "view" || screenFixedLayer(layer)
}

// An `AxisInteractable` (an `:axis` layer with no bbox) reads anywhere on the image, so the
// first of two on different panels would answer every pixel. Outside its own axis it yields
// to another one whose axis is under the pointer; a pixel outside every axis still reads.
function yieldsToOtherAxis(manifest: Manifest, layer: HitLayer, x: number, y: number, event: string): boolean {
    if (layer.kind !== "axis" || Array.isArray(layer.geometry)) return false
    const inside = (id: string): boolean => {
        const t = manifest.transforms[id]
        if (!t) return false
        const [vx, vy, vw, vh] = t.viewport
        return x >= vx && x <= vx + vw && y >= vy && y <= vy + vh
    }
    if (inside(layer.axis)) return false
    return manifest.layers.some((l) => l !== layer && l.kind === "axis" && !Array.isArray(l.geometry) &&
        l.axis !== layer.axis && l.events.includes(event) && inside(l.axis))
}

// Nested views (#559): an inset axis with its own view sits inside its parent's, so the
// pointer over the inset is inside both. The smallest view rectangle that holds the point
// takes the drag, the wheel and the corner buttons. The rule assumes nesting, where the
// smaller view is the one drawn on top; of two views that only partly overlap, the smaller
// wins whichever Makie drew last. Two the same size (twin axes sharing a viewport) go to the
// first listed, as before. `ok` narrows which views count, so a view that can't take the
// gesture leaves it to the next one out.
export function innermostView(
    manifest: Manifest, x: number, y: number, event = "drag", ok: (l: HitLayer) => boolean = () => true,
): HitLayer | null {
    let best: HitLayer | null = null
    let bestArea = Infinity
    for (const l of manifest.layers) {
        if (l.kind !== "view" || !l.events.includes(event) || !ok(l)) continue
        const g = l.geometry as ViewGeometry
        if (x < g.x || x > g.x + g.w || y < g.y || y > g.y + g.h) continue
        const a = g.w * g.h
        if (a < bestArea) { best = l; bestArea = a }
    }
    return best
}

// A view yields the point to a smaller one inside it that holds the point too (#559).
function yieldsToInnerView(manifest: Manifest, layer: HitLayer, x: number, y: number, event: string): boolean {
    if (layer.kind !== "view") return false
    const top = innermostView(manifest, x, y, event)
    return top !== null && top !== layer
}

// Masque's own tools (threshold lines, ROI boxes, the view) draw over a legend, and a legend's
// entries are the legend, so a box Makie draws over the plots hides neither.
const OVER_OCCLUDERS: ReadonlySet<Kind> = new Set(["threshold", "span", "roi", "view", "control"])

// Whether (x, y) on `layer`'s marks is inside a box Makie draws over the plots (an opaque
// legend, `occluders`) that hides them. The picture shows the legend there, not the mark, so
// the mark takes no hover or click there, as it draws no highlight or fade there (#437, #472).
// Keyboard focus still reaches it.
export function occludedAt(manifest: Manifest, layer: HitLayer, x: number, y: number): boolean {
    if (!manifest.occluders?.length || OVER_OCCLUDERS.has(layer.kind)) return false
    if (layer.kind !== "axis" && screenFixedLayer(layer)) return false
    return manifest.occluders.some((r) => contains(r, x, y))
}

// first layer (in manifest order) with a hit for the given event; null if none
export function hitTest(manifest: Manifest, px: number, py: number, event: string, slop = 1): Hit | null {
    for (const layer of manifest.layers) {
        if (!layer.events.includes(event)) continue
        if (yieldsToOtherAxis(manifest, layer, px, py, event)) continue
        if (yieldsToInnerView(manifest, layer, px, py, event)) continue
        if (occludedAt(manifest, layer, px, py)) continue
        const h = hitLayer(layer, px, py, manifest.transforms[layer.axis], slop)
        if (h) return { layer, ...h }
    }
    return null
}

// The view layer a live photograph belongs to: the named one, else the first pan view. Null at
// identity, for an orbit, or for a view with no area.
function panView(manifest: Manifest, photo: PhotoMatrix, viewId: string | null): HitLayer | null {
    if (isIdentity(photo)) return null
    const named = viewId ? manifest.layers.find((l) => l.id === viewId) : undefined
    const layer = named && named.kind === "view" ? named
        : manifest.layers.find((l) => l.kind === "view" && (l.geometry as ViewGeometry).mode === "pan")
    if (!layer || layer.kind !== "view") return null
    const g = layer.geometry as ViewGeometry
    if (g.mode === "orbit" || !(g.w > 0) || !(g.h > 0)) return null
    return layer
}

// How the live photograph moves one axis's marks (#368, #391): the frame of the preview
// window its pixels are in (`previewWindows`), clipped to that window. An axis outside every
// window stays put, unclipped: `null`, as for every axis when no photograph is live.
export interface AxisFrame {
    sx: number
    sy: number
    tx: number
    ty: number
    clip: [number, number, number, number]
}

// One window of the live preview: a copy of the picture cropped to `clip` and moved by the
// frame. `axis` is the axis the window is for: the pan axis (`pan`), or one tied to it by
// `linkaxes!` (#363).
export interface PreviewWindow extends AxisFrame {
    axis: string
    pan: boolean
    fill?: string
}

const area = (r: [number, number, number, number]): number => Math.max(0, r[2]) * Math.max(0, r[3])

function contains(r: [number, number, number, number], x: number, y: number): boolean {
    return x >= r[0] && x <= r[0] + r[2] && y >= r[1] && y <= r[1] + r[3]
}

// The windows a live photograph slides, bottom first. A larger window goes under a smaller
// one, so an inset linked to the pan axis shows its own move over the pan axis's. The pan
// window counts as 5% smaller than it is, so it goes over a window of about its own size: a
// twin axis in the same cell shares the pan axis's pixels, and the axis being panned decides
// how they move. The mount paints these windows, and `axisFrame` reads them, so a mark and
// the pixels under it always move together.
export function previewWindows(manifest: Manifest, photo: PhotoMatrix, viewId: string | null): PreviewWindow[] {
    const layer = panView(manifest, photo, viewId)
    if (!layer) return []
    const g = layer.geometry as ViewGeometry
    const out: PreviewWindow[] = [{
        axis: layer.axis, pan: true, sx: photo.s, sy: photo.s, tx: photo.tx, ty: photo.ty,
        clip: g.clip ?? [g.x, g.y, g.w, g.h], fill: g.fill,
    }]
    for (const link of g.links ?? []) {
        const [sx, tx] = linkedMove(photo, link.x, photo.tx)
        const [sy, ty] = linkedMove(photo, link.y, photo.ty)
        out.push({ axis: link.axis, pan: false, sx, sy, tx, ty, clip: link.clip, fill: link.fill })
    }
    const key = (w: PreviewWindow): number => area(w.clip) * (w.pan ? 0.95 : 1)
    return out.sort((a, b) => key(b) - key(a))
}

// An axis's pixels are in the topmost window that holds the centre of its viewport and is at
// least half its size: a twin axis or an unlinked inset inside the pan window slides with
// the pan axis's photograph, and an axis is not moved by an inset drawn over its middle. The
// pan axis always takes the pan window.
// Without a viewport (hand-built manifests), an axis is in its own window, if it has one.
export function axisFrame(manifest: Manifest, photo: PhotoMatrix, viewId: string | null, axis: string): AxisFrame | null {
    const windows = previewWindows(manifest, photo, viewId)
    if (!windows.length) return null
    // The pan axis's own marks move by the matrix itself, whatever window is drawn over its middle.
    const pan = windows.find((win) => win.pan)
    if (pan && pan.axis === axis) return { sx: pan.sx, sy: pan.sy, tx: pan.tx, ty: pan.ty, clip: pan.clip }
    const vp = manifest.transforms[axis]?.viewport
    const holds = vp
        ? (win: PreviewWindow) => contains(win.clip, vp[0] + vp[2] / 2, vp[1] + vp[3] / 2) && area(win.clip) >= 0.5 * area(vp)
        : (win: PreviewWindow) => win.axis === axis
    for (let i = windows.length - 1; i >= 0; i--) {
        const w = windows[i]
        if (holds(w)) return { sx: w.sx, sy: w.sy, tx: w.tx, ty: w.ty, clip: w.clip }
    }
    return null
}

// The point on `axis`'s marks under the layout point `p`: the inverse of the frame its pixels
// move by, or `p` itself when they don't move.
export function axisPoint(manifest: Manifest, photo: PhotoMatrix, viewId: string | null, axis: string, p: { x: number; y: number }): { x: number; y: number } {
    const f = axisFrame(manifest, photo, viewId, axis)
    return f ? frameInverse(f, p.x, p.y) : p
}

// A linked axis shares one dimension or both with the pan axis, so a data value the matrix
// moves from p to s*p + t on the pan axis moves from q to s*q + t' on the linked one, with
// t' = q0*(1 - s) + r*(t + p0*(s - 1)). A dimension it doesn't share stays put.
export function linkedMove(m: PhotoMatrix, d: [number, number, number] | undefined, t: number): [number, number] {
    if (!d) return [1, 0]
    const [p0, q0, r] = d
    return [m.s, q0 * (1 - m.s) + r * (t + p0 * (m.s - 1))]
}

// The frame a layer's marks are drawn with while a photograph is live (#379): none for the
// view rectangle and screen-fixed chrome, which stay in layout pixels, and its own axis's for
// every other layer, data marks (as `paintAxis` draws their rings, #368) and threshold lines
// and ROI boxes alike (#391).
export function layerFrame(manifest: Manifest, photo: PhotoMatrix, viewId: string | null, layer: HitLayer): AxisFrame | null {
    return layoutSpaceLayer(layer) ? null : axisFrame(manifest, photo, viewId, layer.axis)
}

// The point on `layer`'s marks under the layout point `p`: the inverse of the frame they are
// drawn with, or `p` itself when they don't move.
export function layerPoint(manifest: Manifest, photo: PhotoMatrix, viewId: string | null, layer: HitLayer, p: { x: number; y: number }): { x: number; y: number } {
    const f = layerFrame(manifest, photo, viewId, layer)
    return f ? frameInverse(f, p.x, p.y) : p
}

function frameInverse(f: AxisFrame, x: number, y: number): { x: number; y: number } {
    return { x: (x - f.tx) / (f.sx > 0 ? f.sx : 1), y: (y - f.ty) / (f.sy > 0 ? f.sy : 1) }
}

function insideFrame(f: AxisFrame, x: number, y: number): boolean {
    const [cx, cy, cw, ch] = f.clip
    return x >= cx && x <= cx + cw && y >= cy && y <= cy + ch
}

// --- touch: the nearest mark within a finger's reach (#528) ---

// How far a finger reaches to a point or a line, in CSS px, unless `masque(...; touch)` or a
// layer's `touch_radius` says otherwise.
export const TOUCH_RADIUS = 16

// The kinds a finger reaches to. Every other kind is hit only inside its shape (bars,
// polygons, cells), or by its own rule (axes, threshold lines, ROI boxes, views).
const TOUCH_KINDS: ReadonlySet<Kind> = new Set(["circles", "lines", "polyline", "segments"])

// A finger's hit area on a drag handle (#530): a threshold line or a band edge reaches the touch
// radius each side, and an ROI grip is at least a GRAB_BOX_CSS square, centred on the grip.
export const GRAB_BOX_CSS = 44

export interface Grab {
    line_: number
    box_: number
}

// The widget's finger radius, CSS px.
export const touchRadius = (manifest: Manifest): number =>
    manifest.touch && typeof manifest.touch.radius === "number" ? manifest.touch.radius : TOUCH_RADIUS

// A touch's hit test: image px per CSS px, so a reach in CSS px is the same on every screen.
export interface TouchReach {
    pxPerCss_: number
}

// The nearest element of a point or line layer to (px, py), and how far its drawn edge is: 0
// inside a marker or on a line's stroke. Null when none is within `reach` image px. Among
// equally near elements, the one drawn on top wins.
export function nearestInLayer(layer: HitLayer, px: number, py: number, reach: number, t?: AxisTransform): { hit: Omit<Hit, "layer">; dist: number } | null {
    const g = layer.geometry as number[]
    let best = -1, bd = Infinity
    switch (layer.kind) {
        case "circles": {
            const order = layer.order, ell = layer.ellipses
            const n = order ? order.length : g.length / 3
            for (let m = 0; m < n; m++) {
                const k = order ? order[m] : n - 1 - m
                const cx = g[3 * k], cy = g[3 * k + 1], r = g[3 * k + 2]
                const dx = px - cx, dy = py - cy
                let d = Math.max(0, Math.hypot(dx, dy) - r)
                if (ell) {
                    // Inside a sphere's drawn outline is on it, as for a mouse.
                    const sxx = ell[3 * k], sxy = ell[3 * k + 1], syy = ell[3 * k + 2]
                    const det = sxx * syy - sxy * sxy
                    if (det > 0 && syy * dx * dx - 2 * sxy * dx * dy + sxx * dy * dy <= det) d = 0
                }
                if (d < bd) { bd = d; best = k }
            }
            if (best < 0 || bd > reach) return null
            return { hit: { index: best, geom_: ["circle", g[3 * best], g[3 * best + 1], g[3 * best + 2]] }, dist: bd }
        }
        case "lines": {
            // A finger on a line's stroke is on the line: its distance counts from the stroke's edge.
            const half = (layer.linewidth ?? 0) / 2
            const paths = layer.geometry as number[][]
            // Strokes the finger is on all tie at 0; the nearest centreline breaks the tie, as for a mouse.
            let raw = Infinity
            for (let k = 0; k < paths.length; k++) {
                const hit = closestPointOnPath(px, py, paths[k], Math.min(bd + half, reach + half))
                if (!hit) continue
                const e = Math.max(0, hit.dist - half)
                if (e < bd || (e === bd && hit.dist < raw)) { bd = e; raw = hit.dist; best = k }
            }
            if (best < 0 || bd > reach) return null
            const pt = lineReadout(layer, best, px, py, t)
            const geom_ = ["path", paths[best]]
            return { hit: pt ? { index: best, geom_, pt_: pt } : { index: best, geom_ }, dist: bd }
        }
        case "polyline":
        case "segments": {
            const half = (layer.linewidth ?? 0) / 2
            const pairs = layer.kind === "segments"
            const n = pairs ? g.length / 4 : g.length / 2 - 1
            let raw = Infinity
            for (let k = 0; k < n; k++) {
                const o = pairs ? 4 * k : 2 * k
                if (Number.isNaN(g[o]) || Number.isNaN(g[o + 2])) continue
                const c = distToSegment(px, py, g[o], g[o + 1], g[o + 2], g[o + 3])
                const d = Math.max(0, c - half)
                if (d < bd || (d === bd && c < raw)) { bd = d; raw = c; best = k }
            }
            if (best < 0 || bd > reach) return null
            const o = pairs ? 4 * best : 2 * best
            return { hit: { index: best, geom_: ["seg", g[o], g[o + 1], g[o + 2], g[o + 3]] }, dist: bd }
        }
    }
    return null
}

const boundedAxis = (layer: HitLayer): boolean =>
    layer.kind === "axis" && Array.isArray(layer.geometry) && layer.geometry.length === 4

// A finger's hit on a layer that isn't a point or a line: inside the shape only, so a bar's
// or a polygon's outline reach (`tol`, the mouse's) doesn't stretch under a finger.
function touchAreaHit(layer: HitLayer, px: number, py: number, t?: AxisTransform, slop = 1, grab?: Grab): Omit<Hit, "layer"> | null {
    if ((layer.kind === "rects" || layer.kind === "polygons") && layer.tol) return hitLayer({ ...layer, tol: 0 }, px, py, t)
    return hitLayer(layer, px, py, t, slop, grab)
}

// `(x, y)` is a layout point on the untransformed base. While a photograph is live, each
// layer is tested where it is drawn (#379): through its own frame (`layerFrame`), and not
// at all outside that frame's clip; a layer that doesn't move, at the layout point. `viewId`
// is the pan view that owns the live matrix.
//
// `touch`, for a finger (and `masque(...; touch)` not `false`), picks the nearest point or line
// within the finger's reach instead of the first one whose slack covers the point, so a far
// mark drawn on top can't take a tap from a nearer one (#528). The layers still go top first:
// a shape the finger is inside (a bar, a cell, a legend entry) takes the tap unless a point or
// a line drawn over it is under the finger too. A mouse and a pen keep the tight rule.
export function hitTestAt(
    manifest: Manifest, x: number, y: number, photo: PhotoMatrix, event: string, viewId: string | null = null, slop = 1,
    touch: TouchReach | null = null,
): Hit | null {
    const finger = touch !== null && manifest.touch !== false && touch.pxPerCss_ > 0
    const radius = touchRadius(manifest)
    let near: Hit | null = null, nearD = Infinity
    for (const layer of manifest.layers) {
        if (!layer.events.includes(event)) continue
        const f = layerFrame(manifest, photo, viewId, layer)
        if (f && !insideFrame(f, x, y)) continue
        if (yieldsToOtherAxis(manifest, layer, x, y, event)) continue
        if (yieldsToInnerView(manifest, layer, x, y, event)) continue
        const p = f ? frameInverse(f, x, y) : { x, y }
        // In the marks' own space: a live photograph moves the legend's pixels with them.
        if (occludedAt(manifest, layer, p.x, p.y)) continue
        const t = manifest.transforms[layer.axis]
        if (!finger) {
            const h = hitLayer(layer, p.x, p.y, t, slop)
            if (h) return { layer, ...h }
            continue
        }
        if (TOUCH_KINDS.has(layer.kind)) {
            // The reach is CSS px on screen, so in the marks' own space under a zoomed photograph
            // it shrinks by the zoom.
            const reach = (layer.touch ?? radius) * (touch as TouchReach).pxPerCss_ / (f && f.sx > 0 ? f.sx : 1)
            const n = nearestInLayer(layer, p.x, p.y, reach, t)
            if (n && n.dist < nearD) { near = { layer, ...n.hit }; nearD = n.dist }
            continue
        }
        // A handle's grab area is CSS px on screen too.
        const k = (touch as TouchReach).pxPerCss_ / (f && f.sx > 0 ? f.sx : 1)
        const h = touchAreaHit(layer, p.x, p.y, t, slop, { line_: radius * k, box_: GRAB_BOX_CSS / 2 * k })
        if (!h) continue
        // A readout that follows the cursor anywhere in its axis (an `AxisInteractable` with no
        // bbox, a threshold band, a span, an ROI, a view) is what a miss falls back to, not a
        // shape the finger is inside: a point or line within reach takes the tap first. A
        // bounded axis (a colorbar) sits outside the plot and stays an exact hit.
        if (CURSOR_FOLLOWING_KINDS.has(layer.kind) && !boundedAxis(layer)) return near ?? { layer, ...h }
        // An exact hit wins by the top-drawn rule: a point drawn over the shape takes the tap
        // only when the finger is on it (§3.2 step 1).
        return near && nearD === 0 ? near : { layer, ...h }
    }
    return near
}

// the @bind payload for a hit (single-select)
export function resolvePayload(hit: Hit, manifest: Manifest, px: number, py: number): unknown {
    if (hit.axis_) {
        const t = manifest.transforms[hit.axis_]
        const inv = invertAxis(t, px, py)
        return t.valueaxis ? { value: inv[t.valueaxis] } : inv
    }
    if (hit.grid_) return hit.grid_[2] === undefined ? { i: hit.grid_[0], j: hit.grid_[1] } : { i: hit.grid_[0], j: hit.grid_[1], value: hit.grid_[2] }
    return hit.layer.payloads[hit.index]
}

// --- tooltip placement: mark-anchored for element kinds, cursor-following for the rest ---

// :axis/:threshold/:roi/:view have no discrete "mark" to anchor on — a continuous axis readout,
// an invisible drag handle, or a box being dragged all only make sense relative to the cursor.
// Checked by layer.kind, not hit.geom's tag, because :threshold's geom is ["seg", …] — byte-
// identical to :segments — so a geom-first dispatch would wrongly anchor a threshold hover.
export const CURSOR_FOLLOWING_KINDS: ReadonlySet<Kind> = new Set(["axis", "threshold", "span", "roi", "view"])

export interface Anchor {
    x: number // horizontal center the tooltip box is placed over
    y: number // the anchor point itself (used to derive a symmetric "bottom" for the flip-below case)
    top: number // the mark's top edge — the box's bottom sits ANCHOR_GAP above this
}

// Anchor point + top edge (image px) for a hit's tooltip, per the locked placement rules.
// `cursor` is the pointer's image-px position for the hover path, or null for keyboard focus
// (no pointer to project a "nearest point on segment" or "cursor inside polygon" from).
export function anchorFor(hit: Hit, cursor: { x: number; y: number } | null): Anchor {
    if (CURSOR_FOLLOWING_KINDS.has(hit.layer.kind)) {
        // cursor is only ever null for a keyboard-focused Hit, and axis/threshold/roi/view are
        // never in keyboard.ts's focus list — so the ?? fallback is unreachable in practice, not
        // tested via a hand-built Hit that fakes that combination.
        const p = cursor ?? { x: 0, y: 0 }
        return { x: p.x, y: p.y, top: p.y }
    }
    const g = hit.geom_ as [string, ...number[]] | [string, number[]] | undefined
    // Unreachable for a real Hit — every FOCUSABLE_KINDS/hover kind's hitLayer branch always
    // sets geom_ alongside a match. Defense-in-depth for a hand-built Hit, not tested as such.
    if (!g) return cursor ? { x: cursor.x, y: cursor.y, top: cursor.y } : { x: 0, y: 0, top: 0 }
    if (g[0] === "circle") {
        const cx = g[1] as number, cy = g[2] as number, r = g[3] as number
        return { x: cx, y: cy, top: cy - r }
    }
    if (g[0] === "rect") {
        // hitLayer reports both :rects (bars) and a :grid cell as ["rect", cx, cy, w, h], but
        // the anchor differs: a bar's anchor IS its own top edge (top-centre), while a grid
        // cell's anchor is its centre with the top edge separate — hit.grid (set only for
        // :grid) is the discriminator. Collapsing them to y===top for grid would make
        // computeAnchoredPlacement's mirrored "bottom" land back on the cell's top edge
        // instead of clear of the cell.
        const cx = g[1] as number, cy = g[2] as number, h = g[4] as number
        const top = cy - h / 2
        return hit.grid_ !== undefined ? { x: cx, y: cy, top } : { x: cx, y: top, top }
    }
    if (g[0] === "seg") {
        const x0 = g[1] as number, y0 = g[2] as number, x1 = g[3] as number, y1 = g[4] as number
        const p = cursor ? closestPointOnSegment(cursor.x, cursor.y, x0, y0, x1, y1) : { x: (x0 + x1) / 2, y: (y0 + y1) / 2 }
        return { x: p.x, y: p.y, top: p.y }
    }
    if (g[0] === "path") {
        const verts = g[1] as number[]
        const on = cursor ? closestPointOnPath(cursor.x, cursor.y, verts) : null
        const p = on ?? pointHalfwayAlong(verts)
        return { x: p.x, y: p.y, top: p.y }
    }
    if (g[0] === "poly" && hit.layer.kind === "surface") {
        // Above the point itself, clear of its dual cell.
        const v = surfaceVertex(hit.layer, hit.index)
        if (v) {
            const ring = g[1] as number[]
            let top = v[1]
            for (let k = 1; k < ring.length; k += 2) top = Math.min(top, ring[k])
            return { x: v[0], y: v[1], top }
        }
    }
    if (g[0] === "poly") {
        // Centroid of the exterior. A ring group's centroid can sit in a hole; that is outside
        // the filled shape, so the pointer path uses the cursor, same as a concave notch.
        const rings = polygonRings(g[1] as number[] | number[][])
        const ring = rings[0] ?? []
        const n = ring.length / 2
        let sx = 0, sy = 0
        for (let k = 0; k < ring.length; k += 2) { sx += ring[k]; sy += ring[k + 1] }
        const cx = n ? sx / n : 0, cy = n ? sy / n : 0
        if (pointInRings(cx, cy, rings)) return { x: cx, y: cy, top: cy }
        if (cursor) return { x: cursor.x, y: cursor.y, top: cursor.y }
        return { x: cx, y: cy, top: cy } // keyboard focus with an off-centroid centroid: no cursor to fall back to
    }
    // Unreachable — g[0] is always one of the four tags handled above for every real geom_ this
    // function receives; kept as an exhaustiveness fallback, not tested via a fabricated tag.
    return cursor ? { x: cursor.x, y: cursor.y, top: cursor.y } : { x: 0, y: 0, top: 0 }
}

export interface AnchoredPlacement {
    left: number
    top: number
    caretX: number // px from the box's left edge — kept over the anchor even when the box is shifted
    below: boolean // true when clipping at the surface's top edge flipped the box below the mark
}

export const ANCHOR_GAP = 10 // px between the mark and the box
const EDGE_GAP = 8 // px margin kept between the box and the surface edge

// Pure placement math (css px in, css px out) shared by the pointer and keyboard-focus tooltip
// paths, so "pointer and keyboard look identical" holds structurally, not by convention.
export function computeAnchoredPlacement(a: Anchor, tipW: number, tipH: number, surfW: number, surfH: number): AnchoredPlacement {
    // The mark's bottom edge, mirrored around the anchor point from its top edge — exact for a
    // circle (top=cy-r, bottom=cy+r) and a grid cell (top=cy-h/2, same half-extent mirroring);
    // degenerates to the anchor itself for a bar/seg/poly anchor, which IS its own top edge
    // (half-extent 0, y===top — see anchorFor's rect branch), so "below" starts right at it.
    const bottom = a.y + (a.y - a.top)
    let top = a.top - ANCHOR_GAP - tipH
    let below = false
    if (top < EDGE_GAP) {
        top = bottom + ANCHOR_GAP
        below = true
    }
    const left = a.x - tipW / 2
    const clampedLeft = Math.max(EDGE_GAP, Math.min(left, surfW - tipW - EDGE_GAP))
    const clampedTop = Math.max(EDGE_GAP, Math.min(top, surfH - tipH - EDGE_GAP))
    const caretX = Math.max(6, Math.min(tipW - 6, a.x - clampedLeft))
    return { left: clampedLeft, top: clampedTop, caretX, below }
}
