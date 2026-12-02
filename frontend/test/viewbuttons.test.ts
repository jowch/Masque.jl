// @vitest-environment happy-dom
import { describe, it, expect, vi } from "vitest"
import { mount } from "../src/overlay"
import { cropLayer, cornerLength, dataUnder, placeButtons, viewsWithButtons, boxLength, boxBreadth, CORNERS, PAN_GAP, VIEW_BUTTONS_STYLE, VB_IDLE_OPACITY } from "../src/viewbuttons"
import type { AxisTransform, HitLayer, Manifest } from "../src/types"
import { withFields } from "./fields"

// Corner view buttons (#525).

const tf = (viewport: [number, number, number, number]): AxisTransform => ({
    xlims: [0, 10], ylims: [0, 100], xscale: "identity", yscale: "identity",
    viewport, xreversed: false, yreversed: false,
})
const view = (id: string, axis: string, [x, y, w, h]: number[], extra: Record<string, unknown> = {}): HitLayer =>
    ({ id, kind: "view", axis, events: ["drag"], payloads: [], geometry: { x, y, w, h, mode: "pan", ...extra } as never })

// A 1200×800 image shown at 600×400 CSS px: k = 2 image px per CSS px.
const K = 2
const one = (opts: { occluders?: Array<[number, number, number, number]>; vp?: [number, number, number, number] } = {}): Manifest => {
    const vp = opts.vp ?? [100, 100, 1000, 600]
    return { width: 1200, height: 800, scaling: 2, transforms: { ax1: tf(vp) }, layers: [view("view", "ax1", vp)], occluders: opts.occluders }
}

describe("where the buttons go", () => {
    it("top right of a roomy axis, a 24 px stack", () => {
        const m = one()
        expect(placeButtons(m, m.layers[0], K, false)).toMatchObject({ corner: "tr", row: false, size: 24, buttons: ["in", "out", "reset"], pan: false })
    })

    it("a legend in the top-right corner sends them top left, then bottom right", () => {
        // An axislegend: 8 CSS px in from the top-right corner.
        const tr: [number, number, number, number] = [900, 116, 184, 120]
        let m = one({ occluders: [tr] })
        expect(placeButtons(m, m.layers[0], K, false)?.corner).toBe("tl")
        m = one({ occluders: [tr, [116, 116, 184, 120]] })
        expect(placeButtons(m, m.layers[0], K, false)?.corner).toBe("br")
    })

    it("never bottom left, even when the other three corners are covered", () => {
        // The bottom-left corner is free; the top-right one is the least covered.
        const m = one({ occluders: [[1060, 110, 40, 60], [100, 100, 200, 300], [900, 400, 200, 300]] })
        const p = placeButtons(m, m.layers[0], K, false)
        expect(p?.corner).toBe("tr")
        expect(CORNERS).not.toContain("bl")
    })

    it("data under a corner sends them to one with less, in preference order", () => {
        // The top-right box spans x 1032–1084, y 116–268; the top-left one x 116–168.
        const pts = (xy: number[][]): HitLayer => ({ id: "pts", kind: "circles", axis: "ax1", events: ["hover"], payloads: [], geometry: xy.flatMap(([x, y]) => [x, y, 10]) as never })
        const withData = (xy: number[][], occluders?: Array<[number, number, number, number]>): Manifest => {
            const m = one({ occluders }); m.layers.unshift(pts(xy)); return m
        }
        const v = (m: Manifest) => m.layers.find((l) => l.kind === "view")!
        let m = withData([[1058, 190]])
        expect(placeButtons(m, v(m), K, false)?.corner).toBe("tl")
        m = withData([[1058, 190], [142, 190]])
        expect(placeButtons(m, v(m), K, false)?.corner).toBe("br")
        // Everywhere has some: the least wins, then preference order.
        m = withData([[1058, 140], [1058, 240], [142, 190], [1058, 650], [1058, 600]])
        expect(placeButtons(m, v(m), K, false)?.corner).toBe("tl")
        // Data far from every corner leaves the first choice.
        m = withData([[600, 400]])
        expect(placeButtons(m, v(m), K, false)?.corner).toBe("tr")
        // A legend still outranks data: covered top left loses to top right with data.
        m = withData([[1058, 190], [1058, 650]], [[116, 116, 184, 160]])
        expect(placeButtons(m, v(m), K, false)?.corner).toBe("tr")
        // A heatmap filling the axis costs every corner the same.
        m = one(); m.layers.unshift({ id: "hm", kind: "rects", axis: "ax1", events: ["hover"], payloads: [], geometry: [600, 400, 1000, 600] as never })
        expect(dataUnder(m, v(m), [1032, 116, 52, 152], K)).toBe(1)
        expect(placeButtons(m, v(m), K, false)?.corner).toBe("tr")
        // Once the view has moved, the home corner holds whatever the data under it now.
        m = withData([[142, 190]])
        expect(placeButtons(m, v(m), K, false, "tl")?.corner).toBe("tl")
    })

    it("scoring the corners crops each layer first: a 200 000-point scatter places fast", () => {
        // Points in the middle, as usual: no corner has data, so all three are scored. Before the
        // crop this took ~1.35 s (a full scan per sample); the crop makes it one pass per corner.
        const n = 200_000, a = new Array<number>(3 * n)
        for (let i = 0; i < n; i++) { a[3 * i] = 300 + (i % 600); a[3 * i + 1] = 250 + ((i * 7) % 300); a[3 * i + 2] = 6 }
        const m = one(); m.layers.unshift({ id: "pts", kind: "circles", axis: "ax1", events: ["hover"], payloads: [], geometry: a as never })
        const v = m.layers.find((l) => l.kind === "view")!
        placeButtons(m, v, K, false)
        const t0 = performance.now()
        expect(placeButtons(m, v, K, false)?.corner).toBe("tr")
        expect(performance.now() - t0).toBeLessThan(150)
    })

    it("cropping keeps what can reach the box, as hit-testing sees it", () => {
        const box: [number, number, number, number] = [100, 100, 50, 50]
        const c = cropLayer({ id: "c", kind: "circles", axis: "ax1", events: [], payloads: [], geometry: [90, 90, 6, 300, 300, 6, 160, 125, 6] as never, order: [2, 1, 0] }, box)
        expect(c?.geometry).toEqual([90, 90, 6, 160, 125, 6])
        expect(c?.order).toBeUndefined()
        // a bar's label stays paired with its bar; a bar kept only for its label keeps both
        const r = cropLayer({
            id: "r", kind: "rects", axis: "ax1", events: [], payloads: [],
            geometry: [20, 20, 10, 10, 500, 500, 10, 10, 130, 130, 10, 10] as never,
            labels: [20, 5, 8, 6, 120, 120, 8, 6, NaN, NaN, NaN, NaN],
        }, box)
        expect(r?.geometry).toEqual([500, 500, 10, 10, 130, 130, 10, 10])
        expect(r?.labels).toEqual([120, 120, 8, 6, NaN, NaN, NaN, NaN])
        const l = cropLayer({ id: "l", kind: "polyline", axis: "ax1", events: [], payloads: [], geometry: [0, 0, 50, 50, 120, 120, NaN, NaN, 400, 400] as never }, box)
        expect(l?.kind).toBe("segments")
        expect(l?.geometry).toEqual([50, 50, 120, 120])
        expect(cropLayer({ id: "r", kind: "rects", axis: "ax1", events: [], payloads: [], geometry: [500, 500, 10, 10] as never }, box)).toBeNull()
        // A polygon around the box keeps it, though no vertex is near.
        const p = cropLayer({ id: "p", kind: "polygons", axis: "ax1", events: [], payloads: [], geometry: [[0, 0, 400, 0, 400, 400, 0, 400]] as never }, box)
        expect(p?.geometry).toHaveLength(1)
    })

    it("a short axis gets a row, a tiny one none", () => {
        // 200 CSS px tall: a 76 px stack is more than half. 400 wide: the row fits.
        let m = one({ vp: [0, 0, 800, 280] })
        expect(placeButtons(m, m.layers[0], K, false)).toMatchObject({ corner: "tr", row: true, size: 24, buttons: ["in", "out", "reset"], pan: false })
        // 60 × 60 CSS px: neither.
        m = one({ vp: [0, 0, 120, 120] })
        expect(placeButtons(m, m.layers[0], K, false)).toBeNull()
        // Exactly half the height takes the stack.
        const h = 2 * boxLength(24) * K
        m = one({ vp: [0, 0, 800, h] })
        expect(placeButtons(m, m.layers[0], K, false)?.row).toBe(false)
    })

    it("on touch, 44 px when it fits, else 24 px", () => {
        let m = one()
        expect(placeButtons(m, m.layers[0], K, true)?.size).toBe(44)
        // 200 CSS px tall: a 136 px stack is too tall, a 136 px row fits in 500 wide.
        m = one({ vp: [0, 0, 1000, 400] })
        expect(placeButtons(m, m.layers[0], K, true)).toMatchObject({ corner: "tr", row: true, size: 44, buttons: ["in", "out", "reset"], pan: false })
        // 160 CSS px wide and tall: no 44 px box fits, the 24 px stack does.
        m = one({ vp: [0, 0, 320, 320] })
        expect(placeButtons(m, m.layers[0], K, true)).toMatchObject({ corner: "tr", row: false, size: 24, buttons: ["in", "out", "reset"], pan: false })
    })

    it("an Axis3 view gets the pan handle; as space runs out zoom out goes, then zoom in, then reset (#644)", () => {
        const orbit = (vp: [number, number, number, number]): Manifest => {
            const m = one({ vp })
            Object.assign(m.layers[0].geometry as object, { mode: "orbit", limits: [0, 1, 0, 1, 0, 1] })
            return m
        }
        let m = orbit([100, 100, 1000, 600])
        expect(placeButtons(m, m.layers[0], K, false)).toMatchObject({ corner: "tr", row: false, size: 24, buttons: ["in", "out", "reset"], pan: true })
        expect(cornerLength(24, 3, true)).toBe(boxLength(24) + PAN_GAP + boxBreadth(24))
        expect(cornerLength(24, 0, true)).toBe(boxBreadth(24))
        // Heights at exactly twice each set's length, and too small for the set before it; wide
        // enough for a stack, too narrow for a row.
        const at = (n: number) => 2 * cornerLength(24, n, true) * K
        for (const [n, buttons] of [[2, ["in", "reset"]], [1, ["reset"]], [0, []]] as const) {
            m = orbit([0, 0, 120, at(n)])
            expect(placeButtons(m, m.layers[0], K, false)).toMatchObject({ row: false, buttons, pan: true })
        }
        // A 2D view keeps all three and no handle, or nothing.
        m = one({ vp: [0, 0, 120, at(1)] })
        expect(placeButtons(m, m.layers[0], K, false)).toBeNull()
    })

    it("an inset axis covers its parent's corner; the parent does not cover the inset's", () => {
        const m: Manifest = {
            width: 1200, height: 800, scaling: 2,
            transforms: { main: tf([100, 100, 1000, 600]), inset: tf([700, 120, 400, 400]) },
            layers: [view("v1", "main", [100, 100, 1000, 600]), view("v2", "inset", [700, 120, 400, 400])],
        }
        expect(placeButtons(m, m.layers[0], K, false)?.corner).toBe("tl")
        expect(placeButtons(m, m.layers[1], K, false)?.corner).toBe("tr")
    })

    it("twin axes on one viewport share one stack, the first view's", () => {
        const m: Manifest = {
            width: 1200, height: 800, scaling: 2,
            transforms: { a: tf([100, 100, 1000, 600]), b: tf([100, 100, 1000, 600]) },
            layers: [view("v1", "a", [100, 100, 1000, 600]), view("v2", "b", [100, 100, 1000, 600])],
        }
        expect(viewsWithButtons(m).map((l) => l.id)).toEqual(["v1"])
        // Twins don't cover each other's corners.
        expect(placeButtons(m, m.layers[0], K, false)?.corner).toBe("tr")
        // `controls = :none` on the first leaves the cell without buttons.
        ;(m.layers[0].geometry as unknown as Record<string, unknown>).controls = "none"
        expect(viewsWithButtons(m)).toEqual([])
    })

    it("an axis running off the picture places the stack in the part that shows", () => {
        // Viewport 400..1600 in a 1200-wide image: the right corner is the image edge.
        const m = one({ vp: [400, 100, 1200, 600] })
        const p = placeButtons(m, m.layers[0], K, false)
        expect(p?.corner).toBe("tr")
    })
})

// The live widget, as reset.test.ts drives it.
const manifestOf = (opts: { moved?: boolean; controls?: string; mode?: "pan" | "orbit"; picks?: boolean; rect?: [number, number, number, number]; occluders?: Array<[number, number, number, number]> } = {}): Manifest => {
    const mode = opts.mode ?? "pan"
    const [x, y, w, h] = opts.rect ?? [0, 0, 1200, 800]
    const geometry: Record<string, unknown> = mode === "pan"
        ? { x, y, w, h, mode }
        : { x, y, w, h, mode, azimuth: 0, elevation: 0, limits: [0, 1, 0, 1, 0, 1], panx: [0.001, 0, 0], pany: [0, 0, -0.001] }
    if (opts.moved) geometry.moved = true
    if (opts.controls) geometry.controls = opts.controls
    return {
        width: 1200, height: 800, scaling: 2, transforms: { ax1: tf([x, y, w, h]) }, occluders: opts.occluders,
        layers: [
            { id: "pts", kind: "circles", geometry: [100, 100, 10], payloads: [{ v: 1 }], axis: "ax1", events: ["click", "hover"] },
            { id: "view", kind: "view", axis: "ax1", events: ["drag"], payloads: [], geometry: geometry as never },
        ],
    }
}

function setup(manifest: Manifest, live = true) {
    const host = document.createElement("div")
    const canvas = document.createElement("canvas") as HTMLCanvasElement & { masqueReplaceScene?: unknown }
    canvas.getBoundingClientRect = () =>
        ({ left: 0, top: 0, width: 600, height: 400, right: 600, bottom: 400, x: 0, y: 0, toJSON() {} }) as DOMRect
    canvas.masqueReplaceScene = vi.fn()
    const script = document.createElement("script")
    host.append(canvas, script)
    document.body.append(host)
    const frame = (input: Record<string, unknown>) => ({ ...manifest, layers: manifest.layers.map((l) => l.kind !== "view" ? l : { ...l, geometry: { ...(l.geometry as object), moved: input.reset !== true } as never }) })
    const requestFrame = vi.fn(async (input: Record<string, unknown>) => ({ scene: {}, pxPerUnit: 1, width: 600, height: 400, manifest: frame(input) }))
    mount(script, withFields(manifest), undefined, live ? requestFrame as never : undefined)
    const shadow = (host.lastElementChild as HTMLElement).shadowRoot!
    const surface = shadow.querySelector(".surface") as HTMLElement
    const stop = shadow.querySelector(`.drag-stop[data-layer="view"]`) as HTMLElement
    const box = shadow.querySelector(".masque-vb") as HTMLElement | null
    const inputs: unknown[] = []
    host.addEventListener("input", () => inputs.push((host as unknown as { value: unknown }).value))
    return { host, shadow, surface, stop, box, requestFrame, inputs }
}

const tick = (ms = 10) => new Promise((r) => setTimeout(r, ms))
const pointer = (el: HTMLElement, type: string, x: number, y: number, pointerType = "mouse", extra: PointerEventInit = {}) =>
    el.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true, pointerId: 1, pointerType, ...extra }))
const calls = (rf: ReturnType<typeof vi.fn>) => rf.mock.calls.map((c) => c[0] as Record<string, unknown>)
const btn = (box: HTMLElement, k: string) => box.querySelector(`.masque-vb-${k}`) as HTMLElement

describe("the corner buttons on a live widget", () => {
    it("show on hover over the axis and go when the pointer leaves", () => {
        const { surface, box } = setup(manifestOf())
        expect(box).not.toBeNull()
        expect(box!.dataset.corner).toBe("tr")
        expect(box!.classList.contains("show")).toBe(false)
        pointer(surface, "pointermove", 300, 200)
        expect(box!.classList.contains("show")).toBe(true)
        pointer(surface, "pointerleave", 700, 200)
        expect(box!.classList.contains("show")).toBe(false)
    })

    it("show while the view's keyboard stop has focus, and after a touch", () => {
        const { surface, stop, box } = setup(manifestOf())
        stop.dispatchEvent(new FocusEvent("focusin", { bubbles: true, composed: true }))
        expect(box!.classList.contains("show")).toBe(true)
        stop.dispatchEvent(new FocusEvent("focusout", { bubbles: true, composed: true }))
        expect(box!.classList.contains("show")).toBe(false)
        pointer(surface, "pointerdown", 300, 200, "touch")
        pointer(surface, "pointerup", 300, 200, "touch")
        pointer(surface, "pointerleave", 300, 200, "touch")
        expect(box!.classList.contains("show")).toBe(true)
    })

    it("a mouse on the plot shows the box at the idle level; touch and the keyboard stop show it full", () => {
        const { surface, stop, box } = setup(manifestOf())
        pointer(surface, "pointermove", 300, 200)
        expect(box!.classList.contains("show")).toBe(true)
        expect(box!.classList.contains("full")).toBe(false)
        pointer(surface, "pointerleave", 700, 200)
        stop.dispatchEvent(new FocusEvent("focusin", { bubbles: true, composed: true }))
        expect(box!.classList.contains("full")).toBe(true)
        stop.dispatchEvent(new FocusEvent("focusout", { bubbles: true, composed: true }))
        expect(box!.classList.contains("full")).toBe(false)
        pointer(surface, "pointerdown", 300, 200, "touch")
        pointer(surface, "pointerup", 300, 200, "touch")
        expect(box!.classList.contains("full")).toBe(true)
    })

    it("the stylesheet: idle opacity, full under the pointer, a tint on the hovered and pressed button", () => {
        expect(VB_IDLE_OPACITY).toBe(0.6)
        expect(VIEW_BUTTONS_STYLE).toContain(`:is(.masque-vb, .masque-vbp).show { opacity: ${VB_IDLE_OPACITY};`)
        expect(VIEW_BUTTONS_STYLE).toContain(":is(.masque-vb, .masque-vbp).show:hover, :is(.masque-vb, .masque-vbp).show.full { opacity: 1; }")
        expect(VIEW_BUTTONS_STYLE).toMatch(/@media \(hover: hover\) \{\s*:is\(\.masque-vb, \.masque-vbp\) button:hover \{ background: color-mix\(in srgb, var\(--masque-tip-bg-resolved\), var\(--masque-tip-color-resolved\) 12%\); \}/)
        expect(VIEW_BUTTONS_STYLE).toContain(":is(.masque-vb, .masque-vbp) button:active { background: color-mix(in srgb, var(--masque-tip-bg-resolved), var(--masque-tip-color-resolved) 20%); }")
    })

    it("reset joins only once the view has moved, and leaves after a reset", async () => {
        const { box, requestFrame } = setup(manifestOf())
        expect(box!.classList.contains("moved")).toBe(false)
        btn(box!, "in").click()
        expect(box!.classList.contains("moved")).toBe(true)
        await tick()
        btn(box!, "reset").click()
        expect(box!.classList.contains("moved")).toBe(false)
        await tick()
        expect(calls(requestFrame).filter((i) => i.reset === true)).toHaveLength(1)
        expect(box!.classList.contains("moved")).toBe(false)
    })

    it("zoom in and out each send one settled step about the centre, the step of + and -", async () => {
        const { box, requestFrame } = setup(manifestOf())
        btn(box!, "in").click()
        await tick()
        const zin = calls(requestFrame)[0]
        expect(zin).toMatchObject({ id: "view", settle: true })
        expect(zin.s as number).toBeGreaterThan(1)
        // The centre stays put: s·c + t = c.
        expect((zin.s as number) * 600 + (zin.tx as number)).toBeCloseTo(600)
        expect((zin.s as number) * 400 + (zin.ty as number)).toBeCloseTo(400)
        // The same factor as one + press.
        const keyed = setup(manifestOf())
        keyed.stop.focus()
        keyed.stop.dispatchEvent(new KeyboardEvent("keydown", { key: "+", bubbles: true, cancelable: true }))
        keyed.stop.dispatchEvent(new KeyboardEvent("keyup", { key: "+", bubbles: true }))
        await tick()
        expect(calls(keyed.requestFrame).slice(-1)[0].s).toBeCloseTo(zin.s as number)
        btn(box!, "out").click()
        await tick()
        // Relative to the zoomed frame now on screen: back out by the same factor.
        expect(calls(requestFrame).slice(-1)[0].s as number).toBeCloseTo(1 / (zin.s as number))
    })

    it("an Axis3 zooms its limits", async () => {
        const { box, requestFrame } = setup(manifestOf({ mode: "orbit" }))
        btn(box!, "in").click()
        await tick()
        const c = calls(requestFrame)[0]
        expect(c).toMatchObject({ id: "view", settle: true })
        const lim = c.limits as number[]
        expect(lim[1] - lim[0]).toBeLessThan(1)
    })

    it("a press is not a click on the plot: no pick cleared, nothing hit-tested", async () => {
        const { host, surface, box, inputs } = setup(manifestOf())
        // Pick the mark at CSS (50, 50).
        surface.dispatchEvent(new MouseEvent("click", { clientX: 50, clientY: 50, bubbles: true, cancelable: true }))
        expect(inputs).toHaveLength(1)
        // Past the shadow root: the page (Pluto, a drag in progress on window) never sees the press.
        const seen: string[] = []
        for (const t of ["pointerdown", "pointerup", "mousedown", "click", "dblclick"]) host.addEventListener(t, () => seen.push(t))
        const b = btn(box!, "in")
        b.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, composed: true }))
        b.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, cancelable: true, composed: true }))
        b.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, composed: true }))
        b.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, composed: true }))
        b.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, composed: true }))
        await tick()
        expect(seen).toEqual([])
        expect(inputs).toHaveLength(1)
    })

    it("+ and - stay put when reset joins: the box is placed by where all three start", () => {
        // A 1200x800 picture at 600x400 CSS px. Stack in `tr`; row in `tr` (a short axis);
        // stack in `br` (both top corners covered).
        const L = boxLength(24), B = boxBreadth(24)
        const cases: Array<[string, Manifest, string, string]> = [
            ["tr stack", manifestOf(), `calc(100% - ${8 + B}px)`, "calc(0% + 8px)"],
            ["tr row", manifestOf({ rect: [0, 0, 1200, 200] }), `calc(100% - ${8 + L}px)`, "calc(0% + 8px)"],
            ["br stack", manifestOf({ occluders: [[1000, 0, 200, 200], [0, 0, 200, 200]] }), `calc(100% - ${8 + B}px)`, `calc(100% - ${8 + L}px)`],
        ]
        for (const [name, m, left, top] of cases) {
            const { box } = setup(m)
            const at = () => [box!.style.left, box!.style.top, box!.style.right, box!.style.bottom]
            expect(at(), name).toEqual([left, top, "", ""])
            btn(box!, "in").click()
            expect(box!.classList.contains("moved"), name).toBe(true)
            expect(at(), name).toEqual([left, top, "", ""])
            // Reset is the last button: it joins at the far end, after + and -.
            expect([...box!.querySelectorAll("button")].map((b) => b.className), name).toEqual(["masque-vb-in", "masque-vb-out", "masque-vb-reset"])
        }
    })

    it("a wheel over the box is the plot's: Ctrl+wheel zooms, a plain wheel scrolls the page", async () => {
        // happy-dom drops ctrlKey and clientX/Y from a WheelEvent init (#526); the box rebuilds
        // the event for the surface, so give it a WheelEvent that keeps them.
        const Base = WheelEvent
        class Kept extends Base {
            constructor(type: string, init: WheelEventInit = {}) {
                super(type, init)
                for (const k of ["ctrlKey", "metaKey", "clientX", "clientY"] as const) Object.defineProperty(this, k, { value: init[k] ?? (k.endsWith("Key") ? false : 0) })
            }
        }
        vi.stubGlobal("WheelEvent", Kept)
        const { box, requestFrame } = setup(manifestOf())
        const plain = new WheelEvent("wheel", { deltaY: -100, clientX: 590, clientY: 10, bubbles: true, cancelable: true, composed: true })
        box!.dispatchEvent(plain)
        expect(plain.defaultPrevented).toBe(false)
        await tick(50)
        expect(requestFrame).not.toHaveBeenCalled()
        const ctrl = new WheelEvent("wheel", { deltaY: -100, clientX: 590, clientY: 10, ctrlKey: true, bubbles: true, cancelable: true, composed: true })
        box!.dispatchEvent(ctrl)
        expect(ctrl.defaultPrevented).toBe(true)
        await tick(50)
        expect(requestFrame).toHaveBeenCalled()
        vi.unstubAllGlobals()
    })

    it("focus on a twin's keyboard stop shows the shared stack", () => {
        const m = manifestOf()
        m.transforms.ax2 = tf([0, 0, 1200, 800])
        m.layers.push({ ...m.layers[1], id: "view_2", axis: "ax2" })
        const { shadow, box } = setup(m)
        expect(shadow.querySelectorAll(".masque-vb")).toHaveLength(1)
        const stop2 = shadow.querySelector(`.drag-stop[data-layer="view_2"]`) as HTMLElement
        stop2.dispatchEvent(new FocusEvent("focusin", { bubbles: true, composed: true }))
        expect(box!.classList.contains("show")).toBe(true)
        stop2.dispatchEvent(new FocusEvent("focusout", { bubbles: true, composed: true }))
        expect(box!.classList.contains("show")).toBe(false)
    })

    it("over an inset view, the inset's box shows, not its parent's (#559)", () => {
        const m = manifestOf()
        m.transforms.ax2 = tf([700, 50, 400, 300])
        m.layers.push({ ...m.layers[1], id: "inset", axis: "ax2", geometry: { x: 700, y: 50, w: 400, h: 300, mode: "pan" } as never })
        const { shadow, surface } = setup(m)
        const parent = shadow.querySelector(`.masque-vb[data-view="view"]`) as HTMLElement
        const inset = shadow.querySelector(`.masque-vb[data-view="inset"]`) as HTMLElement
        pointer(surface, "pointermove", 450, 100)
        expect(inset.classList.contains("show")).toBe(true)
        expect(parent.classList.contains("show")).toBe(false)
        pointer(surface, "pointermove", 150, 200)
        expect(parent.classList.contains("show")).toBe(true)
        expect(inset.classList.contains("show")).toBe(false)
    })

    it("a touch outside the widget puts a touch-shown box away", () => {
        const { surface, box } = setup(manifestOf())
        pointer(surface, "pointerdown", 300, 200, "touch")
        pointer(surface, "pointerup", 300, 200, "touch")
        expect(box!.classList.contains("show")).toBe(true)
        pointer(document.body, "pointerdown", 900, 900, "touch")
        expect(box!.classList.contains("show")).toBe(false)
    })

    it("controls = :always shows them without hover; :none leaves them out", () => {
        expect(setup(manifestOf({ controls: "always" })).box!.classList.contains("show")).toBe(true)
        expect(setup(manifestOf({ controls: "none" })).box).toBeNull()
    })

    it("no buttons without a live channel, and they go once it dies", async () => {
        expect(setup(manifestOf(), false).box).toBeNull()
        const host = document.createElement("div")
        const canvas = document.createElement("canvas")
        canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 600, height: 400, right: 600, bottom: 400, x: 0, y: 0, toJSON() {} }) as DOMRect
        const script = document.createElement("script")
        host.append(canvas, script)
        document.body.append(host)
        mount(script, withFields(manifestOf({ controls: "always" })), undefined, (async () => { throw new Error("gone") }) as never)
        const box = (host.lastElementChild as HTMLElement).shadowRoot!.querySelector(".masque-vb") as HTMLElement
        expect(box.classList.contains("show")).toBe(true)
        btn(box, "in").click()
        await tick()
        expect(box.classList.contains("show")).toBe(false)
    })
    it("the pan handle (#644): hidden on a 2D view; on an Axis3 a press and a drag pan the limits", async () => {
        let w = setup(manifestOf())
        expect((w.shadow.querySelector(".masque-vbp") as HTMLElement).hidden).toBe(true)
        document.body.innerHTML = ""
        w = setup(manifestOf({ mode: "orbit" }))
        const { shadow, surface, requestFrame } = w
        const pan = shadow.querySelector(".masque-vbp") as HTMLElement
        expect(pan.hidden).toBe(false)
        expect(pan.dataset.corner).toBe("tr")
        // Below the stack, 4 px apart, in the same column.
        expect(pan.style.left).toBe(w.box!.style.left)
        expect(pan.style.top).toContain(`${8 + boxLength(24) + PAN_GAP}px`)
        pointer(surface, "pointermove", 300, 200)
        expect(pan.classList.contains("show")).toBe(true)
        const grip = pan.querySelector("button") as HTMLElement
        expect(grip.getAttribute("aria-label")).toBe("Drag to pan")
        // A click alone does nothing.
        grip.click()
        await tick()
        expect(requestFrame).not.toHaveBeenCalled()
        pointer(grip, "pointerdown", 580, 70, "mouse", { button: 0 })
        expect(pan.classList.contains("held")).toBe(true)
        pointer(surface, "pointermove", 530, 70)
        pointer(surface, "pointerup", 530, 70)
        window.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1 }))
        await tick()
        expect(pan.classList.contains("held")).toBe(false)
        const cs = calls(requestFrame); const last = cs[cs.length - 1]
        expect(last).toMatchObject({ id: "view", settle: true })
        expect(last.azimuth).toBeUndefined()
        // 50 CSS px left = 100 image px; panx is 0.001 per px, so x moves 0.1 the other way.
        const lim = last.limits as number[]
        expect(lim[0]).toBeCloseTo(0.1)
        expect(lim[1]).toBeCloseTo(1.1)
        expect(w.inputs).toHaveLength(0)
    })

    it("the pan handle's click and double-click never reach the plot: no clear, no reset (#644)", async () => {
        const w = setup(manifestOf({ mode: "orbit" }))
        const { shadow, surface, requestFrame } = w
        // Pick the point at (50, 50) CSS px.
        pointer(surface, "pointerdown", 50, 50)
        pointer(surface, "pointerup", 50, 50)
        surface.dispatchEvent(new MouseEvent("click", { clientX: 50, clientY: 50, bubbles: true, cancelable: true }))
        await tick()
        expect(w.inputs).toHaveLength(1)
        const grip = shadow.querySelector(".masque-vbp button") as HTMLElement
        pointer(surface, "pointermove", 300, 200)
        // The surface holds the capture, so the click after each press lands on it.
        for (let i = 1; i <= 2; i++) {
            pointer(grip, "pointerdown", 580, 70, "mouse", { button: 0 })
            pointer(surface, "pointerup", 580, 70)
            window.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1 }))
            surface.dispatchEvent(new MouseEvent("click", { clientX: 580, clientY: 70, bubbles: true, cancelable: true, detail: i }))
        }
        surface.dispatchEvent(new MouseEvent("dblclick", { clientX: 580, clientY: 70, bubbles: true, cancelable: true }))
        await tick()
        expect(w.inputs).toHaveLength(1)
        expect(calls(requestFrame).some((c) => c.reset === true)).toBe(false)
    })

    it("one finger on the pan handle pans the view (#644)", async () => {
        const w = setup(manifestOf({ mode: "orbit" }))
        const { shadow, surface, requestFrame } = w
        const grip = shadow.querySelector(".masque-vbp button") as HTMLElement
        pointer(grip, "pointerdown", 580, 70, "touch")
        expect(shadow.querySelector(".masque-vbp")!.classList.contains("held")).toBe(true)
        pointer(surface, "pointermove", 555, 70, "touch")
        pointer(surface, "pointermove", 530, 70, "touch")
        pointer(surface, "pointerup", 530, 70, "touch")
        window.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1, pointerType: "touch" }))
        await tick()
        const cs = calls(requestFrame); const last = cs[cs.length - 1]
        expect(last).toMatchObject({ id: "view", settle: true })
        expect(last.azimuth).toBeUndefined()
        const lim = last.limits as number[]
        expect(lim[0]).toBeCloseTo(0.1)
        expect(lim[1]).toBeCloseTo(1.1)
        expect(w.inputs).toHaveLength(0)
    })
})
