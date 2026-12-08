// @vitest-environment happy-dom
import { CONTROLS_STYLE, reachCaps } from "../src/controls"
import { afterEach, describe, it, expect, vi } from "vitest"
import { mount as mountOverlay } from "../src/overlay"

// Each mount's wheel-settle timer and in-flight frame outlive the test. happy-dom then
// deletes HTMLCanvasElement, and the late frame throws. Cleanup runs before that teardown.
const mountedCleanups: Array<() => void> = []
afterEach(() => {
    while (mountedCleanups.length) mountedCleanups.pop()!()
})
// A manifest that names no `fields` gets the ones Julia's default binding makes (fields.ts).
function mount(...args: Parameters<typeof mountOverlay>): ReturnType<typeof mountOverlay> {
    const [script, m, ...rest] = args
    const mounted = mountOverlay(script, withFields(m), ...rest)
    mountedCleanups.push(mounted.cleanup)
    return mounted
}
import { withFields } from "./fields"
import { fadeDraws, fadeKept, fadeLone } from "./fadekeys"
import { mapPoint, unmapPoint } from "../src/photo"
import { clearHi, drawHi, drawSelection } from "../src/highlight"
import { handleCornerRadius, handleDrawHalf } from "../src/drag/roi"
import { createOverlayState, oneHome, MOTION_MS, type HiGroups, type HiSet } from "../src/state"
import type { AxisTransform, ControlGeometry, GridGeometry, Hit, HitLayer, Manifest, ViewGeometry } from "../src/types"

// build a light-DOM host (img + script) like the Julia widget emits, with layout mocked
function setup() {
    const host = document.createElement("div")
    const img = document.createElement("img")
    Object.defineProperty(img, "naturalWidth", { value: 1200 })
    img.getBoundingClientRect = () =>
        ({ left: 0, top: 0, width: 600, height: 400, right: 600, bottom: 400, x: 0, y: 0, toJSON() {} }) as DOMRect
    const script = document.createElement("script")
    host.append(img, script)
    document.body.append(host)
    return { host, img, script }
}

const manifest: Manifest = {
    width: 1200, height: 800, scaling: 2, transforms: {},
    layers: [{ id: "pts", kind: "circles", geometry: [600, 400, 20], payloads: [{ i: 0 }], axis: "ax1", events: ["click", "hover"] }],
}

const shadowOf = (host: HTMLElement) => (host.lastElementChild as HTMLElement).shadowRoot!

// Three coordinate-identical top-level <svg>s (mount.ts's svg.masque-fill / svg.masque-edge /
// svg.masque-plain), each with its own g.hi/g.sel — a highlight lands in whichever svg(s)
// highlight.ts's makeHiElement routed it to (no explicit style.stroke → a closed shape splits
// into fill+edge, an open/seg shape → edge only, a rectfill → fill only; explicit stroke, the
// selected-open ring, ROI, and threshold always → plain). These helpers combine all three sides
// so "the g.hi/g.sel content" reads the same regardless of which side(s) are live.
const hiGroupEls = (shadow: ShadowRoot): SVGGElement[] => [...shadow.querySelectorAll("g.hi")] as SVGGElement[]
const selGroupEls = (shadow: ShadowRoot): SVGGElement[] => [...shadow.querySelectorAll("g.sel")] as SVGGElement[]
const hiChildren = (shadow: ShadowRoot): SVGElement[] => hiGroupEls(shadow).flatMap((g) => [...g.children]) as SVGElement[]
const selChildren = (shadow: ShadowRoot): SVGElement[] => selGroupEls(shadow).flatMap((g) => [...g.children]) as SVGElement[]
// The specific fill/edge/plain-side group, regardless of content — for tests asserting a
// highlight landed on a particular side (or didn't).
const fillHiGroup = (shadow: ShadowRoot): SVGGElement => hiGroupEls(shadow).find((g) => g.closest("svg")!.classList.contains("masque-fill"))!
const edgeHiGroup = (shadow: ShadowRoot): SVGGElement => hiGroupEls(shadow).find((g) => g.closest("svg")!.classList.contains("masque-edge"))!
const plainHiGroup = (shadow: ShadowRoot): SVGGElement => hiGroupEls(shadow).find((g) => g.closest("svg")!.classList.contains("masque-plain"))!
const fillSelGroup = (shadow: ShadowRoot): SVGGElement => selGroupEls(shadow).find((g) => g.closest("svg")!.classList.contains("masque-fill"))!
const edgeSelGroup = (shadow: ShadowRoot): SVGGElement => selGroupEls(shadow).find((g) => g.closest("svg")!.classList.contains("masque-edge"))!
const plainSelGroup = (shadow: ShadowRoot): SVGGElement => selGroupEls(shadow).find((g) => g.closest("svg")!.classList.contains("masque-plain"))!
// A halo's ink core (highlight.ts's haloOf wraps it in its casing bands); any other element is itself.
const coreOf = (el: Element | null): SVGElement => (el?.classList.contains("masque-halo") ? el.querySelector(":scope > .masque-hi") : el) as SVGElement

// onDrag/onMove are rAF-coalesced: a second pointermove dispatched before the browser has painted
// a frame only updates the pending event, it doesn't apply synchronously. Tests that need to see
// an intermediate drag/hover frame must await one of these between dispatches.
const flushFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()))

// Factory so each test gets a fresh geometry object — the alias fix (box.g = rg) mutates
// layer.geometry in-place, which would pollute a shared const across tests. Module scope so
// both the "mount" and pointer-capture describe blocks can use it.
const roiManifest = (): Manifest => ({
    width: 1200, height: 800, scaling: 2,
    transforms: { ax1: { xlims: [0, 10], ylims: [0, 100], xscale: "identity", yscale: "identity",
        viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false } },
    layers: [{ id: "roi", kind: "roi", axis: "ax1", events: ["drag"], payloads: [],
        geometry: { x: 200, y: 200, w: 400, h: 400, handle: 16 } }],
})

describe("mount", () => {
    it("builds a shadow overlay and round-trips a click to host.value", () => {
        const { host, script } = setup()
        mount(script, manifest)
        const shadow = shadowOf(host)
        expect(shadow.querySelector("svg")).toBeTruthy()
        const surface = shadow.querySelector(".surface") as HTMLElement
        let fired = false
        host.addEventListener("input", () => { fired = true })
        // circle center image-px (600,400); display scale = 1200/600 = 2 → client (300,200)
        surface.dispatchEvent(new MouseEvent("click", { clientX: 300, clientY: 200, bubbles: true }))
        expect(fired).toBe(true)
        // exact shape, not toMatchObject: an element hit carries no `payload` key on the wire
        // (#109) — Julia reconstructs it from `layer`/`index` — and toMatchObject would still
        // pass if a `payload` key crept back in.
        expect((host as unknown as { value: unknown }).value).toEqual({ pts: { layer: "pts", index: 0 } })
    })

    it("mounts on a <canvas> base (no naturalWidth) and scales via manifest.width", () => {
        // WebGLBackend's base is a <canvas>, which has no naturalWidth — the overlay must take the
        // image-px scale from manifest.width, not the element's intrinsic size (M3.1, no sizer shim).
        const host = document.createElement("div")
        const canvas = document.createElement("canvas") // canvas.width defaults to 300, deliberately != manifest.width
        canvas.getBoundingClientRect = () =>
            ({ left: 0, top: 0, width: 600, height: 400, right: 600, bottom: 400, x: 0, y: 0, toJSON() {} }) as DOMRect
        const script = document.createElement("script")
        host.append(canvas, script)
        document.body.append(host)
        mount(script, manifest)
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        let fired = false
        host.addEventListener("input", () => { fired = true })
        // same as the img case: manifest.width 1200 / rect 600 = 2 → client (300,200) hits circle (600,400)
        surface.dispatchEvent(new MouseEvent("click", { clientX: 300, clientY: 200, bubbles: true }))
        expect(fired).toBe(true)
        expect((host as unknown as { value: unknown }).value).toEqual({ pts: { layer: "pts", index: 0 } })
    })

    it("drops the dodge blend over a canvas in Safari, where it paints black (#589)", () => {
        const ua = vi.spyOn(navigator, "userAgent", "get")
        const hostWith = (base: HTMLElement): { host: HTMLElement & { masqueRetargetBase?: (next: HTMLElement) => void } } => {
            const host = document.createElement("div")
            base.getBoundingClientRect = () =>
                ({ left: 0, top: 0, width: 600, height: 400, right: 600, bottom: 400, x: 0, y: 0, toJSON() {} }) as DOMRect
            const script = document.createElement("script")
            host.append(base, script)
            document.body.append(host)
            mount(script, manifest)
            return { host }
        }
        const noblend = (host: HTMLElement) => (host.lastElementChild as HTMLElement).classList.contains("masque-noblend")
        try {
            ua.mockReturnValue("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15")
            const { host } = hostWith(document.createElement("canvas"))
            expect(noblend(host)).toBe(true)
            // The WebGL scheduler's snapshot <img> blends fine: the dodge comes back.
            host.masqueRetargetBase!(document.createElement("img"))
            expect(noblend(host)).toBe(false)
            expect(noblend(hostWith(document.createElement("img")).host)).toBe(false)
            // Every iOS browser runs on WebKit, whatever its name.
            for (const ios of [
                "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
                "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/140.0.0.0 Mobile/15E148 Safari/604.1",
                "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) EdgiOS/140.0.0.0 Mobile/15E148 Safari/605.1.15",
                "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/140.0 Mobile/15E148 Safari/605.1.15",
            ]) {
                ua.mockReturnValue(ios)
                expect(noblend(hostWith(document.createElement("canvas")).host)).toBe(true)
            }
            // Blink and Gecko blend over a canvas.
            for (const other of [
                "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0",
                "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36",
                "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:140.0) Gecko/20100101 Firefox/140.0",
            ]) {
                ua.mockReturnValue(other)
                expect(noblend(hostWith(document.createElement("canvas")).host)).toBe(false)
            }
        } finally {
            ua.mockRestore()
        }
    })

    it("click on empty space is a no-op (no round-trip)", () => {
        const { host, script } = setup()
        mount(script, manifest)
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        let fired = false
        host.addEventListener("input", () => { fired = true })
        surface.dispatchEvent(new MouseEvent("click", { clientX: 10, clientY: 10, bubbles: true }))
        expect(fired).toBe(false)
    })

    it("removes the shadow host on invalidation", async () => {
        const { host, script } = setup()
        let resolve!: () => void
        const inval = new Promise<void>((r) => { resolve = r })
        mount(script, manifest, inval)
        expect(host.lastElementChild?.tagName).toBe("DIV") // shadow host present
        resolve()
        await inval
        await Promise.resolve()
        expect(host.lastElementChild?.tagName).toBe("SCRIPT") // shadow host gone, script remains
    })

    it("drags a threshold line and commits the inverted value on mouse-up", () => {
        const dragManifest: Manifest = {
            width: 1200, height: 800, scaling: 2,
            transforms: { ax1: { xlims: [0, 10], ylims: [0, 100], xscale: "identity", yscale: "identity",
                viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false } },
            layers: [{ id: "thr", kind: "threshold", axis: "ax1", events: ["drag"], payloads: [],
                geometry: { orientation: "h", pos: 400, span: [0, 1200] } }],
        }
        const { host, script } = setup()
        mount(script, dragManifest)
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        const line = shadow.querySelector("line") as SVGLineElement
        expect(line).toBeTruthy()
        expect(line.getAttribute("y1")).toBe("400")              // persistent, drawn on mount
        let committed: { layer: string; index: number; payload: number } | null = null
        host.addEventListener("input", () => {
            committed = (host as unknown as { value: { thr: { layer: string; index: number; payload: number } } }).value.thr
        })
        // display scale = 1200/600 = 2 → client (300,200) == image (600,400) == on the line
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 300, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 300, clientY: 300, bubbles: true }))
        expect(line.getAttribute("y1")).toBe("600")              // line followed the drag (image y = 2*300)
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 300, clientY: 300, bubbles: true }))
        expect(committed).toMatchObject({ layer: "thr", index: 0 })
        // image (600,600): fy = 1 - 600/800 = 0.25; ylims [0,100] → 25
        expect(committed!.payload).toBeCloseTo(25)
    })

    it("re-grab works at the moved threshold position (hit-test tracks the drawn line)", () => {
        // Same class of bug as the ROI re-grab test: the drag moved the drawn line but hit-testing
        // read the manifest's original `pos`, so a second drag only grabbed the line where it
        // started. `move` now writes the live position back to the geometry.
        const m: Manifest = {
            width: 1200, height: 800, scaling: 2,
            transforms: { ax1: { xlims: [0, 10], ylims: [0, 100], xscale: "identity", yscale: "identity",
                viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false } },
            layers: [{ id: "thr", kind: "threshold", axis: "ax1", events: ["drag"], payloads: [],
                geometry: { orientation: "h", pos: 400, span: [0, 1200] } }],
        }
        const { host, script } = setup()
        mount(script, m)
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        const line = shadow.querySelector("line") as SVGLineElement
        // First drag: image y 400 → 600.
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 300, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 300, clientY: 300, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 300, clientY: 300, bubbles: true }))
        expect(line.getAttribute("y1")).toBe("600")
        // Second grab at the moved line (image y 600), not the original one; drag to image y 700.
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 300, clientY: 300, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 300, clientY: 350, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 300, clientY: 350, bubbles: true }))
        expect(line.getAttribute("y1")).toBe("700")
        // The original position no longer grabs the line.
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 300, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 300, clientY: 100, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 300, clientY: 100, bubbles: true }))
        expect(line.getAttribute("y1")).toBe("700")
    })

    it("synthesized click after drag does not overwrite threshold commit (justDragged guard)", () => {
        // Both a threshold layer and a click-enabled circles layer whose center sits at the drag-release point.
        // Release point: client (300,300) → image (600,600). Circle centered at (600,600) r=30 will be hit by click.
        const mixedManifest: Manifest = {
            width: 1200, height: 800, scaling: 2,
            transforms: { ax1: { xlims: [0, 10], ylims: [0, 100], xscale: "identity", yscale: "identity",
                viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false } },
            layers: [
                { id: "thr", kind: "threshold", axis: "ax1", events: ["drag"], payloads: [],
                    geometry: { orientation: "h", pos: 400, span: [0, 1200] } },
                { id: "pts", kind: "circles", geometry: [600, 600, 30], payloads: [{ i: 0 }], axis: "ax1", events: ["click", "hover"] },
            ],
        }
        const { host, script } = setup()
        mount(script, mixedManifest)
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        // drag the threshold: mousedown on line (clientY=200 → image y=400 = threshold pos), release at clientY=300
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 300, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 300, clientY: 300, bubbles: true }))
        let inputs = 0
        host.addEventListener("input", () => { inputs++ })
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 300, clientY: 300, bubbles: true }))
        const afterDrag = (host as unknown as { value: Record<string, unknown> }).value
        expect(afterDrag).toMatchObject({ thr: { layer: "thr", index: 0 }, pts: null })
        // synthesized click at the release point — browser fires this after mouseup; circle is at (600,600) and would be hit
        surface.dispatchEvent(new MouseEvent("click", { clientX: 300, clientY: 300, bubbles: true }))
        const afterClick = (host as unknown as { value: Record<string, unknown> }).value
        // guard must have blocked the click — the point's field stays unpicked, no second commit
        expect(afterClick.pts).toBeNull()
        expect(inputs).toBe(1)
    })

    it("draws an ROI box + 4 corner handles and commits inverted bounds after a move", () => {
        const { host, script } = setup()
        mount(script, roiManifest())
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        const rects = shadow.querySelectorAll("rect")
        expect(rects.length).toBe(5)                 // 1 box + 4 corner handles; sides have no grip
        // setup img is 600 css px wide against manifest width 1200 → drawn half-side is 7 image px
        // (7 css px grip). Hit half-size stays the manifest handle (16). Corners: TL(200,200)
        // TR(600,200) BR(600,600) BL(200,600).
        const drawHalf = handleDrawHalf(1200, 600, 2)
        expect(drawHalf).toBe(7)
        // 1.5 CSS px × (1200/600) image-px per CSS-px = 3 image px
        const radius = handleCornerRadius(drawHalf)
        expect(radius).toBe(3)
        const handles = shadow.querySelectorAll("rect.masque-handle")
        expect(handles).toHaveLength(4)
        const cornerCenters = [...rects].slice(1).map((r) => ({
            x: Number(r.getAttribute("x")) + drawHalf, y: Number(r.getAttribute("y")) + drawHalf,
        }))
        expect(cornerCenters).toEqual([{ x: 200, y: 200 }, { x: 600, y: 200 }, { x: 600, y: 600 }, { x: 200, y: 600 }])
        for (const h of handles) {
            expect(h.getAttribute("width")).toBe(String(2 * drawHalf))
            expect(h.getAttribute("stroke-width")).toBeNull() // the stylesheet's --masque-handle-width
            expect(getComputedStyle(h).strokeWidth).toBe("1")
            expect(h.getAttribute("rx")).toBe(String(radius))
            expect(h.getAttribute("ry")).toBe(String(radius))
        }
        expect(rects[0].getAttribute("rx")).toBeNull()
        const box = rects[0] as SVGRectElement
        expect(box.getAttribute("stroke-width")).toBeNull() // the stylesheet's --masque-roi-width
        expect(getComputedStyle(box).strokeWidth).toBe("1")
        expect(box.getAttribute("x")).toBe("200")
        let committed: { layer: string; index: number; payload: { xmin: number; xmax: number; ymin: number; ymax: number } } | null = null
        host.addEventListener("input", () => {
            committed = (host as unknown as { value: { roi: { layer: string; index: number; payload: { xmin: number; xmax: number; ymin: number; ymax: number } } } }).value.roi
        })
        // display scale 1200/600 = 2 → client (200,200) == image (400,400) == interior center
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 200, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 300, clientY: 200, bubbles: true })) // image x 400→600
        expect(box.getAttribute("x")).toBe("400")    // origin moved +200 image px (clamped within viewport)
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 300, clientY: 200, bubbles: true }))
        expect(committed).toMatchObject({ layer: "roi", index: 0 })
        // box x now [400,800] image → data [400/1200*10, 800/1200*10]
        expect(committed!.payload.xmin).toBeCloseTo(10 * 400 / 1200)
        expect(committed!.payload.xmax).toBeCloseTo(10 * 800 / 1200)
    })

    it("redraws ROI grips when the base CSS width changes, and falls back when it is zero", () => {
        expect(handleDrawHalf(1200, 0, 2)).toBe(7)
        const { host, img, script } = setup()
        mount(script, roiManifest())
        const shadow = shadowOf(host)
        const grip = shadow.querySelectorAll("rect")[1]
        expect(grip.getAttribute("width")).toBe("14")
        expect(grip.getAttribute("rx")).toBe("3")
        img.getBoundingClientRect = () =>
            ({ left: 0, top: 0, width: 300, height: 200, right: 300, bottom: 200, x: 0, y: 0, toJSON() {} }) as DOMRect
        window.dispatchEvent(new Event("resize"))
        // 1200/300 = 4 image-px per css-px → half-side 14, drawn side 28, radius 1.5×4 = 6
        expect(grip.getAttribute("width")).toBe("28")
        expect(grip.getAttribute("rx")).toBe("6")
        expect(grip.getAttribute("ry")).toBe("6")
    })

    it("an explicit ROI hoverstyle stroke keeps its colour and width on the outline", () => {
        const m = roiManifest()
        m.layers[0].style = { stroke: "#123456", width: 3 }
        const { host, script } = setup()
        mount(script, m)
        const rects = shadowOf(host).querySelectorAll("rect")
        const box = rects[0] as SVGRectElement
        expect(box.style.getPropertyValue("--masque-roi-width")).toBe("3")
        expect(getComputedStyle(box).strokeWidth).toBe("3")
        expect(box.style.getPropertyValue("--masque-hi-stroke")).toBe("#123456")
        const grip = rects[1] as SVGRectElement
        expect(grip.classList.contains("masque-handle")).toBe(true)
        expect(getComputedStyle(grip).strokeWidth).toBe("1")
        expect(grip.style.getPropertyValue("--masque-hi-stroke")).toBe("#123456")
    })

    it("resizes an ROI box from a corner with the opposite corner fixed", () => {
        const { host, script } = setup()
        mount(script, roiManifest())
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        const box = shadow.querySelectorAll("rect")[0] as SVGRectElement
        let committed: { layer: string; index: number; payload: { xmin: number; xmax: number; ymin: number; ymax: number } } | null = null
        host.addEventListener("input", () => {
            committed = (host as unknown as { value: { roi: { layer: string; index: number; payload: { xmin: number; xmax: number; ymin: number; ymax: number } } } }).value.roi
        })
        // BR corner is image (600,600) == client (300,300); drag to image (800,800) == client (400,400)
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 300, clientY: 300, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 400, clientY: 400, bubbles: true }))
        expect(box.getAttribute("x")).toBe("200")        // TL anchor unchanged
        expect(box.getAttribute("y")).toBe("200")
        expect(box.getAttribute("width")).toBe("600")    // 800 - 200
        expect(box.getAttribute("height")).toBe("600")
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 400, clientY: 400, bubbles: true }))
        // TL anchor (200,200), BR dragged to (800,800); viewport 1200x800
        expect(committed!.payload.xmin).toBeCloseTo(10 * 200 / 1200)
        expect(committed!.payload.xmax).toBeCloseTo(10 * 800 / 1200)
        expect(committed!.payload.ymin).toBeCloseTo(0)    // image y 800 → data 100*(1-800/800)=0
        expect(committed!.payload.ymax).toBeCloseTo(75)   // image y 200 → data 100*(1-200/800)=75
    })

    it("resizes an ROI box from a side midpoint, with no grip drawn there", () => {
        const { host, script } = setup()
        mount(script, roiManifest())
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        const box = shadow.querySelectorAll("rect")[0] as SVGRectElement
        // east edge midpoint is image (600,400) == client (300,200); drag to image (800,400) == client (400,200)
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 300, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 400, clientY: 200, bubbles: true }))
        expect(box.getAttribute("x")).toBe("200")     // left edge untouched
        expect(box.getAttribute("y")).toBe("200")     // top/height untouched — an edge drag is one axis only
        expect(box.getAttribute("height")).toBe("400")
        expect(box.getAttribute("width")).toBe("600") // 800 - 200
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 400, clientY: 200, bubbles: true }))
    })

    it("an edge drag past its own fixed opposite edge flips, same as a corner", () => {
        const { host, script } = setup()
        mount(script, roiManifest())
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        const box = shadow.querySelectorAll("rect")[0] as SVGRectElement
        // grab the east edge (image 600,400 == client 300,200; fixed opposite is the west
        // edge, image x=200) and drag PAST it to image x=100 == client 50,200
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 300, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 50, clientY: 200, bubbles: true }))
        expect(box.getAttribute("x")).toBe("100")     // min(200, 100)
        expect(box.getAttribute("width")).toBe("100") // |100 - 200|
        expect(box.getAttribute("y")).toBe("200")     // vertical extent untouched — still one axis only
        expect(box.getAttribute("height")).toBe("400")
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 50, clientY: 200, bubbles: true }))
    })

    it("resizes an ROI box from the north edge, moving only the top", () => {
        const { host, script } = setup()
        mount(script, roiManifest())
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        const box = shadow.querySelectorAll("rect")[0] as SVGRectElement
        // north edge midpoint is image (400,200) == client (200,100); drag up to image (400,100) == client (200,50)
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 200, clientY: 100, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 200, clientY: 50, bubbles: true }))
        expect(box.getAttribute("x")).toBe("200")     // left/width untouched — one axis only
        expect(box.getAttribute("width")).toBe("400")
        expect(box.getAttribute("y")).toBe("100")     // top moved up
        expect(box.getAttribute("height")).toBe("500") // bottom (600) fixed: 600 - 100
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 200, clientY: 50, bubbles: true }))
    })

    it("resizes an ROI box from the south edge, moving only the bottom", () => {
        const { host, script } = setup()
        mount(script, roiManifest())
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        const box = shadow.querySelectorAll("rect")[0] as SVGRectElement
        // south edge midpoint is image (400,600) == client (200,300); drag down to image (400,700) == client (200,350)
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 200, clientY: 300, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 200, clientY: 350, bubbles: true }))
        expect(box.getAttribute("x")).toBe("200")     // left/width untouched
        expect(box.getAttribute("width")).toBe("400")
        expect(box.getAttribute("y")).toBe("200")     // top (fixed) unchanged
        expect(box.getAttribute("height")).toBe("500") // bottom moved down: 700 - 200
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 200, clientY: 350, bubbles: true }))
    })

    it("resizes an ROI box from the west edge, moving only the left", () => {
        const { host, script } = setup()
        mount(script, roiManifest())
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        const box = shadow.querySelectorAll("rect")[0] as SVGRectElement
        // west edge midpoint is image (200,400) == client (100,200); drag left to image (100,400) == client (50,200)
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 100, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 50, clientY: 200, bubbles: true }))
        expect(box.getAttribute("y")).toBe("200")     // top/height untouched
        expect(box.getAttribute("height")).toBe("400")
        expect(box.getAttribute("x")).toBe("100")     // left moved out
        expect(box.getAttribute("width")).toBe("500") // right (600) fixed: 600 - 100
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 50, clientY: 200, bubbles: true }))
    })

    it("hovering an ROI corner or side shows the matching directional resize cursor", async () => {
        const { host, script } = setup()
        mount(script, roiManifest())
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        // onMove rAF-coalesces bursts of moves (like hover's), so each move here needs a frame
        // to actually apply before asserting — see "coalesces extra same-frame mousemove".
        // TL corner image (200,200) == client (100,100) → "\" diagonal
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 100, clientY: 100, bubbles: true }))
        await flushFrame()
        expect(surface.classList.contains("cur-nwse")).toBe(true)
        // TR corner image (600,200) == client (300,100) → "/" diagonal
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 300, clientY: 100, bubbles: true }))
        await flushFrame()
        expect(surface.classList.contains("cur-nesw")).toBe(true)
        expect(surface.classList.contains("cur-nwse")).toBe(false)
        // east edge midpoint image (600,400) == client (300,200) → horizontal resize
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 300, clientY: 200, bubbles: true }))
        await flushFrame()
        expect(surface.classList.contains("cur-ew")).toBe(true)
        // north edge midpoint image (400,200) == client (200,100) → vertical resize
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 200, clientY: 100, bubbles: true }))
        await flushFrame()
        expect(surface.classList.contains("cur-ns")).toBe(true)
        // south edge midpoint image (400,600) == client (200,300) → also vertical resize (the
        // "n" || "s" check's other operand)
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 200, clientY: 300, bubbles: true }))
        await flushFrame()
        expect(surface.classList.contains("cur-ns")).toBe(true)
        // west edge midpoint image (200,400) == client (100,200) → horizontal resize
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 100, clientY: 200, bubbles: true }))
        await flushFrame()
        expect(surface.classList.contains("cur-ew")).toBe(true)
        // interior (move) image (400,400) == client (200,200)
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 200, clientY: 200, bubbles: true }))
        await flushFrame()
        expect(surface.classList.contains("cur-move")).toBe(true)
        surface.dispatchEvent(new PointerEvent("pointerleave", { bubbles: true }))
        expect(surface.classList.contains("cur-move")).toBe(false)
    })

    it("resize flips past the anchor and clamps to the viewport", async () => {
        const { host, script } = setup()
        mount(script, roiManifest())
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        const box = shadowOf(host).querySelectorAll("rect")[0] as SVGRectElement
        // grab BR corner image (600,600)==client (300,300); anchor = TL (200,200)
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 300, clientY: 300, bubbles: true }))
        // drag PAST the TL anchor to image (100,100)==client (50,50): box flips, stays non-degenerate
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 50, clientY: 50, bubbles: true }))
        expect(box.getAttribute("x")).toBe("100")        // min(200, 100)
        expect(box.getAttribute("y")).toBe("100")
        expect(box.getAttribute("width")).toBe("100")    // |100 - 200|
        expect(box.getAttribute("height")).toBe("100")
        // drag beyond the viewport image (1400,1000)==client (700,500): clamps to (1200,800)
        // rAF-coalesced: the first move above already consumed this frame's immediate apply, so
        // this second move only lands once the trailing frame runs.
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 700, clientY: 500, bubbles: true }))
        await flushFrame()
        expect(box.getAttribute("x")).toBe("200")        // min(200, 1200)
        expect(box.getAttribute("width")).toBe("1000")   // |1200 - 200|
        expect(box.getAttribute("height")).toBe("600")   // |800 - 200|
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 700, clientY: 500, bubbles: true }))
    })

    it("re-grab works at the moved box position (hit-test tracks live geometry)", () => {
        // Regression for: after drag, box.g (live state) diverged from layer.geometry (static manifest
        // copy), so hitLayer hit-tested the original footprint and missed the moved box on re-grab.
        // Fix: box.g is now an alias for the manifest ROIGeometry, keeping them in sync.
        const { host, script } = setup()
        mount(script, roiManifest())
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        const box = shadow.querySelectorAll("rect")[0] as SVGRectElement
        // roiManifest: box at image [200,600]×[200,600], scaling=2 so client×2=image
        // First drag: grab interior at client(200,200)=image(400,400); move to client(300,200)=image(600,400)
        // ax = 400-200 = 200; new box.g.x = 600-200 = 400 → box now spans image x [400,800]
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 200, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 300, clientY: 200, bubbles: true }))
        expect(box.getAttribute("x")).toBe("400")
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 300, clientY: 200, bubbles: true }))
        // Second grab: client(350,200)=image(700,400) is INSIDE the moved box [400,800]×[200,600]
        // but OUTSIDE the original [200,600]×[200,600] — so hit only lands if live geometry is used
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 350, clientY: 200, bubbles: true }))
        // Move to client(400,200)=image(800,400); ax=700-400=300; new box.g.x=max(0,min(800,800-300))=500
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 400, clientY: 200, bubbles: true }))
        // Second drag registered → box moved again (x went from 400 to 500)
        expect(box.getAttribute("x")).toBe("500")
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 400, clientY: 200, bubbles: true }))
    })

    // Factory so each test gets a fresh geometry object — drag mutates geometry in-place.
    const boxSelectManifest = (): Manifest => ({
        width: 1200, height: 800, scaling: 2,
        transforms: { ax1: { xlims: [0, 10], ylims: [0, 100], xscale: "identity", yscale: "identity",
            viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false } },
        layers: [
            // three points (image px); box [200,600]×[200,600] encloses the first two
            { id: "pts", kind: "circles", geometry: [300, 300, 10, 500, 500, 10, 900, 700, 10],
                payloads: [{ i: 0 }, { i: 1 }, { i: 2 }], axis: "ax1", events: ["hover"], brush: "elements" },
            { id: "roi", kind: "roi", axis: "ax1", events: ["drag"], payloads: [],
                selects: "pts", geometry: { x: 200, y: 200, w: 400, h: 400, handle: 16 } },
        ],
    })

    it("a click on a selects target point commits nothing, and it shows no pointer cursor", () => {
        // Julia ships a `selects` target hover-only (build_manifest drops "click"): its field
        // holds what the box holds, so a point click can't replace the brushed selection.
        const { host, script } = setup()
        mount(script, boxSelectManifest())
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        let inputs = 0
        host.addEventListener("input", () => { inputs++ })
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 200, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 200, clientY: 200, bubbles: true }))
        // the click a browser fires after the drag's pointerup, which onClick swallows
        surface.dispatchEvent(new MouseEvent("click", { clientX: 200, clientY: 200, bubbles: true }))
        expect(inputs).toBe(1)
        const brushed = JSON.stringify((host as unknown as { value: unknown }).value)
        const sel = selChildren(shadow).map((el) => el.outerHTML)
        // pts[2] is image (900,700), outside the box [200,600]²: client (450,350).
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 450, clientY: 350, bubbles: true }))
        expect((shadow.querySelector(".masque-tip") as HTMLElement).textContent).not.toBe("") // hover still works
        expect(surface.classList.contains("hot")).toBe(false)
        surface.dispatchEvent(new MouseEvent("click", { clientX: 450, clientY: 350, bubbles: true }))
        expect(inputs).toBe(1)
        expect(JSON.stringify((host as unknown as { value: unknown }).value)).toBe(brushed)
        expect(selChildren(shadow).map((el) => el.outerHTML)).toEqual(sel)
    })

    it("a legend pick and a brush are separate fields: each click and release sets only its own", () => {
        const m = boxSelectManifest()
        // a legend entry at image [1080,1120]x[90,110], outside the box: client (550,50)
        m.layers.push({ id: "legend", kind: "rects", axis: "ax1", events: ["click", "hover"],
            geometry: [1100, 100, 40, 20], payloads: [{ name: "a" }], links: [["pts"]] })
        const { host, script } = setup()
        mount(script, m)
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        const value = () => (host as unknown as { value: Record<string, unknown> }).value
        const clickLegend = () => surface.dispatchEvent(new MouseEvent("click", { clientX: 550, clientY: 50, bubbles: true }))
        expect(value()).toEqual({ pts: null, roi: null, legend: null })
        clickLegend()
        expect(value()).toEqual({ pts: null, roi: null, legend: { layer: "legend", index: 0 } })
        expect(fadeKept(shadow)).toEqual(["pts:0", "pts:1", "pts:2"]) // the legend's series
        // release the box without moving: it brushes pts 0 and 1, and the legend keeps its pick
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 200, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 200, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new MouseEvent("click", { clientX: 200, clientY: 200, bubbles: true }))
        expect(value().pts).toEqual({ items: [{ layer: "pts", index: 0 }, { layer: "pts", index: 1 }] })
        expect(value().legend).toEqual({ layer: "legend", index: 0 })
        expect(value().roi).toMatchObject({ layer: "roi", index: 0 })
        // the union, each mark once: points 0 and 1 are held by both fields but kept once
        expect(fadeKept(shadow)).toEqual(["pts:0", "pts:1", "pts:2"])
        // a second legend click takes the legend's pick back; the brush stays
        clickLegend()
        expect(value().legend).toBeNull()
        expect(value().pts).toEqual({ items: [{ layer: "pts", index: 0 }, { layer: "pts", index: 1 }] })
        expect(fadeKept(shadow)).toEqual(["pts:0", "pts:1"])
    })

    it("box-select over points emits a Vector envelope of contained points + highlights them", () => {
        const { host, script } = setup()
        mount(script, boxSelectManifest())
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        let committed: { items: { layer: string; index: number }[] } | null = null
        let roi: unknown = null
        let inputs = 0
        host.addEventListener("input", () => {
            inputs++
            const v = (host as unknown as { value: { pts: typeof committed; roi: unknown } }).value
            committed = v.pts
            roi = v.roi
        })
        // grab the box interior (image 400,400 = client 200,200), release without moving → emit current enclosure
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 200, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 200, clientY: 200, bubbles: true }))
        // exact shape, not just index/layer: a selects-ROI item over an element (circles) target
        // carries no `payload` key on the wire (#109) — `.map`/`.every` above would still pass if
        // one crept back in.
        expect(committed!.items).toEqual([{ layer: "pts", index: 0 }, { layer: "pts", index: 1 }])
        // the same release commits the box's bounds under its own field, in that one "input" event
        expect(inputs).toBe(1)
        expect(roi).toMatchObject({ layer: "roi", index: 0 })
        expect((roi as { payload: { xmin: number; xmax: number } }).payload.xmin).toBeCloseTo(10 * 200 / 1200)
        expect((roi as { payload: { xmin: number; xmax: number } }).payload.xmax).toBeCloseTo(10 * 600 / 1200)
        // two persistent picks, kept by the fade; the third point fades
        expect(fadeKept(shadow)).toEqual(["pts:0", "pts:1"])
        expect(selChildren(shadow).length).toBe(0)
    })

    it("box-select with nothing enclosed emits an empty items envelope", () => {
        const { host, script } = setup()
        mount(script, boxSelectManifest())
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        const box = shadow.querySelectorAll("rect")[0] as SVGRectElement
        let committed: { items: unknown[] } | null = null
        host.addEventListener("input", () => {
            committed = (host as unknown as { value: { pts: { items: unknown[] } } }).value.pts
        })
        // move the box up so it encloses no point: grab interior, drag origin up-left out of the cluster
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 200, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 350, clientY: 50, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 350, clientY: 50, bubbles: true }))
        expect(box).toBeTruthy()
        expect(committed!.items).toEqual([])
    })

    it("corner-resize of a selects-ROI recomputes the selection", () => {
        const { host, script } = setup()
        mount(script, boxSelectManifest())
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        let committed: { items: { index: number }[] } | null = null
        host.addEventListener("input", () => { committed = (host as unknown as { value: { pts: typeof committed } }).value.pts })
        // grab the BR corner (image 600,600 = client 300,300; anchor = TL 200,200) and drag it out to
        // image (950,750) = client (475,375), enclosing all three points ([200,950]×[200,750])
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 300, clientY: 300, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 475, clientY: 375, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 475, clientY: 375, bubbles: true }))
        expect(committed!.items.map((e) => e.index)).toEqual([0, 1, 2])
        expect(fadeKept(shadow)).toEqual(["pts:0", "pts:1", "pts:2"])
    })

    it("box-select containing a single point emits a one-element envelope", () => {
        const { host, script } = setup()
        mount(script, boxSelectManifest())
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        let committed: { items: { index: number }[] } | null = null
        host.addEventListener("input", () => { committed = (host as unknown as { value: { pts: typeof committed } }).value.pts })
        // move the box origin to image (50,50) ([50,450]²) so only the first point (300,300) is inside
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 200, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 125, clientY: 125, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 125, clientY: 125, bubbles: true }))
        expect(committed!.items.map((e) => e.index)).toEqual([0])
        expect(fadeKept(shadow)).toEqual(["pts:0"])
    })

    it("a selects-ROI sweep over a keyboard-focused mark keeps the focus ring: the fade draws no stroke for it to thin", () => {
        // A closed mark's pick is drawn by the fade (fade.ts), not by a 2px selected stroke, so
        // the stale-ring reconciliation (#97) has nothing to protect here and the focus ring stays.
        const { host, script } = setup()
        mount(script, boxSelectManifest())
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        surface.focus()
        // ArrowRight focuses pts[0] (image 300,300) — manifest order puts "pts" before the
        // drag-only "roi" layer, which isn't in the focus list at all.
        surface.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }))
        const ring = hiChildren(shadow).length
        expect(ring).toBeGreaterThan(0)
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 200, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 200, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 200, clientY: 200, bubbles: true }))
        expect(fadeKept(shadow)).toEqual(["pts:0", "pts:1"])
        expect(selChildren(shadow).length).toBe(0)
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 5, clientY: 5, bubbles: true }))
        expect(hiChildren(shadow).length).toBe(ring) // the miss restores the focus ring
        expect(fadeKept(shadow)).toEqual(["pts:0", "pts:1"])
    })

    it("a selects-ROI drag onto a mark keeps it as a pick through the box's moves", async () => {
        const { host, script } = setup()
        mount(script, boxSelectManifest())
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        const at = (x: number, y: number, type: string) =>
            surface.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, bubbles: true, pointerId: 1 }))
        // pts[2] at image (900, 700) = client (450, 350), outside the initial box.
        at(450, 350, "pointermove")
        await flushFrame()
        expect(hiChildren(shadow).length).toBe(2)
        // Onto the ROI interior. The drag-hit branch starts the hover ring's leave.
        at(200, 200, "pointermove")
        // Grab the box and move it over pts[2]. The first drag move applies synchronously.
        at(200, 200, "pointerdown")
        at(450, 300, "pointermove")
        expect(fadeKept(shadow)).toEqual(["pts:2"])
        await new Promise((r) => setTimeout(r, MOTION_MS + 40))
        expect(hiChildren(shadow).length).toBe(0) // the hover ring left with the pointer
        expect(fadeKept(shadow)).toEqual(["pts:2"])
    })

    // Factory so each test gets a fresh geometry object — drag mutates geometry in-place.
    const gridSelectManifest = (): Manifest => ({
        width: 1200, height: 800, scaling: 2,
        transforms: { ax1: { xlims: [0, 10], ylims: [0, 100], xscale: "identity", yscale: "identity",
            viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false } },
        layers: [
            { id: "img", kind: "grid", axis: "ax1", events: ["hover"], payloads: [], brush: "grid",
                geometry: { xedges: [0, 200, 400, 600], yedges: [0, 200, 400, 600], ncols: 3, nrows: 3 } },
            { id: "roi", kind: "roi", axis: "ax1", events: ["drag"], payloads: [],
                selects: "img", geometry: { x: 100, y: 100, w: 300, h: 300, handle: 16 } },
        ],
    })

    it("box-select over a grid emits a single region (cell indices + data bounds)", () => {
        const { host, script } = setup()
        mount(script, gridSelectManifest())
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        let committed: { items: { layer: string; index: number; payload: Record<string, number> }[] } | null = null
        host.addEventListener("input", () => {
            committed = (host as unknown as { value: { img: typeof committed } }).value.img
        })
        // box is image [100,400]×[100,400]; grab interior (image 250,250 = client 125,125), release
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 125, clientY: 125, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 125, clientY: 125, bubbles: true }))
        expect(committed!.items.length).toBe(1)
        const r = committed!.items[0].payload
        expect([r.i0, r.i1, r.j0, r.j1]).toEqual([0, 1, 0, 1])    // cells covered by [100,400]
        expect(r.xmin).toBeCloseTo(10 * 100 / 1200)
        expect(r.xmax).toBeCloseTo(10 * 400 / 1200)
        expect(r.ymin).toBeCloseTo(50)                            // image y 400 → 100*(1-400/800)
        expect(r.ymax).toBeCloseTo(87.5)                          // image y 100 → 100*(1-100/800)
    })

    it("a click on the brushed grid outside the box commits nothing — the grid's field holds the brush", () => {
        // Julia ships a `selects` target grid hover-only (build_manifest drops "click"), so a
        // cell click can't replace the brushed GridWindowEvent with a GridCellEvent.
        const { host, script } = setup()
        mount(script, gridSelectManifest())
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        let inputs = 0
        host.addEventListener("input", () => { inputs++ })
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 125, clientY: 125, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 125, clientY: 125, bubbles: true }))
        // the click a browser fires after the drag's pointerup, which onClick swallows
        surface.dispatchEvent(new MouseEvent("click", { clientX: 125, clientY: 125, bubbles: true }))
        expect(inputs).toBe(1)
        const brushed = JSON.stringify((host as unknown as { value: unknown }).value)
        const sel = selChildren(shadow).map((el) => el.outerHTML)
        // Cell (2,2) is image [400,600]², outside the box [100,400]²: client (250,250).
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 250, clientY: 250, bubbles: true }))
        surface.dispatchEvent(new MouseEvent("click", { clientX: 250, clientY: 250, bubbles: true }))
        expect(inputs).toBe(1)
        expect(JSON.stringify((host as unknown as { value: unknown }).value)).toBe(brushed)
        expect(selChildren(shadow).map((el) => el.outerHTML)).toEqual(sel)
    })

    it("the grid cell-block selection rect is fill-only (no stroke) — the ROI box is the outline", () => {
        // Regression: the cell-block rect used to draw the ordinary closed-selection stroke,
        // which sat right next to the ROI's own outline and read as two overlapping boxes with
        // parallel edges (docs gallery `image_widget`: RectInteractable(grid=...) + ROI selects).
        const { host, script } = setup()
        mount(script, gridSelectManifest())
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 125, clientY: 125, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 125, clientY: 125, bubbles: true }))
        // No explicit style.stroke on this layer, and a rectfill only ever gets a fill shape —
        // no edge shape at all, so it can't double the ROI box's own outline.
        const el = fillSelGroup(shadowOf(host)).firstElementChild as SVGElement
        expect(el.tagName.toLowerCase()).toBe("rect")
        expect(el.classList.contains("masque-hi")).toBe(true)
        expect(el.classList.contains("masque-fillshape")).toBe(true)
        expect(el.getAttribute("fill")).toBeNull()
        expect(el.getAttribute("stroke")).toBeNull()
        expect(edgeSelGroup(shadowOf(host)).children.length).toBe(0)
    })
})

// #97's timer contract, under drawHi/clearHi/drawSelection directly. The mount test above is the
// user path; these two lock the neighbours that path does not reach.
describe("hover leave key while a selection is drawn", () => {
    const layer: HitLayer = {
        id: "pts", kind: "circles", geometry: [], payloads: [], axis: "ax1", events: ["hover", "click"],
    }
    const hit = (index: number): Hit => ({ layer, index, geom_: ["circle", 10 + index, 10, 5] })
    const groups = (): HiGroups & HiSet => {
        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg")
        const fill_ = document.createElementNS("http://www.w3.org/2000/svg", "g")
        const edge_ = document.createElementNS("http://www.w3.org/2000/svg", "g")
        const plain_ = document.createElementNS("http://www.w3.org/2000/svg", "g")
        svg.append(fill_, edge_, plain_)
        document.body.append(svg)
        return { fill_, edge_, plain_, ...oneHome({ fill_, edge_, plain_ }) }
    }
    const count = (g: HiGroups) => g.fill_.children.length + g.edge_.children.length + g.plain_.children.length

    it("a leave whose key is absent from the new selection still fades out on its own", async () => {
        const state = createOverlayState()
        const hi = groups()
        const sel = groups()
        drawHi(state, hi, hit(2))
        clearHi(state, hi, true)
        drawSelection(state, sel, [hit(0)], hi)
        expect(hi.edge_.firstElementChild!.classList.contains("masque-leave")).toBe(true)
        expect(count(sel)).toBeGreaterThan(0)
        await new Promise((r) => setTimeout(r, MOTION_MS + 40))
        expect(count(hi)).toBe(0)
        expect(state.hiKey_).toBeNull()
        expect(count(sel)).toBeGreaterThan(0)
    })

    it("re-hovering the same mark during the leave replaces the ring, and the old timer does not remove it", async () => {
        const state = createOverlayState()
        const hi = groups()
        drawHi(state, hi, hit(2))
        clearHi(state, hi, true)
        drawHi(state, hi, hit(2))
        const edge = hi.edge_.firstElementChild as SVGElement
        expect(edge.classList.contains("masque-leave")).toBe(false)
        expect(edge.classList.contains("masque-enter")).toBe(true)
        expect(state.hiKey_).toBe("pts:2")
        await new Promise((r) => setTimeout(r, MOTION_MS + 40))
        expect(hi.edge_.firstElementChild).toBe(edge)
        expect(state.hiKey_).toBe("pts:2")
    })
})

// Pointer events: capture-driven drag lifecycle (issue: overlay pointer events / capture / rAF-coalesced drag).
describe("pointer capture, cancel, and coalesced drag release", () => {
    const thresholdManifest = (): Manifest => ({
        width: 1200, height: 800, scaling: 2,
        transforms: { ax1: { xlims: [0, 10], ylims: [0, 100], xscale: "identity", yscale: "identity",
            viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false } },
        layers: [{ id: "thr", kind: "threshold", axis: "ax1", events: ["drag"], payloads: [],
            geometry: { orientation: "h", pos: 400, span: [0, 1200] } }],
    })

    it("pointerdown on a draggable target sets pointer capture; release drops it", () => {
        const { host, script } = setup()
        mount(script, thresholdManifest())
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 300, clientY: 200, bubbles: true }))
        expect(surface.hasPointerCapture(0)).toBe(true)
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 300, clientY: 300, bubbles: true }))
        expect(surface.hasPointerCapture(0)).toBe(false)
    })

    it("pointerup after a drag clears the hover cursor and threshold-hover chrome, not just pointer capture", () => {
        const { host, script } = setup()
        mount(script, thresholdManifest())
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        const line = shadow.querySelector(".masque-threshold-line") as SVGLineElement
        // establish the hover chrome the drag will inherit — onDown alone never sets it
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 300, clientY: 200, bubbles: true }))
        expect(surface.classList.contains("cur-ns")).toBe(true)
        expect(line.classList.contains("hovered")).toBe(true)
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 300, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 300, clientY: 300, bubbles: true }))
        expect(surface.classList.contains("cur-ns")).toBe(false)
        expect(line.classList.contains("hovered")).toBe(false)
    })

    it("a throwing setPointerCapture (real Chromium: InvalidPointerId for a non-active pointerId) does not abort onDown", () => {
        // Live-verify finding: Chromium's setPointerCapture throws InvalidPointerId for a
        // pointerId the UA doesn't consider active (happy-dom's is a bare Set.add and never
        // throws, so this has to be forced here). A DOM listener's thrown exception is swallowed
        // by dispatchEvent itself (spec behavior, reproduced by happy-dom above) — so `threw`
        // can't distinguish an aborted onDown from a completed one. `e.preventDefault()` runs
        // AFTER setPointerCapture in onDown, so `defaultPrevented` is the signal: false means
        // onDown returned early at the throw, before reaching preventDefault.
        const { host, script } = setup()
        mount(script, thresholdManifest())
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        surface.setPointerCapture = () => {
            throw new DOMException("No active pointer with the given id is found.", "InvalidPointerId")
        }
        const down = new PointerEvent("pointerdown", { clientX: 300, clientY: 200, bubbles: true, cancelable: true })
        surface.dispatchEvent(down)
        expect(down.defaultPrevented).toBe(true)
        expect(surface.classList.contains("grabbing")).toBe(true)
        // the drag still commits normally on release, despite never having real capture
        let committed: { layer: string } | null = null
        host.addEventListener("input", () => {
            committed = (host as unknown as { value: { thr: typeof committed } }).value.thr
        })
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 300, clientY: 300, bubbles: true }))
        expect(committed).toMatchObject({ layer: "thr" })
    })

    it("pointercancel mid-drag ends the drag cleanly: no commit, capture released, cursor unstuck", () => {
        const { host, script } = setup()
        mount(script, thresholdManifest())
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        const line = shadow.querySelector(".masque-threshold-line") as SVGLineElement
        let fired = false
        host.addEventListener("input", () => { fired = true })
        // establish the hover chrome the drag will inherit — onDown alone never sets it
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 300, clientY: 200, bubbles: true }))
        expect(surface.classList.contains("cur-ns")).toBe(true)
        expect(line.classList.contains("hovered")).toBe(true)
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 300, clientY: 200, bubbles: true }))
        expect(surface.classList.contains("grabbing")).toBe(true)
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 300, clientY: 300, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointercancel", { bubbles: true }))
        expect(fired).toBe(false)                                  // cancel discards, it does not commit
        expect(surface.classList.contains("grabbing")).toBe(false) // cursor is not left stuck
        expect(surface.classList.contains("cur-ns")).toBe(false)   // nor the drag-target resize cursor
        expect(line.classList.contains("hovered")).toBe(false)     // nor the threshold hover-thicken
        expect(surface.hasPointerCapture(0)).toBe(false)
        // a stray pointerup arriving after cancel must not resurrect the drag or commit late
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 300, clientY: 300, bubbles: true }))
        expect(fired).toBe(false)
    })

    it("lostpointercapture mid-drag resets state as a safety net (capture taken away some other way)", () => {
        const { host, script } = setup()
        mount(script, thresholdManifest())
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        const line = shadow.querySelector(".masque-threshold-line") as SVGLineElement
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 300, clientY: 200, bubbles: true }))
        expect(surface.classList.contains("cur-ns")).toBe(true)
        expect(line.classList.contains("hovered")).toBe(true)
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 300, clientY: 200, bubbles: true }))
        expect(surface.classList.contains("grabbing")).toBe(true)
        surface.dispatchEvent(new PointerEvent("lostpointercapture", { bubbles: true }))
        expect(surface.classList.contains("grabbing")).toBe(false)
        expect(surface.classList.contains("cur-ns")).toBe(false)
        expect(line.classList.contains("hovered")).toBe(false)
        // the drag is gone — a plain pointerup now must not commit
        let fired = false
        host.addEventListener("input", () => { fired = true })
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 300, clientY: 200, bubbles: true }))
        expect(fired).toBe(false)
    })

    it("applies the last move on pointerup even when its rAF frame never ran (not a dropped frame)", () => {
        const { host, script } = setup()
        mount(script, roiManifest())
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        const box = shadow.querySelectorAll("rect")[0] as SVGRectElement
        let committed: { payload: { xmin: number; xmax: number } } | null = null
        host.addEventListener("input", () => {
            committed = (host as unknown as { value: { roi: typeof committed } }).value.roi
        })
        // grab the box interior: client(200,200) = image(400,400); box at [200,600]² → ax=ay=200
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 200, clientY: 200, bubbles: true }))
        // move 1 applies synchronously (queueDrag's immediate apply) and schedules a trailing frame
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 220, clientY: 200, bubbles: true }))
        expect(box.getAttribute("x")).toBe("240") // image x 440 - ax 200
        // move 2 arrives before that frame runs — coalesced, NOT applied yet
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 300, clientY: 200, bubbles: true }))
        expect(box.getAttribute("x")).toBe("240") // still move 1's position — move 2 is pending
        // release at move 2's position with no requestAnimationFrame flush in between
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 300, clientY: 200, bubbles: true }))
        expect(box.getAttribute("x")).toBe("400") // image x 600 - ax 200: release point, not the dropped frame
        expect(committed).not.toBeNull()
        expect(committed!.payload.xmax).toBeCloseTo(10 * 800 / 1200) // box right edge at image x 800
    })

    it("touch tap (no hover, pointerType touch) still round-trips a click via the normal click event", () => {
        const { host, script } = setup()
        mount(script, manifest) // click/hover circles layer, no drag
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        let fired = false
        host.addEventListener("input", () => { fired = true })
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 300, clientY: 200, bubbles: true, pointerType: "touch" }))
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 300, clientY: 200, bubbles: true, pointerType: "touch" }))
        surface.dispatchEvent(new MouseEvent("click", { clientX: 300, clientY: 200, bubbles: true }))
        expect(fired).toBe(true)
    })

    it("a surface with a drag layer lets a finger scroll the page but not zoom it (#530)", () => {
        const hover = setup()
        mount(hover.script, manifest) // click/hover circles layer, no drag layer
        const hoverSurface = shadowOf(hover.host).querySelector(".surface") as HTMLElement
        expect(hoverSurface.style.touchAction).toBe("") // the browser's own

        const drag = setup()
        mount(drag.script, thresholdManifest())
        const dragSurface = shadowOf(drag.host).querySelector(".surface") as HTMLElement
        expect(dragSurface.style.touchAction).toBe("pan-x pan-y")
    })

    it("a second pointer's move/up cannot hijack a drag it didn't start", () => {
        const { host, script } = setup()
        mount(script, thresholdManifest())
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        let committed: { payload: number } | null = null
        host.addEventListener("input", () => {
            committed = (host as unknown as { value: { thr: typeof committed } }).value.thr
        })
        // pointer 0 starts the drag
        surface.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 0, clientX: 300, clientY: 200, bubbles: true }))
        // pointer 1 (a second touch) arrives mid-drag: onDown's `if (drag) return` ignores its
        // down, but its move/up must not steer or end pointer 0's drag either
        surface.dispatchEvent(new PointerEvent("pointermove", { pointerId: 1, clientX: 900, clientY: 700, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1, clientX: 900, clientY: 700, bubbles: true }))
        expect(committed).toBeNull()                               // pointer 1's up did not commit
        expect(surface.classList.contains("grabbing")).toBe(true)  // pointer 0's drag is still live
        expect(surface.hasPointerCapture(0)).toBe(true)
        // pointer 0 moves and releases — its own drag commits normally
        surface.dispatchEvent(new PointerEvent("pointermove", { pointerId: 0, clientX: 300, clientY: 300, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointerup", { pointerId: 0, clientX: 300, clientY: 300, bubbles: true }))
        expect(committed).not.toBeNull()
        expect(surface.classList.contains("grabbing")).toBe(false)
    })

    it("a second pointer's cancel cannot end a drag it didn't start", () => {
        const { host, script } = setup()
        mount(script, thresholdManifest())
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        surface.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 0, clientX: 300, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointercancel", { pointerId: 1, bubbles: true }))
        expect(surface.classList.contains("grabbing")).toBe(true) // pointer 0's drag survives pointer 1's cancel
        surface.dispatchEvent(new PointerEvent("pointercancel", { pointerId: 0, bubbles: true }))
        expect(surface.classList.contains("grabbing")).toBe(false)
    })

    it("pointerleave resets a drag left uncaptured (tryCapture's fallback path)", () => {
        const { host, script } = setup()
        mount(script, thresholdManifest())
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        // Force the same uncaptured fallback as the InvalidPointerId test above: onDown proceeds
        // on drag/"grabbing" state alone, with no real capture granted.
        surface.setPointerCapture = () => {
            throw new DOMException("No active pointer with the given id is found.", "InvalidPointerId")
        }
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 300, clientY: 200, bubbles: true }))
        expect(surface.classList.contains("grabbing")).toBe(true)
        expect(surface.hasPointerCapture(0)).toBe(false) // no real capture — the fallback path
        // Without real capture, a pointer leaving the surface mid-drag fires pointerleave (capture
        // would otherwise suppress it) — the drag must not strand "grabbing" here.
        surface.dispatchEvent(new PointerEvent("pointerleave", { bubbles: true }))
        expect(surface.classList.contains("grabbing")).toBe(false)
        let fired = false
        host.addEventListener("input", () => { fired = true })
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 300, clientY: 300, bubbles: true }))
        expect(fired).toBe(false) // the drag is gone — a later pointerup must not commit
    })

    it("tooltip carries role=tooltip and aria-hidden tracks its visibility", () => {
        const { host, script } = setup()
        mount(script, manifest)
        const shadow = shadowOf(host)
        const tip = shadow.querySelector(".masque-tip") as HTMLElement
        expect(tip.getAttribute("role")).toBe("tooltip")
        expect(tip.getAttribute("aria-hidden")).toBe("true")
        const surface = shadow.querySelector(".surface") as HTMLElement
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 300, clientY: 200, bubbles: true }))
        expect(tip.getAttribute("aria-hidden")).toBe("false")
        surface.dispatchEvent(new PointerEvent("pointerleave", { bubbles: true }))
        expect(tip.getAttribute("aria-hidden")).toBe("true")
    })
})

// happy-dom does not retarget hit-tests.
describe("right-click passes through to the base image", () => {
    const dragManifests = (): { name: string; manifest: Manifest; x: number; y: number }[] => [
        { name: "threshold", x: 300, y: 200, manifest: {
            width: 1200, height: 800, scaling: 2,
            transforms: { ax1: { xlims: [0, 10], ylims: [0, 100], xscale: "identity", yscale: "identity",
                viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false } },
            layers: [{ id: "thr", kind: "threshold", axis: "ax1", events: ["drag"], payloads: [],
                geometry: { orientation: "h", pos: 400, span: [0, 1200] } }],
        } },
        { name: "roi", x: 200, y: 200, manifest: roiManifest() },
        { name: "view", x: 100, y: 200, manifest: {
            width: 1200, height: 800, scaling: 2,
            transforms: { ax1: { xlims: [0, 10], ylims: [0, 100], xscale: "identity", yscale: "identity",
                viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false } },
            layers: [{ id: "view", kind: "view", axis: "ax1", events: ["drag"], payloads: [],
                geometry: { x: 0, y: 0, w: 1200, h: 800, mode: "pan" } }],
        } },
    ]

    const rightDown = (surface: HTMLElement, x: number, y: number, init: PointerEventInit = {}) => {
        const down = new PointerEvent("pointerdown", {
            button: 2, buttons: 2, pointerId: 4, clientX: x, clientY: y,
            bubbles: true, cancelable: true, ...init,
        })
        surface.dispatchEvent(down)
        return down
    }

    const flushMenu = async () => {
        window.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))
        await new Promise((r) => setTimeout(r, 0))
    }

    // WebKit builds the native menu from a hit test made after the contextmenu dispatch and
    // its microtasks, so the surface must still let the press through then.
    it("keeps the surface click-through until a task after the contextmenu event", async () => {
        const spec = dragManifests()[0]
        const { script } = setup()
        mount(script, spec.manifest)
        const surface = shadowOf(script.parentElement as HTMLElement).querySelector(".surface") as HTMLElement
        rightDown(surface, spec.x, spec.y)
        window.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))
        await Promise.resolve()
        await Promise.resolve()
        expect(surface.classList.contains("passthrough")).toBe(true)
        await new Promise((r) => setTimeout(r, 0))
        expect(surface.classList.contains("passthrough")).toBe(false)
    })

    it("styles .passthrough as pointer-events none", () => {
        const { host, script } = setup()
        mount(script, manifest)
        const css = shadowOf(host).querySelector("style")!.textContent!
        expect(css).toContain(".surface.passthrough { pointer-events: none; }")
    })

    it.each(["threshold", "roi", "view"])("right-button pointerdown does not drag or capture on %s", async (name) => {
        const spec = dragManifests().find((s) => s.name === name)!
        const { host, script } = setup()
        mount(script, spec.manifest)
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        let fired = false
        host.addEventListener("input", () => { fired = true })
        const down = rightDown(surface, spec.x, spec.y)
        expect(down.defaultPrevented).toBe(false)
        expect(surface.classList.contains("passthrough")).toBe(true)
        expect(surface.classList.contains("grabbing")).toBe(false)
        expect(surface.hasPointerCapture(4)).toBe(false)
        surface.dispatchEvent(new PointerEvent("pointermove", { pointerId: 4, button: 2, clientX: spec.x + 40, clientY: spec.y + 30, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointerup", { pointerId: 4, button: 2, clientX: spec.x + 40, clientY: spec.y + 30, bubbles: true }))
        expect(fired).toBe(false)
        expect(surface.classList.contains("grabbing")).toBe(false)
        await flushMenu()
        expect(surface.classList.contains("passthrough")).toBe(false)
    })

    it("shift+right-click does not start a view drag", async () => {
        const spec = dragManifests().find((s) => s.name === "view")!
        const { host, script } = setup()
        mount(script, spec.manifest)
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        const down = rightDown(surface, spec.x, spec.y, { shiftKey: true })
        expect(down.defaultPrevented).toBe(false)
        expect(surface.classList.contains("grabbing")).toBe(false)
        expect(surface.classList.contains("passthrough")).toBe(true)
        await flushMenu()
    })

    it("middle-button pointerdown does not drag and does not drop hit-testing", () => {
        const spec = dragManifests()[0]
        const { host, script } = setup()
        mount(script, spec.manifest)
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        const down = new PointerEvent("pointerdown", {
            button: 1, buttons: 4, pointerId: 4, clientX: spec.x, clientY: spec.y, bubbles: true, cancelable: true,
        })
        surface.dispatchEvent(down)
        expect(down.defaultPrevented).toBe(false)
        expect(surface.classList.contains("passthrough")).toBe(false)
        expect(surface.classList.contains("grabbing")).toBe(false)
        expect(surface.hasPointerCapture(4)).toBe(false)
    })

    it("restores hit-testing on pointerup when no contextmenu follows", async () => {
        const spec = dragManifests()[0]
        const { script } = setup()
        mount(script, spec.manifest)
        const surface = shadowOf(script.parentElement as HTMLElement).querySelector(".surface") as HTMLElement
        rightDown(surface, spec.x, spec.y)
        expect(surface.classList.contains("passthrough")).toBe(true)
        window.dispatchEvent(new PointerEvent("pointerup", { pointerId: 4, button: 2, bubbles: true }))
        await new Promise((r) => setTimeout(r, 0))
        expect(surface.classList.contains("passthrough")).toBe(false)
    })

    it("restores hit-testing on pointercancel", () => {
        const spec = dragManifests()[0]
        const { script } = setup()
        mount(script, spec.manifest)
        const surface = shadowOf(script.parentElement as HTMLElement).querySelector(".surface") as HTMLElement
        rightDown(surface, spec.x, spec.y)
        expect(surface.classList.contains("passthrough")).toBe(true)
        window.dispatchEvent(new PointerEvent("pointercancel", { pointerId: 4, bubbles: true }))
        expect(surface.classList.contains("passthrough")).toBe(false)
    })

    it("restores hit-testing when neither menu nor pointerup arrives", () => {
        const spec = dragManifests()[0]
        const { script } = setup()
        mount(script, spec.manifest)
        const surface = shadowOf(script.parentElement as HTMLElement).querySelector(".surface") as HTMLElement
        vi.useFakeTimers()
        try {
            rightDown(surface, spec.x, spec.y)
            expect(surface.classList.contains("passthrough")).toBe(true)
            vi.advanceTimersByTime(999)
            expect(surface.classList.contains("passthrough")).toBe(true)
            vi.advanceTimersByTime(1)
            expect(surface.classList.contains("passthrough")).toBe(false)
        } finally {
            vi.useRealTimers()
        }
    })

    it("a left click still round-trips after the menu gesture", async () => {
        const { host, script } = setup()
        mount(script, manifest)
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        rightDown(surface, 300, 200)
        await flushMenu()
        let fired = false
        host.addEventListener("input", () => { fired = true })
        surface.dispatchEvent(new MouseEvent("click", { clientX: 300, clientY: 200, bubbles: true }))
        expect(fired).toBe(true)
        expect((host as unknown as { value: unknown }).value).toEqual({ pts: { layer: "pts", index: 0 } })
    })

    it("ctrl-click on a non-Apple platform still starts a drag", () => {
        const spec = dragManifests()[0]
        const { script } = setup()
        mount(script, spec.manifest)
        const surface = shadowOf(script.parentElement as HTMLElement).querySelector(".surface") as HTMLElement
        const down = new PointerEvent("pointerdown", {
            button: 0, buttons: 1, ctrlKey: true, clientX: spec.x, clientY: spec.y, bubbles: true, cancelable: true,
        })
        surface.dispatchEvent(down)
        expect(down.defaultPrevented).toBe(true)
        expect(surface.classList.contains("grabbing")).toBe(true)
        expect(surface.classList.contains("passthrough")).toBe(false)
    })

    it("Mac ctrl-click passes through instead of dragging", async () => {
        const nav = navigator as Navigator & { userAgentData?: { platform?: string } }
        const prev = nav.userAgentData
        Object.defineProperty(navigator, "userAgentData", { configurable: true, value: { platform: "macOS" } })
        try {
            const spec = dragManifests()[0]
            const { host, script } = setup()
            const scaling = spec.manifest.scaling
            mount(script, {
                ...spec.manifest,
                layers: [
                    ...spec.manifest.layers,
                    { id: "pts", kind: "circles", axis: "ax1", events: ["click"], payloads: [{ i: 0 }],
                        geometry: [spec.x * scaling, spec.y * scaling, 20] },
                ],
            })
            const surface = shadowOf(host).querySelector(".surface") as HTMLElement
            let fired = false
            host.addEventListener("input", () => { fired = true })
            const down = new PointerEvent("pointerdown", {
                button: 0, buttons: 1, ctrlKey: true, pointerId: 4,
                clientX: spec.x, clientY: spec.y, bubbles: true, cancelable: true,
            })
            surface.dispatchEvent(down)
            expect(down.defaultPrevented).toBe(false)
            expect(surface.classList.contains("passthrough")).toBe(true)
            expect(surface.classList.contains("grabbing")).toBe(false)
            expect(surface.hasPointerCapture(4)).toBe(false)
            await flushMenu()
            expect(surface.classList.contains("passthrough")).toBe(false)
            surface.dispatchEvent(new MouseEvent("click", {
                button: 0, ctrlKey: true, clientX: spec.x, clientY: spec.y, bubbles: true,
            }))
            expect(fired).toBe(false)
            surface.dispatchEvent(new MouseEvent("click", {
                button: 0, clientX: spec.x, clientY: spec.y, bubbles: true,
            }))
            expect(fired).toBe(true)
        } finally {
            if (prev === undefined) delete nav.userAgentData
            else Object.defineProperty(navigator, "userAgentData", { configurable: true, value: prev })
        }
    })
})

// M2.3 tooltip glue in showTip: tipStyle application + the template / auto-table / suppress branches.
// (template.test.ts covers the escape/format logic in isolation; this locks the mount-level wiring.)
describe("tooltips (mount/showTip)", () => {
    // one circles layer at image-px (600,400) r=20 — hovered at client (300,200) since scale = 2
    const tipManifest = (extra: Partial<HitLayer>, tipStyle?: Record<string, string>): Manifest => ({
        width: 1200, height: 800, scaling: 2, transforms: {},
        layers: [{ id: "pts", kind: "circles", geometry: [600, 400, 20], payloads: [{ name: "Tokyo" }], axis: "ax1", events: ["click", "hover"], ...extra }],
        ...(tipStyle ? { tipStyle } : {}),
    })
    const hoverMarker = (shadow: ShadowRoot) =>
        (shadow.querySelector(".surface") as HTMLElement)
            .dispatchEvent(new PointerEvent("pointermove", { clientX: 300, clientY: 200, bubbles: true }))

    it("a second hide before the first's flip-class cleanup fires replaces the pending timer, not stacks it", async () => {
        // hideTip schedules a delayed removal of flip-y (so a fast re-show doesn't visibly
        // flash the caret back to its default side). Leaving twice in quick succession — e.g. the
        // pointer re-enters and leaves again before the first timer fires — must clear the stale
        // timer rather than let it fire later and race the second hide's own cleanup.
        const { host, script } = setup()
        mount(script, tipManifest({ template: ["<b>", { f: "name" }, "</b>"] }))
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        const tip = shadow.querySelector(".masque-tip") as HTMLElement
        hoverMarker(shadow)
        expect(tip.classList.contains("show")).toBe(true)
        surface.dispatchEvent(new PointerEvent("pointerleave", { bubbles: true }))
        expect(tip.classList.contains("show")).toBe(false)
        // second leave before MOTION_MS elapses — must replace, not duplicate, the pending timer
        surface.dispatchEvent(new PointerEvent("pointerleave", { bubbles: true }))
        await new Promise((r) => setTimeout(r, 150))
        expect(tip.classList.contains("flip-y")).toBe(false)
    })

    it("applies tipStyle custom properties to the shadow host", () => {
        const { host, script } = setup()
        mount(script, tipManifest({}, { "--masque-tip-bg": "rgb(1,2,3)" }))
        expect((host.lastElementChild as HTMLElement).style.getPropertyValue("--masque-tip-bg")).toBe("rgb(1,2,3)")
    })

    it("applies the manifest's background as --masque-fig-bg on the shadow host", () => {
        const { host, script } = setup()
        mount(script, { ...tipManifest({}), background: "rgb(30,30,30)" })
        expect((host.lastElementChild as HTMLElement).style.getPropertyValue("--masque-fig-bg")).toBe("rgb(30,30,30)")
    })

    it("picks chrome grey from the figure's own background; fill source is theme-independent", () => {
        const { host: lightHost, script: lightScript } = setup()
        mount(lightScript, { ...tipManifest({}), background: "rgb(255,255,255)" })
        const lightStyle = (lightHost.lastElementChild as HTMLElement).style
        expect(lightStyle.getPropertyValue("--masque-chrome")).toBe("#7a7a7a")
        expect(lightStyle.getPropertyValue("--masque-hi-fill")).toBe("#141414")
        expect(lightStyle.getPropertyValue("--masque-hi-blend")).toBe("")
        expect(lightStyle.getPropertyValue("--masque-hi-line-hover")).toBe("")
        expect(lightStyle.getPropertyValue("--masque-hi-line-sel")).toBe("")

        const { host: darkHost, script: darkScript } = setup()
        mount(darkScript, { ...tipManifest({}), background: "rgb(38,38,38)" })
        const darkStyle = (darkHost.lastElementChild as HTMLElement).style
        expect(darkStyle.getPropertyValue("--masque-chrome")).toBe("#c8c8c8")
        expect(darkStyle.getPropertyValue("--masque-hi-fill")).toBe("#141414")

        const { host: bareHost, script: bareScript } = setup()
        mount(bareScript, { ...tipManifest({}) })
        expect((bareHost.lastElementChild as HTMLElement).style.getPropertyValue("--masque-chrome")).toBe("#7a7a7a")
    })

    it("mounts three coordinate-identical top-level svgs, fill/edge/plain in paint order", () => {
        const { host, script } = setup()
        mount(script, { ...tipManifest({}) })
        const shadow = (host.lastElementChild as HTMLElement).shadowRoot!
        const svgs = [...shadow.querySelectorAll("svg")]
        expect(svgs.length).toBe(3)
        expect(svgs[0].classList.contains("masque-fill")).toBe(true)
        expect(svgs[1].classList.contains("masque-edge")).toBe(true)
        expect(svgs[2].classList.contains("masque-plain")).toBe(true)
        for (const svg of svgs) {
            expect(svg.getAttribute("viewBox")).toBe(svgs[0].getAttribute("viewBox"))
            expect(svg.querySelector("g.sel")).toBeTruthy()
            expect(svg.querySelector("g.hi")).toBeTruthy()
        }
    })

    it("sets --masque-mark-border from the hovered element's colors, and clears it on an uncolored one", async () => {
        const { host, script } = setup()
        // two circles, side by side: "colored" carries a uniform accent colour, "plain" doesn't
        const twoLayerManifest: Manifest = {
            width: 1200, height: 800, scaling: 2, transforms: {},
            layers: [
                { id: "colored", kind: "circles", geometry: [600, 400, 20], payloads: [{ name: "a" }], axis: "ax1", events: ["hover"], colors: "rgb(9,9,9)" },
                { id: "plain", kind: "circles", geometry: [900, 400, 20], payloads: [{ name: "b" }], axis: "ax1", events: ["hover"] },
            ],
        }
        mount(script, twoLayerManifest)
        const shadow = shadowOf(host)
        const tip = shadow.querySelector(".masque-tip") as HTMLElement
        const surface = shadow.querySelector(".surface") as HTMLElement
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 300, clientY: 200, bubbles: true }))
        expect(tip.style.getPropertyValue("--masque-mark-border")).toBe("3px solid rgb(9,9,9)")
        // width-only twin the caret rule subtracts (mount.ts): the ::before is positioned off the
        // padding box, so a 3px accent would otherwise push the apex 2px right of the anchor
        expect(tip.style.getPropertyValue("--masque-mark-border-w")).toBe("3px")
        await flushFrame() // onMove rAF-coalesces; the pending move above must land before the next one
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 450, clientY: 200, bubbles: true }))
        expect(tip.style.getPropertyValue("--masque-mark-border")).toBe("")
        expect(tip.style.getPropertyValue("--masque-mark-border-w")).toBe("")
    })

    it("caret rule backs the accent border width out of --masque-caret-x", () => {
        const { host, script } = setup()
        mount(script, manifest)
        const css = shadowOf(host).querySelector("style")!.textContent ?? ""
        expect(css).toMatch(/\.masque-tip::before\s*\{[^}]*var\(--masque-mark-border-w, 1px\)/)
    })

    it("resolves a palette+index colors field per element", async () => {
        const { host, script } = setup()
        const palettedManifest: Manifest = {
            width: 1200, height: 800, scaling: 2, transforms: {},
            layers: [{
                id: "pts", kind: "circles", axis: "ax1", events: ["hover"],
                geometry: [600, 400, 20, 900, 400, 20],
                payloads: [{ name: "a" }, { name: "b" }],
                colors: { palette: ["rgb(1,1,1)", "rgb(2,2,2)"], index: [1, 0] },
            }],
        }
        mount(script, palettedManifest)
        const shadow = shadowOf(host)
        const tip = shadow.querySelector(".masque-tip") as HTMLElement
        const surface = shadow.querySelector(".surface") as HTMLElement
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 300, clientY: 200, bubbles: true }))
        expect(tip.style.getPropertyValue("--masque-mark-border")).toBe("3px solid rgb(2,2,2)")
        await flushFrame()
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 450, clientY: 200, bubbles: true }))
        expect(tip.style.getPropertyValue("--masque-mark-border")).toBe("3px solid rgb(1,1,1)")
    })

    it("renders a template tooltip as HTML on hover (markup live, data escaped)", () => {
        const { host, script } = setup()
        mount(script, tipManifest({ template: ["<b>", { f: "name" }, "</b>"], payloads: [{ name: "<x>" }] }))
        const shadow = shadowOf(host)
        const tip = shadow.querySelector(".masque-tip") as HTMLElement
        hoverMarker(shadow)
        expect(tip.classList.contains("show")).toBe(true)
        expect(tip.innerHTML).toBe("<b>&lt;x&gt;</b>")   // the <b> stays live; the payload value is escaped
    })

    it("rounds auto-table numbers to the manifest's tipDigits, and to 4 without one", () => {
        for (const [digits, shown] of [[undefined, "3.142"], [2, "3.1"]] as const) {
            const { host, script } = setup()
            const m = tipManifest({ payloads: [{ y: Math.PI }] })
            mount(script, digits === undefined ? m : { ...m, tipDigits: digits })
            const shadow = shadowOf(host)
            hoverMarker(shadow)
            const tip = shadow.querySelector(".masque-tip") as HTMLElement
            expect(tip.innerHTML).toContain(`>${shown}<`)
            host.remove()
        }
    })

    it("renders the auto-table default when no template is set", () => {
        const { host, script } = setup()
        mount(script, tipManifest({}))
        const shadow = shadowOf(host)
        const tip = shadow.querySelector(".masque-tip") as HTMLElement
        hoverMarker(shadow)
        expect(tip.classList.contains("show")).toBe(true)
        expect(tip.innerHTML).toContain("masque-tip-row")
        expect(tip.innerHTML).toContain("Tokyo")
    })

    it("suppresses the tooltip when tooltip === false", () => {
        const { host, script } = setup()
        mount(script, tipManifest({ tooltip: false }))
        const shadow = shadowOf(host)
        const tip = shadow.querySelector(".masque-tip") as HTMLElement
        hoverMarker(shadow)
        expect(tip.classList.contains("show")).toBe(false)
    })

    it("colorbar axis hover shows formatted value not x=undefined", () => {
        const { host, script } = setup()
        // colorbar: axis layer with bounded geometry [200,100,24,400] in image px, valueaxis:"y"
        const cbManifest: Manifest = {
            width: 1200, height: 800, scaling: 2,
            transforms: { cb1: { xlims: [0, 1], ylims: [0, 10], xscale: "identity", yscale: "identity",
                viewport: [200, 100, 24, 400], xreversed: false, yreversed: false, valueaxis: "y" } },
            layers: [{ id: "colorbar", kind: "axis", geometry: [200, 100, 24, 400], payloads: [], axis: "cb1", events: ["hover"] }],
        }
        mount(script, cbManifest)
        const shadow = shadowOf(host)
        const tip = shadow.querySelector(".masque-tip") as HTMLElement
        // client (110,150) → image px (220,300); inside bbox; fy=0.5 → value=5.0; fmt(5)="5.000"
        ;(shadow.querySelector(".surface") as HTMLElement)
            .dispatchEvent(new PointerEvent("pointermove", { clientX: 110, clientY: 150, bubbles: true }))
        expect(tip.classList.contains("show")).toBe(true)
        expect(tip.innerHTML).toBe("5.000")
        expect(tip.innerHTML).not.toContain("undefined")
    })

    it("a colorbar readout keeps trailing zeros at the manifest's tipDigits", () => {
        const { host, script } = setup()
        mount(script, {
            width: 1200, height: 800, scaling: 2, tipDigits: 2,
            transforms: { cb1: { xlims: [0, 1], ylims: [0, 10], xscale: "identity", yscale: "identity",
                viewport: [200, 100, 24, 400], xreversed: false, yreversed: false, valueaxis: "y" } },
            layers: [{ id: "colorbar", kind: "axis", geometry: [200, 100, 24, 400], payloads: [], axis: "cb1", events: ["hover"] }],
        })
        const shadow = shadowOf(host)
        ;(shadow.querySelector(".surface") as HTMLElement)
            .dispatchEvent(new PointerEvent("pointermove", { clientX: 110, clientY: 150, bubbles: true }))
        expect((shadow.querySelector(".masque-tip") as HTMLElement).innerHTML).toBe("5.0")
    })

    it("a readout click commits the value its tooltip shows, not the click's rounded position (#448)", () => {
        // Chromium reports pointer events at fractional client px but rounds a click's to whole
        // px, so the click lands half a px from the pointerup it follows.
        const { host, script } = setup()
        mount(script, {
            width: 1200, height: 800, scaling: 2, tipDigits: 4,
            transforms: {
                cb1: { xlims: [0, 1], ylims: [0, 10], xscale: "identity", yscale: "identity",
                    viewport: [200, 100, 24, 400], xreversed: false, yreversed: false, valueaxis: "y" },
                ax1: { xlims: [0, 10], ylims: [0, 10], xscale: "identity", yscale: "identity",
                    viewport: [400, 100, 400, 400], xreversed: false, yreversed: false },
            },
            layers: [
                { id: "cb", kind: "axis", bond: "colorbar", geometry: [200, 100, 24, 400], payloads: [], axis: "cb1", events: ["click", "hover"] },
                { id: "axis", kind: "axis", geometry: null, payloads: [], axis: "ax1", events: ["click", "hover"] },
            ],
        }, undefined, vi.fn(async () => ({})))
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        const tip = shadow.querySelector(".masque-tip") as HTMLElement
        const press = (x: number, y: number) => {
            surface.dispatchEvent(new PointerEvent("pointermove", { clientX: x, clientY: y, bubbles: true }))
            const shown = tip.innerHTML
            surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: x, clientY: y, button: 0, bubbles: true }))
            surface.dispatchEvent(new PointerEvent("pointerup", { clientX: x, clientY: y, button: 0, bubbles: true }))
            surface.dispatchEvent(new MouseEvent("click", { clientX: Math.round(x), clientY: Math.round(y), bubbles: true }))
            return shown
        }
        const value = () => (host as unknown as { value: Record<string, { payload: Record<string, number> }> }).value
        // client y 150.3 -> image y 300.6 -> 10 - 200.6/40 = 4.985; the rounded 150 would be 5.000
        expect(press(110, 150.3)).toBe("4.985")
        expect(value().cb.payload.value).toBeCloseTo(4.985, 6)
        // client (300.4, 150.3) -> image (600.8, 300.6) -> x = 200.8/40 = 5.02, y = 4.985
        expect(press(300.4, 150.3)).toContain("5.02")
        expect(value().axis.payload.x).toBeCloseTo(5.02, 6)
        expect(value().axis.payload.y).toBeCloseTo(4.985, 6)
        // A click with no pointerup under it (a script's .click()) keeps its own position.
        surface.dispatchEvent(new MouseEvent("click", { clientX: 110, clientY: 200, bubbles: true }))
        expect(value().cb.payload.value).toBeCloseTo(2.5, 6)
    })

    it("cursor-following tooltip offset uses the surface's real rect, not the raw event offset, when one is available", () => {
        // tipOffset falls back to e.offsetX/e.offsetY only when the surface's own
        // getBoundingClientRect is degenerate (width/height 0, as happy-dom defaults to) — with
        // a real rect it must use clientX/Y - rect.left/top instead. offsetX/Y are 0 in happy-dom
        // regardless, so a surface rect at a non-zero origin is the only way to tell the two
        // branches apart. Hit-testing itself goes through the BASE element's rect (unmocked here,
        // setup()'s default), not the surface's — client (110,150) is the same point the existing
        // "colorbar axis hover" test above uses, so it's a known hit; the surface rect below is
        // independent, only exercising the offset math.
        const { host, script } = setup()
        const cbManifest: Manifest = {
            width: 1200, height: 800, scaling: 2,
            transforms: { cb1: { xlims: [0, 1], ylims: [0, 10], xscale: "identity", yscale: "identity",
                viewport: [200, 100, 24, 400], xreversed: false, yreversed: false, valueaxis: "y" } },
            layers: [{ id: "colorbar", kind: "axis", geometry: [200, 100, 24, 400], payloads: [], axis: "cb1", events: ["hover"] }],
        }
        mount(script, cbManifest)
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        const tip = shadow.querySelector(".masque-tip") as HTMLElement
        surface.getBoundingClientRect = () =>
            ({ left: 30, top: 20, width: 600, height: 400, right: 630, bottom: 420, x: 30, y: 20, toJSON() {} }) as DOMRect
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 110, clientY: 150, bubbles: true }))
        expect(tip.classList.contains("show")).toBe(true)
        expect(tip.style.left).toBe(`${110 - 30 - 14}px`) // CARET_INSET = 14
        expect(tip.style.top).toBe(`${150 - 20 + 10}px`) // TIP_OFFSET = 10
        expect(tip.style.getPropertyValue("--masque-caret-x")).toBe("14px") // the apex sits on the pointer
    })

    it("plain axis hover shows x=… y=… tooltip (no valueaxis)", () => {
        const { host, script } = setup()
        // plain axis: geometry null, transform has no valueaxis → x=/y= tooltip
        const plainManifest: Manifest = {
            width: 1200, height: 800, scaling: 2,
            transforms: { ax1: { xlims: [0, 5], ylims: [0, 5], xscale: "identity", yscale: "identity",
                viewport: [100, 100, 400, 400], xreversed: false, yreversed: false } },
            layers: [{ id: "axis", kind: "axis", geometry: null, payloads: [], axis: "ax1", events: ["hover"] }],
        }
        mount(script, plainManifest)
        const shadow = shadowOf(host)
        const tip = shadow.querySelector(".masque-tip") as HTMLElement
        ;(shadow.querySelector(".surface") as HTMLElement)
            .dispatchEvent(new PointerEvent("pointermove", { clientX: 200, clientY: 200, bubbles: true }))
        expect(tip.classList.contains("show")).toBe(true)
        expect(tip.innerHTML).toContain("x=")
        expect(tip.innerHTML).toContain("y=")
        expect(tip.innerHTML).not.toContain("undefined")
    })

    it("starting picks are persistent: every field's pick drawn, and they survive hover", async () => {
        const { host, script } = setup()
        // two fields, each starting at one circle — the view-manip persistence contract: Julia
        // re-derives `initial` each render; the overlay must keep it visible through transient hovers
        const selManifest: Manifest = {
            width: 1200, height: 800, scaling: 2, transforms: {},
            layers: [{
                id: "pts", kind: "circles", geometry: [300, 200, 20, 600, 400, 20],
                payloads: [{ i: 0 }, { i: 1 }], axis: "ax1", events: ["click", "hover"],
            }, {
                id: "more", kind: "circles", geometry: [900, 600, 20],
                payloads: [{ i: 2 }], axis: "ax1", events: ["click", "hover"],
            }],
            fields: ["pts", "more"],
            initial: { pts: { layer: "pts", index: 0 }, more: { layer: "more", index: 0 } },
        }
        mount(script, selManifest)
        const shadow = shadowOf(host)
        expect(fadeKept(shadow)).toEqual(["pts:0", "more:0"]) // BOTH fields' picks, not just the last
        const surface = shadow.querySelector(".surface") as HTMLElement
        // (300,200) is index 0, a pick, then empty space, which fades g.hi out.
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 300, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 10, clientY: 10, bubbles: true }))
        await new Promise<void>((r) => requestAnimationFrame(() => r()))
        expect(fadeKept(shadow)).toEqual(["pts:0", "more:0"]) // the picks survived the hovers
        const leaving = edgeHiGroup(shadow).firstElementChild
        expect(leaving === null || leaving.classList.contains("masque-leave")).toBe(true)
        expect(selChildren(shadow).length).toBe(0)
    })

    it("a starting pick on segments draws a halo along it (open-kind fallback)", () => {
        const { host, script } = setup()
        const segs: Manifest = {
            width: 1200, height: 800, scaling: 2, transforms: {},
            layers: [{
                id: "segs", kind: "segments", geometry: [0, 0, 100, 100, 200, 200, 300, 300],
                payloads: [{ i: 0 }, { i: 1 }], axis: "ax1", events: ["click", "hover"],
            }],
            fields: ["segs"],
            initial: { segs: { layer: "segs", index: 0 } },
        }
        mount(script, segs)
        // Selected open geometry is a halo cased along the line, in svg.masque-edge.
        const node = edgeSelGroup(shadowOf(host)).querySelector(".masque-halo") as SVGElement
        expect(node.classList.contains("masque-halo-line")).toBe(true)
        expect(coreOf(node).tagName).toBe("line")
    })

    it("a starting pick on polyline counts vertices-1 (not 0) and draws a halo", () => {
        const { host, script } = setup()
        // 3 vertices → 2 segments; Julia `_layer_n_elements(:polyline)` is length÷2 - 1
        const poly: Manifest = {
            width: 1200, height: 800, scaling: 2, transforms: {},
            layers: [{
                id: "line", kind: "polyline", geometry: [0, 0, 100, 100, 200, 50],
                payloads: [{ i: 0 }, { i: 1 }], axis: "ax1", events: ["click", "hover"],
            }],
            fields: ["line"],
            initial: { line: { layer: "line", index: 0 } },
        }
        mount(script, poly)
        const node = edgeSelGroup(shadowOf(host)).querySelector(".masque-halo") as SVGElement
        expect(coreOf(node).tagName).toBe("line")
    })

    it("a starting pick on a lone line halos the whole path, NaN gap included", () => {
        const { host, script } = setup()
        const lines: Manifest = {
            width: 1200, height: 800, scaling: 2, transforms: {},
            layers: [{
                id: "curves", kind: "lines",
                geometry: [[0, 0, 100, 0, NaN, NaN, 100, 80]],
                payloads: [{ i: 0 }], axis: "ax1", events: ["click", "hover"],
            }],
            fields: ["curves"],
            initial: { curves: { layer: "curves", index: 0 } },
        }
        mount(script, lines)
        // Alone on its axis it has no other line to fade, so it keeps a halo.
        const node = edgeSelGroup(shadowOf(host)).querySelector(".masque-halo") as SVGElement
        expect(coreOf(node).getAttribute("d")).toBe("M0 0L100 0M100 80")
        expect(node.querySelector("line")).toBeNull()
    })

    it("a starting value naming no element draws nothing and still mounts", () => {
        // Julia validates `selected=`; a value the overlay can't place is skipped, not thrown on.
        const { host, script } = setup()
        const bad: Manifest = {
            width: 1200, height: 800, scaling: 2, transforms: {},
            layers: [{
                id: "pts", kind: "circles", geometry: [300, 200, 20, 600, 400, 20],
                payloads: [{ i: 0 }, { i: 1 }], axis: "ax1", events: ["click", "hover"],
            }],
            fields: ["pts"],
            initial: { pts: { layer: "pts", index: 2 } },
        }
        expect(() => mount(script, bad)).not.toThrow()
        expect(selChildren(shadowOf(host)).length).toBe(0)
        expect((host as unknown as { value: unknown }).value).toEqual({ pts: { layer: "pts", index: 2 } })
    })

    // #272: on a reload Pluto writes the kernel's bond value into host.value after mount. The
    // highlight follows that value, not the `initial` seed. The value has one key per field.
    describe("restored bond value", () => {
        const three = (start?: number): Manifest => ({
            width: 1200, height: 800, scaling: 2, transforms: {},
            layers: [{
                id: "pts", kind: "circles", geometry: [300, 200, 20, 600, 400, 20, 900, 600, 20],
                payloads: [{ i: 0 }, { i: 1 }, { i: 2 }], axis: "ax1", events: ["click", "hover"],
            }],
            fields: ["pts"],
            ...(start === undefined ? {} : { initial: { pts: { layer: "pts", index: start } } }),
        })
        const hostValue = (host: HTMLElement) => host as unknown as { value: unknown }
        // The kept picks of "pts", by their centre x.
        const selectedCx = (host: HTMLElement) =>
            fadeKept(shadowOf(host)).filter((k) => k.startsWith("pts:")).map((k) => String([300, 600, 900][Number(k.slice(4))]))

        it("redraws the selection from a restored click, without sending it back", () => {
            const { host, script } = setup()
            mount(script, three(0))
            expect(selectedCx(host)).toEqual(["300"])
            let fired = false
            host.addEventListener("input", () => { fired = true })
            hostValue(host).value = { pts: { layer: "pts", index: 2 } }
            expect(selectedCx(host)).toEqual(["900"])
            expect(hostValue(host).value).toEqual({ pts: { layer: "pts", index: 2 } })
            expect(fired).toBe(false)
        })

        it("a click on the restored element clears it, as a click on a clicked element does", () => {
            const { host, script } = setup()
            mount(script, three(0))
            hostValue(host).value = { pts: { layer: "pts", index: 2 } }
            const surface = shadowOf(host).querySelector(".surface") as HTMLElement
            surface.dispatchEvent(new MouseEvent("click", { clientX: 450, clientY: 300, bubbles: true }))
            expect(hostValue(host).value).toEqual({ pts: null })
            expect(selectedCx(host)).toEqual([])
        })

        it("a restored null clears the seed", () => {
            const { host, script } = setup()
            mount(script, three(0))
            expect(selectedCx(host)).toEqual(["300"])
            hostValue(host).value = { pts: null }
            expect(selectedCx(host)).toEqual([])
        })

        it("an equal value is a no-op, so the seed's drawing is kept", () => {
            const { host, script } = setup()
            mount(script, three(0))
            const before = fadeDraws(shadowOf(host))
            expect(before).toBeGreaterThan(0)
            hostValue(host).value = { pts: { layer: "pts", index: 0 } }
            expect(fadeDraws(shadowOf(host))).toBe(before)
        })

        it("after a click, a late write of an older value leaves the click's highlight", () => {
            const { host, script } = setup()
            mount(script, three(0))
            const surface = shadowOf(host).querySelector(".surface") as HTMLElement
            surface.dispatchEvent(new MouseEvent("click", { clientX: 300, clientY: 200, bubbles: true })) // clears 0
            surface.dispatchEvent(new MouseEvent("click", { clientX: 300, clientY: 200, bubbles: true })) // selects 0
            surface.dispatchEvent(new MouseEvent("click", { clientX: 150, clientY: 100, bubbles: false }))
            hostValue(host).value = { pts: { layer: "pts", index: 2 } }
            expect(selectedCx(host)).toEqual(["300"])
        })

        it("an unknown layer, a bad index, or a non-selection value leaves the selection", () => {
            const { host, script } = setup()
            mount(script, three(0))
            hostValue(host).value = { pts: { layer: "nope", index: 0 } }
            hostValue(host).value = { pts: { layer: "pts", index: 7 } }
            hostValue(host).value = { pts: { layer: "pts", index: 1.5 } }
            hostValue(host).value = { pts: 3 }
            hostValue(host).value = 3
            expect(selectedCx(host)).toEqual(["300"])
        })

        it("restores a brushed {items} selection", () => {
            const { host, script } = setup()
            const m = three()
            m.layers[0].events = ["hover"]
            m.layers[0].brush = "elements"
            m.layers.push({ id: "roi", kind: "roi", axis: "ax1", events: ["drag"], payloads: [],
                selects: "pts", geometry: { x: 200, y: 200, w: 400, h: 400, handle: 16 } })
            m.fields = ["roi", "pts"]
            m.initial = { pts: { items: [] } }
            mount(script, m)
            expect(hostValue(host).value).toEqual({ roi: null, pts: { items: [] } })
            hostValue(host).value = { roi: null, pts: { items: [{ layer: "pts", index: 1 }, { layer: "pts", index: 2 }] } }
            expect(selectedCx(host)).toEqual(["600", "900"])
        })

        it("restores a clicked grid cell", () => {
            const { host, script } = setup()
            mount(script, {
                width: 1200, height: 800, scaling: 2, transforms: {},
                layers: [{ id: "heat", kind: "grid", axis: "ax1", events: ["click", "hover"], payloads: [],
                    geometry: { xedges: [0, 100, 200], yedges: [0, 100, 200], ncols: 2, nrows: 2, values: [1, 2, 3, 4] } }],
            })
            hostValue(host).value = { heat: { layer: "heat", index: 3, payload: { i: 1, j: 1, value: 4 } } }
            const rect = fillSelGroup(shadowOf(host)).querySelector("rect")!
            expect([rect.getAttribute("x"), rect.getAttribute("y"), rect.getAttribute("width")]).toEqual(["100", "100", "100"])
        })

        it("restores a legend click as its linked marks", () => {
            const { host, script } = setup()
            const m = three()
            m.layers.push({ id: "legend", kind: "rects", geometry: [1000, 50, 20, 20], payloads: [{ label: "a" }],
                axis: "ax1", events: ["click", "hover"], links: [["pts:3"]] }) // 1-based pin
            m.fields = ["pts", "legend"]
            mount(script, m)
            hostValue(host).value = { pts: null, legend: { layer: "legend", index: 0 } }
            expect(selectedCx(host)).toEqual(["900"])
        })

        it("restores every field of a multi-field value, and redraws both highlights", () => {
            const { host, script } = setup()
            const m = three(0)
            m.layers.push({ id: "bars", kind: "rects", geometry: [1000, 50, 20, 20, 1000, 150, 20, 20],
                payloads: [{ b: 0 }, { b: 1 }], axis: "ax1", events: ["click", "hover"] })
            m.fields = ["pts", "bars"]
            mount(script, m)
            let fired = false
            host.addEventListener("input", () => { fired = true })
            hostValue(host).value = { pts: { layer: "pts", index: 2 }, bars: { layer: "bars", index: 1 } }
            expect(selectedCx(host)).toEqual(["900"])
            expect(fadeKept(shadowOf(host))).toContain("bars:1")
            expect(fired).toBe(false)
            // a click on the restored bar takes back that field alone
            const surface = shadowOf(host).querySelector(".surface") as HTMLElement
            surface.dispatchEvent(new MouseEvent("click", { clientX: 500, clientY: 75, bubbles: true }))
            expect(hostValue(host).value).toEqual({ pts: { layer: "pts", index: 2 }, bars: null })
            expect(selectedCx(host)).toEqual(["900"])
            expect(fadeKept(shadowOf(host)).filter((k) => k.startsWith("bars:"))).toEqual([])
        })

        // #576: the lines, bands and boxes were drawn at the manifest's start. A restored value
        // moves each to where the bond says, and a grab there takes it.
        const ax: AxisTransform = { xlims: [0, 10], ylims: [0, 100], xscale: "identity", yscale: "identity",
            viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false }
        const controls = (): Manifest => ({
            width: 1200, height: 800, scaling: 2, transforms: { ax1: ax },
            layers: [
                { id: "thr", kind: "threshold", axis: "ax1", events: ["drag"], payloads: [],
                    geometry: { orientation: "h", pos: 400, span: [0, 1200] } },
                { id: "band", kind: "span", axis: "ax1", events: ["drag"], payloads: [],
                    geometry: { orientation: "v", lo: 360, hi: 720, span: [0, 800] } },
                { id: "roi", kind: "roi", axis: "ax1", events: ["drag"], payloads: [],
                    geometry: { x: 120, y: 160, w: 240, h: 320, handle: 16 } },
            ],
            fields: ["thr", "band", "roi"],
            initial: {
                thr: { layer: "thr", index: 0, payload: 50 },
                band: { layer: "band", index: 0, payload: { lo: 3, hi: 6 } },
                roi: { layer: "roi", index: 0, payload: { xmin: 1, xmax: 3, ymin: 40, ymax: 80 } },
            },
        })
        const restored = {
            thr: { layer: "thr", index: 0, payload: 25 },
            band: { layer: "band", index: 0, payload: { lo: 1, hi: 8 } },
            roi: { layer: "roi", index: 0, payload: { xmin: 5, xmax: 9, ymin: 10, ymax: 30 } },
        }
        const attrs = (el: Element, ks: string[]) => ks.map((k) => Number(el.getAttribute(k)))

        it("draws a restored threshold, band and box at the restored value, without sending it back", () => {
            const { host, script } = setup()
            mount(script, controls())
            const shadow = shadowOf(host)
            let fired = false
            host.addEventListener("input", () => { fired = true })
            hostValue(host).value = restored
            const lines = [...shadow.querySelectorAll("line.masque-threshold-line")]
            // y 25 → image y 600; band x 1 and 8 → image x 120 and 960
            expect(attrs(lines[0], ["x1", "y1", "x2", "y2"])).toEqual([0, 600, 1200, 600])
            expect(attrs(lines[1], ["x1", "x2"])).toEqual([120, 120])
            expect(attrs(lines[2], ["x1", "x2"])).toEqual([960, 960])
            // box x [5, 9] → [600, 1080], y [10, 30] → [720, 560]
            const box = shadow.querySelector("rect.masque-roi")!
            expect(attrs(box, ["x", "y", "width", "height"])).toEqual([600, 560, 480, 160])
            expect(hostValue(host).value).toEqual(restored)
            expect(fired).toBe(false)
        })

        it("a drag after the restore grabs the line where it is drawn", () => {
            const { host, script } = setup()
            mount(script, controls())
            hostValue(host).value = restored
            const surface = shadowOf(host).querySelector(".surface") as HTMLElement
            // display scale 2: the restored line is at client y 300; the start one was at 200
            surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 450, clientY: 300, bubbles: true }))
            surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 450, clientY: 320, bubbles: true }))
            surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 450, clientY: 320, bubbles: true }))
            const thr = (hostValue(host).value as Record<string, { payload: number }>).thr
            // image y 640: fy = 0.2 → 20
            expect(thr.payload).toBeCloseTo(20)
        })

        it("a value a control can't place leaves it where it was", () => {
            const { host, script } = setup()
            mount(script, controls())
            const shadow = shadowOf(host)
            hostValue(host).value = { thr: null, band: { layer: "band", index: 0, payload: { lo: "a", hi: 2 } }, roi: { payload: 3 } }
            const lines = [...shadow.querySelectorAll("line.masque-threshold-line")]
            expect(attrs(lines[0], ["y1"])).toEqual([400])
            expect(attrs(lines[1], ["x1"])).toEqual([360])
            expect(attrs(shadow.querySelector("rect.masque-roi")!, ["x", "y"])).toEqual([120, 160])
        })

        it("holds a restored band edge and a colorbar line to the plot, as Julia does", () => {
            const { host, script } = setup()
            const m = controls()
            m.transforms.bar = { ...ax, viewport: [1100, 100, 40, 600], valueaxis: "y" }
            m.layers.push({ id: "cut", kind: "threshold", axis: "bar", events: ["drag"], payloads: [],
                geometry: { orientation: "h", pos: 400, span: [1100, 1140] } })
            m.fields = [...m.fields!, "cut"]
            m.initial = { ...m.initial, cut: { layer: "cut", index: 0, payload: 50 } }
            mount(script, m)
            hostValue(host).value = { ...restored,
                band: { layer: "band", index: 0, payload: { lo: -5, hi: 6 } },
                thr: { layer: "thr", index: 0, payload: 150 },
                cut: { layer: "cut", index: 0, payload: 150 } }
            const lines = [...shadowOf(host).querySelectorAll("line.masque-threshold-line")]
            // the band's lo edge waits at x 0, the start of the plot; its hi edge is at 6 → 720
            expect(attrs(lines[1], ["x1"])).toEqual([0])
            expect(attrs(lines[2], ["x1"])).toEqual([720])
            // the colorbar line waits at the top of the bar; an axis line goes where its value is
            expect(attrs(lines[3], ["y1"])).toEqual([100])
            expect(attrs(lines[0], ["y1"])).toEqual([-400])
        })

        it("a restored category moves a line on a categorical axis to that category", () => {
            const { host, script } = setup()
            const m = controls()
            m.transforms.ax1 = { ...ax, ylims: [0.5, 3.5], ycats: ["lo", "mid", "hi"] }
            m.layers = [m.layers[0]]
            m.fields = ["thr"]
            m.initial = { thr: { layer: "thr", index: 0, payload: "mid" } }
            mount(script, m)
            hostValue(host).value = { thr: { layer: "thr", index: 0, payload: "hi" } }
            // category 3 of [0.5, 3.5] → fy 5/6 → image y 133.3
            const line = shadowOf(host).querySelector("line.masque-threshold-line")!
            expect(Number(line.getAttribute("y1"))).toBeCloseTo(800 / 6)
        })

        it("a page that wraps host.value after mount still sees every click", () => {
            // The docs embed player redefines the property over ours to swap its snapshots.
            const { host, script } = setup()
            mount(script, three(0))
            const inner = Object.getOwnPropertyDescriptor(host, "value")!
            const seen: unknown[] = []
            Object.defineProperty(host, "value", { configurable: true, enumerable: true,
                get: () => inner.get!.call(host),
                set: (v: unknown) => { seen.push(v); inner.set!.call(host, v) } })
            const surface = shadowOf(host).querySelector(".surface") as HTMLElement
            surface.dispatchEvent(new MouseEvent("click", { clientX: 450, clientY: 300, bubbles: true }))
            expect(seen).toEqual([{ pts: { layer: "pts", index: 2 } }])
            expect(hostValue(host).value).toEqual(seen[0])
        })

        it("a page accessor already on the host at mount keeps receiving the bond", () => {
            const { host, script } = setup()
            let cur: unknown = "untouched"
            Object.defineProperty(host, "value", { configurable: true, enumerable: true,
                get: () => cur, set: (v: unknown) => { cur = v } })
            mount(script, three(0))
            expect(cur).toEqual({ pts: { layer: "pts", index: 0 } })
            const surface = shadowOf(host).querySelector(".surface") as HTMLElement
            surface.dispatchEvent(new MouseEvent("click", { clientX: 450, clientY: 300, bubbles: true }))
            expect(cur).toEqual({ pts: { layer: "pts", index: 2 } })
        })
    })

    it("a selects-ROI commit REPLACES its target's starting brush with its enclosure (hydration model)", () => {
        // `initial` is pure hydration: a selects-ROI move/release sets the target field's whole
        // selection, it doesn't add to it.
        const m: Manifest = {
            width: 1200, height: 800, scaling: 2,
            transforms: { ax1: { xlims: [0, 10], ylims: [0, 100], xscale: "identity", yscale: "identity",
                viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false } },
            layers: [
                { id: "pts", kind: "circles", geometry: [300, 300, 10, 500, 500, 10, 900, 700, 10],
                    payloads: [{ i: 0 }, { i: 1 }, { i: 2 }], axis: "ax1", events: ["hover"], brush: "elements" },
                { id: "roi", kind: "roi", axis: "ax1", events: ["drag"], payloads: [],
                    selects: "pts", geometry: { x: 200, y: 200, w: 400, h: 400, handle: 16 } },
            ],
            fields: ["roi", "pts"],
            initial: { pts: { items: [{ layer: "pts", index: 2 }] } }, // only the third point pre-highlighted
        }
        const { host, script } = setup()
        mount(script, m)
        const shadow = shadowOf(host)
        expect(fadeKept(shadow)).toEqual(["pts:2"]) // hydration alone (index 2)
        const surface = shadow.querySelector(".surface") as HTMLElement
        // commit current ROI enclosure (points 0 and 1) — replaces the index-2 hydration outright
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 200, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 200, clientY: 200, bubbles: true }))
        expect(fadeKept(shadow)).toEqual(["pts:0", "pts:1"]) // index 2 is gone
    })

    it("a selects-ROI whose target `bind` left out neither fills nor highlights it", () => {
        // At mount and after a release alike: the box commits its bounds alone.
        const m: Manifest = {
            width: 1200, height: 800, scaling: 2,
            transforms: { ax1: { xlims: [0, 10], ylims: [0, 100], xscale: "identity", yscale: "identity",
                viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false } },
            layers: [
                { id: "pts", kind: "circles", geometry: [300, 300, 10, 500, 500, 10, 900, 700, 10],
                    payloads: [{ i: 0 }, { i: 1 }, { i: 2 }], axis: "ax1", events: ["hover"], brush: "elements" },
                { id: "roi", kind: "roi", axis: "ax1", events: ["drag"], payloads: [],
                    selects: "pts", geometry: { x: 200, y: 200, w: 400, h: 400, handle: 16 } },
            ],
            fields: ["roi"],
            initial: { roi: null },
        }
        const { host, script } = setup()
        mount(script, m)
        const shadow = shadowOf(host)
        const sel = edgeSelGroup(shadow)
        expect(sel.children.length).toBe(0)
        const surface = shadow.querySelector(".surface") as HTMLElement
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 200, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 200, clientY: 200, bubbles: true }))
        expect(sel.children.length).toBe(0)
        expect(Object.keys((host as unknown as { value: object }).value)).toEqual(["roi"])
    })

    // #102/§12.3: a view gesture commits nothing — the drag readout still lives entirely in
    // the browser (Tier 0), but nothing writes host.value or fires "input" for it anymore. This
    // used to be "drag-to-pan commits new limits on mouse-up (commit-on-release)"; changing what
    // it asserts is deliberate (docs/dev/architecture/12-gesture-channel.md §12.3), not a test
    // that quietly stopped testing — see the paired gesture-channel test below for what DOES
    // fire on this same drag.
    it("drag-to-pan keeps the live readout but commits nothing", () => {
        const m: Manifest = {
            width: 1200, height: 800, scaling: 2,
            transforms: { ax1: { xlims: [0, 10], ylims: [0, 100], xscale: "identity", yscale: "identity",
                viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false } },
            layers: [{ id: "view", kind: "view", axis: "ax1", events: ["drag"], payloads: [],
                geometry: { x: 0, y: 0, w: 1200, h: 800, mode: "pan" } }],
        }
        const { host, script } = setup()
        mount(script, m)
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        const tip = shadow.querySelector(".masque-tip") as HTMLElement
        let fired = false
        host.addEventListener("input", () => { fired = true })
        // display scale 2: client Δx=100 → image Δx=200 → 200/1200 of lims = 10/6 ≈ 1.667
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 100, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 200, clientY: 200, bubbles: true }))
        // Tier-0 readout is still live mid-drag, browser-only, no round trip needed for it. It
        // sits in the figure's corner, not at the pointer, and no mark tooltip shows (#526).
        const readout = shadow.querySelector(".masque-readout") as HTMLElement
        expect(readout.textContent).toContain("x:[")
        expect(readout.classList.contains("show")).toBe(true)
        expect(tip.classList.contains("show")).toBe(false)
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 200, clientY: 200, bubbles: true }))
        expect(readout.classList.contains("show")).toBe(false)
        expect(fired).toBe(false)
        expect((host as unknown as { value: unknown }).value).toEqual({}) // no field: a view commits nothing
    })

    it("gesture channel: a real pan drag requests frames and settles; a micro-drag requests none (VIEW_MIN_PX)", async () => {
        const m: Manifest = {
            width: 1200, height: 800, scaling: 2,
            transforms: { ax1: { xlims: [0, 10], ylims: [0, 100], xscale: "identity", yscale: "identity",
                viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false } },
            layers: [{ id: "view", kind: "view", axis: "ax1", events: ["drag"], payloads: [],
                geometry: { x: 0, y: 0, w: 1200, h: 800, mode: "pan" } }],
        }
        const { host, script } = setup()
        const requestFrame = vi.fn(async (_input: Record<string, unknown>) => ({ png: new Uint8Array([1, 2, 3]) }))
        mount(script, m, undefined, requestFrame)
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement

        // Micro-drag (2 image-px, below VIEW_MIN_PX=3): no request at all — same "ignore
        // accidental micro-drags" guard the old commit check used, now protecting the channel.
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 100, clientY: 100, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 101, clientY: 100, bubbles: true }))
        await Promise.resolve()
        expect(requestFrame).not.toHaveBeenCalled()

        // A real drag: at least one in-drag request (settle: false), and a terminal one
        // (settle: true) on release, carrying the pan payload the old commit used to.
        const img = host.querySelector("img") as HTMLImageElement
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 100, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 200, clientY: 200, bubbles: true }))
        // The base stays untransformed, so its border box is the layout box. pointerup
        // samples that same layout point and must not put the translation back to 0.
        expect(img.style.transform).toBe("")
        expect(host.dataset.masquePhoto).toBe("1,200,0")
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 200, clientY: 200, bubbles: true }))
        expect(img.style.transform).toBe("")
        expect(host.dataset.masquePhoto).toBe("1,200,0")
        await Promise.resolve()
        expect(requestFrame).toHaveBeenCalled()
        const calls = requestFrame.mock.calls; const last = calls[calls.length - 1][0]
        expect(last).toMatchObject({ id: "view", settle: true })
        expect(last.xmin as number).toBeCloseTo(-10 * 200 / 1200)
        expect(last.xmax as number).toBeCloseTo(10 - 10 * 200 / 1200)
    })

    it("gesture channel: a canvas frame swaps the scene and the manifest together", async () => {
        const m: Manifest = {
            width: 1200, height: 800, scaling: 2,
            transforms: { ax1: { xlims: [0, 10], ylims: [0, 100], xscale: "identity", yscale: "identity",
                viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false } },
            layers: [{ id: "view", kind: "view", axis: "ax1", events: ["drag"], payloads: [],
                geometry: { x: 0, y: 0, w: 1200, h: 800, mode: "pan" } }],
        }
        const host = document.createElement("div")
        const canvas = document.createElement("canvas") as HTMLCanvasElement & {
            masqueReplaceScene?: (scene: unknown, px?: number, w?: number, h?: number) => void
        }
        canvas.getBoundingClientRect = () =>
            ({ left: 0, top: 0, width: 600, height: 400, right: 600, bottom: 400, x: 0, y: 0, toJSON() {} }) as DOMRect
        const replace = vi.fn()
        canvas.masqueReplaceScene = replace
        const script = document.createElement("script")
        host.append(canvas, script)
        document.body.append(host)
        const moved: Manifest = {
            ...m,
            transforms: { ax1: { ...m.transforms.ax1, xlims: [1, 9], ylims: [2, 80] } },
        }
        const requestFrame = vi.fn(async () => ({ scene: { tag: "frame" }, pxPerUnit: 1, width: 400, height: 300, manifest: moved }))
        mount(script, m, undefined, requestFrame)
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 100, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 200, clientY: 200, bubbles: true }))
        await Promise.resolve()
        await Promise.resolve()
        expect(replace).toHaveBeenCalledWith({ tag: "frame" }, 1, 400, 300)
        const stamp = JSON.parse((host as HTMLElement & { dataset: DOMStringMap }).dataset.masqueGestureFrame!)
        expect(stamp.n).toBe(1)
        expect(stamp.xmin).toBe(1)
        expect(stamp.xmax).toBe(9)
    })

    it("a frame for a resized figure resizes the overlay and the host (#546)", async () => {
        const m: Manifest = {
            width: 1200, height: 800, scaling: 2,
            transforms: { ax1: { xlims: [0, 10], ylims: [0, 100], xscale: "identity", yscale: "identity",
                viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false } },
            layers: [{ id: "view", kind: "view", axis: "ax1", events: ["drag"], payloads: [],
                geometry: { x: 0, y: 0, w: 1200, h: 800, mode: "pan" } }],
        }
        const host = document.createElement("div")
        host.style.maxWidth = "600px"
        const canvas = document.createElement("canvas") as HTMLCanvasElement & {
            masqueReplaceScene?: (scene: unknown, px?: number, w?: number, h?: number) => void
        }
        canvas.getBoundingClientRect = () =>
            ({ left: 0, top: 0, width: 600, height: 400, right: 600, bottom: 400, x: 0, y: 0, toJSON() {} }) as DOMRect
        canvas.masqueReplaceScene = vi.fn()
        const script = document.createElement("script")
        host.append(canvas, script)
        document.body.append(host)
        const grown: Manifest = { ...m, width: 1200, height: 1200,
            transforms: { ax1: { ...m.transforms.ax1, viewport: [0, 0, 1200, 600] } } }
        const requestFrame = vi.fn(async () => ({ scene: { tag: "frame" }, pxPerUnit: 2, width: 600, height: 600, displayWidth: 600, manifest: grown }))
        mount(script, m, undefined, requestFrame)
        const svgs = [...shadowOf(host).querySelectorAll("svg.masque-fill, svg.masque-edge, svg.masque-plain")]
        expect(svgs.map((s) => s.getAttribute("viewBox"))).toEqual(Array(3).fill("0 0 1200 800"))
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 100, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 200, clientY: 200, bubbles: true }))
        await Promise.resolve()
        await Promise.resolve()
        expect(svgs.map((s) => s.getAttribute("viewBox"))).toEqual(Array(3).fill("0 0 1200 1200"))
        expect(host.style.maxWidth).toBe("600px")
        // A figure grown wider follows it up to max_width, which Julia has already applied.
        requestFrame.mockImplementation(async () => ({ scene: { tag: "wide" }, pxPerUnit: 2, width: 900, height: 600, displayWidth: 700,
            manifest: { ...grown, width: 1800 } }))
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 300, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 300, clientY: 200, bubbles: true }))
        for (let i = 0; i < 6; i++) await Promise.resolve()
        expect(svgs.map((s) => s.getAttribute("viewBox"))).toEqual(Array(3).fill("0 0 1800 1200"))
        expect(host.style.maxWidth).toBe("700px")
    })

    it("gesture channel: a canvas frame that lands before the replacer still swaps the manifest", async () => {
        const m: Manifest = {
            width: 1200, height: 800, scaling: 2,
            transforms: { ax1: { xlims: [0, 10], ylims: [0, 100], xscale: "identity", yscale: "identity",
                viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false } },
            layers: [{ id: "view", kind: "view", axis: "ax1", events: ["drag"], payloads: [],
                geometry: { x: 0, y: 0, w: 1200, h: 800, mode: "pan" } }],
        }
        const host = document.createElement("div")
        const canvas = document.createElement("canvas") as HTMLCanvasElement & {
            masqueReplaceScene?: (scene: unknown, px?: number, w?: number, h?: number) => void
            masqueFlushPending?: () => void
            masquePendingFrame?: { input: Record<string, unknown>; r: { scene?: unknown } } | null
        }
        canvas.getBoundingClientRect = () =>
            ({ left: 0, top: 0, width: 600, height: 400, right: 600, bottom: 400, x: 0, y: 0, toJSON() {} }) as DOMRect
        const script = document.createElement("script")
        host.append(canvas, script)
        document.body.append(host)
        const moved: Manifest = {
            ...m,
            transforms: { ax1: { ...m.transforms.ax1, xlims: [1, 9], ylims: [2, 80] } },
        }
        const requestFrame = vi.fn(async () => ({ scene: { tag: "early" }, pxPerUnit: 1, width: 400, height: 300, manifest: moved }))
        mount(script, m, undefined, requestFrame)
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 100, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 200, clientY: 200, bubbles: true }))
        await Promise.resolve()
        await Promise.resolve()
        expect(canvas.masquePendingFrame?.r.scene).toEqual({ tag: "early" })
        expect(host.dataset.masqueGestureFrame).toBeUndefined()
        const replace = vi.fn()
        canvas.masqueReplaceScene = replace
        canvas.masqueFlushPending?.()
        expect(canvas.masquePendingFrame).toBeNull()
        expect(replace).toHaveBeenCalledWith({ tag: "early" }, 1, 400, 300)
        const stamp = JSON.parse((host as HTMLElement & { dataset: DOMStringMap }).dataset.masqueGestureFrame!)
        expect(stamp.n).toBe(1)
        expect(stamp.xmin).toBe(1)
        expect(stamp.xmax).toBe(9)
    })

    it("retargets the overlay when the WebGL base is swapped, and stashes a frame on the host", async () => {
        const m: Manifest = {
            width: 1200, height: 800, scaling: 2,
            transforms: { ax1: { xlims: [0, 10], ylims: [0, 100], xscale: "identity", yscale: "identity",
                viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false } },
            layers: [{ id: "view", kind: "view", axis: "ax1", events: ["drag"], payloads: [],
                geometry: { x: 0, y: 0, w: 1200, h: 800, mode: "pan" } }],
        }
        const host = document.createElement("div") as HTMLElement & {
            masqueRetargetBase?: (next: HTMLElement) => void
            masquePendingFrame?: { r: { scene?: unknown } } | null
            masqueRequestLive?: () => void
        }
        const canvas = document.createElement("canvas")
        canvas.getBoundingClientRect = () =>
            ({ left: 0, top: 0, width: 600, height: 400, right: 600, bottom: 400, x: 0, y: 0, toJSON() {} }) as DOMRect
        const script = document.createElement("script")
        host.append(canvas, script)
        document.body.append(host)
        const requestLive = vi.fn()
        host.masqueRequestLive = requestLive
        const requestFrame = vi.fn(async () => ({ scene: { tag: "asleep" }, pxPerUnit: 1, width: 400, height: 300, manifest: m }))
        mount(script, m, undefined, requestFrame)
        const img = document.createElement("img")
        img.getBoundingClientRect = () =>
            ({ left: 12, top: 8, width: 500, height: 300, right: 512, bottom: 308, x: 12, y: 8, toJSON() {} }) as DOMRect
        host.masqueRetargetBase!(img)
        const shadowHost = host.lastElementChild as HTMLElement
        expect(shadowHost.style.left).toBe("12px")
        expect(shadowHost.style.top).toBe("8px")
        expect(shadowHost.style.width).toBe("500px")
        expect(shadowHost.style.height).toBe("300px")
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 100, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 200, clientY: 200, bubbles: true }))
        await Promise.resolve()
        await Promise.resolve()
        expect(host.masquePendingFrame?.r.scene).toEqual({ tag: "asleep" })
        expect(requestLive).toHaveBeenCalled()
        expect(host.dataset.masqueGestureFrame).toBeUndefined()
    })

    // Round-1 review, finding #2: settle used to be gated on the RELEASE point's own distance
    // from the drag's start, so a drag that went out past VIEW_MIN_PX (sending ppu=1 in-drag
    // requests) and drifted back near its start before release read as a micro-drag at release
    // time and never settled — stranding the widget at ppu=1 forever, since nothing else
    // re-renders it.
    it("gesture channel: settles even when the release point drifts back near the drag's start", async () => {
        const m: Manifest = {
            width: 1200, height: 800, scaling: 2,
            transforms: { ax1: { xlims: [0, 10], ylims: [0, 100], xscale: "identity", yscale: "identity",
                viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false } },
            layers: [{ id: "view", kind: "view", axis: "ax1", events: ["drag"], payloads: [],
                geometry: { x: 0, y: 0, w: 1200, h: 800, mode: "pan" } }],
        }
        const { host, script } = setup()
        const requestFrame = vi.fn(async (_input: Record<string, unknown>) => ({ png: new Uint8Array([1, 2, 3]) }))
        mount(script, m, undefined, requestFrame)
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement

        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 100, clientY: 100, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 200, clientY: 100, bubbles: true })) // out past VIEW_MIN_PX
        await flushFrame()
        expect(requestFrame).toHaveBeenCalledTimes(1)
        // drift back to within VIEW_MIN_PX (3 image-px = 1.5 client-px at this fixture's 2x scale)
        // of the drag's start before releasing.
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 101, clientY: 100, bubbles: true }))
        await flushFrame()

        const calls = requestFrame.mock.calls; const last = calls[calls.length - 1][0]
        expect(last).toMatchObject({ id: "view", settle: true }) // settled anyway — a request had already gone out
    })

    // Round-1 review, finding #2 (second half): onCancel/onLostCapture never settled at all, so
    // an aborted gesture (browser-initiated takeover, stylus leaving range, capture lost some
    // other way) that had already sent in-drag requests left the widget at ppu=1 permanently.
    it("gesture channel: pointercancel and lostpointercapture both settle if a request went out", async () => {
        const m: Manifest = {
            width: 1200, height: 800, scaling: 2,
            transforms: { ax1: { xlims: [0, 10], ylims: [0, 100], xscale: "identity", yscale: "identity",
                viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false } },
            layers: [{ id: "view", kind: "view", axis: "ax1", events: ["drag"], payloads: [],
                geometry: { x: 0, y: 0, w: 1200, h: 800, mode: "pan" } }],
        }
        const { host, script } = setup()
        const requestFrame = vi.fn(async (_input: Record<string, unknown>) => ({ png: new Uint8Array([1, 2, 3]) }))
        mount(script, m, undefined, requestFrame)
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement

        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 100, clientY: 100, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 200, clientY: 100, bubbles: true }))
        await flushFrame()
        expect(requestFrame).toHaveBeenCalledTimes(1)
        surface.dispatchEvent(new PointerEvent("pointercancel", { clientX: 210, clientY: 100, bubbles: true }))
        await flushFrame()
        expect(requestFrame).toHaveBeenCalledTimes(2)
        expect(requestFrame.mock.calls[requestFrame.mock.calls.length - 1][0]).toMatchObject({ id: "view", settle: true })

        // A second drag, ended by lostpointercapture instead (no position available to that
        // handler at all — it has to resettle with the last request's own camera).
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 100, clientY: 100, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 250, clientY: 100, bubbles: true }))
        await flushFrame()
        expect(requestFrame).toHaveBeenCalledTimes(3)
        surface.dispatchEvent(new PointerEvent("lostpointercapture", { bubbles: true }))
        await flushFrame()
        expect(requestFrame).toHaveBeenCalledTimes(4)
        expect(requestFrame.mock.calls[requestFrame.mock.calls.length - 1][0]).toMatchObject({ id: "view", settle: true })
    })

    // Round-1 review, finding #3: a manifest-carrying frame swap tore down ROI/threshold and
    // re-keyed selection, but left g.hi (hover ring) drawn from the OLD geometry — §12.5 forbids
    // leaving the overlay live over a frame it no longer describes, and a view drag starting
    // from (or shortly after) a hovered point is a supported path, not an edge case.
    it("gesture channel: a manifest-swap frame clears the stale hover ring, not just selection", async () => {
        const m: Manifest = {
            width: 1200, height: 800, scaling: 2,
            transforms: { ax1: { xlims: [0, 10], ylims: [0, 100], xscale: "identity", yscale: "identity",
                viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false } },
            layers: [
                { id: "pts", kind: "circles", geometry: [600, 400, 20], payloads: [{ i: 0 }],
                    axis: "ax1", events: ["click", "hover"] },
                { id: "view", kind: "view", axis: "ax1", events: ["drag"], payloads: [],
                    geometry: { x: 0, y: 0, w: 1200, h: 800, mode: "pan" } },
            ],
        }
        const movedManifest: Manifest = {
            ...m,
            layers: [{ ...m.layers[0], geometry: [400, 400, 20] }, m.layers[1]],
        }
        const { host, script } = setup()
        const requestFrame = vi.fn(async (_input: Record<string, unknown>) => ({ png: new Uint8Array([1, 2, 3]), manifest: movedManifest }))
        mount(script, m, undefined, requestFrame)
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement

        // Hover the point first (image px 600,400 -> CSS 300,200 at this fixture's 2x scale).
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 300, clientY: 200, bubbles: true }))
        expect(hiChildren(shadow).length).toBeGreaterThan(0)

        // A view drag elsewhere on the surface — onDown/onPointerMove never re-evaluate hover
        // once a drag starts, so nothing but applyFrame's own cleanup can clear this ring.
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 100, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 200, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 200, clientY: 200, bubbles: true }))
        await Promise.resolve(); await Promise.resolve(); await Promise.resolve()
        // Cairo keeps the previous pixels until load. The manifest swap waits with them.
        host.querySelector("img")!.dispatchEvent(new Event("load"))

        expect(hiChildren(shadow).length).toBe(0) // not left describing the point's stale, pre-pan position
    })

    it("points+view: hover and click still work over the full-viewport view layer", async () => {
        // Regression: :view used to win every drag hitTest and suppress element hover/click.
        const m: Manifest = {
            width: 1200, height: 800, scaling: 2,
            transforms: { ax1: { xlims: [0, 10], ylims: [0, 100], xscale: "identity", yscale: "identity",
                viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false } },
            layers: [
                { id: "pts", kind: "circles", geometry: [600, 400, 20], payloads: [{ i: 0 }],
                    axis: "ax1", events: ["click", "hover"] },
                { id: "view", kind: "view", axis: "ax1", events: ["drag"], payloads: [],
                    geometry: { x: 0, y: 0, w: 1200, h: 800, mode: "pan" } },
            ],
        }
        const { host, script } = setup()
        mount(script, m)
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        const tip = shadow.querySelector(".masque-tip") as HTMLElement
        // hover over the point (client 300,200 → image 600,400)
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 300, clientY: 200, bubbles: true }))
        expect(tip.classList.contains("show")).toBe(true)
        expect(surface.classList.contains("hot")).toBe(true)
        // empty area: grab cursor from view, no hover tip
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 50, clientY: 50, bubbles: true }))
        await new Promise<void>((r) => requestAnimationFrame(() => r()))
        expect(tip.classList.contains("show")).toBe(false)
        expect(surface.classList.contains("grab")).toBe(true)
        // tiny mousedown/up over the point must not swallow the subsequent click
        let clicked: { layer: string; index: number } | null = null
        host.addEventListener("input", () => {
            clicked = (host as unknown as { value: { pts: typeof clicked } }).value.pts
        })
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 300, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 301, clientY: 200, bubbles: true })) // 2 image-px
        surface.dispatchEvent(new MouseEvent("click", { clientX: 300, clientY: 200, bubbles: true }))
        expect(clicked).toMatchObject({ layer: "pts", index: 0 })
    })

    it("a view-pan drag readout doesn't inherit the previously-hovered point's accent colour", async () => {
        // Regression: applyDrag sets the drag-readout text via setTipText/setTipVisible
        // directly, not applyTipHtml (the only place that calls setMarkAccent) — so a
        // --masque-mark-border left over from hovering a coloured point survived into the
        // readout tooltip for the whole drag, since applyMove keeps element hover alive
        // over a full-viewport :view hit (see the test above).
        const m: Manifest = {
            width: 1200, height: 800, scaling: 2,
            transforms: { ax1: { xlims: [0, 10], ylims: [0, 100], xscale: "identity", yscale: "identity",
                viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false } },
            layers: [
                { id: "pts", kind: "circles", geometry: [600, 400, 20], payloads: [{ i: 0 }],
                    axis: "ax1", events: ["click", "hover"], colors: "rgb(9,9,9)" },
                { id: "view", kind: "view", axis: "ax1", events: ["drag"], payloads: [],
                    geometry: { x: 0, y: 0, w: 1200, h: 800, mode: "pan" } },
            ],
        }
        const { host, script } = setup()
        mount(script, m)
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        const tip = shadow.querySelector(".masque-tip") as HTMLElement
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 300, clientY: 200, bubbles: true }))
        expect(tip.style.getPropertyValue("--masque-mark-border")).toBe("3px solid rgb(9,9,9)")
        // press-and-drag from that same spot starts a :view pan (a coloured point never
        // suppresses a :view drag hit): the point's tooltip goes, and the readout, in the
        // figure's corner (#526), wears no accent
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 300, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 320, clientY: 200, bubbles: true }))
        const readout = shadow.querySelector(".masque-readout") as HTMLElement
        expect(readout.classList.contains("show")).toBe(true)
        expect(readout.style.getPropertyValue("--masque-mark-border")).toBe("")
        expect(tip.classList.contains("show")).toBe(false)
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 320, clientY: 200, bubbles: true }))
    })

    it("does not re-show hover after view-pan release when the surface moved during drag", async () => {
        const m: Manifest = {
            width: 1200, height: 800, scaling: 2,
            transforms: { ax1: { xlims: [0, 10], ylims: [0, 100], xscale: "identity", yscale: "identity",
                viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false } },
            layers: [
                { id: "pts", kind: "circles", geometry: [600, 400, 20], payloads: [{ i: 0 }],
                    axis: "ax1", events: ["click", "hover"] },
                { id: "view", kind: "view", axis: "ax1", events: ["drag"], payloads: [],
                    geometry: { x: 0, y: 0, w: 1200, h: 800, mode: "pan" } },
            ],
        }
        const { host, script } = setup()
        mount(script, m)
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        const tip = shadow.querySelector(".masque-tip") as HTMLElement
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 50, clientY: 50, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 200, clientY: 120, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 300, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 300, clientY: 200, bubbles: true }))
        expect(tip.classList.contains("show")).toBe(false)
        await new Promise<void>((r) => requestAnimationFrame(() => r()))
        expect(tip.classList.contains("show")).toBe(false)
        expect(hiChildren(shadow).length).toBe(0)
    })

    // #102/§12.3: Shift+drag still arbitrates to the view layer over an ROI underneath it (the
    // routing this test's name references) — what changed is that winning the arbitration no
    // longer means a bond commit. Without a `requestFrame` mock there'd be no observable signal
    // that Shift actually routed to VIEW rather than just silently doing nothing over the ROI,
    // so this asserts BOTH: the ROI does NOT commit under Shift, and the gesture channel DOES
    // receive an orbit request with the expected azimuth/elevation — the only way now to prove
    // arbitration picked view, not "this drag matched nothing at all."
    it("drag-to-orbit requests azimuth/elevation frames, commits nothing; Shift+drag beats ROI", async () => {
        const m: Manifest = {
            width: 1200, height: 800, scaling: 2,
            transforms: {
                ax1: { xlims: [0, 10], ylims: [0, 100], xscale: "identity", yscale: "identity",
                    viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false },
                ax3: { xlims: [0, 1], ylims: [0, 1], xscale: "identity", yscale: "identity",
                    viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false, is3d: true },
            },
            layers: [
                { id: "roi", kind: "roi", axis: "ax1", events: ["drag"], payloads: [],
                    geometry: { x: 200, y: 200, w: 400, h: 400, handle: 16 } },
                { id: "view", kind: "view", axis: "ax3", events: ["drag"], payloads: [],
                    geometry: { x: 0, y: 0, w: 1200, h: 800, mode: "orbit", azimuth: 0.4, elevation: 0.5 } },
            ],
        }
        const { host, script } = setup()
        const requestFrame = vi.fn(async (_input: Record<string, unknown>) => ({ png: new Uint8Array([1, 2, 3]) }))
        mount(script, m, undefined, requestFrame)
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        let committed: { layer: string; payload: { azimuth: number; elevation: number } } | null = null
        host.addEventListener("input", () => {
            committed = (host as unknown as { value: { roi: typeof committed } }).value.roi
        })
        // without Shift: ROI wins over view (layer order) and still commits — ROI settling
        // bounds is a data interaction (§12.1), unaffected by #102.
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 200, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 250, clientY: 200, bubbles: true }))
        expect(committed!.layer).toBe("roi")
        expect(requestFrame).not.toHaveBeenCalled()
        // with Shift: view orbit wins even over ROI interior, but commits nothing.
        committed = null
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 200, clientY: 200, bubbles: true, shiftKey: true }))
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 500, clientY: 200, bubbles: true, shiftKey: true }))
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 500, clientY: 200, bubbles: true, shiftKey: true }))
        await Promise.resolve()
        expect(committed).toBeNull()
        expect(requestFrame).toHaveBeenCalled()
        const calls = requestFrame.mock.calls; const last = calls[calls.length - 1][0]
        expect(last).toMatchObject({ id: "view", settle: true })
        // image Δx = 600; sens = π/1200 → Δaz = −π/2
        expect(last.azimuth as number).toBeCloseTo(0.4 - Math.PI / 2)
        expect(last.elevation as number).toBeCloseTo(0.5)
    })

    // #102 tripwire #3: a manifest swap mid-gesture must not drop a selection made before (or
    // even during) the drag — #107's "axis click preserves selection" regression lived in this
    // exact spot. The mock response's "pts" layer moves to a NEW position, simulating what a
    // real pan does to every layer on the panned axis; the selection ring has to track it.
    it("a frame swap with a new manifest preserves the live selection at its NEW coordinates", async () => {
        // Two points, unselected at mount — the test SELECTS index 1 itself (a real click), so
        // the assertion below can distinguish "applyFrame re-keyed the LIVE selection" from
        // "applyFrame re-hydrated from the new manifest's own initial" (round-1 review's
        // sharpest nit): movedManifest below declares initial index 0 on this field, a DIFFERENT
        // index than the one actually clicked. A re-hydration bug would show index 0 at its new
        // position; re-keying shows index 1 at ITS new position. The original fixture selected
        // index 0 via selected= in BOTH manifests, so it could not tell the two apart.
        const m: Manifest = {
            width: 1200, height: 800, scaling: 2,
            transforms: { ax1: { xlims: [0, 10], ylims: [0, 100], xscale: "identity", yscale: "identity",
                viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false } },
            layers: [
                { id: "pts", kind: "circles", geometry: [200, 400, 20, 900, 400, 20], payloads: [{ i: 0 }, { i: 1 }],
                    axis: "ax1", events: ["click", "hover"] },
                { id: "view", kind: "view", axis: "ax1", events: ["drag"], payloads: [],
                    geometry: { x: 0, y: 0, w: 1200, h: 800, mode: "pan" } },
            ],
        }
        const movedManifest: Manifest = {
            ...m,
            transforms: { ax1: { ...m.transforms.ax1, xlims: [-10, 0] } },
            layers: [
                // both points panned 200px left
                { ...m.layers[0], geometry: [0, 400, 20, 700, 400, 20] },
                m.layers[1],
            ],
            // deliberately NOT what the test clicks (index 1) — see the comment above.
            fields: ["pts"],
            initial: { pts: { layer: "pts", index: 0 } },
        }
        const { host, script } = setup()
        const requestFrame = vi.fn(async (_input: Record<string, unknown>) => ({ png: new Uint8Array([1, 2, 3]), manifest: movedManifest }))
        mount(script, m, undefined, requestFrame)
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement

        // Real click on index 1 (image px 900,400 -> CSS 450,200 at this fixture's 2x scale).
        surface.dispatchEvent(new MouseEvent("click", { clientX: 450, clientY: 200, bubbles: true }))
        expect(fadeKept(shadow)).toEqual(["pts:1"])

        let fired = false
        host.addEventListener("input", () => { fired = true })
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 100, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 200, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 200, clientY: 200, bubbles: true }))
        await Promise.resolve(); await Promise.resolve(); await Promise.resolve()
        host.querySelector("img")!.dispatchEvent(new Event("load"))

        // The pick survived the manifest swap as index 1 — not index 0, which is what a selected=
        // re-hydration bug would show instead — and is drawn from the new frame's geometry.
        expect(fadeKept(shadow)).toEqual(["pts:1"])
        expect(fadeDraws(shadow)).toBeGreaterThan(1)
        expect(fired).toBe(false) // §12.3: the DRAG itself still commits nothing, even once a frame has landed
    })
})

describe("frame swap keeps a line's picked point (#335)", () => {
    it("re-keys the point pick to the same sample at its new position, or drops it if gone", async () => {
        const line = { id: "fit", kind: "lines" as const, geometry: [[200, 600, 600, 600, 1000, 600]], points: [[0, 0, 1, 1, 2, 2]],
            payloads: [{ index: 1 }], axis: "ax1", events: ["click", "hover"] as ("click" | "hover")[] }
        const view = { id: "view", kind: "view" as const, axis: "ax1", events: ["drag"] as "drag"[], payloads: [],
            geometry: { x: 0, y: 0, w: 1200, h: 800, mode: "pan" } }
        const t: Manifest["transforms"][string] = { xlims: [0, 10], ylims: [0, 100], xscale: "identity", yscale: "identity",
            viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false }
        const m: Manifest = { width: 1200, height: 800, scaling: 2, transforms: { ax1: t }, layers: [line, view] } as Manifest
        const pan = async (next: Manifest) => {
            const { host, script } = setup()
            mount(script, m, undefined, vi.fn(async () => ({ png: new Uint8Array([1, 2, 3]), manifest: next })))
            const shadow = shadowOf(host)
            const surface = shadow.querySelector(".surface") as HTMLElement
            surface.dispatchEvent(new MouseEvent("click", { clientX: 300, clientY: 300, bubbles: true })) // sample 1
            const ring = () => shadow.querySelector("svg.masque-edge g.sel .masque-halo > circle.masque-hi")
            expect(ring()?.getAttribute("cx")).toBe("600")
            surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 100, clientY: 200, bubbles: true }))
            surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 200, clientY: 200, bubbles: true }))
            surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 200, clientY: 200, bubbles: true }))
            await Promise.resolve(); await Promise.resolve(); await Promise.resolve()
            host.querySelector("img")!.dispatchEvent(new Event("load"))
            return ring()?.getAttribute("cx") ?? null
        }
        expect(await pan({ ...m, layers: [{ ...line, geometry: [[0, 600, 400, 600, 800, 600]] }, view] } as Manifest)).toBe("400")
        // The line lost its points (as on a frame that no longer ships them): the pick is dropped.
        expect(await pan({ ...m, layers: [{ ...line, points: undefined }, view] } as Manifest)).toBeNull()
    })
})

// Overlay visual recipes (locked — a color-dodge fill of #141414 plus a flat chrome edge,
// #7a7a7a on a light figure and #c8c8c8 on a dark one; see CLAUDE.md — do not reopen).
// Units are necessary, not live-verify: agents still run
// docs/dev/live-interaction-checklist.md (kind_sweep.mjs + polish_verify.mjs)
// on Cairo and WGL for interaction AND visual.
describe("overlay visual polish", () => {
    it("keeps the hover node across mousemove on the same marker", async () => {
        const { host, script } = setup()
        mount(script, manifest)
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 300, clientY: 200, bubbles: true }))
        const a = edgeHiGroup(shadow).firstElementChild as SVGElement // plain circle, no style.stroke → edge side (the stroke half)
        expect(a.classList.contains("masque-enter")).toBe(true)
        // still inside r=20 at image (600,400); scale 2 → client (301,201) = image (602,402)
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 301, clientY: 201, bubbles: true }))
        await flushFrame()
        const b = edgeHiGroup(shadow).firstElementChild as SVGElement
        expect(b).toBe(a)
    })

    it("does not re-animate a same-key selection when the wash remounts", async () => {
        const { host, script } = setup()
        mount(script, {
            width: 1200, height: 800, scaling: 2,
            transforms: { ax1: { xlims: [0, 10], ylims: [0, 100], xscale: "identity", yscale: "identity",
                viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false } },
            layers: [
                { id: "img", kind: "grid", axis: "ax1", events: ["hover"], payloads: [],
                    geometry: { xedges: [0, 200, 400, 600], yedges: [0, 200, 400, 600], ncols: 3, nrows: 3 } },
                { id: "roi", kind: "roi", axis: "ax1", events: ["drag"], payloads: [],
                    selects: "img", geometry: { x: 100, y: 100, w: 300, h: 300, handle: 16 } },
            ],
        })
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 125, clientY: 125, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 130, clientY: 125, bubbles: true }))
        const a = fillSelGroup(shadow).firstElementChild as SVGElement // rectfill → fill-only
        expect(a.classList.contains("masque-enter")).toBe(true)
        // rAF-coalesced: this second move lands on the trailing frame from the first, not synchronously.
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 135, clientY: 125, bubbles: true }))
        await flushFrame()
        // The picked cells are the same, so the element is kept as it is: nothing is redrawn.
        const b = fillSelGroup(shadow).firstElementChild as SVGElement
        expect(b).toBe(a)
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 135, clientY: 125, bubbles: true }))
    })

    it("a pick on a layer with an explicit hoverstyle stroke is drawn by the fade, not g.sel", () => {
        const { host, script } = setup()
        mount(script, {
            width: 1200, height: 800, scaling: 2, transforms: {},
            layers: [{
                id: "pts", kind: "circles", geometry: [300, 200, 20],
                payloads: [{ i: 0 }], axis: "ax1", events: ["click", "hover"],
                style: { stroke: "#123456", width: 2 },
            }],
            fields: ["pts"],
            initial: { pts: { layer: "pts", index: 0 } },
        })
        expect(fadeKept(shadowOf(host))).toEqual(["pts:0"])
        expect(fadeLone(shadowOf(host))).toEqual(["pts:0"]) // outlined in the explicit stroke: no colors
        expect(selChildren(shadowOf(host)).length).toBe(0)
    })

    it("a plain mark with no colors and no style still gets a hover highlight, split across fill+edge", () => {
        const { host, script } = setup()
        mount(script, manifest)
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 300, clientY: 200, bubbles: true }))
        const fillEl = fillHiGroup(shadowOf(host)).firstElementChild as SVGElement
        const edgeEl = coreOf(edgeHiGroup(shadowOf(host)).firstElementChild)
        expect(fillEl.tagName.toLowerCase()).toBe("circle")
        expect(edgeEl.tagName.toLowerCase()).toBe("circle")
        expect(fillEl.style.getPropertyValue("--masque-hi-stroke")).toBe("")
        expect(edgeEl.style.getPropertyValue("--masque-hi-stroke")).toBe("")
        expect(plainHiGroup(shadowOf(host)).children.length).toBe(0) // nothing landed on the plain side
    })

    it("fades hover chrome out instead of instant remove", async () => {
        const { host, script } = setup()
        mount(script, manifest)
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 300, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointerleave", { bubbles: true }))
        // closed mark, no style.stroke → both fill and edge shapes fade together, as one unit.
        const leavingFill = fillHiGroup(shadow).firstElementChild as SVGElement
        const leavingEdge = edgeHiGroup(shadow).firstElementChild as SVGElement
        expect(leavingFill.classList.contains("masque-leave")).toBe(true)
        expect(leavingEdge.classList.contains("masque-leave")).toBe(true)
        await new Promise((r) => setTimeout(r, 120))
        expect(hiChildren(shadow).length).toBe(0)
    })

    it("hover on a closed mark splits into a fill shape (svg.masque-fill) and a halo (svg.masque-edge), no colour/fill attributes, opaque", () => {
        const { host, script } = setup()
        mount(script, manifest)
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 300, clientY: 200, bubbles: true }))
        const fillEl = fillHiGroup(shadow).firstElementChild as SVGElement
        const halo = edgeHiGroup(shadow).firstElementChild as SVGElement
        const edgeEl = coreOf(halo)
        expect(fillEl.tagName.toLowerCase()).toBe("circle")
        expect(fillEl.classList.contains("masque-hi")).toBe(true)
        expect(fillEl.classList.contains("masque-fillshape")).toBe(true)
        expect(fillEl.getAttribute("fill")).toBeNull() // the svg.masque-fill stylesheet rule handles the tint
        expect(fillEl.closest("svg")!.classList.contains("masque-fill")).toBe(true)

        expect(edgeEl.tagName.toLowerCase()).toBe("circle")
        expect(edgeEl.classList.contains("masque-hi")).toBe(true)
        expect(edgeEl.classList.contains("masque-hover")).toBe(true)
        expect(edgeEl.classList.contains("masque-wash")).toBe(false)
        expect(edgeEl.getAttribute("stroke")).toBeNull() // colour comes from the stylesheet, not a presentation attribute
        expect(edgeEl.getAttribute("stroke-width")).toBeNull() // the stylesheet's --masque-hover-width
        expect(edgeEl.getAttribute("stroke-opacity")).toBeNull() // fully opaque
        // A point: the bands sit outside its edge (a mask cuts the mark), casing, ink, casing.
        expect(["masque-halo", "masque-halo-out", "masque-halo-hover"].every((c) => halo.classList.contains(c))).toBe(true)
        const bands = [...halo.children].filter((c) => c.tagName !== "mask")
        expect(bands.map((b) => b.classList.contains("masque-halo-case") ? "case" : "ink")).toEqual(["case", "ink", "case"])
        expect(bands.every((b) => b.getAttribute("r") === "20")).toBe(true)
        const mask = halo.querySelector("mask")!
        expect(halo.getAttribute("mask")).toBe(`url(#${mask.id})`)
        expect(mask.querySelector("circle")!.getAttribute("fill")).toBe("black")
        // The stroke lives in svg.masque-edge; that svg does not blend.
        expect(edgeEl.closest("svg")!.classList.contains("masque-edge")).toBe(true)
    })

    it("hover on an open (seg) mark is edge-only — a line has no interior, so no fill shape is drawn", () => {
        const { host, script } = setup()
        mount(script, {
            width: 1200, height: 800, scaling: 2, transforms: {},
            layers: [{
                id: "segs", kind: "segments", geometry: [100, 100, 400, 200],
                payloads: [{ i: 0 }], axis: "ax1", events: ["hover"],
            }],
        })
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 125, clientY: 75, bubbles: true }))
        const halo = edgeHiGroup(shadowOf(host)).firstElementChild as SVGElement
        const el = coreOf(halo)
        expect(el.tagName.toLowerCase()).toBe("line")
        expect(el.classList.contains("masque-hi")).toBe(true)
        expect(el.classList.contains("masque-hover")).toBe(true)
        expect(el.getAttribute("fill")).toBeNull()
        // Cased on both sides, outside the line's own drawn width, which the mask cuts out.
        expect(halo.classList.contains("masque-halo-line")).toBe(true)
        expect(halo.style.getPropertyValue("--masque-lw")).toBe("1.5")
        expect(halo.querySelector("mask > line")!.getAttribute("stroke-width")).toBe("1.5")
        expect(fillHiGroup(shadowOf(host)).children.length).toBe(0) // no fill shape for an open mark
    })

    it("hovering a picked closed mark draws the hover highlight over it, and its tooltip", async () => {
        const { host, script } = setup()
        mount(script, {
            width: 1200, height: 800, scaling: 2, transforms: {},
            layers: [{
                id: "pts", kind: "circles", geometry: [300, 200, 20],
                payloads: [{ i: 0 }], axis: "ax1", events: ["click", "hover"],
            }],
            fields: ["pts"],
            initial: { pts: { layer: "pts", index: 0 } },
        })
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        expect(fadeKept(shadow)).toEqual(["pts:0"])
        // circle centre is image (300,200); display scale 1200/600=2 -> client (150,100). The pick
        // has no selected stroke for a hover stroke to thin, so the hover recipe draws as usual.
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 150, clientY: 100, bubbles: true }))
        await flushFrame()
        expect(fillHiGroup(shadow).children.length).toBe(1)
        expect(edgeHiGroup(shadow).children.length).toBe(1)
        expect(fadeKept(shadow)).toEqual(["pts:0"])
        const tip = shadow.querySelector(".masque-tip") as HTMLElement
        expect(tip.classList.contains("show")).toBe(true)
    })

    it("a picked closed mark draws nothing in g.sel: the fade keeps it, and outlines it when it is alone", () => {
        const { host, script } = setup()
        mount(script, {
            width: 1200, height: 800, scaling: 2, transforms: {},
            layers: [{
                // 0 and 1 are 10px apart (closer than one radius): neither is lone. 2 is far off.
                id: "pts", kind: "circles", geometry: [300, 200, 20, 350, 200, 20, 900, 600, 20, 600, 400, 20],
                payloads: [{ i: 0 }, { i: 1 }, { i: 2 }, { i: 3 }], axis: "ax1", events: ["click", "hover"], many: true,
            }],
            fields: ["pts"],
            initial: { pts: { items: [{ layer: "pts", index: 0 }, { layer: "pts", index: 1 }, { layer: "pts", index: 2 }] } },
        })
        const shadow = shadowOf(host)
        expect(selChildren(shadow).length).toBe(0)
        expect(fadeKept(shadow)).toEqual(["pts:0", "pts:1", "pts:2"])
        expect(fadeLone(shadow)).toEqual(["pts:2"])
        const wrap = shadow.querySelector(".masque-fade") as HTMLElement
        expect(wrap.dataset.faded).toBe("1") // pts:3
        expect(wrap.dataset.axis).toBe("ax1")
    })

    it("hover outline uses the geometry r exactly, concentric with the marker", () => {
        const { host, script } = setup()
        mount(script, manifest)
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 300, clientY: 200, bubbles: true }))
        const el = coreOf(edgeHiGroup(shadowOf(host)).firstElementChild)
        expect(el.getAttribute("r")).toBe("20") // geometry r=20, on the mark edge (no +2)
        expect(el.getAttribute("cx")).toBe("600")
        expect(el.getAttribute("cy")).toBe("400")
    })

    it("pins the overlay box to the base, not a smaller host (WGL/DPR offset)", () => {
        // Live bug: WGLMakie can size the <canvas> wider than .ip-host. Overlay was inset:0
        // on the host, so g.sel sat left of the marker. Pin to the base rect.
        const host = document.createElement("div")
        host.getBoundingClientRect = () =>
            ({ left: 10, top: 20, width: 680, height: 320, right: 690, bottom: 340, x: 10, y: 20, toJSON() {} }) as DOMRect
        const canvas = document.createElement("canvas")
        canvas.getBoundingClientRect = () =>
            ({ left: 10, top: 20, width: 720, height: 320, right: 730, bottom: 340, x: 10, y: 20, toJSON() {} }) as DOMRect
        const script = document.createElement("script")
        host.append(canvas, script)
        document.body.append(host)
        mount(script, {
            width: 1440, height: 640, scaling: 2, transforms: {},
            layers: [{
                id: "pts", kind: "circles", geometry: [100, 100, 20],
                payloads: [{ i: 0 }], axis: "ax1", events: ["click", "hover"],
            }],
            fields: ["pts"],
            initial: { pts: { layer: "pts", index: 0 } },
        })
        const overlay = host.lastElementChild as HTMLElement
        expect(overlay.style.width).toBe("720px")
        expect(overlay.style.height).toBe("320px")
        expect(overlay.style.left).toBe("0px")
        expect(overlay.style.top).toBe("0px")
        // The fade's canvases fill the overlay box, so they sit on the base too.
        expect(fadeKept(shadowOf(host))).toEqual(["pts:0"])
    })

    it("remount with a new initial paints g.sel for the new index (click → bond → selected=)", () => {
        const { host, script } = setup()
        const layer: HitLayer = {
            id: "pts", kind: "circles", geometry: [300, 200, 20, 600, 400, 20],
            payloads: [{ i: 0 }, { i: 1 }], axis: "ax1", events: ["click", "hover"],
        }
        const m = (sel: number[]): Manifest =>
            ({ width: 1200, height: 800, scaling: 2, transforms: {}, layers: [layer],
                fields: ["pts"], initial: { pts: { layer: "pts", index: sel[0] } } })
        let resolve!: () => void
        const inval = new Promise<void>((r) => { resolve = r })
        mount(script, m([0]), inval)
        expect(fadeKept(shadowOf(host))).toEqual(["pts:0"])
        resolve()
        return inval.then(() => Promise.resolve()).then(() => {
            const script2 = document.createElement("script")
            host.append(script2)
            mount(script2, m([1]))
            expect(fadeKept(shadowOf(host))).toEqual(["pts:1"])
        })
    })

    it("selected open geometry gets a selected halo along it (class-based colour, fill none)", () => {
        const { host, script } = setup()
        mount(script, {
            width: 1200, height: 800, scaling: 2, transforms: {},
            layers: [{
                id: "segs", kind: "segments", geometry: [100, 100, 400, 200],
                payloads: [{ i: 0 }], axis: "ax1", events: ["click", "hover"],
            }],
            fields: ["segs"],
            initial: { segs: { layer: "segs", index: 0 } },
        })
        expect(plainSelGroup(shadowOf(host)).children.length).toBe(0)
        const node = edgeSelGroup(shadowOf(host)).querySelector(".masque-halo") as SVGElement
        expect(["masque-halo", "masque-halo-line", "masque-halo-selected"].every((c) => node.classList.contains(c))).toBe(true)
        const lines = [...node.children].filter((c) => c.tagName === "line")
        expect(lines.length).toBe(3)
        expect(lines.every((ln) => ln.getAttribute("fill") === null)).toBe(true)
        expect(lines.every((ln) => ln.getAttribute("stroke") === null)).toBe(true)
        expect(coreOf(node).classList.contains("masque-wash")).toBe(true)
    })

    it("threshold line gets masque-hi with no explicit --masque-hi-stroke when style is missing", () => {
        const { host, script } = setup()
        mount(script, {
            width: 1200, height: 800, scaling: 2,
            transforms: { ax1: { xlims: [0, 10], ylims: [0, 100], xscale: "identity", yscale: "identity",
                viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false } },
            layers: [{ id: "thr", kind: "threshold", axis: "ax1", events: ["drag"], payloads: [],
                geometry: { orientation: "h", pos: 400, span: [0, 1200] } }],
        })
        const line = shadowOf(host).querySelector("line") as SVGLineElement
        expect(line.classList.contains("masque-hi")).toBe(true)
        expect(line.getAttribute("stroke")).toBeNull()
        expect(line.style.getPropertyValue("--masque-hi-stroke")).toBe("")
    })

    it("tooltip show/hide uses a class so opacity can fade", () => {
        const { host, script } = setup()
        mount(script, manifest)
        const shadow = shadowOf(host)
        const tip = shadow.querySelector(".masque-tip") as HTMLElement
        const surface = shadow.querySelector(".surface") as HTMLElement
        expect(tip.classList.contains("show")).toBe(false)
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 300, clientY: 200, bubbles: true }))
        expect(tip.classList.contains("show")).toBe(true)
        surface.dispatchEvent(new PointerEvent("pointerleave", { bubbles: true }))
        expect(tip.classList.contains("show")).toBe(false)
    })

    it("overlay CSS honors prefers-reduced-motion", () => {
        const { host, script } = setup()
        mount(script, manifest)
        const css = shadowOf(host).querySelector("style")!.textContent!
        expect(css).toMatch(/prefers-reduced-motion:\s*reduce/)
        expect(css).toMatch(/opacity/)
    })

    it("tooltip CSS follows prefers-color-scheme (Pluto's only theme signal), not alert red", () => {
        const { host, script } = setup()
        mount(script, manifest)
        const css = shadowOf(host).querySelector("style")!.textContent!
        expect(css).toMatch(/prefers-color-scheme:\s*dark/)
        expect(css).toMatch(/#1e1e1e/)
        expect(css).toMatch(/#e8e8e8/)
        expect(css).toMatch(/#ffffff/)
        expect(css).not.toMatch(/#ff3b30/)
    })

    it("overlay CSS defines chrome ink, an unblended edge stroke, and the dodge-fill fallback", () => {
        const { host, script } = setup()
        mount(script, manifest)
        const css = shadowOf(host).querySelector("style")!.textContent!
        expect(css).toMatch(/--masque-ink/)
        expect(css).toMatch(/--masque-chrome/)
        expect(css).toMatch(/--masque-hi-stroke/)
        expect(css).toMatch(/\.masque-handle/)
        expect(css).toMatch(/svg\.masque-fill \{ mix-blend-mode: color-dodge/)
        expect(css).not.toMatch(/svg\.masque-edge \{ mix-blend-mode:/)
        expect(css).toMatch(/--masque-hi-c: var\(--masque-hi-stroke, var\(--masque-chrome\)\)/)
        expect(css).toMatch(/@supports not \(mix-blend-mode: color-dodge\) \{\s*svg\.masque-fill \.masque-hi\.masque-fillshape \{ fill: var\(--masque-chrome\); fill-opacity: var\(--masque-noblend-fill-opacity, 0\.18\); \}/)
    })

    it("does not rewrite tooltip HTML on same-hit mousemove", async () => {
        const { host, script } = setup()
        mount(script, manifest)
        const shadow = shadowOf(host)
        const tip = shadow.querySelector(".masque-tip") as HTMLElement
        const surface = shadow.querySelector(".surface") as HTMLElement
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 300, clientY: 200, bubbles: true }))
        expect(tip.classList.contains("show")).toBe(true)
        const html = tip.innerHTML
        let writes = 0
        const desc = Object.getOwnPropertyDescriptor(Element.prototype, "innerHTML")!
        Object.defineProperty(tip, "innerHTML", {
            configurable: true,
            get() { return html },
            set(v: string) { writes++; desc.set!.call(this, v) },
        })
        const left0 = tip.style.left, top0 = tip.style.top
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 301, clientY: 201, bubbles: true }))
        await flushFrame()
        expect(writes).toBe(0)
        expect(tip.innerHTML).toBe(html)
        // Mark-anchored, not cursor-following: a circle's anchor is its own centre/top edge, so
        // moving the cursor within the same circle must NOT move the tooltip.
        expect(tip.style.left).toBe(left0)
        expect(tip.style.top).toBe(top0)
    })

    it("does not remeasure the tip on same-hit mousemove", async () => {
        const { host, script } = setup()
        mount(script, manifest)
        const shadow = shadowOf(host)
        const tip = shadow.querySelector(".masque-tip") as HTMLElement
        const surface = shadow.querySelector(".surface") as HTMLElement
        let sizeReads = 0
        Object.defineProperty(tip, "offsetWidth", { configurable: true, get() { sizeReads++; return 120 } })
        Object.defineProperty(tip, "offsetHeight", { configurable: true, get() { sizeReads++; return 40 } })
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 300, clientY: 200, bubbles: true }))
        expect(sizeReads).toBeGreaterThan(0)
        const afterFirst = sizeReads
        const left0 = tip.style.left, top0 = tip.style.top
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 301, clientY: 201, bubbles: true }))
        await flushFrame()
        expect(sizeReads).toBe(afterFirst)
        // Mark-anchored: the tooltip position is derived from the circle's own geometry, not the
        // cursor, so it stays put while the cursor moves within the same circle.
        expect(tip.style.left).toBe(left0)
        expect(tip.style.top).toBe(top0)
    })

    it("remeasures the tip after a zero first layout and shifts it inside the surface via the caret", async () => {
        const { host, script } = setup()
        // same-hit HTML: a circle near the 600×400 surface corner (image 1160,760 → client 580,380)
        mount(script, {
            width: 1200, height: 800, scaling: 2, transforms: {},
            layers: [{ id: "pts", kind: "circles", geometry: [1160, 760, 20], payloads: [{ i: 0 }],
                axis: "ax1", events: ["click", "hover"] }],
        })
        const shadow = shadowOf(host)
        const tip = shadow.querySelector(".masque-tip") as HTMLElement
        const surface = shadow.querySelector(".surface") as HTMLElement
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 580, clientY: 380, bubbles: true }))
        expect(tip.classList.contains("show")).toBe(true)
        Object.defineProperty(tip, "offsetWidth", { configurable: true, value: 220 })
        Object.defineProperty(tip, "offsetHeight", { configurable: true, value: 80 })
        Object.defineProperty(surface, "clientWidth", { configurable: true, value: 600 })
        Object.defineProperty(surface, "clientHeight", { configurable: true, value: 400 })
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 581, clientY: 381, bubbles: true }))
        await flushFrame()
        // anchor css (580,380), top css 370: box fits above (280 >= EDGE_GAP) so it stays above
        // the mark (flip-y set — its "caret points down" meaning, not the cursor-following sense)
        // but the 220px-wide box centred on x=580 would clip the 600px-wide surface's right edge,
        // so it's shifted left and the caret moves to stay over the anchor.
        expect(tip.classList.contains("flip-y")).toBe(true)
        expect(tip.style.left).toBe("372px")
        expect(tip.style.top).toBe("280px")
        expect(tip.style.getPropertyValue("--masque-caret-x")).toBe("208px")
    })

    it("a segment tooltip slides along the line as the pointer moves within the same hit", async () => {
        const { host, script } = setup()
        mount(script, {
            width: 1200, height: 800, scaling: 2, transforms: {},
            layers: [{ id: "seg", kind: "segments", geometry: [0, 0, 1000, 0], payloads: [{ v: 1 }], axis: "ax1", events: ["hover"] }],
        })
        const shadow = shadowOf(host)
        const tip = shadow.querySelector(".masque-tip") as HTMLElement
        const surface = shadow.querySelector(".surface") as HTMLElement
        // image (100,0) == client (50,0); still the same segment, hit-tol away from the line
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 50, clientY: 0, bubbles: true }))
        expect(tip.style.left).toBe("50px") // anchor.x = 100 image px -> 50 css px
        // image (400,0) == client (200,0): same hit, different point on the line
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 200, clientY: 0, bubbles: true }))
        await flushFrame()
        expect(tip.style.left).toBe("200px")
    })

    it("without the Popover API the tooltip stays in the figure and never asks for :popover-open", () => {
        const { host, script } = setup()
        mount(script, manifest)
        const shadow = shadowOf(host)
        const tip = shadow.querySelector(".masque-tip") as HTMLElement
        const surface = shadow.querySelector(".surface") as HTMLElement
        expect(tip.hasAttribute("popover")).toBe(false)
        // An older browser rejects the selector outright.
        const matches = tip.matches.bind(tip)
        tip.matches = (sel: string) => {
            if (sel.includes(":popover-open")) throw new SyntaxError(sel)
            return matches(sel)
        }
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 300, clientY: 200, bubbles: true }))
        expect(tip.classList.contains("show")).toBe(true)
        expect(tip.style.left).not.toBe("")
    })

    it("with the Popover API the tooltip leaves the figure and follows it on scroll", () => {
        // A stand-in for the browser's top layer: happy-dom has no Popover API.
        const proto = HTMLElement.prototype as unknown as { showPopover?: () => void }
        const had = proto.showPopover
        proto.showPopover = function (this: HTMLElement) { this.dataset.open = "1" }
        try {
            const { host, img, script } = setup()
            mount(script, {
                width: 1200, height: 800, scaling: 2, transforms: {},
                layers: [{ id: "pts", kind: "circles", geometry: [40, 40, 20], payloads: [{ i: 0 }],
                    axis: "ax1", events: ["hover"] }],
            })
            const shadow = shadowOf(host)
            const tip = shadow.querySelector(".masque-tip") as HTMLElement
            const surface = shadow.querySelector(".surface") as HTMLElement
            expect(tip.getAttribute("popover")).toBe("manual")
            const matches = tip.matches.bind(tip)
            tip.matches = (sel: string) => sel.includes(":popover-open") ? tip.dataset.open === "1" : matches(sel)
            Object.defineProperty(tip, "offsetWidth", { configurable: true, value: 220 })
            Object.defineProperty(tip, "offsetHeight", { configurable: true, value: 80 })
            Object.defineProperty(document.documentElement, "clientWidth", { configurable: true, value: 1000 })
            Object.defineProperty(document.documentElement, "clientHeight", { configurable: true, value: 900 })
            let top = 300
            img.getBoundingClientRect = surface.getBoundingClientRect = () => new DOMRect(100, top, 600, 400)
            // Mark at css (20,20), its top edge at 10: inside the figure the box would flip below
            // it; in window px (120,310) there is room above, so it stays above, past the edge.
            surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 120, clientY: 320, bubbles: true }))
            expect(tip.dataset.open).toBe("1")
            expect(tip.classList.contains("show")).toBe(true)
            expect(tip.classList.contains("flip-y")).toBe(true)
            expect(tip.style.left).toBe("10px") // 120 - 110, clear of the window's 8px edge gap
            expect(tip.style.top).toBe("220px") // 310 - 10 - 80
            top = 250
            window.dispatchEvent(new Event("scroll"))
            expect(tip.style.top).toBe("170px")
            // Scrolled out of the window, the box leaves with its mark instead of pinning to the
            // window's top: mark at window y -480, its top edge at -490.
            top = -500
            window.dispatchEvent(new Event("scroll"))
            expect(tip.style.top).toBe("-580px") // -490 - 10 - 80
            expect(tip.style.left).toBe("10px") // 120 - 110
            top = 250
            window.dispatchEvent(new Event("scroll"))
            expect(tip.style.top).toBe("170px")
        } finally {
            if (had) proto.showPopover = had
            else delete proto.showPopover
            delete (document.documentElement as unknown as Record<string, unknown>).clientWidth
            delete (document.documentElement as unknown as Record<string, unknown>).clientHeight
        }
    })

    it("a rect (bar) tooltip anchors at its top-centre, not its centre", () => {
        const { host, script } = setup()
        mount(script, {
            width: 1200, height: 800, scaling: 2, transforms: {},
            layers: [{ id: "bars", kind: "rects", geometry: [600, 400, 100, 200], payloads: [{ v: 1 }], axis: "ax1", events: ["hover"] }],
        })
        const shadow = shadowOf(host)
        const tip = shadow.querySelector(".masque-tip") as HTMLElement
        const surface = shadow.querySelector(".surface") as HTMLElement
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 300, clientY: 200, bubbles: true }))
        // cy(400) - h/2(100) = 300 image px -> 150 css px; degenerate branch: left=x, top=top-10
        expect(tip.style.left).toBe("300px")
        expect(tip.style.top).toBe("140px")
    })

    it("coalesces extra same-frame mousemove to the last event", async () => {
        const { host, script } = setup()
        mount(script, {
            width: 1200, height: 800, scaling: 2,
            transforms: { ax1: { xlims: [0, 5], ylims: [0, 5], xscale: "identity", yscale: "identity",
                viewport: [100, 100, 400, 400], xreversed: false, yreversed: false } },
            layers: [{ id: "axis", kind: "axis", geometry: null, payloads: [], axis: "ax1", events: ["hover"] }],
        })
        const shadow = shadowOf(host)
        const tip = shadow.querySelector(".masque-tip") as HTMLElement
        const surface = shadow.querySelector(".surface") as HTMLElement
        let writes = 0
        const desc = Object.getOwnPropertyDescriptor(Element.prototype, "innerHTML")!
        Object.defineProperty(tip, "innerHTML", {
            configurable: true,
            get() { return desc.get!.call(this) },
            set(v: string) { writes++; desc.set!.call(this, v) },
        })
        for (let i = 0; i < 8; i++) {
            surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 200 + i, clientY: 200, bubbles: true }))
        }
        expect(writes).toBeLessThan(8)
        await new Promise<void>((r) => requestAnimationFrame(() => r()))
        expect(tip.classList.contains("show")).toBe(true)
        expect(tip.innerHTML).toContain("x=")
    })

    it("clamps the tip near the bottom-right edge and keeps the caret on the pointer", async () => {
        const { host, script } = setup()
        // axis layer: hover anywhere inside the viewport so we can park the cursor at the edge
        mount(script, {
            width: 1200, height: 800, scaling: 2,
            transforms: { ax1: { xlims: [0, 10], ylims: [0, 10], xscale: "identity", yscale: "identity",
                viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false } },
            layers: [{ id: "axis", kind: "axis", geometry: null, payloads: [], axis: "ax1", events: ["hover"] }],
        })
        const shadow = shadowOf(host)
        const tip = shadow.querySelector(".masque-tip") as HTMLElement
        const surface = shadow.querySelector(".surface") as HTMLElement
        Object.defineProperty(tip, "offsetWidth", { configurable: true, value: 220 })
        Object.defineProperty(tip, "offsetHeight", { configurable: true, value: 80 })
        Object.defineProperty(surface, "clientWidth", { configurable: true, value: 600 })
        Object.defineProperty(surface, "clientHeight", { configurable: true, value: 400 })
        // client (580, 380) is inside the axis viewport and near the 600×400 surface corner
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 580, clientY: 380, bubbles: true }))
        expect(tip.classList.contains("show")).toBe(true)
        // Below the pointer would clip the bottom, so the box goes above it (caret underneath).
        // The box clamps 8px inside the right edge, and the caret moves to stay on the pointer.
        expect(tip.classList.contains("flip-y")).toBe(true)
        expect(tip.style.left).toBe("372px") // 600 - 220 - TIP_GAP
        expect(tip.style.top).toBe("290px") // 380 - 80 - TIP_OFFSET
        expect(tip.style.getPropertyValue("--masque-caret-x")).toBe("208px") // 580 - 372
        surface.dispatchEvent(new PointerEvent("pointerleave", { bubbles: true }))
        expect(tip.classList.contains("show")).toBe(false)
        expect(tip.classList.contains("flip-y")).toBe(true)
        await new Promise((r) => setTimeout(r, 120))
        expect(tip.classList.contains("flip-y")).toBe(false)
    })
})

describe("coverage gaps: grid-value tooltip, drag-target hover cursor, rects/polygons selected=, unsupported selects target", () => {
    it("grid hover tooltip shows '(i,j) = value' when values[] is present (not the no-value branch)", () => {
        const m: Manifest = {
            width: 1200, height: 800, scaling: 2, transforms: {},
            layers: [{ id: "hm", kind: "grid", axis: "ax1", events: ["hover"], payloads: [],
                geometry: { xedges: [0, 10, 20], yedges: [0, 10, 20], ncols: 2, nrows: 2, values: [11, 12, 21, 22] } }],
        }
        const { host, script } = setup()
        mount(script, m)
        const shadow = shadowOf(host)
        const tip = shadow.querySelector(".masque-tip") as HTMLElement
        // scale = 1200/600 = 2 → client (7.5, 2.5) = image (15, 5), wire cell i=1,j=0 → values[0*2+1]=12
        // The tooltip prints the Julia 1-based cell, (2, 1).
        ;(shadow.querySelector(".surface") as HTMLElement)
            .dispatchEvent(new PointerEvent("pointermove", { clientX: 7.5, clientY: 2.5, bubbles: true }))
        expect(tip.classList.contains("show")).toBe(true)
        expect(tip.innerHTML).toBe("(2,1) = 12")
    })

    // #262: hovering a line reads out its nearest sample next to the line's own payload.
    describe("line readout", () => {
        const lineManifest = (extra: Partial<HitLayer> = {}, xcats?: string[]): Manifest => ({
            width: 1200, height: 800, scaling: 2,
            transforms: { ax1: { xlims: [0, 10], ylims: [0, 10], xscale: "identity", yscale: "identity",
                viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false, ...(xcats ? { xcats } : {}) } },
            layers: [{ id: "lines", kind: "lines", axis: "ax1", events: ["click", "hover"], payloads: [{ index: 1 }],
                geometry: [[100, 400, 300, 400, 500, 400]], points: [[1, 2.5, 2, 3.25, 3, 4]], ...extra }],
        })
        const hoverAt = (host: HTMLElement, x: number, y: number) => {
            const shadow = shadowOf(host)
            ;(shadow.querySelector(".surface") as HTMLElement)
                .dispatchEvent(new PointerEvent("pointermove", { clientX: x / 2, clientY: y / 2, bubbles: true }))
            return shadow.querySelector(".masque-tip") as HTMLElement
        }

        it("the default tooltip adds x and y of the nearest sample", () => {
            const { host, script } = setup()
            mount(script, lineManifest())
            const tip = hoverAt(host, 280, 402)
            expect(tip.textContent).toBe("index1x2y3.25")
        })

        it("a template can name i, x and y", () => {
            const { host, script } = setup()
            mount(script, lineManifest({ template: ["#", { f: "i" }, " at ", { f: "x" }, ", ", { f: "y" }] }))
            expect(hoverAt(host, 480, 398).innerHTML).toBe("#3 at 3, 4")
        })

        it("a categorical x shows the category label", () => {
            const { host, script } = setup()
            mount(script, lineManifest({}, ["a", "b", "c"]))
            expect(hoverAt(host, 120, 400).textContent).toBe("index1xay2.5")
        })

        it("no points, no readout: the tooltip is the payload alone", () => {
            const { host, script } = setup()
            mount(script, lineManifest({ points: undefined }))
            expect(hoverAt(host, 280, 402).textContent).toBe("index1")
        })

        const clickAt = (host: HTMLElement, x: number, y: number) =>
            (shadowOf(host).querySelector(".surface") as HTMLElement)
                .dispatchEvent(new MouseEvent("click", { clientX: x / 2, clientY: y / 2, bubbles: true }))
        const ringAt = (host: HTMLElement) => {
            const c = shadowOf(host).querySelector("svg.masque-edge g.sel .masque-halo > .masque-hi") as SVGCircleElement | null
            return c && c.tagName === "circle" ? [Number(c.getAttribute("cx")), Number(c.getAttribute("cy"))] : null
        }
        const valueOf = (host: HTMLElement) => (host as unknown as { value: Record<string, unknown> }).value

        it("a click near the axis edge picks the point inside, not the one past the limits", () => {
            const { host, script } = setup()
            // The last sample sits at x = 1500, past the plot's right edge at 1200.
            mount(script, lineManifest({ geometry: [[100, 400, 300, 400, 1500, 400]] }))
            clickAt(host, 1150, 402)
            expect(valueOf(host)).toEqual({ lines: { layer: "lines", index: 0, sample: 1 } })
            expect(ringAt(host)).toEqual([300, 400])
        })

        it("a click picks the nearest data point and rings it", () => {
            const { host, script } = setup()
            mount(script, lineManifest())
            clickAt(host, 280, 402)
            expect(valueOf(host)).toEqual({ lines: { layer: "lines", index: 0, sample: 1 } })
            expect(ringAt(host)).toEqual([300, 400])
            // The line itself carries no selected halo.
            expect(shadowOf(host).querySelector("svg.masque-edge g.sel path.masque-hi")).toBeNull()
        })

        it("another point moves the pick, and the same point again takes it back", () => {
            const { host, script } = setup()
            mount(script, lineManifest())
            clickAt(host, 280, 402)
            clickAt(host, 480, 398)
            expect(valueOf(host)).toEqual({ lines: { layer: "lines", index: 0, sample: 2 } })
            expect(ringAt(host)).toEqual([500, 400])
            clickAt(host, 490, 400)
            expect(valueOf(host)).toEqual({ lines: null })
            expect(ringAt(host)).toBeNull()
        })

        it("hovering a line whose point is picked still marks the hovered sample", () => {
            const { host, script } = setup()
            mount(script, lineManifest())
            clickAt(host, 280, 402)
            const shadow = shadowOf(host)
            ;(shadow.querySelector(".surface") as HTMLElement)
                .dispatchEvent(new PointerEvent("pointermove", { clientX: 60, clientY: 200, bubbles: true }))
            // The hover is a dot on the sample (100, 400), outside it, not a stroke along the line.
            const dot = shadow.querySelector("svg.masque-edge g.hi .masque-halo-out > circle.masque-hi")
            expect([dot?.getAttribute("cx"), dot?.getAttribute("cy")]).toEqual(["100", "400"])
            expect(shadow.querySelector("svg.masque-edge g.hi path.masque-hi")).toBeNull()
        })

        it("on a layer of several lines the pick names the line and the point", () => {
            const { host, script } = setup()
            mount(script, lineManifest({
                geometry: [[100, 400, 300, 400, 500, 400], [100, 200, 300, 200, 500, 200]],
                points: [[1, 2.5, 2, 3.25, 3, 4], [1, 7, 2, 8, 3, 9]], payloads: [{ index: 1 }, { index: 2 }],
            }))
            clickAt(host, 120, 204)
            expect(valueOf(host)).toEqual({ lines: { layer: "lines", index: 1, sample: 0 } })
            expect(ringAt(host)).toEqual([100, 200])
        })

        it("a line without points (on an Axis3) still picks the whole line", () => {
            const { host, script } = setup()
            mount(script, lineManifest({ points: undefined }))
            clickAt(host, 280, 402)
            expect(valueOf(host)).toEqual({ lines: { layer: "lines", index: 0 } })
            // Alone on its axis, the picked line keeps a halo along its length.
            expect(shadowOf(host).querySelector("svg.masque-edge g.sel .masque-halo-line > path.masque-hi")).not.toBeNull()
        })

        it("a starting value with a sample rings that point", () => {
            const { host, script } = setup()
            mount(script, { ...lineManifest(), initial: { lines: { layer: "lines", index: 0, sample: 2 } } })
            expect(ringAt(host)).toEqual([500, 400])
            // A second click there takes it back, as for a clicked pick.
            clickAt(host, 500, 400)
            expect(valueOf(host)).toEqual({ lines: null })
        })
    })

    it("a grid template sees the Julia 1-based cell, the same as pick.i/pick.j and the default tooltip", () => {
        const m: Manifest = {
            width: 1200, height: 800, scaling: 2, transforms: {},
            layers: [{ id: "hm", kind: "grid", axis: "ax1", events: ["hover"], payloads: [],
                template: ["cell ", { f: "i" }, ",", { f: "j" }, " = ", { f: "value" }],
                geometry: { xedges: [0, 10, 20], yedges: [0, 10, 20], ncols: 2, nrows: 2, values: [11, 12, 21, 22] } }],
        }
        const { host, script } = setup()
        mount(script, m)
        const shadow = shadowOf(host)
        const tip = shadow.querySelector(".masque-tip") as HTMLElement
        // Same point as above: wire cell i=1,j=0 is Julia cell (2, 1).
        ;(shadow.querySelector(".surface") as HTMLElement)
            .dispatchEvent(new PointerEvent("pointermove", { clientX: 7.5, clientY: 2.5, bubbles: true }))
        expect(tip.classList.contains("show")).toBe(true)
        expect(tip.innerHTML).toBe("cell 2,1 = 12")
    })

    // #290: per-cell payloads, row-major like values.
    describe("grid cell payloads", () => {
        const cellManifest = (payloads: unknown[], extra: Partial<HitLayer> = {}): Manifest => ({
            width: 1200, height: 800, scaling: 2, transforms: {},
            layers: [{ id: "hm", kind: "grid", axis: "ax1", events: ["click", "hover"], payloads,
                geometry: { xedges: [0, 10, 20], yedges: [0, 10, 20], ncols: 2, nrows: 2, values: [11, 12, 21, 22] }, ...extra }],
        })
        // Image (15, 5): wire cell i=1, j=0, row-major index 1.
        const hover = (host: HTMLElement) => {
            const shadow = shadowOf(host)
            ;(shadow.querySelector(".surface") as HTMLElement)
                .dispatchEvent(new PointerEvent("pointermove", { clientX: 7.5, clientY: 2.5, bubbles: true }))
            return shadow.querySelector(".masque-tip") as HTMLElement
        }
        const labels = [{ row: "a", col: "x" }, { row: "b", col: "x" }, { row: "a", col: "y" }, { row: "b", col: "y" }]

        it("the default tooltip is the cell's payload fields and its value", () => {
            const { host, script } = setup()
            mount(script, cellManifest(labels))
            expect(hover(host).textContent).toBe("rowbcolxvalue12")
        })

        it("a bare label payload reads 'label = value'", () => {
            const { host, script } = setup()
            mount(script, cellManifest(["p", "q", "r", "s"]))
            expect(hover(host).innerHTML).toBe("q = 12")
        })

        it("a template sees the payload fields next to i, j and value", () => {
            const { host, script } = setup()
            mount(script, cellManifest(labels, { template: ["(", { f: "row" }, ", ", { f: "col" }, ") = ", { f: "value" }, " at ", { f: "i" }] }))
            expect(hover(host).innerHTML).toBe("(b, x) = 12 at 2")
        })

        it("the cell's i, j and value win over a payload field of the same name", () => {
            const { host, script } = setup()
            mount(script, cellManifest([{ i: 99 }, { i: 99, value: "no" }, {}, {}], { template: [{ f: "i" }, " ", { f: "value" }] }))
            expect(hover(host).innerHTML).toBe("2 12")
        })

        it("without shipped values, a payload shows alone", () => {
            const noValues = (payloads: unknown[]): Manifest => {
                const m = cellManifest(payloads)
                delete (m.layers[0].geometry as { values?: number[] }).values
                return m
            }
            const a = setup()
            mount(a.script, noValues(["p", "q", "r", "s"]))
            expect(hover(a.host).innerHTML).toBe("q")
            const b = setup()
            mount(b.script, noValues(labels))
            expect(hover(b.host).textContent).toBe("rowbcolx")
        })

        it("a template names a bare payload as payload, and a null payload falls back to the default", () => {
            const a = setup()
            mount(a.script, cellManifest(["p", "q", "r", "s"], { template: [{ f: "payload" }, ": ", { f: "value" }] }))
            expect(hover(a.host).innerHTML).toBe("q: 12")
            const b = setup()
            mount(b.script, cellManifest([null, null, null, null], { template: [{ f: "i" }, ",", { f: "j" }] }))
            expect(hover(b.host).innerHTML).toBe("2,1")
            const c = setup()
            mount(c.script, cellManifest([null, null, null, null]))
            expect(hover(c.host).innerHTML).toBe("(2,1) = 12")
        })

        it("a click uploads the cell, not its payload (Julia looks it up)", () => {
            const { host, script } = setup()
            mount(script, cellManifest(labels))
            ;(shadowOf(host).querySelector(".surface") as HTMLElement)
                .dispatchEvent(new MouseEvent("click", { clientX: 7.5, clientY: 2.5, bubbles: true }))
            expect((host as unknown as { value: unknown }).value).toEqual({ hm: { layer: "hm", index: 1, payload: { i: 1, j: 0, value: 12 } } })
        })
    })

    it("a sampled grid's tooltip reads the source cell's payload", () => {
        // Same sample as below: image (15, 10) is source cell i=2, j=0, row-major payload index 2.
        const m: Manifest = {
            width: 1200, height: 800, scaling: 2, transforms: {},
            layers: [{ id: "hm", kind: "grid", axis: "ax1", events: ["hover"], payloads: ["a", "b", "c"],
                geometry: {
                    xedges: [0, 10, 20, 30], yedges: [0, 20], ncols: 3, nrows: 1,
                    sample: [7, 8], sncols: 2, snrows: 1,
                    sample_origin: [0, 0], sample_span: [30, 20], sample_px: 15,
                } }],
        }
        const { host, script } = setup()
        mount(script, m)
        const shadow = shadowOf(host)
        ;(shadow.querySelector(".surface") as HTMLElement)
            .dispatchEvent(new PointerEvent("pointermove", { clientX: 7.5, clientY: 5, bubbles: true }))
        expect((shadow.querySelector(".masque-tip") as HTMLElement).innerHTML).toBe("c = 8")
    })

    it("grid sample hover shows the pixel-center value, and a NaN sample shows nothing", () => {
        const m: Manifest = {
            width: 1200, height: 800, scaling: 2, transforms: {},
            layers: [{ id: "hm", kind: "grid", axis: "ax1", events: ["hover"], payloads: [],
                geometry: {
                    xedges: [0, 10, 20, 30], yedges: [0, 20], ncols: 3, nrows: 1,
                    sample: [7, 8], sncols: 2, snrows: 1,
                    sample_origin: [0, 0], sample_span: [30, 20], sample_px: 15,
                } }],
        }
        const { host, script } = setup()
        mount(script, m)
        const shadow = shadowOf(host)
        const tip = shadow.querySelector(".masque-tip") as HTMLElement
        const surface = shadow.querySelector(".surface") as HTMLElement
        // scale = 1200/600 = 2 → client (7.5, 5) = image (15, 10), the left edge of sample (1, 0).
        // That sample spans image x [15, 30], so its center is 22.5, source bin i=2 (between 20 and 30).
        // Tooltip is 1-based (3, 1) = the stored sample value 8.
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 7.5, clientY: 5, bubbles: true }))
        expect(tip.classList.contains("show")).toBe(true)
        expect(tip.innerHTML).toBe("(3,1) = 8")
        const hi = shadow.querySelector("svg.masque-edge .masque-hi") as SVGRectElement
        expect(hi).not.toBeNull()
        expect(hi.getAttribute("width")).toBe("15")
        // An in-grid NaN is still that cell. A second move on the same mount is rAF-deferred,
        // so this is a fresh widget. Image (15, 10) is sample 1, center 22.5, source bin i=2.
        const nanM: Manifest = {
            ...m,
            layers: [{ ...m.layers[0], geometry: { ...(m.layers[0].geometry as GridGeometry), sample: [7, NaN] } }],
        }
        const host2 = setup()
        mount(host2.script, nanM)
        const shadow2 = shadowOf(host2.host)
        const tip2 = shadow2.querySelector(".masque-tip") as HTMLElement
        ;(shadow2.querySelector(".surface") as HTMLElement)
            .dispatchEvent(new PointerEvent("pointermove", { clientX: 7.5, clientY: 5, bubbles: true }))
        expect(tip2.classList.contains("show")).toBe(true)
        expect(tip2.innerHTML).toBe("(3,1) = NaN")
        expect(shadow2.querySelector("svg.masque-edge .masque-hi")).not.toBeNull()
        // The same point is a miss when the source edges stop before the sample center.
        const miss: Manifest = {
            ...m,
            layers: [{
                ...m.layers[0],
                geometry: {
                    ...(m.layers[0].geometry as GridGeometry),
                    xedges: [0, 10], ncols: 1, sample: [NaN, NaN],
                },
            }],
        }
        const host3 = setup()
        mount(host3.script, miss)
        const tip3 = shadowOf(host3.host).querySelector(".masque-tip") as HTMLElement
        ;(shadowOf(host3.host).querySelector(".surface") as HTMLElement)
            .dispatchEvent(new PointerEvent("pointermove", { clientX: 7.5, clientY: 5, bubbles: true }))
        expect(tip3.classList.contains("show")).toBe(false)
    })

    it("grid hover tooltip shows '(i,j)' with no value when values[] was dropped", () => {
        const m: Manifest = {
            width: 1200, height: 800, scaling: 2, transforms: {},
            layers: [{ id: "hm", kind: "grid", axis: "ax1", events: ["hover"], payloads: [],
                geometry: { xedges: [0, 10, 20], yedges: [0, 10, 20], ncols: 2, nrows: 2 } }], // no values
        }
        const { host, script } = setup()
        mount(script, m)
        const shadow = shadowOf(host)
        const tip = shadow.querySelector(".masque-tip") as HTMLElement
        ;(shadow.querySelector(".surface") as HTMLElement)
            .dispatchEvent(new PointerEvent("pointermove", { clientX: 7.5, clientY: 2.5, bubbles: true }))
        expect(tip.classList.contains("show")).toBe(true)
        expect(tip.innerHTML).toBe("(2,1)")
    })

    it("hovering a drag-only target (no button pressed) shows a directional resize cursor and suppresses hover/tooltip", () => {
        const m: Manifest = {
            width: 1200, height: 800, scaling: 2,
            transforms: { ax1: { xlims: [0, 10], ylims: [0, 100], xscale: "identity", yscale: "identity",
                viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false } },
            layers: [{ id: "thr", kind: "threshold", axis: "ax1", events: ["drag"], payloads: [],
                geometry: { orientation: "h", pos: 400, span: [0, 1200] } }],
        }
        const { host, script } = setup()
        mount(script, m)
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        const tip = shadow.querySelector(".masque-tip") as HTMLElement
        const line = shadow.querySelector("line") as SVGLineElement
        // client (300,200) = image (600,400), exactly on the threshold line — a drag hit with no pointerdown
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 300, clientY: 200, bubbles: true }))
        // A horizontal threshold resizes vertically → ns-resize, not the generic grab cursor.
        expect(surface.classList.contains("cur-ns")).toBe(true)
        expect(surface.classList.contains("grab")).toBe(false)
        expect(surface.classList.contains("hot")).toBe(false)
        expect(tip.classList.contains("show")).toBe(false)
        expect(line.classList.contains("hovered")).toBe(true) // thicker-stroke hover chrome
        surface.dispatchEvent(new PointerEvent("pointerleave", { bubbles: true }))
        expect(surface.classList.contains("cur-ns")).toBe(false)
        expect(line.classList.contains("hovered")).toBe(false)
    })

    it("a vertical threshold shows ew-resize on hover, not ns-resize", () => {
        const m: Manifest = {
            width: 1200, height: 800, scaling: 2,
            transforms: { ax1: { xlims: [0, 10], ylims: [0, 100], xscale: "identity", yscale: "identity",
                viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false } },
            layers: [{ id: "thr", kind: "threshold", axis: "ax1", events: ["drag"], payloads: [],
                geometry: { orientation: "v", pos: 600, span: [0, 800] } }],
        }
        const { host, script } = setup()
        mount(script, m)
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        // client (300,200) = image (600,400), on the vertical threshold line
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 300, clientY: 200, bubbles: true }))
        expect(surface.classList.contains("cur-ew")).toBe(true)
        expect(surface.classList.contains("cur-ns")).toBe(false)
    })

    it("a starting pick on a rects layer keeps the right rect (hitLayerByIndex rects branch)", () => {
        const { host, script } = setup()
        mount(script, {
            width: 1200, height: 800, scaling: 2, transforms: {},
            layers: [{ id: "bars", kind: "rects", geometry: [100, 100, 40, 20, 300, 100, 40, 20],
                payloads: [{ i: 0 }, { i: 1 }], axis: "ax1", events: ["click", "hover"] }],
            fields: ["bars"],
            initial: { bars: { layer: "bars", index: 1 } },
        })
        // The fade keeps bar 1 and fades bar 0; nothing is drawn in g.sel.
        expect(fadeKept(shadowOf(host))).toEqual(["bars:1"])
        expect((shadowOf(host).querySelector(".masque-fade") as HTMLElement).dataset.faded).toBe("1")
        expect(selChildren(shadowOf(host)).length).toBe(0)
    })

    it("a starting pick on a polygons layer is kept by the fade (hitLayerByIndex poly branch)", () => {
        const { host, script } = setup()
        mount(script, {
            width: 1200, height: 800, scaling: 2, transforms: {},
            layers: [{ id: "polys", kind: "polygons", geometry: [[0, 0, 10, 0, 10, 10, 0, 10]],
                payloads: [{ i: 0 }], axis: "ax1", events: ["click", "hover"] }],
            fields: ["polys"],
            initial: { polys: { layer: "polys", index: 0 } },
        })
        expect(fadeKept(shadowOf(host))).toEqual(["polys:0"])
        expect(selChildren(shadowOf(host)).length).toBe(0)
    })

    it("hovering a polygon with a hole draws an even-odd path, not a filled polygon", () => {
        const { host, script } = setup()
        const outer = [0, 0, 40, 0, 40, 40, 0, 40]
        const hole = [10, 10, 30, 10, 30, 30, 10, 30]
        mount(script, {
            width: 1200, height: 800, scaling: 2, transforms: {},
            layers: [{ id: "polys", kind: "polygons", geometry: [[outer, hole]],
                payloads: [{ i: 0 }], axis: "ax1", events: ["click", "hover"] }],
        })
        // image (5, 5), inside the outer ring and outside the hole -> client (2.5, 2.5)
        ;(shadowOf(host).querySelector(".surface") as HTMLElement)
            .dispatchEvent(new PointerEvent("pointermove", { clientX: 2.5, clientY: 2.5, bubbles: true }))
        const halo = edgeHiGroup(shadowOf(host)).firstElementChild as SVGElement
        const edge = coreOf(halo)
        const fill = fillHiGroup(shadowOf(host)).firstElementChild as SVGElement
        // An area: the halo sits inside its edge, clipped to the shape, holes and all.
        expect(halo.classList.contains("masque-halo-in")).toBe(true)
        const clip = halo.querySelector("clipPath > path")!
        expect(clip.getAttribute("clip-rule")).toBe("evenodd")
        for (const el of [edge, fill, clip]) {
            expect(el.tagName.toLowerCase()).toBe("path")
            expect(el.getAttribute("fill-rule")).toBe("evenodd")
            expect(el.getAttribute("d")).toBe("M0 0L40 0L40 40L0 40ZM10 10L30 10L30 30L10 30Z")
        }
        expect(edge.classList.contains("masque-hover")).toBe(true)
        expect(fill.classList.contains("masque-fillshape")).toBe(true)
    })

    it("plain axis hover on a categorical x-axis formats the label via String(), not toPrecision", () => {
        const m: Manifest = {
            width: 1200, height: 800, scaling: 2,
            transforms: { ax1: { xlims: [1, 3], ylims: [0, 5], xscale: "identity", yscale: "identity",
                viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false, xcats: ["a", "b", "c"] } },
            layers: [{ id: "axis", kind: "axis", geometry: null, payloads: [], axis: "ax1", events: ["hover"] }],
        }
        const { host, script } = setup()
        mount(script, m)
        const shadow = shadowOf(host)
        const tip = shadow.querySelector(".masque-tip") as HTMLElement
        // client (0,200) → image (0,400): leftmost x fraction → category "a"
        ;(shadow.querySelector(".surface") as HTMLElement)
            .dispatchEvent(new PointerEvent("pointermove", { clientX: 0, clientY: 200, bubbles: true }))
        expect(tip.classList.contains("show")).toBe(true)
        expect(tip.innerHTML).toContain("x=a")
    })

    it("plain axis hover names x and y by the axis labels, unless the two clash", () => {
        const readout = (xfmt: object, yfmt: object) => {
            const m: Manifest = {
                width: 1200, height: 800, scaling: 2,
                transforms: { ax1: { xlims: [0, 10], ylims: [0, 5], xscale: "identity", yscale: "identity",
                    viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false, xfmt, yfmt } as Manifest["transforms"][string] },
                layers: [{ id: "axis", kind: "axis", geometry: null, payloads: [], axis: "ax1", events: ["hover"] }],
            }
            const { host, script } = setup()
            mount(script, m)
            const shadow = shadowOf(host)
            ;(shadow.querySelector(".surface") as HTMLElement)
                .dispatchEvent(new PointerEvent("pointermove", { clientX: 300, clientY: 200, bubbles: true }))
            return (shadow.querySelector(".masque-tip") as HTMLElement).textContent
        }
        expect(readout({ label: "Time (s)" }, { label: "Voltage" })).toMatch(/^Time \(s\)=.*, Voltage=/)
        expect(readout({ label: "Position" }, { label: "Position" })).toMatch(/^x=.*, y=/)
    })

    it("a slice names its probe by the axis label", () => {
        const { host, script } = setup()
        mount(script, {
            width: 1200, height: 800, scaling: 2,
            transforms: { ax1: { xlims: [0, 10], ylims: [0, 10], xscale: "identity", yscale: "identity", viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false, xfmt: { label: "Time (s)" } } as Manifest["transforms"][string] },
            layers: [{
                id: "slice", kind: "slice", axis: "ax1", events: ["hover"], payloads: [],
                geometry: { orientation: "v", covers: [], series: [{ id: "wide", xy: [0, 0, 10, 10] }] },
            }],
        })
        const shadow = shadowOf(host)
        ;(shadow.querySelector(".surface") as HTMLElement)
            .dispatchEvent(new PointerEvent("pointermove", { clientX: 300, clientY: 200, bubbles: true }))
        const tip = (shadow.querySelector(".masque-tip") as HTMLElement).innerHTML
        expect(tip).toContain(">Time (s)<")
        expect(tip).toContain(">wide<")
    })

    it("a selects-ROI targeting an unsupported kind emits an empty selection (computeSelection fallback)", () => {
        const m: Manifest = {
            width: 1200, height: 800, scaling: 2,
            transforms: { ax1: { xlims: [0, 10], ylims: [0, 100], xscale: "identity", yscale: "identity",
                viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false } },
            layers: [
                { id: "segs", kind: "segments", geometry: [100, 100, 500, 500], payloads: [{ i: 0 }], axis: "ax1", events: ["hover"] },
                { id: "roi", kind: "roi", axis: "ax1", events: ["drag"], payloads: [],
                    selects: "segs", geometry: { x: 0, y: 0, w: 800, h: 800, handle: 16 } },
            ],
        }
        const { host, script } = setup()
        mount(script, m)
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        let committed: { items: unknown[] } | null = null
        host.addEventListener("input", () => {
            committed = (host as unknown as { value: { segs: typeof committed } }).value.segs
        })
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 50, clientY: 50, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 50, clientY: 50, bubbles: true }))
        expect(committed!.items).toEqual([])
        expect(selChildren(shadow).length).toBe(0)
    })
})

describe("click-echo (#103)", () => {
    it("clicking an element-indexed closed mark keeps it in the fade; nothing in g.sel, the hover stays", () => {
        const { host, script } = setup()
        mount(script, manifest) // module-level `manifest`: one circle at image (600,400), click+hover
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 300, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new MouseEvent("click", { clientX: 300, clientY: 200, bubbles: true }))
        expect(fadeKept(shadow)).toEqual(["pts:0"])
        expect(selChildren(shadow).length).toBe(0)
        expect(hiChildren(shadow).length).toBe(2) // the hover fill + edge, still under the pointer
    })

    it("click mark A then click mark B leaves only B echoed (last pick wins), replacing the field's starting pick", () => {
        const m: Manifest = {
            width: 1200, height: 800, scaling: 2, transforms: {},
            layers: [{
                id: "pts", kind: "circles", geometry: [200, 200, 20, 600, 400, 20, 900, 600, 20],
                payloads: [{ i: 0 }, { i: 1 }, { i: 2 }], axis: "ax1", events: ["click", "hover"],
            }],
            fields: ["pts"],
            initial: { pts: { layer: "pts", index: 2 } },
        }
        const { host, script } = setup()
        mount(script, m)
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        expect(fadeKept(shadow)).toEqual(["pts:2"]) // hydration (index 2) alone
        // click index 0: image (200,200) -> client (100,100) — replaces the hydration outright
        surface.dispatchEvent(new MouseEvent("click", { clientX: 100, clientY: 100, bubbles: true }))
        expect(fadeKept(shadow)).toEqual(["pts:0"]) // echo(0) alone, index 2's hydration is gone
        // click index 1: image (600,400) -> client (300,200) — replaces the echo in turn
        surface.dispatchEvent(new MouseEvent("click", { clientX: 300, clientY: 200, bubbles: true }))
        expect(fadeKept(shadow)).toEqual(["pts:1"]) // echo(1) alone
    })

    it("mount hydration is replaced, not merged: a click after a starting pick leaves only the clicked hit", () => {
        const m: Manifest = {
            width: 1200, height: 800, scaling: 2, transforms: {},
            layers: [{
                id: "pts", kind: "circles", geometry: [200, 200, 20, 600, 400, 20, 900, 600, 20],
                payloads: [{ i: 0 }, { i: 1 }, { i: 2 }], axis: "ax1", events: ["click", "hover"],
            }],
            fields: ["pts"],
            initial: { pts: { layer: "pts", index: 2 } },
        }
        const { host, script } = setup()
        mount(script, m)
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        expect(fadeKept(shadow)).toEqual(["pts:2"]) // index 2, from initial
        // click index 0: image (200,200) -> client (100,100)
        surface.dispatchEvent(new MouseEvent("click", { clientX: 100, clientY: 100, bubbles: true }))
        expect(fadeKept(shadow)).toEqual(["pts:0"]) // ONLY index 0
    })

    it("clicking an :axis region leaves a hydrated selection untouched (does not participate in the selection model)", () => {
        // Element layer FIRST: hitTest returns the first matching layer, and the axis's
        // geometry: null hits the whole viewport, so an axis-first ordering would swallow
        // clicks meant for the marks.
        const m: Manifest = {
            width: 1200, height: 800, scaling: 2,
            transforms: { ax1: { xlims: [0, 5], ylims: [0, 5], xscale: "identity", yscale: "identity",
                viewport: [100, 100, 400, 400], xreversed: false, yreversed: false } },
            layers: [
                { id: "pts", kind: "circles", geometry: [300, 200, 20, 900, 600, 20],
                    payloads: [{ i: 0 }, { i: 1 }], axis: "ax1", events: ["click", "hover"] },
                { id: "axis", kind: "axis", geometry: null, payloads: [], axis: "ax1", events: ["click", "hover"] },
            ],
            fields: ["pts", "axis"],
            initial: { pts: { layer: "pts", index: 0 } },
        }
        const { host, script } = setup()
        mount(script, m)
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        expect(fadeKept(shadow)).toEqual(["pts:0"]) // hydrated index 0
        // Empty plot area, away from either mark, inside the axis viewport: image (500,500) -> client (250,250)
        surface.dispatchEvent(new MouseEvent("click", { clientX: 250, clientY: 250, bubbles: true }))
        const v = (host as unknown as { value: Record<string, { layer: string } | null> }).value
        expect(v.axis!.layer).toBe("axis") // confirm the click actually hit :axis
        expect(v.pts).toEqual({ layer: "pts", index: 0 }) // the point's field keeps its pick
        expect(fadeKept(shadow)).toEqual(["pts:0"]) // untouched
    })

    it("clicking a closed mark then re-hovering it later draws the hover chrome over the pick", async () => {
        const { host, script } = setup()
        mount(script, manifest)
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        surface.dispatchEvent(new MouseEvent("click", { clientX: 300, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 10, clientY: 10, bubbles: true })) // move away
        await flushFrame()
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 300, clientY: 200, bubbles: true })) // hover it again
        await flushFrame()
        expect(fadeKept(shadow)).toEqual(["pts:0"])
        expect(fillHiGroup(shadow).children.length).toBe(1)
        expect(edgeHiGroup(shadow).children.length).toBe(1)
    })

    it("held open picks share one mask, and a click adds or takes out only its own pick (#478)", () => {
        const { host, script } = setup()
        // Three segments, scaling 2: client (x, y) is image (2x, 2y). 0 and 1 are held.
        mount(script, {
            width: 1200, height: 800, scaling: 2, transforms: {},
            layers: [{ id: "segs", kind: "segments", geometry: [100, 100, 300, 100, 100, 300, 300, 300, 100, 500, 300, 500],
                payloads: [{}, {}, {}], axis: "ax1", events: ["click", "hover"], many: true }],
            fields: ["segs"],
            initial: { segs: { items: [{ layer: "segs", index: 0 }, { layer: "segs", index: 1 }] } },
        })
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        const edge = () => edgeSelGroup(shadow)
        const halos = () => [...edge().querySelectorAll(".masque-halo")]
        const shared = () => shadow.querySelector(edge().getAttribute("mask")!.slice(4, -1))!
        const cuts = () => [...shared().querySelectorAll(":scope > line")].map((l) => l.getAttribute("y1"))
        expect(halos().length).toBe(2)
        expect(edge().children.length).toBe(2) // the group holds only the halos
        expect(halos().every((h) => !h.hasAttribute("mask") && !h.querySelector("mask"))).toBe(true)
        expect(cuts()).toEqual(["100", "300"])
        const [first, second] = halos()
        const click = (x: number, y: number) => surface.dispatchEvent(new MouseEvent("click", { clientX: x, clientY: y, bubbles: true }))
        click(100, 250) // adds segment 2
        expect(halos().length).toBe(3)
        expect(halos().slice(0, 2)).toEqual([first, second])
        expect(halos()[2].classList.contains("masque-enter")).toBe(true)
        expect(cuts()).toEqual(["100", "300", "500"])
        click(100, 50) // takes segment 0 out, with its cut
        expect(halos()).toEqual([second, expect.anything()])
        expect(cuts()).toEqual(["300", "500"])
        click(100, 150)
        click(100, 250) // nothing held: the group drops the mask
        expect(halos().length).toBe(0)
        expect(edge().hasAttribute("mask")).toBe(false)
    })

    it("a picked open mark still draws no hover chrome over its selected halo (drawHi's selKeys_ guard)", async () => {
        const { host, script } = setup()
        mount(script, {
            width: 1200, height: 800, scaling: 2, transforms: {},
            layers: [{ id: "segs", kind: "segments", geometry: [100, 100, 400, 200],
                payloads: [{ i: 0 }], axis: "ax1", events: ["click", "hover"] }],
            fields: ["segs"],
            initial: { segs: { layer: "segs", index: 0 } },
        })
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        expect(edgeSelGroup(shadow).querySelectorAll(".masque-halo").length).toBe(1) // the selected halo
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 125, clientY: 75, bubbles: true }))
        await flushFrame()
        expect(hiChildren(shadow).length).toBe(0)
    })

    it("clicking a legend entry pins every element of its linked target layer, not the swatch", () => {
        const m: Manifest = {
            width: 1200, height: 800, scaling: 2, transforms: {},
            layers: [
                { id: "pts", kind: "circles", geometry: [600, 400, 20, 620, 420, 20], payloads: [{ i: 0 }, { i: 1 }], axis: "ax1", events: ["click", "hover"] },
                { id: "legend", kind: "rects", axis: "ax1", events: ["click", "hover"],
                    geometry: [100, 100, 40, 20], payloads: [{ name: "a" }], links: [["pts"]] },
            ],
        }
        const { host, script } = setup()
        mount(script, m)
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        // legend rect image [80,120]x[90,110] -> client center (50,50)
        surface.dispatchEvent(new MouseEvent("click", { clientX: 50, clientY: 50, bubbles: true }))
        // the linked circles, not the legend swatch
        expect(fadeKept(shadow)).toEqual(["pts:0", "pts:1"])
    })

    it("clicking the selected legend entry again clears its series and sends null", () => {
        const m: Manifest = {
            width: 1200, height: 800, scaling: 2, transforms: {},
            layers: [
                { id: "pts", kind: "circles", geometry: [600, 400, 20, 620, 420, 20], payloads: [{ i: 0 }, { i: 1 }], axis: "ax1", events: ["click", "hover"] },
                { id: "legend", kind: "rects", axis: "ax1", events: ["click", "hover"],
                    geometry: [100, 100, 40, 20], payloads: [{ name: "a" }], links: [["pts"]] },
            ],
        }
        const { host, script } = setup()
        mount(script, m)
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        const value = () => (host as unknown as { value: unknown }).value
        let inputs = 0
        host.addEventListener("input", () => { inputs++ })
        // legend rect image [80,120]x[90,110] -> client center (50,50)
        surface.dispatchEvent(new MouseEvent("click", { clientX: 50, clientY: 50, bubbles: true }))
        expect(fadeKept(shadow)).toEqual(["pts:0", "pts:1"])
        expect(value()).toEqual({ pts: null, legend: { layer: "legend", index: 0 } })
        surface.dispatchEvent(new MouseEvent("click", { clientX: 50, clientY: 50, bubbles: true }))
        expect(fadeKept(shadow)).toEqual([])
        expect(value()).toEqual({ pts: null, legend: null })
        expect(inputs).toBe(2)
        // a third click selects it again
        surface.dispatchEvent(new MouseEvent("click", { clientX: 50, clientY: 50, bubbles: true }))
        expect(fadeKept(shadow)).toEqual(["pts:0", "pts:1"])
        expect(value()).toEqual({ pts: null, legend: { layer: "legend", index: 0 } })
    })

    it("clicking a selected point again clears it; clicking another point moves the selection", () => {
        const m: Manifest = {
            width: 1200, height: 800, scaling: 2, transforms: {},
            layers: [
                { id: "pts", kind: "circles", geometry: [600, 400, 20, 1000, 400, 20], payloads: [{ i: 0 }, { i: 1 }], axis: "ax1", events: ["click", "hover"] },
            ],
        }
        const { host, script } = setup()
        mount(script, m)
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        const value = () => (host as unknown as { value: unknown }).value
        const click = (x: number) => surface.dispatchEvent(new MouseEvent("click", { clientX: x, clientY: 200, bubbles: true }))
        click(300) // pts[0]
        click(500) // pts[1]: a different point replaces the selection, it does not clear it
        expect(value()).toEqual({ pts: { layer: "pts", index: 1 } })
        expect(fadeKept(shadow)).toEqual(["pts:1"])
        click(500)
        expect(value()).toEqual({ pts: null })
        expect(fadeKept(shadow)).toEqual([])
    })

    it("clicking the point the field started at clears it", () => {
        const m: Manifest = {
            width: 1200, height: 800, scaling: 2, transforms: {},
            layers: [
                { id: "pts", kind: "circles", geometry: [600, 400, 20], payloads: [{ i: 0 }], axis: "ax1", events: ["click", "hover"] },
            ],
            fields: ["pts"],
            initial: { pts: { layer: "pts", index: 0 } },
        }
        const { host, script } = setup()
        mount(script, m)
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        expect(fadeKept(shadow)).toEqual(["pts:0"])
        surface.dispatchEvent(new MouseEvent("click", { clientX: 300, clientY: 200, bubbles: true }))
        expect(fadeKept(shadow)).toEqual([])
        expect((host as unknown as { value: unknown }).value).toEqual({ pts: null })
    })

    it("clicking a legend entry whose own links[index] is empty pins nothing, and leaves another field's echo", () => {
        const m: Manifest = {
            width: 1200, height: 800, scaling: 2, transforms: {},
            layers: [
                { id: "pts", kind: "circles", geometry: [600, 400, 20], payloads: [{ i: 0 }], axis: "ax1", events: ["click", "hover"] },
                { id: "legend", kind: "rects", axis: "ax1", events: ["click", "hover"],
                    geometry: [100, 100, 40, 20], payloads: [{ name: "a" }], links: [[]] },
            ],
        }
        const { host, script } = setup()
        mount(script, m)
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        surface.dispatchEvent(new MouseEvent("click", { clientX: 300, clientY: 200, bubbles: true })) // click pts: echoed
        expect(fadeKept(shadow)).toEqual(["pts:0"])
        // legend rect image [80,120]x[90,110] -> client center (50,50)
        surface.dispatchEvent(new MouseEvent("click", { clientX: 50, clientY: 50, bubbles: true }))
        // the legend is its own field: its pick holds no marks, and the point's pick stays
        expect(fadeKept(shadow)).toEqual(["pts:0"])
        expect((host as unknown as { value: unknown }).value).toEqual({
            pts: { layer: "pts", index: 0 },
            legend: { layer: "legend", index: 0 },
        })
    })

    it("clicking a grid cell pins that cell's rect in g.sel, beside another field's echoed mark", () => {
        const m: Manifest = {
            width: 1200, height: 800, scaling: 2,
            transforms: { ax1: { xlims: [0, 10], ylims: [0, 10], xscale: "identity", yscale: "identity",
                viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false } },
            layers: [
                { id: "pts", kind: "circles", geometry: [600, 400, 20], payloads: [{ i: 0 }], axis: "ax1", events: ["click", "hover"] },
                { id: "g", kind: "grid", axis: "ax1", events: ["click", "hover"], payloads: [],
                    geometry: { xedges: [0, 600, 1200], yedges: [0, 400, 800], ncols: 2, nrows: 2 } },
            ],
        }
        const { host, script } = setup()
        mount(script, m)
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        surface.dispatchEvent(new MouseEvent("click", { clientX: 300, clientY: 200, bubbles: true })) // click pts: echoed
        expect(fadeKept(shadow)).toEqual(["pts:0"])
        // grid cell far from the circle: image (300,600) -> client (150,300)
        surface.dispatchEvent(new MouseEvent("click", { clientX: 150, clientY: 300, bubbles: true }))
        // the grid is its own field, so the pts echo stays and the cell joins it — a grid cell
        // keeps the SVG region recipe (fill + edge), not the fade.
        expect(fadeKept(shadow)).toEqual(["pts:0"])
        expect(selChildren(shadow).length).toBe(2)
        const v = (host as unknown as { value: Record<string, unknown> }).value
        expect(v.pts).toEqual({ layer: "pts", index: 0 })
        expect(v.g).toMatchObject({ layer: "g" })
        const rect = edgeSelGroup(shadow).querySelector("rect") as SVGElement
        expect(rect.tagName.toLowerCase()).toBe("rect")
        expect(rect.getAttribute("width")).toBe("600")
        expect(rect.getAttribute("height")).toBe("400")
    })
})

// host.value is what Pluto reads at mount, before any click — mount() used to force it to null
// unconditionally, overwriting Julia's initial_value and losing the starting picks. Now it holds
// one key per field, each seeded from the manifest's `initial`.
describe("host.value seeded at mount from initial (bond hydration, not just g.sel)", () => {
    const ax1 = { xlims: [0, 10] as [number, number], ylims: [0, 100] as [number, number], xscale: "identity", yscale: "identity",
        viewport: [0, 0, 1200, 800] as [number, number, number, number], xreversed: false, yreversed: false }

    it("one starting pick seeds {layer, index} and no payload, and draws it", () => {
        const { host, script } = setup()
        const one: Manifest = {
            width: 1200, height: 800, scaling: 2, transforms: {},
            layers: [{
                id: "pts", kind: "circles", geometry: [300, 200, 20, 600, 400, 20],
                payloads: [{ i: 0 }, { i: 1 }], axis: "ax1", events: ["click", "hover"],
            }],
            fields: ["pts"],
            initial: { pts: { layer: "pts", index: 1 } },
        }
        mount(script, one)
        expect((host as unknown as { value: unknown }).value).toEqual({ pts: { layer: "pts", index: 1 } })
        expect(fadeKept(shadowOf(host))).toEqual(["pts:1"])
    })

    it("a brush target seeds {items}, including an explicit empty brush", () => {
        const { host, script } = setup()
        const brushed: Manifest = {
            width: 1200, height: 800, scaling: 2, transforms: {},
            layers: [{
                id: "pts", kind: "circles", geometry: [300, 200, 20, 600, 400, 20, 900, 600, 20],
                payloads: [{ i: 0 }, { i: 1 }, { i: 2 }], axis: "ax1", events: ["hover"], brush: "elements",
            }],
            fields: ["pts"],
            initial: { pts: { items: [{ layer: "pts", index: 0 }, { layer: "pts", index: 2 }] } },
        }
        mount(script, brushed)
        expect((host as unknown as { value: unknown }).value).toEqual({
            pts: {
                items: [
                    { layer: "pts", index: 0 },
                    { layer: "pts", index: 2 },
                ],
            },
        })
        expect(fadeKept(shadowOf(host))).toEqual(["pts:0", "pts:2"])
        const { host: host2, script: script2 } = setup()
        mount(script2, { ...brushed, initial: { pts: { items: [] } } })
        expect((host2 as unknown as { value: unknown }).value).toEqual({ pts: { items: [] } })
        expect(selChildren(shadowOf(host2)).length).toBe(0)
    })

    it("a field with no initial starts at null; a manifest with no fields seeds {} and never commits", () => {
        const { host, script } = setup()
        mount(script, manifest) // module-level `manifest`: one clickable layer, no initial
        expect((host as unknown as { value: unknown }).value).toEqual({ pts: null })
        const { host: host2, script: script2 } = setup()
        mount(script2, { ...manifest, fields: [] })
        expect((host2 as unknown as { value: unknown }).value).toEqual({})
        let fired = false
        host2.addEventListener("input", () => { fired = true })
        // a click on the circle (image 600,400 -> client 300,200) belongs to no field
        const surface = shadowOf(host2).querySelector(".surface") as HTMLElement
        surface.dispatchEvent(new MouseEvent("click", { clientX: 300, clientY: 200, bubbles: true }))
        expect(fired).toBe(false)
        expect((host2 as unknown as { value: unknown }).value).toEqual({})
    })

    it("a threshold's initial envelope seeds its field verbatim, beside another field's pick", () => {
        const { host, script } = setup()
        const m: Manifest = {
            width: 1200, height: 800, scaling: 2, transforms: { ax1 },
            layers: [
                { id: "pts", kind: "circles", geometry: [300, 200, 20, 600, 400, 20],
                    payloads: [{ i: 0 }, { i: 1 }], axis: "ax1", events: ["click", "hover"] },
                { id: "threshold", kind: "threshold", axis: "ax1", events: ["drag"], payloads: [],
                    geometry: { orientation: "h", pos: 400, span: [0, 1200] } },
            ],
            fields: ["threshold", "pts"],
            initial: { threshold: { layer: "threshold", index: 0, payload: 0.5 }, pts: { layer: "pts", index: 1 } },
        }
        mount(script, m)
        expect((host as unknown as { value: unknown }).value).toEqual({
            threshold: { layer: "threshold", index: 0, payload: 0.5 },
            pts: { layer: "pts", index: 1 },
        })
        expect(fadeKept(shadowOf(host))).toEqual(["pts:1"])
    })

    it("a box over marks seeds its bounds and its target's {items}; another field's pick also draws", () => {
        const { host, script } = setup()
        // Julia computes the marks inside the box's starting bounds into the target's `initial`.
        const bounds = { layer: "roi", index: 0, payload: { xmin: 0, xmax: 5, ymin: 0, ymax: 100 } }
        const boxed: Manifest = {
            width: 1200, height: 800, scaling: 2, transforms: { ax1 },
            layers: [
                { id: "pts", kind: "circles", geometry: [300, 200, 20, 600, 400, 20],
                    payloads: [{ i: 0 }, { i: 1 }], axis: "ax1", events: ["hover"], brush: "elements" },
                { id: "other", kind: "circles", geometry: [900, 600, 20],
                    payloads: [{ i: 0 }], axis: "ax1", events: ["click", "hover"] },
                { id: "roi", kind: "roi", axis: "ax1", events: ["drag"], payloads: [],
                    selects: "pts", geometry: { x: 500, y: 300, w: 200, h: 200, handle: 16 } },
            ],
            fields: ["roi", "pts", "other"],
            initial: { roi: bounds, pts: { items: [{ layer: "pts", index: 1 }] }, other: { layer: "other", index: 0 } },
        }
        mount(script, boxed)
        expect((host as unknown as { value: unknown }).value).toEqual({
            roi: bounds,
            pts: { items: [{ layer: "pts", index: 1 }] },
            other: { layer: "other", index: 0 },
        })
        expect(new Set(fadeKept(shadowOf(host)))).toEqual(new Set(["pts:1", "other:0"]))
    })

    it("a box over a grid seeds and draws the cell block its starting bounds hold", () => {
        const { host, script } = setup()
        const payload = { i0: 0, i1: 1, j0: 0, j1: 1, xmin: 1, xmax: 3, ymin: 50, ymax: 87.5 }
        mount(script, {
            width: 1200, height: 800, scaling: 2, transforms: {},
            fields: ["roi", "img"],
            initial: { img: { items: [{ layer: "img", index: 0, payload }] } },
            layers: [
                { id: "img", kind: "grid", axis: "ax1", events: ["hover"], payloads: [], brush: "grid",
                    geometry: { xedges: [0, 200, 400, 600], yedges: [0, 200, 400, 600], ncols: 3, nrows: 3 } },
                { id: "roi", kind: "roi", axis: "ax1", events: ["drag"], payloads: [],
                    selects: "img", geometry: { x: 100, y: 100, w: 300, h: 300, handle: 16 } },
            ],
        })
        expect((host as unknown as { value: unknown }).value).toEqual({ roi: null, img: { items: [{ layer: "img", index: 0, payload }] } })
        // Cells 0..1 × 0..1 span image [0,400]², drawn as one fill-only rectfill.
        const el = fillSelGroup(shadowOf(host)).firstElementChild as SVGElement
        expect(el.tagName.toLowerCase()).toBe("rect")
        expect([el.getAttribute("x"), el.getAttribute("y"), el.getAttribute("width"), el.getAttribute("height")])
            .toEqual(["0", "0", "400", "400"])
        expect(edgeSelGroup(shadowOf(host)).children.length).toBe(0)
    })

    it("two fields seed independently, and both draw", () => {
        const { host, script } = setup()
        const twoLayer: Manifest = {
            width: 1200, height: 800, scaling: 2, transforms: {},
            layers: [
                { id: "a", kind: "circles", geometry: [100, 100, 10, 200, 200, 10],
                    payloads: [{ v: "a0" }, { v: "a1" }], axis: "ax1", events: ["click", "hover"] },
                { id: "b", kind: "rects", geometry: [300, 300, 10, 10, 400, 400, 10, 10],
                    payloads: [{ v: "b0" }, { v: "b1" }], axis: "ax1", events: ["click", "hover"] },
            ],
            fields: ["a", "b"],
            initial: { a: { layer: "a", index: 1 }, b: { layer: "b", index: 0 } },
        }
        mount(script, twoLayer)
        expect((host as unknown as { value: unknown }).value).toEqual({ a: { layer: "a", index: 1 }, b: { layer: "b", index: 0 } })
        expect(new Set(fadeKept(shadowOf(host)))).toEqual(new Set(["a:1", "b:0"]))
    })
})

// The bond is one field per committing layer (Manifest.fields): a gesture sets its own field
// and sends the whole value; other fields keep theirs.
describe("composite bond value: one field per layer", () => {
    const twoFields = (): Manifest => ({
        width: 1200, height: 800, scaling: 2, transforms: {},
        layers: [
            // pts[0] image (200,200) -> client (100,100); pts[1] image (600,400) -> client (300,200)
            { id: "pts", kind: "circles", geometry: [200, 200, 20, 600, 400, 20], payloads: [{ i: 0 }, { i: 1 }],
                axis: "ax1", events: ["click", "hover"] },
            // bars[0] image center (1000,600) -> client (500,300)
            { id: "bars", kind: "rects", geometry: [1000, 600, 40, 40], payloads: [{ b: 0 }],
                axis: "ax1", events: ["click", "hover"] },
        ],
        fields: ["pts", "bars"],
    })
    const valueOf = (host: HTMLElement) => (host as unknown as { value: unknown }).value

    it("click layer A, then layer B: both fields hold their picks, one input event each", () => {
        const { host, script } = setup()
        mount(script, twoFields())
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        const seen: unknown[] = []
        host.addEventListener("input", () => seen.push(valueOf(host)))
        expect(valueOf(host)).toEqual({ pts: null, bars: null })
        surface.dispatchEvent(new MouseEvent("click", { clientX: 300, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new MouseEvent("click", { clientX: 500, clientY: 300, bubbles: true }))
        expect(seen).toEqual([
            { pts: { layer: "pts", index: 1 }, bars: null },
            { pts: { layer: "pts", index: 1 }, bars: { layer: "bars", index: 0 } },
        ])
        // each commit writes a fresh object, so Pluto sees a change
        expect(seen[0]).not.toBe(seen[1])
        // both picks are kept: the circle and the rect
        expect(new Set(fadeKept(shadowOf(host)))).toEqual(new Set(["pts:1", "bars:0"]))
        // a new pick on A replaces A only; B keeps its value
        surface.dispatchEvent(new MouseEvent("click", { clientX: 100, clientY: 100, bubbles: true }))
        expect(valueOf(host)).toEqual({ pts: { layer: "pts", index: 0 }, bars: { layer: "bars", index: 0 } })
        expect(new Set(fadeKept(shadowOf(host)))).toEqual(new Set(["pts:0", "bars:0"]))
    })

    it("a click on a layer that is not a field commits nothing and sends no input event", () => {
        const { host, script } = setup()
        // bars still lists "click" in its events, but the bind left it out of the fields
        mount(script, { ...twoFields(), fields: ["pts"] })
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        let inputs = 0
        host.addEventListener("input", () => { inputs++ })
        surface.dispatchEvent(new MouseEvent("click", { clientX: 300, clientY: 200, bubbles: true }))
        expect(inputs).toBe(1)
        const before = valueOf(host)
        expect(before).toEqual({ pts: { layer: "pts", index: 1 } })
        surface.dispatchEvent(new MouseEvent("click", { clientX: 500, clientY: 300, bubbles: true }))
        expect(inputs).toBe(1)
        expect(valueOf(host)).toBe(before)
    })

    it("a threshold that is not a field moves but commits nothing", () => {
        const { host, script } = setup()
        mount(script, {
            width: 1200, height: 800, scaling: 2,
            transforms: { ax1: { xlims: [0, 10], ylims: [0, 100], xscale: "identity", yscale: "identity",
                viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false } },
            layers: [
                { id: "pts", kind: "circles", geometry: [100, 700, 20], payloads: [{ i: 0 }], axis: "ax1", events: ["click", "hover"] },
                { id: "thr", kind: "threshold", axis: "ax1", events: ["drag"], payloads: [],
                    geometry: { orientation: "h", pos: 400, span: [0, 1200] } },
            ],
            fields: ["pts"],
        })
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        let inputs = 0
        host.addEventListener("input", () => { inputs++ })
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 300, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 300, clientY: 300, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 300, clientY: 300, bubbles: true }))
        expect((shadow.querySelector("line") as SVGLineElement).getAttribute("y1")).toBe("600")
        expect(inputs).toBe(0)
        expect(valueOf(host)).toEqual({ pts: null })
    })

    it("a selects-ROI release sends its bounds and its target's items in one input event, keeping other fields", () => {
        const { host, script } = setup()
        mount(script, {
            width: 1200, height: 800, scaling: 2,
            transforms: { ax1: { xlims: [0, 10], ylims: [0, 100], xscale: "identity", yscale: "identity",
                viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false } },
            layers: [
                // box [200,600]² holds pts 0 and 1
                { id: "pts", kind: "circles", geometry: [300, 300, 10, 500, 500, 10, 900, 700, 10],
                    payloads: [{ i: 0 }, { i: 1 }, { i: 2 }], axis: "ax1", events: ["hover"], brush: "elements" },
                // a clickable mark outside the box: image (1100,100) -> client (550,50)
                { id: "tag", kind: "circles", geometry: [1100, 100, 20], payloads: [{ t: 0 }], axis: "ax1", events: ["click", "hover"] },
                { id: "roi", kind: "roi", axis: "ax1", events: ["drag"], payloads: [],
                    selects: "pts", geometry: { x: 200, y: 200, w: 400, h: 400, handle: 16 } },
            ],
            fields: ["roi", "pts", "tag"],
        })
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        const seen: unknown[] = []
        host.addEventListener("input", () => seen.push(valueOf(host)))
        surface.dispatchEvent(new MouseEvent("click", { clientX: 550, clientY: 50, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 200, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 200, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new MouseEvent("click", { clientX: 200, clientY: 200, bubbles: true })) // swallowed
        expect(seen).toHaveLength(2)
        const v = seen[1] as Record<string, unknown>
        expect(v.tag).toEqual({ layer: "tag", index: 0 })
        expect(v.pts).toEqual({ items: [{ layer: "pts", index: 0 }, { layer: "pts", index: 1 }] })
        expect(v.roi).toMatchObject({ layer: "roi", index: 0 })
        const b = (v.roi as { payload: { xmin: number; xmax: number; ymin: number; ymax: number } }).payload
        expect([b.xmin, b.xmax, b.ymin, b.ymax].map((n) => +n.toFixed(4))).toEqual([1.6667, 5, 25, 75])
    })
})

describe("crosshair", () => {
    const ax: Manifest["transforms"] = {
        ax1: {
            xlims: [0, 10], ylims: [0, 10], xscale: "identity", yscale: "identity",
            viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false,
        },
    }
    const move = (surface: HTMLElement, clientX: number, clientY: number) => {
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX, clientY, bubbles: true }))
    }
    const crossOn = (shadow: ShadowRoot) =>
        shadow.querySelector(".masque-cross")!.classList.contains("is-on")

    it("leaves a grid cell on its own tooltip, with no hair", () => {
        const { host, script } = setup()
        mount(script, {
            width: 1200, height: 800, scaling: 2, transforms: ax,
            layers: [{
                id: "hm", kind: "grid", axis: "ax1", events: ["hover"], payloads: [],
                geometry: { xedges: [200, 600, 1000], yedges: [100, 400, 700], ncols: 2, nrows: 2, values: [1, 2, 3, 4] },
            }],
        })
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        move(surface, 200, 100) // image (400, 200): grid cell (1, 1)
        expect(crossOn(shadow)).toBe(false)
        expect(surface.classList.contains("hot")).toBe(false)
        expect((shadow.querySelector(".masque-tip") as HTMLElement).innerHTML).toBe("(1,1) = 1")
    })

    it("draws no hair on empty space inside the viewport", () => {
        const { host, script } = setup()
        mount(script, { width: 1200, height: 800, scaling: 2, transforms: ax, layers: [] })
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        move(surface, 10, 10)
        expect(crossOn(shadow)).toBe(false)
        expect(surface.classList.contains("hot")).toBe(false)
    })

    it("draws no hair on an axis readout inside the viewport", () => {
        const { host, script } = setup()
        mount(script, {
            width: 1200, height: 800, scaling: 2, transforms: ax,
            layers: [{ id: "axis", kind: "axis", geometry: null, payloads: [], axis: "ax1", events: ["hover"] }],
        })
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        move(surface, 10, 10) // image (20, 20)
        expect(crossOn(shadow)).toBe(false)
        expect(surface.classList.contains("hot")).toBe(false)
        expect((shadow.querySelector(".masque-tip") as HTMLElement).innerHTML).toContain("x=")
    })

    it("hides the cross on a circle", () => {
        const { host, script } = setup()
        mount(script, {
            width: 1200, height: 800, scaling: 2, transforms: ax,
            layers: [{
                id: "pts", kind: "circles", geometry: [600, 200, 20], payloads: [{ i: 7 }],
                axis: "ax1", events: ["click", "hover"],
            }],
        })
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        move(surface, 300, 100) // image (600, 200)
        expect(surface.classList.contains("hot")).toBe(true)
        expect(crossOn(shadow)).toBe(false)
        expect((shadow.querySelector(".masque-tip") as HTMLElement).innerHTML).toContain("7")
    })

    it("hides the cross on a threshold drag-hover and keeps that line first", () => {
        const { host, script } = setup()
        mount(script, {
            width: 1200, height: 800, scaling: 2, transforms: ax,
            layers: [{
                id: "thr", kind: "threshold", axis: "ax1", events: ["drag"], payloads: [],
                geometry: { orientation: "h", pos: 400, span: [0, 1200] },
            }],
        })
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        move(surface, 100, 200) // image (200, 400) sits on the horizontal threshold
        expect(crossOn(shadow)).toBe(false)
        expect(surface.classList.contains("cur-ns")).toBe(true)
        const line = shadow.querySelector("line") as SVGLineElement
        expect(line.getAttribute("y1")).toBe("400")
        expect(line.classList.contains("masque-threshold-line")).toBe(true)
    })

    it("a covered polygon keeps crosshair and the slice tooltip; a circle keeps its own", () => {
        const { host, script } = setup()
        mount(script, {
            width: 1200, height: 800, scaling: 2, transforms: ax,
            layers: [
                {
                    id: "pts", kind: "circles", geometry: [100, 100, 15], payloads: [{ i: 3 }],
                    axis: "ax1", events: ["hover"],
                },
                {
                    id: "fill", kind: "polygons", axis: "ax1", events: ["hover"],
                    geometry: [[200, 200, 1000, 200, 1000, 600, 200, 600]],
                    payloads: [{ name: "the-fill" }],
                },
                {
                    id: "slice", kind: "slice", axis: "ax1", events: ["hover"], payloads: [],
                    geometry: {
                        orientation: "v", crosshair: true, covers: ["fill"],
                        series: [
                            { id: "wide", color: "rgb(20, 80, 160)", xy: [0, 0, 10, 10] },
                            { id: "narrow", xy: [0, 10, 10, 0] },
                        ],
                    },
                },
            ],
        })
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        const tip = shadow.querySelector(".masque-tip") as HTMLElement
        move(surface, 300, 200) // image (600, 400) → data (5, 5); inside the polygon, on both series
        expect(crossOn(shadow)).toBe(true)
        expect(surface.classList.contains("hot")).toBe(false)
        expect(tip.innerHTML).toContain("wide")
        expect(tip.innerHTML).toContain("narrow")
        expect(tip.innerHTML).not.toContain("the-fill")
        expect(hiChildren(shadow).length).toBe(0)
        const dots = [...shadow.querySelectorAll(".masque-cross circle")] as SVGCircleElement[]
        expect(dots.length).toBe(2)
        expect(dots[0].style.fill).toBe("rgb(20, 80, 160)")
        expect(dots[0].getAttribute("r")).toBe("4")
        expect(getComputedStyle(dots[1]).fill).toBe("#b0b0b0")
        const hairs = [...shadow.querySelectorAll(".masque-cross-hair")] as SVGLineElement[]
        expect(hairs.map((el) => el.style.display)).toEqual(["", "none"])
        const halo = shadow.querySelector(".masque-cross-halo") as SVGLineElement
        expect(getComputedStyle(halo).strokeWidth).toBe("1.5")
        const hair = hairs[0]
        expect(Number(getComputedStyle(hair).strokeOpacity)).toBeCloseTo(0.8)
        expect(getComputedStyle(hair).stroke).toBe("#b0b0b0")
    })

    it("a circle beside a slice keeps pointer and its own tooltip", () => {
        const { host, script } = setup()
        mount(script, {
            width: 1200, height: 800, scaling: 2, transforms: ax,
            layers: [
                {
                    id: "pts", kind: "circles", geometry: [100, 100, 15], payloads: [{ i: 3 }],
                    axis: "ax1", events: ["click", "hover"],
                },
                {
                    id: "slice", kind: "slice", axis: "ax1", events: ["hover"], payloads: [],
                    geometry: {
                        orientation: "v", crosshair: true, covers: ["fill"],
                        series: [{ id: "wide", xy: [0, 0, 10, 10] }],
                    },
                },
            ],
        })
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        move(surface, 50, 50) // image (100, 100)
        expect(surface.classList.contains("hot")).toBe(true)
        expect(crossOn(shadow)).toBe(false)
        const tip = shadow.querySelector(".masque-tip") as HTMLElement
        expect(tip.innerHTML).toContain("3")
        expect(tip.innerHTML).not.toContain("wide")
    })

    it("a hover-only circle beside a slice gets no pointer and no hair, and keeps its own tooltip", () => {
        // A `selects` target ships without "click". It is not clickable, so no pointer, but it is
        // still a discrete mark: the hair stays off and the tooltip is the mark's, not the slice's.
        const { host, script } = setup()
        mount(script, {
            width: 1200, height: 800, scaling: 2, transforms: ax,
            layers: [
                {
                    id: "pts", kind: "circles", geometry: [100, 100, 15], payloads: [{ i: 3 }],
                    axis: "ax1", events: ["hover"],
                },
                {
                    id: "slice", kind: "slice", axis: "ax1", events: ["hover"], payloads: [],
                    geometry: {
                        orientation: "v", crosshair: true, covers: ["fill"],
                        series: [{ id: "wide", xy: [0, 0, 10, 10] }],
                    },
                },
            ],
        })
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        move(surface, 50, 50) // image (100, 100)
        expect(surface.classList.contains("hot")).toBe(false)
        expect(crossOn(shadow)).toBe(false)
        const tip = shadow.querySelector(".masque-tip") as HTMLElement
        expect(tip.innerHTML).toContain("3")
        expect(tip.innerHTML).not.toContain("wide")
    })

    it("a horizontal slice draws only the horizontal hair", () => {
        const { host, script } = setup()
        mount(script, {
            width: 1200, height: 800, scaling: 2, transforms: ax,
            layers: [{
                id: "slice", kind: "slice", axis: "ax1", events: ["hover"], payloads: [],
                geometry: {
                    orientation: "h", crosshair: true, covers: [],
                    series: [{ id: "wide", xy: [0, 0, 10, 10] }],
                },
            }],
        })
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        move(surface, 10, 10)
        expect(crossOn(shadow)).toBe(true)
        const hairs = [...shadow.querySelectorAll(".masque-cross-hair")] as SVGLineElement[]
        expect(hairs.map((el) => el.style.display)).toEqual(["none", ""])
    })

    it("crosshair false keeps the sample tooltip and dots and draws no hair", () => {
        const { host, script } = setup()
        mount(script, {
            width: 1200, height: 800, scaling: 2, transforms: ax,
            layers: [{
                id: "slice", kind: "slice", axis: "ax1", events: ["hover"], payloads: [],
                geometry: {
                    orientation: "v", crosshair: false, covers: [],
                    series: [{ id: "wide", xy: [0, 0, 10, 10] }],
                },
            }],
        })
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        move(surface, 10, 10) // image (20, 20) → data x = 20/1200*10
        expect(crossOn(shadow)).toBe(true)
        const hairs = [...shadow.querySelectorAll(".masque-cross-hair")] as SVGLineElement[]
        expect(hairs.every((el) => el.style.display === "none")).toBe(true)
        expect(shadow.querySelectorAll(".masque-cross circle").length).toBe(1)
        expect((shadow.querySelector(".masque-tip") as HTMLElement).innerHTML).toContain("wide")
    })
})

describe("photographic pan / wheel zoom", () => {
    const viewManifest = (mode: "pan" | "orbit"): Manifest => ({
        width: 1200, height: 800, scaling: 2,
        transforms: { ax1: { xlims: [0, 10], ylims: [0, 100], xscale: "identity", yscale: "identity",
            viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false } },
        layers: [{ id: "view", kind: "view", axis: "ax1", events: ["drag"], payloads: [],
            geometry: { x: 0, y: 0, w: 1200, h: 800, mode } }],
    })
    // A threshold line on ax1, so the axis has a chrome group for the photograph to move.
    const withLine = (m: Manifest): Manifest => {
        m.layers.push({ id: "thr", kind: "threshold", axis: "ax1", events: ["drag"], payloads: [],
            geometry: { orientation: "v", pos: 1150, span: [10, 20] } } as unknown as HitLayer)
        return m
    }
    const chromePhoto = (shadow: ShadowRoot) =>
        shadow.querySelector(`svg.masque-plain g.masque-clip[data-axis="ax1"] > g.masque-photo:has(> g.chrome)`) as SVGGElement
    const wheelAt = (surface: HTMLElement, deltaY: number) => {
        // happy-dom's WheelEvent init ignores clientX/clientY. A real browser sets both.
        const ev = new WheelEvent("wheel", {
            bubbles: true, cancelable: true, deltaY, ctrlKey: true,
        })
        // happy-dom drops ctrlKey from a WheelEvent init (#526).
        Object.defineProperty(ev, "ctrlKey", { value: true })
        Object.defineProperty(ev, "clientX", { value: 300 })
        Object.defineProperty(ev, "clientY", { value: 200 })
        surface.dispatchEvent(ev)
        return ev
    }

    it("a wheel zoom scales the photograph inside the host and keeps the readout outside it", async () => {
        const { host, img, script } = setup()
        let release: (r: { png: Uint8Array; manifest: Manifest }) => void = () => {}
        const requestFrame = vi.fn(() => new Promise<{ png: Uint8Array; manifest: Manifest }>((r) => { release = r }))
        mount(script, withLine(viewManifest("pan")), undefined, requestFrame)
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        const shadowHost = host.lastElementChild as HTMLElement
        expect(shadowHost.style.width).toBe("600px")
        img.getBoundingClientRect = () =>
            ({ left: 0, top: 0, width: 700, height: 400, right: 700, bottom: 400, x: 0, y: 0, toJSON() {} }) as DOMRect
        const ev = wheelAt(surface, -120)
        expect(ev.defaultPrevented).toBe(true)
        expect(img.style.transform).toBe("")
        expect(host.querySelector(".masque-data-clip")).toBeTruthy()
        expect(host.dataset.masquePhoto).not.toBe("")
        expect(shadowHost.style.width).toBe("600px")
        const photo = chromePhoto(shadow)
        expect(photo.getAttribute("transform")).toContain("scale(")
        const readout = shadow.querySelector(".masque-readout") as HTMLElement
        expect(readout.closest("g.masque-photo")).toBeNull()
        expect(readout.textContent).toContain("x:[")
        await Promise.resolve()
        release({ png: new Uint8Array([1, 2, 3]), manifest: viewManifest("pan") })
        await Promise.resolve()
        await Promise.resolve()
        if (host.dataset.masquePhoto) img.dispatchEvent(new Event("load"))
        expect(host.dataset.masquePhoto).toBe("")
        expect(host.querySelector(".masque-data-clip")).toBeNull()
        expect(img.style.transform).toBe("")
        expect(photo.getAttribute("transform")).toBeNull()
        expect(shadowHost.style.width).toBe("700px")
    })

    it("a wheel zoom leaves the axis frame unscaled and clips the data to the viewport", () => {
        const { host, img, script } = setup()
        const m = withLine(viewManifest("pan"))
        m.transforms.ax1.viewport = [100, 80, 1000, 640]
        const g = m.layers[0].geometry as { x: number; y: number; w: number; h: number }
        g.x = 100; g.y = 80; g.w = 1000; g.h = 640
        const requestFrame = vi.fn(async () => ({ png: new Uint8Array([1]) }))
        mount(script, m, undefined, requestFrame)
        img.getBoundingClientRect = () =>
            ({ left: 10, top: 20, width: 600, height: 400, right: 610, bottom: 420, x: 10, y: 20, toJSON() {} }) as DOMRect
        host.getBoundingClientRect = () =>
            ({ left: 10, top: 20, width: 600, height: 400, right: 610, bottom: 420, x: 10, y: 20, toJSON() {} }) as DOMRect
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        wheelAt(surface, -120)
        expect(img.style.transform).toBe("")
        const clip = host.querySelector(".masque-data-clip") as HTMLElement
        // viewport (100, 80, 1000, 640) on a 1200×800 image laid out at 600×400 → half scale
        expect(clip.style.left).toBe("50px")
        expect(clip.style.top).toBe("40px")
        expect(clip.style.width).toBe("500px")
        expect(clip.style.height).toBe("320px")
        const copy = clip.firstElementChild as HTMLElement
        expect(copy.style.transform).toContain("scale(")
        const clipped = shadowOf(host).querySelector(`svg.masque-plain g.masque-clip[data-axis="ax1"]`) as SVGGElement
        expect(clipped.getAttribute("clip-path")).toBe("url(#masque-clip-plain-0)")
        const rect = shadowOf(host).querySelector("#masque-clip-plain-0 rect") as SVGRectElement
        expect(rect.getAttribute("width")).toBe("1000")
        expect(rect.getAttribute("height")).toBe("640")
    })

    it("the sliding copy carries only data pixels, over a blank-plot window, when the view carries a clip (#171)", () => {
        const { host, img, script } = setup()
        const m = withLine(viewManifest("pan"))
        m.transforms.ax1.viewport = [100, 80, 1000, 640]
        const g = m.layers[0].geometry as { x: number; y: number; w: number; h: number; clip?: number[]; fill?: string }
        g.x = 100; g.y = 80; g.w = 1000; g.h = 640
        g.clip = [104, 84, 992, 632]
        g.fill = "rgb(250, 250, 250)"
        const requestFrame = vi.fn(async () => ({ png: new Uint8Array([1]) }))
        mount(script, m, undefined, requestFrame)
        img.getBoundingClientRect = () =>
            ({ left: 10, top: 20, width: 600, height: 400, right: 610, bottom: 420, x: 10, y: 20, toJSON() {} }) as DOMRect
        host.getBoundingClientRect = () =>
            ({ left: 10, top: 20, width: 600, height: 400, right: 610, bottom: 420, x: 10, y: 20, toJSON() {} }) as DOMRect
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        wheelAt(surface, -120)
        const clip = host.querySelector(".masque-data-clip") as HTMLElement
        // clip (104, 84, 992, 632) on a 1200×800 image laid out at 600×400 → half scale
        expect(clip.style.left).toBe("52px")
        expect(clip.style.top).toBe("42px")
        expect(clip.style.width).toBe("496px")
        expect(clip.style.height).toBe("316px")
        const copy = clip.firstElementChild as HTMLElement
        expect(copy.style.left).toBe("-52px")
        expect(copy.style.top).toBe("-42px")
        // the copy is cropped to its own data pixels, so chrome outside the box never slides in
        expect(copy.style.getPropertyValue("clip-path")).toBe("inset(42px 52px 42px 52px)")
        // and the window behind it shows blank plot, not the unmoved picture underneath
        expect(clip.style.background).toContain("rgb(250, 250, 250)")
        const rect = shadowOf(host).querySelector("#masque-clip-plain-0 rect") as SVGRectElement
        expect([rect.getAttribute("x"), rect.getAttribute("y"), rect.getAttribute("width"), rect.getAttribute("height")])
            .toEqual(["104", "84", "992", "632"])
    })

    it("a linked axis's data slides with the pan, in its own window, on the dimensions it shares (#363)", async () => {
        const { host, img, script } = setup()
        const m = viewManifest("pan")
        m.transforms.ax1.viewport = [100, 80, 500, 640]
        const g = m.layers[0].geometry as ViewGeometry
        g.x = 100; g.y = 80; g.w = 500; g.h = 640
        g.clip = [104, 84, 492, 632]
        // x linked only: one data value sits at px 100 on the pan axis and px 700 on the linked
        // one, which draws it at half the px per data unit.
        g.links = [{ axis: "ax2", clip: [704, 84, 242, 632], fill: "rgb(240, 240, 240)", x: [100, 700, 0.5] }]
        let release: (r: { png: Uint8Array; manifest: Manifest }) => void = () => {}
        const requestFrame = vi.fn(() => new Promise<{ png: Uint8Array; manifest: Manifest }>((r) => { release = r }))
        mount(script, m, undefined, requestFrame)
        img.getBoundingClientRect = () =>
            ({ left: 0, top: 0, width: 600, height: 400, right: 600, bottom: 400, x: 0, y: 0, toJSON() {} }) as DOMRect
        host.getBoundingClientRect = () =>
            ({ left: 0, top: 0, width: 600, height: 400, right: 600, bottom: 400, x: 0, y: 0, toJSON() {} }) as DOMRect
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        wheelAt(surface, -120)
        const clips = host.querySelectorAll(".masque-data-clip")
        expect(clips.length).toBe(2)
        const link = clips[1] as HTMLElement
        expect(link.classList.contains("masque-link-clip")).toBe(true)
        // clip (704, 84, 242, 632) on a 1200×800 image laid out at 600×400 → half scale
        expect([link.style.left, link.style.top, link.style.width, link.style.height]).toEqual(["352px", "42px", "121px", "316px"])
        expect(link.style.background).toContain("rgb(240, 240, 240)")
        const [s, tx, ty] = host.dataset.masquePhoto!.split(",").map(Number)
        expect(s).not.toBe(1)
        const t = (q0: number, p0: number, r: number, t0: number) => q0 * (1 - s) + r * (t0 + p0 * (s - 1))
        const linkCopy = link.firstElementChild as HTMLElement
        // x zooms by s about the same data value; y, not shared, stays put
        const mt = /translate\(([-\d.e]+)px, ([-\d.e]+)px\) scale\(([-\d.e]+), ([-\d.e]+)\)/.exec(linkCopy.style.transform)!
        expect(Number(mt[1])).toBeCloseTo(t(700, 100, 0.5, tx) * 0.5, 4)
        expect(Number(mt[2])).toBeCloseTo(0, 6)
        expect(Number(mt[3])).toBeCloseTo(s, 6)
        expect(Number(mt[4])).toBe(1)
        expect(ty).not.toBe(0)
        await Promise.resolve()
        release({ png: new Uint8Array([1, 2, 3]), manifest: m })
        await Promise.resolve()
        await Promise.resolve()
        if (host.dataset.masquePhoto) img.dispatchEvent(new Event("load"))
        expect(host.querySelector(".masque-data-clip")).toBeNull()
    })

    it("a linked or unlinked axis's threshold line moves with its own axis's pixels mid-preview (#391)", () => {
        const { host, img, script } = setup()
        const m = viewManifest("pan")
        m.transforms.ax1.viewport = [100, 80, 500, 640]
        m.transforms.ax2 = { ...m.transforms.ax1, viewport: [700, 80, 250, 640] }
        m.transforms.ax3 = { ...m.transforms.ax1, viewport: [1000, 80, 150, 640] }
        const g = m.layers[0].geometry as ViewGeometry
        g.x = 100; g.y = 80; g.w = 500; g.h = 640
        g.clip = [104, 84, 492, 632]
        g.links = [{ axis: "ax2", clip: [704, 84, 242, 632], x: [100, 700, 0.5] }]
        const line = (id: string, axis: string, pos: number): HitLayer => ({
            id, kind: "threshold", axis, events: ["drag"], payloads: [],
            geometry: { orientation: "v", pos, span: [100, 700] },
        } as unknown as HitLayer)
        m.layers.push(line("t1", "ax1", 300), line("t2", "ax2", 800), line("t3", "ax3", 1100))
        mount(script, m, undefined, vi.fn(() => new Promise<{ png: Uint8Array; manifest: Manifest }>(() => {})))
        img.getBoundingClientRect = () =>
            ({ left: 0, top: 0, width: 600, height: 400, right: 600, bottom: 400, x: 0, y: 0, toJSON() {} }) as DOMRect
        host.getBoundingClientRect = () =>
            ({ left: 0, top: 0, width: 600, height: 400, right: 600, bottom: 400, x: 0, y: 0, toJSON() {} }) as DOMRect
        const shadow = shadowOf(host)
        wheelAt(shadow.querySelector(".surface") as HTMLElement, -120)
        const [s, tx, ty] = host.dataset.masquePhoto!.split(",").map(Number)
        const home = (id: string) => {
            const el = [...shadow.querySelectorAll("line.masque-threshold-line")]
                .find((l) => l.closest(`g.masque-clip[data-axis="${id}"]`))
            return el?.closest("g.masque-photo") as SVGGElement | undefined
        }
        expect(home("ax1")?.getAttribute("transform")).toBe(`translate(${tx} ${ty}) scale(${s})`)
        // ax2 shares x only, at half the pan axis's px per data unit, in its own window.
        const t2 = 700 * (1 - s) + 0.5 * (tx + 100 * (s - 1))
        expect(home("ax2")?.getAttribute("transform")).toBe(`translate(${t2} 0) scale(${s} 1)`)
        expect(home("ax2")?.parentElement?.getAttribute("clip-path")).toMatch(/^url\(#masque-clip-plain-\d+\)$/)
        // ax3 is in no window: its line stays put and unclipped.
        expect(home("ax3")?.getAttribute("transform")).toBeNull()
        expect(home("ax3")?.parentElement?.getAttribute("clip-path")).toBeNull()
    })

    it("hover and click find a linked or unlinked axis's mark where it is drawn mid-preview (#379)", async () => {
        const { host, img, script } = setup()
        const m = viewManifest("pan")
        m.transforms.ax1.viewport = [100, 80, 500, 640]
        const g = m.layers[0].geometry as ViewGeometry
        g.x = 100; g.y = 80; g.w = 500; g.h = 640
        g.clip = [104, 84, 492, 632]
        g.links = [{ axis: "ax2", clip: [704, 84, 242, 632], x: [100, 700, 0.5] }]
        const pts = (id: string, axis: string, x: number): HitLayer => ({
            id, kind: "circles", geometry: [x, 400, 20], payloads: [{ i: 0 }], axis, events: ["click", "hover"],
        })
        m.layers.push(pts("p2", "ax2", 800), pts("p3", "ax3", 1100))
        m.fields = ["p2", "p3"]
        let release: (r: { png: Uint8Array; manifest: Manifest }) => void = () => {}
        const requestFrame = vi.fn(() => new Promise<{ png: Uint8Array; manifest: Manifest }>((r) => { release = r }))
        mount(script, m, undefined, requestFrame)
        img.getBoundingClientRect = () =>
            ({ left: 0, top: 0, width: 600, height: 400, right: 600, bottom: 400, x: 0, y: 0, toJSON() {} }) as DOMRect
        host.getBoundingClientRect = () =>
            ({ left: 0, top: 0, width: 600, height: 400, right: 600, bottom: 400, x: 0, y: 0, toJSON() {} }) as DOMRect
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        wheelAt(surface, -120)
        const [s, tx] = host.dataset.masquePhoto!.split(",").map(Number)
        expect(s).not.toBe(1)
        // p2 is drawn where its own axis's frame puts it, not where the pan matrix would
        const x2 = s * 800 + 700 * (1 - s) + 0.5 * (tx + 100 * (s - 1))
        expect(Math.abs(x2 - 800)).toBeGreaterThan(5)
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: x2 / 2, clientY: 200, bubbles: true }))
        expect(shadow.querySelector(`svg g.masque-clip[data-axis="ax2"] g.hi circle`)).toBeTruthy()
        surface.dispatchEvent(new MouseEvent("click", { clientX: x2 / 2, clientY: 200, bubbles: true }))
        expect((host as unknown as { value: Record<string, unknown> }).value.p2).toEqual({ layer: "p2", index: 0 })
        // p3's axis doesn't move: it is hit where it always was, outside the pan window
        surface.dispatchEvent(new MouseEvent("click", { clientX: 550, clientY: 200, bubbles: true }))
        expect((host as unknown as { value: Record<string, unknown> }).value.p3).toEqual({ layer: "p3", index: 0 })
        await Promise.resolve()
        release({ png: new Uint8Array([1, 2, 3]), manifest: m })
        await Promise.resolve()
        await Promise.resolve()
        if (host.dataset.masquePhoto) img.dispatchEvent(new Event("load"))
    })

    it("a pick's ring slides and clips with its own axis: pan, linked, or neither (#368)", async () => {
        const { host, img, script } = setup()
        const m = viewManifest("pan")
        m.transforms.ax1.viewport = [100, 80, 500, 640]
        const g = m.layers[0].geometry as ViewGeometry
        g.x = 100; g.y = 80; g.w = 500; g.h = 640
        g.clip = [104, 84, 492, 632]
        g.links = [{ axis: "ax2", clip: [704, 84, 242, 632], x: [100, 700, 0.5] }]
        const pts = (id: string, axis: string, x: number): HitLayer => ({
            id, kind: "circles", geometry: [x, 400, 20], payloads: [{ i: 0 }], axis, events: ["click", "hover"],
        })
        m.layers.push(pts("p1", "ax1", 300), pts("p2", "ax2", 800), pts("p3", "ax3", 1100))
        m.fields = ["p1", "p2", "p3"]
        m.initial = { p1: { layer: "p1", index: 0 }, p2: { layer: "p2", index: 0 }, p3: { layer: "p3", index: 0 } }
        let release: (r: { png: Uint8Array; manifest: Manifest }) => void = () => {}
        const requestFrame = vi.fn(() => new Promise<{ png: Uint8Array; manifest: Manifest }>((r) => { release = r }))
        mount(script, m, undefined, requestFrame)
        img.getBoundingClientRect = () =>
            ({ left: 0, top: 0, width: 600, height: 400, right: 600, bottom: 400, x: 0, y: 0, toJSON() {} }) as DOMRect
        host.getBoundingClientRect = () =>
            ({ left: 0, top: 0, width: 600, height: 400, right: 600, bottom: 400, x: 0, y: 0, toJSON() {} }) as DOMRect
        const shadow = shadowOf(host)
        const home = (axis: string) => shadow.querySelector(`svg.masque-edge g.masque-clip[data-axis="${axis}"]`) as SVGGElement
        // Each axis's pick is kept on that axis's own fade canvases.
        const fade = (axis: string) => shadow.querySelector(`.masque-fade[data-axis="${axis}"]`) as HTMLElement
        for (const axis of ["ax1", "ax2", "ax3"]) expect(fadeKept(shadow)).toContain(`p${axis.slice(2)}:0`)
        const canvasT = (axis: string) => (fade(axis).firstElementChild as HTMLElement).style.transform
        wheelAt(shadow.querySelector(".surface") as HTMLElement, -120)
        const [s, tx, ty] = host.dataset.masquePhoto!.split(",").map(Number)
        const clipRect = (clip: SVGGElement) => {
            const id = /url\(#(.+)\)/.exec(clip.getAttribute("clip-path")!)![1]
            const r = shadow.getElementById(id)!.firstElementChild as SVGRectElement
            return ["x", "y", "width", "height"].map((k) => Number(r.getAttribute(k)))
        }
        const transform = (axis: string) => home(axis).firstElementChild!.getAttribute("transform")
        // the pan axis's ring moves with the matrix, inside the pan window
        expect(transform("ax1")).toBe(`translate(${tx} ${ty}) scale(${s})`)
        expect(clipRect(home("ax1"))).toEqual([104, 84, 492, 632])
        // the linked axis's ring moves on x only, like its data copy, inside its own window
        const mt = /translate\(([-\d.e]+) ([-\d.e]+)\) scale\(([-\d.e]+) ([-\d.e]+)\)/.exec(transform("ax2")!)!
        expect(Number(mt[1])).toBeCloseTo(700 * (1 - s) + 0.5 * (tx + 100 * (s - 1)), 6)
        expect(Number(mt[2])).toBe(0)
        expect(Number(mt[3])).toBeCloseTo(s, 6)
        expect(Number(mt[4])).toBe(1)
        expect(clipRect(home("ax2"))).toEqual([704, 84, 242, 632])
        // an unlinked axis's ring stays where its data stays, unclipped
        expect(transform("ax3")).toBeNull()
        expect(home("ax3").getAttribute("clip-path")).toBeNull()
        // the fade canvases move and clip the same way. ax1's cover only its viewport, so the
        // matrix is taken about the canvas's corner, in percent of the canvas.
        const c1 = fade("ax1").firstElementChild as HTMLElement
        expect([c1.style.left, c1.style.top, c1.style.width, c1.style.height])
            .toEqual([`${(100 / 1200) * 100}%`, "10%", `${(500 / 1200) * 100}%`, "80%"])
        expect(canvasT("ax1")).toBe(`translate(${((s * 100 + tx - 100) / 500) * 100}%, ${((s * 80 + ty - 80) / 640) * 100}%) scale(${s}, ${s})`)
        expect(fade("ax1").style.clipPath).toBe(`inset(${(84 / 800) * 100}% ${((1200 - 104 - 492) / 1200) * 100}% ${((800 - 84 - 632) / 800) * 100}% ${(104 / 1200) * 100}%)`)
        expect(canvasT("ax2")).toMatch(/scale\([-\d.e]+, 1\)$/)
        // ax3 has no transform: its canvases cover the whole image, unclipped
        expect(canvasT("ax3")).toBe("")
        expect(fade("ax3").style.clipPath).toBe("")
        // every axis's g.sel paints below every axis's g.link, and that below every g.hi, in
        // each overlay svg (not a corner button's icon, #525)
        for (const svg of shadow.querySelectorAll("svg.masque-fill, svg.masque-edge, svg.masque-plain")) {
            const order = [...svg.querySelectorAll("g.masque-photo > g.sel, g.masque-photo > g.link, g.masque-photo > g.hi")].map((el) => el.getAttribute("class"))
            expect(order).toEqual(["sel", "sel", "sel", "link", "link", "link", "hi", "hi", "hi"])
        }
        await Promise.resolve()
        release({ png: new Uint8Array([1, 2, 3]), manifest: m })
        await Promise.resolve()
        await Promise.resolve()
        if (host.dataset.masquePhoto) img.dispatchEvent(new Event("load"))
        for (const axis of ["ax1", "ax2", "ax3"]) {
            expect(transform(axis)).toBeNull()
            expect(home(axis).getAttribute("clip-path")).toBeNull()
            expect(canvasT(axis)).toBe("")
        }
    })

    it("an orbit without limits ignores the wheel, and a wheel during a drag does nothing", async () => {
        const { host, script } = setup()
        const requestFrame = vi.fn(async () => ({ png: new Uint8Array([1]) }))
        mount(script, viewManifest("orbit"), undefined, requestFrame)
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        const ev = wheelAt(surface, -120)
        expect(ev.defaultPrevented).toBe(false)
        expect(host.dataset.masquePhoto ?? "").toBe("")
        await Promise.resolve()
        expect(requestFrame).not.toHaveBeenCalled()

        const pan = setup()
        const panFrame = vi.fn(async () => ({ png: new Uint8Array([1]) }))
        mount(pan.script, viewManifest("pan"), undefined, panFrame)
        const panSurface = shadowOf(pan.host).querySelector(".surface") as HTMLElement
        panSurface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 100, clientY: 100, bubbles: true }))
        const during = wheelAt(panSurface, -120)
        expect(during.defaultPrevented).toBe(false)
        expect(panFrame).not.toHaveBeenCalled()
    })

    it("an Axis3 wheel zooms its limits about their center and settles once when idle; Shift+drag pans them", async () => {
        vi.useFakeTimers()
        try {
            const m = viewManifest("orbit")
            Object.assign(m.layers[0].geometry as object, {
                azimuth: 0.4, elevation: 0.5, limits: [0, 10, 0, 10, 0, 10], panx: [0.01, 0, 0], pany: [0, 0, -0.01],
            })
            const { host, script } = setup()
            const requestFrame = vi.fn(async (_input: Record<string, unknown>) => ({}))
            mount(script, m, undefined, requestFrame)
            const surface = shadowOf(host).querySelector(".surface") as HTMLElement
            const ev = wheelAt(surface, -120)
            expect(ev.defaultPrevented).toBe(true)
            // No photograph: the frame is a new render, not a scaled copy.
            expect(host.dataset.masquePhoto ?? "").toBe("")
            wheelAt(surface, -120)
            await vi.advanceTimersByTimeAsync(200)
            const calls = requestFrame.mock.calls.map((c) => c[0])
            const settles = calls.filter((c) => c.settle === true)
            expect(settles).toHaveLength(1)
            const lim = settles[0].limits as number[]
            expect(lim[0] + lim[1]).toBeCloseTo(10)
            expect(lim[1] - lim[0]).toBeCloseTo(10 * Math.exp(-0.24))
            expect(calls.every((c) => c.azimuth === undefined)).toBe(true)

            // Shift+drag 100 image px right (50 CSS px): pans from the zoomed limits.
            requestFrame.mockClear()
            surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 100, clientY: 100, bubbles: true, shiftKey: true }))
            surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 150, clientY: 100, bubbles: true, shiftKey: true }))
            surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 150, clientY: 100, bubbles: true, shiftKey: true }))
            await vi.advanceTimersByTimeAsync(10)
            const last = requestFrame.mock.calls[requestFrame.mock.calls.length - 1][0]
            expect(last).toMatchObject({ id: "view", settle: true })
            const pan = last.limits as number[]
            expect(pan[0]).toBeCloseTo(lim[0] - (lim[1] - lim[0]) / 10)
            expect(pan[4]).toBeCloseTo(lim[4])
            // A plain drag still orbits.
            requestFrame.mockClear()
            surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 100, clientY: 100, bubbles: true }))
            surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 150, clientY: 100, bubbles: true }))
            surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 150, clientY: 100, bubbles: true }))
            await vi.advanceTimersByTimeAsync(10)
            expect(requestFrame.mock.calls[requestFrame.mock.calls.length - 1][0].azimuth).toBeDefined()
        } finally {
            vi.useRealTimers()
        }
    })

    it("an Axis3 wheel zooms about the data under the pointer (#641); a middle-button drag pans (#642)", async () => {
        vi.useFakeTimers()
        try {
            const m = viewManifest("orbit")
            // The pointer (image px 600, 400) is 200 px right of the limits' center: x = 7.
            Object.assign(m.layers[0].geometry as object, {
                azimuth: 0.4, elevation: 0.5, limits: [0, 10, 0, 10, 0, 10], panx: [0.01, 0, 0], pany: [0, 0, -0.01],
                center: [400, 400],
            })
            const { host, script } = setup()
            const requestFrame = vi.fn(async (_input: Record<string, unknown>) => ({}))
            mount(script, m, undefined, requestFrame)
            const surface = shadowOf(host).querySelector(".surface") as HTMLElement
            wheelAt(surface, -120)
            wheelAt(surface, -120)
            await vi.advanceTimersByTimeAsync(200)
            const settles = requestFrame.mock.calls.map((c) => c[0]).filter((c) => c.settle === true)
            expect(settles).toHaveLength(1)
            const lim = settles[0].limits as number[]
            expect(lim[1] - lim[0]).toBeCloseTo(10 * Math.exp(-0.24))
            // x = 7 keeps its share of the x range; y and z sit at the center, which stays.
            expect((7 - lim[0]) / (lim[1] - lim[0])).toBeCloseTo(0.7)
            expect(lim[2] + lim[3]).toBeCloseTo(10)
            expect(lim[4] + lim[5]).toBeCloseTo(10)

            // A middle-button drag 100 image px right pans from the zoomed limits, as Shift+drag does.
            requestFrame.mockClear()
            const down = new PointerEvent("pointerdown", { clientX: 100, clientY: 100, bubbles: true, cancelable: true, button: 1 })
            surface.dispatchEvent(down)
            expect(down.defaultPrevented).toBe(true)
            const md = new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 1 })
            surface.dispatchEvent(md)
            expect(md.defaultPrevented).toBe(true)
            surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 150, clientY: 100, bubbles: true }))
            surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 150, clientY: 100, bubbles: true, button: 1 }))
            await vi.advanceTimersByTimeAsync(10)
            const last = requestFrame.mock.calls[requestFrame.mock.calls.length - 1][0]
            expect(last).toMatchObject({ id: "view", settle: true })
            const pan = last.limits as number[]
            expect(pan[0]).toBeCloseTo(lim[0] - (lim[1] - lim[0]) / 10)
            expect(last.azimuth).toBeUndefined()
            // A middle press away from every view is left to the browser.
            requestFrame.mockClear()
            const off = new PointerEvent("pointerdown", { clientX: 700, clientY: 100, bubbles: true, cancelable: true, button: 1 })
            surface.dispatchEvent(off)
            expect(off.defaultPrevented).toBe(false)
            surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 700, clientY: 100, bubbles: true, button: 1 }))
        } finally {
            vi.useRealTimers()
        }
    })

    it("an Axis3 wheel over a mark zooms at the mark's depth (#643)", async () => {
        vi.useFakeTimers()
        try {
            const m = viewManifest("orbit")
            Object.assign(m.layers[0].geometry as object, {
                azimuth: 0.4, elevation: 0.5, limits: [0, 10, 0, 10, 0, 10], panx: [0.01, 0, 0], pany: [0, 0, -0.01],
                center: [400, 400],
            })
            // A point at (7, 2, 3), in front of the center plane, drawn under the pointer (image px 600, 400).
            m.layers.push({ id: "pts", kind: "circles", axis: "ax1", events: ["hover"], payloads: [{}], geometry: [600, 400, 10], xyz: [7, 2, 3] })
            const { host, script } = setup()
            const requestFrame = vi.fn(async (_input: Record<string, unknown>) => ({}))
            mount(script, m, undefined, requestFrame)
            const surface = shadowOf(host).querySelector(".surface") as HTMLElement
            wheelAt(surface, -120)
            wheelAt(surface, -120)
            await vi.advanceTimersByTimeAsync(200)
            const lim = requestFrame.mock.calls.map((c) => c[0]).filter((c) => c.settle === true)[0].limits as number[]
            expect(lim[1] - lim[0]).toBeCloseTo(10 * Math.exp(-0.24))
            // The point keeps its share of every range, so it stays under the pointer and in the box.
            expect((7 - lim[0]) / (lim[1] - lim[0])).toBeCloseTo(0.7)
            expect((2 - lim[2]) / (lim[3] - lim[2])).toBeCloseTo(0.2)
            expect((3 - lim[4]) / (lim[5] - lim[4])).toBeCloseTo(0.3)
        } finally {
            vi.useRealTimers()
        }
    })

    it("a middle-button drag pans a 2D view; a middle press off every view leaves the focus alone (#642)", async () => {
        vi.useFakeTimers()
        try {
            const { host, script } = setup()
            const requestFrame = vi.fn(async (_input: Record<string, unknown>) => ({ png: new Uint8Array([1]) }))
            mount(script, withLine(viewManifest("pan")), undefined, requestFrame)
            const surface = shadowOf(host).querySelector(".surface") as HTMLElement
            // Off the image: no view, so the press stays the browser's and the surface keeps no focus.
            const off = new PointerEvent("pointerdown", { clientX: 700, clientY: 100, bubbles: true, cancelable: true, button: 1 })
            surface.dispatchEvent(off)
            expect(off.defaultPrevented).toBe(false)
            expect(surface.classList.contains("pointer-focus")).toBe(false)
            // 50 CSS px right = 100 image px = a tenth of the 1200 px axis, which spans x 0–10.
            const down = new PointerEvent("pointerdown", { clientX: 100, clientY: 100, bubbles: true, cancelable: true, button: 1 })
            surface.dispatchEvent(down)
            expect(down.defaultPrevented).toBe(true)
            surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 150, clientY: 100, bubbles: true }))
            surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 150, clientY: 100, bubbles: true, button: 1 }))
            await vi.advanceTimersByTimeAsync(10)
            const last = requestFrame.mock.calls[requestFrame.mock.calls.length - 1][0]
            expect(last).toMatchObject({ id: "view", settle: true })
            expect(last.xmin as number).toBeLessThan(0)
            expect((last.xmax as number) - (last.xmin as number)).toBeCloseTo(10)
        } finally {
            vi.useRealTimers()
        }
    })

    it("an Axis3 frame stamps its limits; a cancelled Shift+drag settles the panned limits", async () => {
        vi.useFakeTimers()
        try {
            const m = viewManifest("orbit")
            const g0 = { x: 0, y: 0, w: 1200, h: 800, mode: "orbit" as const, azimuth: 0.4, elevation: 0.5,
                limits: [0, 10, 0, 10, 0, 10] as [number, number, number, number, number, number],
                panx: [0.01, 0, 0] as [number, number, number], pany: [0, 0, -0.01] as [number, number, number] }
            m.layers[0].geometry = g0
            const landed: Manifest = { ...m, layers: [{ ...m.layers[0], geometry: { ...g0, limits: [2, 8, 2, 8, 2, 8] } }] }
            // A WebGL base applies a frame without waiting on an image load.
            const host = document.createElement("div")
            const canvas = document.createElement("canvas") as HTMLCanvasElement & { masqueReplaceScene?: () => void }
            canvas.getBoundingClientRect = () =>
                ({ left: 0, top: 0, width: 600, height: 400, right: 600, bottom: 400, x: 0, y: 0, toJSON() {} }) as DOMRect
            canvas.masqueReplaceScene = vi.fn()
            const script = document.createElement("script")
            host.append(canvas, script)
            document.body.append(host)
            const requestFrame = vi.fn(async (_input: Record<string, unknown>) =>
                ({ scene: { tag: "z" }, pxPerUnit: 1, width: 400, height: 300, manifest: landed }))
            mount(script, m, undefined, requestFrame)
            const surface = shadowOf(host).querySelector(".surface") as HTMLElement
            wheelAt(surface, -120)
            await vi.advanceTimersByTimeAsync(200)
            const stamp = JSON.parse(host.dataset.masqueGestureFrame!)
            expect(stamp.limits).toEqual([2, 8, 2, 8, 2, 8])
            expect(stamp.azimuth).toBe(0.4)

            requestFrame.mockClear()
            surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 100, clientY: 100, bubbles: true, shiftKey: true }))
            surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 150, clientY: 100, bubbles: true, shiftKey: true }))
            surface.dispatchEvent(new PointerEvent("pointercancel", { clientX: 150, clientY: 100, bubbles: true }))
            await vi.advanceTimersByTimeAsync(10)
            const last = requestFrame.mock.calls[requestFrame.mock.calls.length - 1][0]
            expect(last).toMatchObject({ id: "view", settle: true })
            expect(Array.isArray(last.limits)).toBe(true)
            // The next notch starts from the cancelled pan's limits, not the landed frame's.
            requestFrame.mockClear()
            wheelAt(surface, 120)
            await vi.advanceTimersByTimeAsync(200)
            const next = requestFrame.mock.calls[requestFrame.mock.calls.length - 1][0].limits as number[]
            const panned = last.limits as number[]
            expect((next[0] + next[1]) / 2).toBeCloseTo((panned[0] + panned[1]) / 2)
        } finally {
            vi.useRealTimers()
        }
    })

    it("a second notch inside 150ms settles once", async () => {
        vi.useFakeTimers()
        try {
            const { host, script } = setup()
            const requestFrame = vi.fn(async (_input: Record<string, unknown>) => ({}))
            mount(script, viewManifest("pan"), undefined, requestFrame)
            const surface = shadowOf(host).querySelector(".surface") as HTMLElement
            const settles = () => requestFrame.mock.calls.filter((c) => c[0].settle === true)
            wheelAt(surface, -80)
            await vi.advanceTimersByTimeAsync(100)
            wheelAt(surface, -80)
            await vi.advanceTimersByTimeAsync(149)
            expect(settles()).toHaveLength(0)
            expect(requestFrame.mock.calls.some((c) => c[0].settle === false)).toBe(true)
            await vi.advanceTimersByTimeAsync(1)
            expect(settles()).toHaveLength(1)
        } finally {
            vi.useRealTimers()
        }
    })

    it("a dead channel clears the matrix", async () => {
        const { host, script } = setup()
        const requestFrame = vi.fn(async () => { throw new Error("no kernel") })
        mount(script, viewManifest("pan"), undefined, requestFrame)
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        wheelAt(surface, -120)
        expect(host.dataset.masquePhoto).not.toBe("")
        await Promise.resolve()
        await Promise.resolve()
        expect(host.dataset.masquePhoto).toBe("")
        expect(host.querySelector(".masque-data-clip")).toBeNull()
        expect(host.querySelector("img")!.style.transform).toBe("")
    })

    it("a canvas frame drops the matrix in the same turn the scene swaps", async () => {
        const m = viewManifest("pan")
        const host = document.createElement("div")
        const canvas = document.createElement("canvas") as HTMLCanvasElement & {
            masqueReplaceScene?: (scene: unknown, px?: number, w?: number, h?: number) => void
        }
        canvas.getBoundingClientRect = () =>
            ({ left: 0, top: 0, width: 600, height: 400, right: 600, bottom: 400, x: 0, y: 0, toJSON() {} }) as DOMRect
        canvas.masqueReplaceScene = vi.fn()
        const script = document.createElement("script")
        host.append(canvas, script)
        document.body.append(host)
        const requestFrame = vi.fn(async () => ({ scene: { tag: "z" }, pxPerUnit: 1, width: 400, height: 300, manifest: m }))
        mount(script, m, undefined, requestFrame)
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        wheelAt(surface, -120)
        expect(host.dataset.masquePhoto).not.toBe("")
        await Promise.resolve()
        await Promise.resolve()
        expect(canvas.masqueReplaceScene).toHaveBeenCalled()
        expect(host.dataset.masquePhoto).toBe("")
        const stamp = JSON.parse(host.dataset.masqueGestureFrame!)
        expect(stamp.settle).toBe(false)
    })

    it("a settle queued behind an in-flight preview leaves the photograph at identity (#165)", async () => {
        // One notch sends a preview. Its round trip outlasts the 150ms idle timer, so the
        // settle, built from the same live matrix relative to the SAME shown frame, queues
        // behind it. The preview lands first and adopts that matrix; the settle then carries a
        // matrix the shown frame already includes and must not re-apply its inverse.
        vi.useFakeTimers()
        try {
            const m = viewManifest("pan")
            const host = document.createElement("div")
            const canvas = document.createElement("canvas") as HTMLCanvasElement & {
                masqueReplaceScene?: (scene: unknown, px?: number, w?: number, h?: number) => void
            }
            canvas.getBoundingClientRect = () =>
                ({ left: 0, top: 0, width: 600, height: 400, right: 600, bottom: 400, x: 0, y: 0, toJSON() {} }) as DOMRect
            canvas.masqueReplaceScene = vi.fn()
            const script = document.createElement("script")
            host.append(canvas, script)
            document.body.append(host)
            const releases: ((r: unknown) => void)[] = []
            const requestFrame = vi.fn((_input: Record<string, unknown>) =>
                new Promise((r) => { releases.push(r) }))
            mount(script, m, undefined, requestFrame as never)
            const surface = shadowOf(host).querySelector(".surface") as HTMLElement
            wheelAt(surface, -120)
            expect(host.dataset.masquePhoto).not.toBe("")
            await vi.advanceTimersByTimeAsync(0)
            expect(requestFrame).toHaveBeenCalledTimes(1)
            await vi.advanceTimersByTimeAsync(150) // idle timer fires while the preview is in flight
            const frame = { scene: { tag: "z" }, pxPerUnit: 1, width: 400, height: 300, manifest: m }
            releases[0](frame) // preview lands: the matrix comes off
            await vi.advanceTimersByTimeAsync(0)
            expect(host.dataset.masquePhoto).toBe("")
            expect(requestFrame).toHaveBeenCalledTimes(2)
            expect(requestFrame.mock.calls[1][0].settle).toBe(true)
            releases[1](frame) // settle lands on the same limits
            await vi.advanceTimersByTimeAsync(0)
            expect(host.dataset.masquePhoto).toBe("")
            expect(host.querySelector(".masque-data-clip")).toBeNull()
        } finally {
            vi.useRealTimers()
        }
    })

    it("a pan released while its last move is in flight leaves the photograph at identity (#165)", async () => {
        // Same ordering as the wheel case: the pointer-up settle is built from the live matrix
        // while the move's frame is still in flight, and lands after that frame adopted it.
        const m = viewManifest("pan")
        const host = document.createElement("div")
        const canvas = document.createElement("canvas") as HTMLCanvasElement & {
            masqueReplaceScene?: (scene: unknown, px?: number, w?: number, h?: number) => void
        }
        canvas.getBoundingClientRect = () =>
            ({ left: 0, top: 0, width: 600, height: 400, right: 600, bottom: 400, x: 0, y: 0, toJSON() {} }) as DOMRect
        canvas.masqueReplaceScene = vi.fn()
        const script = document.createElement("script")
        host.append(canvas, script)
        document.body.append(host)
        const releases: ((r: unknown) => void)[] = []
        const requestFrame = vi.fn((_input: Record<string, unknown>) => new Promise((r) => { releases.push(r) }))
        mount(script, m, undefined, requestFrame as never)
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 100, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 200, clientY: 200, bubbles: true }))
        // Let the move's request go out before release, or settle() supersedes it unsent.
        for (let i = 0; i < 2; i++) await Promise.resolve()
        expect(requestFrame).toHaveBeenCalledTimes(1)
        // The pointer moves on while that frame is in flight, so the settle's matrix differs
        // from the in-flight one: only re-expressing it as residual(landed, sent) lands on
        // identity (the reverse order leaves 1,200,0).
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 250, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 250, clientY: 200, bubbles: true }))
        expect(host.dataset.masquePhoto).toBe("1,300,0")
        const frame = { scene: { tag: "p" }, pxPerUnit: 1, width: 400, height: 300, manifest: m }
        releases[0](frame) // the first move's frame lands; the later motion stays on the photograph
        for (let i = 0; i < 4; i++) await Promise.resolve()
        expect(host.dataset.masquePhoto).toBe("1,100,0")
        expect(requestFrame.mock.calls[requestFrame.mock.calls.length - 1][0].settle).toBe(true)
        releases[1](frame) // the settle lands on the same limits
        for (let i = 0; i < 4; i++) await Promise.resolve()
        expect(host.dataset.masquePhoto).toBe("")
    })

    // #526: what a wheel does depends on the view's `wheel` policy.
    const plainWheel = (surface: HTMLElement, mods: { ctrlKey?: boolean; metaKey?: boolean } = {}) => {
        const ev = new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: -120 })
        Object.defineProperty(ev, "ctrlKey", { value: mods.ctrlKey ?? false })
        Object.defineProperty(ev, "metaKey", { value: mods.metaKey ?? false })
        Object.defineProperty(ev, "clientX", { value: 300 })
        Object.defineProperty(ev, "clientY", { value: 200 })
        surface.dispatchEvent(ev)
        return ev
    }
    const withWheel = (mode: "pan" | "orbit", wheel?: "modifier" | "always" | "none"): Manifest => {
        const m = viewManifest(mode)
        const g = m.layers[0].geometry as unknown as Record<string, unknown>
        if (wheel) g.wheel = wheel
        if (mode === "orbit") Object.assign(g, { azimuth: 0.4, elevation: 0.5, limits: [0, 10, 0, 10, 0, 10] })
        return m
    }

    for (const mode of ["pan", "orbit"] as const) {
        it(`${mode}: with wheel = modifier (and by default) a plain wheel scrolls the page and shows a hint`, async () => {
            vi.useFakeTimers()
            try {
                for (const wheel of ["modifier", undefined] as const) {
                    const { host, script } = setup()
                    const requestFrame = vi.fn(async () => ({ png: new Uint8Array([1]) }))
                    mount(script, withWheel(mode, wheel), undefined, requestFrame)
                    const shadow = shadowOf(host)
                    const surface = shadow.querySelector(".surface") as HTMLElement
                    const note = shadow.querySelector(".masque-note") as HTMLElement
                    const ev = plainWheel(surface)
                    expect(ev.defaultPrevented).toBe(false)
                    expect(host.dataset.masquePhoto ?? "").toBe("")
                    expect(note.textContent).toMatch(/^(Ctrl|Cmd) \+ scroll to zoom$/)
                    expect(note.classList.contains("show")).toBe(true)
                    // The hint is the corner note, not the tooltip.
                    expect((shadow.querySelector(".masque-tip") as HTMLElement).classList.contains("show")).toBe(false)
                    await vi.advanceTimersByTimeAsync(2000)
                    expect(note.classList.contains("show")).toBe(false)
                    expect(requestFrame).not.toHaveBeenCalled()
                }
            } finally {
                vi.useRealTimers()
            }
        })

        it(`${mode}: with wheel = modifier, Ctrl+wheel (a trackpad pinch) and Cmd+wheel zoom`, async () => {
            for (const mods of [{ ctrlKey: true }, { metaKey: true }]) {
                const { host, script } = setup()
                const requestFrame = vi.fn(async () => ({ png: new Uint8Array([1]) }))
                mount(script, withWheel(mode, "modifier"), undefined, requestFrame)
                const surface = shadowOf(host).querySelector(".surface") as HTMLElement
                const ev = plainWheel(surface, mods)
                expect(ev.defaultPrevented).toBe(true)
                await Promise.resolve()
                expect(requestFrame).toHaveBeenCalled()
            }
        })

        it(`${mode}: with wheel = always a plain wheel zooms`, async () => {
            const { host, script } = setup()
            const requestFrame = vi.fn(async () => ({ png: new Uint8Array([1]) }))
            mount(script, withWheel(mode, "always"), undefined, requestFrame)
            const shadow = shadowOf(host)
            const surface = shadow.querySelector(".surface") as HTMLElement
            const ev = plainWheel(surface)
            expect(ev.defaultPrevented).toBe(true)
            expect((shadow.querySelector(".masque-note") as HTMLElement).classList.contains("show")).toBe(false)
            await Promise.resolve()
            expect(requestFrame).toHaveBeenCalled()
        })

        it(`${mode}: with wheel = none no wheel zooms and no hint shows`, async () => {
            for (const mods of [{}, { ctrlKey: true }, { metaKey: true }]) {
                const { host, script } = setup()
                const requestFrame = vi.fn(async () => ({ png: new Uint8Array([1]) }))
                mount(script, withWheel(mode, "none"), undefined, requestFrame)
                const shadow = shadowOf(host)
                const surface = shadow.querySelector(".surface") as HTMLElement
                const ev = plainWheel(surface, mods)
                expect(ev.defaultPrevented).toBe(false)
                expect(host.dataset.masquePhoto ?? "").toBe("")
                expect((shadow.querySelector(".masque-note") as HTMLElement).classList.contains("show")).toBe(false)
                await Promise.resolve()
                expect(requestFrame).not.toHaveBeenCalled()
            }
        })
    }

    // #541: Safari sends a trackpad pinch as gesture* events with a cumulative `scale`.
    const gesture = (surface: HTMLElement, type: string, scale: number, x = 100, y = 200) => {
        const ev = new Event(type, { bubbles: true, cancelable: true })
        Object.defineProperty(ev, "scale", { value: scale })
        Object.defineProperty(ev, "clientX", { value: x })
        Object.defineProperty(ev, "clientY", { value: y })
        surface.dispatchEvent(ev)
        return ev
    }
    const photoOf = (host: HTMLElement) => {
        const p = (host.dataset.masquePhoto ?? "").split(",").map(Number)
        return { s: p[0], tx: p[1], ty: p[2] }
    }

    for (const wheel of ["modifier", "always", undefined] as const) {
        it(`pan: with wheel = ${wheel ?? "default"}, a Safari pinch zooms about its point and settles when idle`, async () => {
            vi.useFakeTimers()
            try {
                const { host, script } = setup()
                const requestFrame = vi.fn(async () => ({ png: new Uint8Array([1]) }))
                mount(script, withWheel("pan", wheel), undefined, requestFrame)
                const surface = shadowOf(host).querySelector(".surface") as HTMLElement
                // Client (100, 200) on the 600x400 image is layout pixel (200, 400).
                const at = { x: 100 / 600 * 1200, y: 200 / 400 * 800 }
                expect(gesture(surface, "gesturestart", 1).defaultPrevented).toBe(true)
                expect(gesture(surface, "gesturechange", 1.5).defaultPrevented).toBe(true)
                let photo = photoOf(host)
                expect(photo.s).toBeCloseTo(1.5)
                expect(mapPoint(photo, at).x).toBeCloseTo(at.x)
                expect(mapPoint(photo, at).y).toBeCloseTo(at.y)
                // `scale` is cumulative: 2 after 1.5 zooms by 4/3 more, still about the point.
                gesture(surface, "gesturechange", 2)
                photo = photoOf(host)
                expect(photo.s).toBeCloseTo(2)
                expect(mapPoint(photo, at).x).toBeCloseTo(at.x)
                expect(mapPoint(photo, at).y).toBeCloseTo(at.y)
                await Promise.resolve()
                expect(requestFrame).toHaveBeenCalled()
                expect((requestFrame.mock.calls as unknown as [Record<string, unknown>][])[0][0]).toMatchObject({ id: "view", settle: false })
                expect(gesture(surface, "gestureend", 2).defaultPrevented).toBe(true)
                await vi.advanceTimersByTimeAsync(200)
                const calls = requestFrame.mock.calls as unknown as [Record<string, unknown>][]
                expect(calls[calls.length - 1][0]).toMatchObject({ id: "view", settle: true })
            } finally {
                vi.useRealTimers()
            }
        })
    }

    it("pan: a pinch-in zooms out, and a Ctrl+wheel Safari sends during a pinch does not zoom twice", () => {
        const { host, script } = setup()
        mount(script, withWheel("pan", "modifier"), undefined, vi.fn(async () => ({ png: new Uint8Array([1]) })))
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        gesture(surface, "gesturestart", 1)
        gesture(surface, "gesturechange", 0.5)
        expect(photoOf(host).s).toBeCloseTo(0.5)
        const ev = plainWheel(surface, { ctrlKey: true })
        expect(ev.defaultPrevented).toBe(true)
        expect(photoOf(host).s).toBeCloseTo(0.5)
        gesture(surface, "gestureend", 0.5)
        plainWheel(surface, { ctrlKey: true }) // after the pinch, a Ctrl+wheel zooms again
        expect(photoOf(host).s).toBeGreaterThan(0.5)
    })

    it("orbit: a Safari pinch asks for zoomed Axis3 limits", async () => {
        const { host, script } = setup()
        const requestFrame = vi.fn(async () => ({ png: new Uint8Array([1]) }))
        mount(script, withWheel("orbit", "modifier"), undefined, requestFrame)
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        expect(gesture(surface, "gesturestart", 1).defaultPrevented).toBe(true)
        expect(gesture(surface, "gesturechange", 2).defaultPrevented).toBe(true)
        await Promise.resolve()
        expect(requestFrame).toHaveBeenCalled()
        const calls = requestFrame.mock.calls as unknown as [{ id: string; limits: number[]; settle: boolean }][]
        const { limits, settle } = calls[0][0]
        expect(settle).toBe(false)
        // Twice as close: each axis spans half its 10 units, about the center.
        expect(limits[1] - limits[0]).toBeCloseTo(5)
        expect((limits[0] + limits[1]) / 2).toBeCloseTo(5)
        gesture(surface, "gestureend", 2)
    })

    // iOS / iPadOS Safari fire gesture events for a two-finger touch pinch too. That is #537's.
    const touches = (surface: HTMLElement, type: string, n: number) => {
        const ev = new Event(type, { bubbles: true, cancelable: true })
        Object.defineProperty(ev, "touches", { value: { length: n } })
        surface.dispatchEvent(ev)
    }
    it("pan: a gesture that starts with fingers on the plot (an iOS touch pinch) is left alone", () => {
        const { host, script } = setup()
        const requestFrame = vi.fn(async () => ({ png: new Uint8Array([1]) }))
        mount(script, withWheel("pan", "modifier"), undefined, requestFrame)
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        touches(surface, "touchstart", 1)
        touches(surface, "touchstart", 2)
        for (const [type, scale] of [["gesturestart", 1], ["gesturechange", 1.5], ["gestureend", 1.5]] as const) {
            expect(gesture(surface, type, scale).defaultPrevented).toBe(false)
        }
        expect(host.dataset.masquePhoto ?? "").toBe("")
        expect(requestFrame).not.toHaveBeenCalled()
        // Once the fingers lift, a trackpad pinch zooms again.
        touches(surface, "touchend", 1)
        touches(surface, "touchend", 0)
        expect(gesture(surface, "gesturestart", 1).defaultPrevented).toBe(true)
        gesture(surface, "gesturechange", 1.5)
        expect(photoOf(host).s).toBeCloseTo(1.5)
        gesture(surface, "gestureend", 1.5)
    })

    it("pan: a pinch off every view is left to Safari's page zoom", () => {
        const { host, script } = setup()
        const m = withWheel("pan", "modifier")
        Object.assign(m.layers[0].geometry as unknown as Record<string, unknown>, { x: 0, y: 0, w: 600, h: 400 })
        const requestFrame = vi.fn(async () => ({ png: new Uint8Array([1]) }))
        mount(script, m, undefined, requestFrame)
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        // Client (500, 300) is layout pixel (1000, 600), outside the view's top-left quarter.
        for (const [type, scale] of [["gesturestart", 1], ["gesturechange", 1.5], ["gestureend", 1.5]] as const) {
            expect(gesture(surface, type, scale, 500, 300).defaultPrevented).toBe(false)
        }
        expect(host.dataset.masquePhoto ?? "").toBe("")
        expect(requestFrame).not.toHaveBeenCalled()
    })

    it("pan: a pinch whose gestureend never comes does not keep swallowing Ctrl+wheel", async () => {
        vi.useFakeTimers()
        try {
            for (const end of ["blur", "pointerdown", "gesturestart"] as const) {
                const { host, script } = setup()
                mount(script, withWheel("pan", "modifier"), undefined, vi.fn(async () => ({ png: new Uint8Array([1]) })))
                const surface = shadowOf(host).querySelector(".surface") as HTMLElement
                gesture(surface, "gesturestart", 1)
                gesture(surface, "gesturechange", 0.5)
                if (end === "blur") window.dispatchEvent(new Event("blur"))
                // A pointerdown off every view, so it starts no pan.
                else if (end === "pointerdown") surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 5000, clientY: 5000, bubbles: true }))
                else {
                    // A new pinch that starts off the view: not taken, but it ends the stale
                    // one. Past the idle settle, so the zoom no longer holds on to its view
                    // (#559) and the new pinch really is off every view.
                    await vi.advanceTimersByTimeAsync(200)
                    gesture(surface, "gesturestart", 1, 5000, 5000)
                }
                const before = photoOf(host).s
                plainWheel(surface, { ctrlKey: true })
                expect(photoOf(host).s).toBeGreaterThan(before)
            }
        } finally {
            vi.useRealTimers()
        }
    })

    for (const mode of ["pan", "orbit"] as const) {
        it(`${mode}: with wheel = none a Safari pinch is left to the page`, async () => {
            const { host, script } = setup()
            const requestFrame = vi.fn(async () => ({ png: new Uint8Array([1]) }))
            mount(script, withWheel(mode, "none"), undefined, requestFrame)
            const surface = shadowOf(host).querySelector(".surface") as HTMLElement
            for (const [type, scale] of [["gesturestart", 1], ["gesturechange", 1.5], ["gestureend", 1.5]] as const) {
                expect(gesture(surface, type, scale).defaultPrevented).toBe(false)
            }
            expect(host.dataset.masquePhoto ?? "").toBe("")
            await Promise.resolve()
            expect(requestFrame).not.toHaveBeenCalled()
        })
    }

    it("a wheel zoom shows its readout in the corner, hides a mark's tooltip, and clears when idle", async () => {
        vi.useFakeTimers()
        try {
            const m = withWheel("pan", "modifier")
            m.layers.unshift({ id: "pts", kind: "circles", geometry: [600, 400, 20], payloads: [{ i: 0 }],
                axis: "ax1", events: ["click", "hover"] } as unknown as HitLayer)
            const { host, script } = setup()
            mount(script, m, undefined, vi.fn(async () => ({})))
            const shadow = shadowOf(host)
            const surface = shadow.querySelector(".surface") as HTMLElement
            const tip = shadow.querySelector(".masque-tip") as HTMLElement
            const readout = shadow.querySelector(".masque-readout") as HTMLElement
            surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 300, clientY: 200, bubbles: true }))
            expect(tip.classList.contains("show")).toBe(true)
            plainWheel(surface, { ctrlKey: true })
            expect(tip.classList.contains("show")).toBe(false)
            expect(readout.classList.contains("show")).toBe(true)
            expect(readout.textContent).toContain("x:[")
            await vi.advanceTimersByTimeAsync(200)
            expect(readout.classList.contains("show")).toBe(false)
        } finally {
            vi.useRealTimers()
        }
    })

    it("the wheel hint is not announced, and a sideways scroll shows none", async () => {
        vi.useFakeTimers()
        try {
            const { host, script } = setup()
            mount(script, withWheel("pan", "modifier"), undefined, vi.fn(async () => ({})))
            const shadow = shadowOf(host)
            const surface = shadow.querySelector(".surface") as HTMLElement
            const note = shadow.querySelector(".masque-note") as HTMLElement
            const side = new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaX: 80 })
            Object.defineProperty(side, "deltaY", { value: 0 })
            surface.dispatchEvent(side)
            expect(side.defaultPrevented).toBe(false)
            expect(note.classList.contains("show")).toBe(false)
            plainWheel(surface)
            expect(note.classList.contains("show")).toBe(true)
            expect(note.getAttribute("aria-hidden")).toBe("true")
        } finally {
            vi.useRealTimers()
        }
    })

    it("the wheel hint leaves an onchange error in the note alone", async () => {
        vi.useFakeTimers()
        try {
            const { host, script } = setup()
            const requestFrame = vi.fn(async () => ({ error: "boom" }))
            mount(script, withWheel("pan", "modifier"), undefined, requestFrame)
            const shadow = shadowOf(host)
            const surface = shadow.querySelector(".surface") as HTMLElement
            const note = shadow.querySelector(".masque-note") as HTMLElement
            plainWheel(surface, { ctrlKey: true })
            await vi.advanceTimersByTimeAsync(200) // the idle settle comes back with the error
            expect(note.textContent).toBe("boom")
            expect(note.hasAttribute("aria-hidden")).toBe(false) // an error is announced
            plainWheel(surface)
            expect(note.textContent).toBe("boom")
            expect(note.classList.contains("show")).toBe(true)
        } finally {
            vi.useRealTimers()
        }
    })

    it("a second wheel notch stays on the cursor", () => {
        const { host, script } = setup()
        mount(script, viewManifest("pan"), undefined, vi.fn(async () => ({})))
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        wheelAt(surface, -120)
        const mid = (host.dataset.masquePhoto ?? "").split(",").map(Number)
        const layout = { x: 100 / 600 * 1200, y: 200 / 400 * 800 }
        const content = unmapPoint({ s: mid[0], tx: mid[1], ty: mid[2] }, layout)
        const ev = new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: -120 })
        // happy-dom drops ctrlKey from a WheelEvent init (#526).
        Object.defineProperty(ev, "ctrlKey", { value: true })
        Object.defineProperty(ev, "clientX", { value: 100 })
        Object.defineProperty(ev, "clientY", { value: 200 })
        surface.dispatchEvent(ev)
        const next = (host.dataset.masquePhoto ?? "").split(",").map(Number)
        const screen = mapPoint({ s: next[0], tx: next[1], ty: next[2] }, content)
        expect(screen.x).toBeCloseTo(layout.x)
        expect(screen.y).toBeCloseTo(layout.y)
    })

    it("a pan during a live zoom keeps the grabbed content under the cursor", () => {
        const { host, script } = setup()
        mount(script, viewManifest("pan"), undefined, vi.fn(async () => ({})))
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        wheelAt(surface, -120)
        const mid = (host.dataset.masquePhoto ?? "").split(",").map(Number)
        const down = { x: 100 / 600 * 1200, y: 200 / 400 * 800 }
        const content = unmapPoint({ s: mid[0], tx: mid[1], ty: mid[2] }, down)
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 100, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 200, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 200, clientY: 200, bubbles: true }))
        const next = (host.dataset.masquePhoto ?? "").split(",").map(Number)
        const screen = mapPoint({ s: next[0], tx: next[1], ty: next[2] }, content)
        expect(screen.x).toBeCloseTo(200 / 600 * 1200)
        expect(screen.y).toBeCloseTo(down.y)
        expect(host.querySelector("img")!.style.transform).toBe("")
    })

    it("clearing a live wheel timer still settles a pan that never passes VIEW_MIN_PX", async () => {
        vi.useFakeTimers()
        try {
            const { host, script } = setup()
            const requestFrame = vi.fn(async (_input: Record<string, unknown>) => ({}))
            mount(script, viewManifest("pan"), undefined, requestFrame)
            const surface = shadowOf(host).querySelector(".surface") as HTMLElement
            const settles = () => requestFrame.mock.calls.filter((c) => c[0].settle === true)
            const micro = (init: PointerEventInit) => {
                surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 100, clientY: 100, bubbles: true, ...init }))
                surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 100, clientY: 100, bubbles: true, ...init }))
            }

            wheelAt(surface, -80)
            micro({})
            await vi.advanceTimersByTimeAsync(0)
            expect(settles()).toHaveLength(1)
            await vi.advanceTimersByTimeAsync(200)
            expect(settles()).toHaveLength(1)

            wheelAt(surface, -80)
            surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 100, clientY: 100, bubbles: true }))
            surface.dispatchEvent(new PointerEvent("pointercancel", { clientX: 100, clientY: 100, bubbles: true }))
            await vi.advanceTimersByTimeAsync(0)
            expect(settles()).toHaveLength(2)

            wheelAt(surface, -80)
            surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 100, clientY: 100, bubbles: true }))
            surface.dispatchEvent(new PointerEvent("lostpointercapture", { bubbles: true }))
            await vi.advanceTimersByTimeAsync(0)
            expect(settles()).toHaveLength(3)

            wheelAt(surface, -80)
            micro({ shiftKey: true })
            await vi.advanceTimersByTimeAsync(0)
            expect(settles()).toHaveLength(4)
            await vi.advanceTimersByTimeAsync(200)
            expect(settles()).toHaveLength(4)
        } finally {
            vi.useRealTimers()
        }
    })

    it("a wheel that already settled does not settle again on a micro pan", async () => {
        vi.useFakeTimers()
        try {
            const { host, script } = setup()
            const requestFrame = vi.fn(async (_input: Record<string, unknown>) => ({}))
            mount(script, viewManifest("pan"), undefined, requestFrame)
            const surface = shadowOf(host).querySelector(".surface") as HTMLElement
            const settles = () => requestFrame.mock.calls.filter((c) => c[0].settle === true)
            wheelAt(surface, -80)
            await vi.advanceTimersByTimeAsync(150)
            expect(settles()).toHaveLength(1)
            surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 100, clientY: 100, bubbles: true }))
            surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 100, clientY: 100, bubbles: true }))
            await vi.advanceTimersByTimeAsync(0)
            expect(settles()).toHaveLength(1)
        } finally {
            vi.useRealTimers()
        }
    })

    it("a real pan after a wheel settles once", async () => {
        vi.useFakeTimers()
        try {
            const { host, script } = setup()
            const requestFrame = vi.fn(async (_input: Record<string, unknown>) => ({}))
            mount(script, viewManifest("pan"), undefined, requestFrame)
            const surface = shadowOf(host).querySelector(".surface") as HTMLElement
            const settles = () => requestFrame.mock.calls.filter((c) => c[0].settle === true)
            wheelAt(surface, -80)
            surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 100, clientY: 200, bubbles: true }))
            surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 200, clientY: 200, bubbles: true }))
            surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 200, clientY: 200, bubbles: true }))
            await vi.advanceTimersByTimeAsync(0)
            expect(settles()).toHaveLength(1)
            await vi.advanceTimersByTimeAsync(200)
            expect(settles()).toHaveLength(1)
        } finally {
            vi.useRealTimers()
        }
    })

    it("a load after cleanup does not reveal a dead widget", async () => {
        const { host, img, script } = setup()
        let release!: (r: { png: Uint8Array; manifest: Manifest }) => void
        const requestFrame = vi.fn(() => new Promise<{ png: Uint8Array; manifest: Manifest }>((r) => { release = r }))
        let resolveInval!: () => void
        const inval = new Promise<void>((r) => { resolveInval = r })
        mount(script, viewManifest("pan"), inval, requestFrame)
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        wheelAt(surface, -120)
        await Promise.resolve()
        release({ png: new Uint8Array([1, 2, 3]), manifest: viewManifest("pan") })
        await Promise.resolve()
        await Promise.resolve()
        resolveInval()
        await inval
        await Promise.resolve()
        img.dispatchEvent(new Event("load"))
        expect((host as HTMLElement & { masqueDead?: boolean }).masqueDead).toBe(true)
        expect(host.dataset.masqueGestureFrame).toBeUndefined()
        expect(host.dataset.masquePhoto ?? "").toBe("")
    })

    it("a frame that lands after the canvas constructor is gone is not applied", async () => {
        const { host, script } = setup()
        let release!: (r: { png: Uint8Array; manifest: Manifest }) => void
        const requestFrame = vi.fn(() => new Promise<{ png: Uint8Array; manifest: Manifest }>((r) => { release = r }))
        mount(script, viewManifest("pan"), undefined, requestFrame)
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        wheelAt(surface, -120)
        await Promise.resolve()
        const saved = globalThis.HTMLCanvasElement
        Object.defineProperty(globalThis, "HTMLCanvasElement", { value: undefined, configurable: true })
        try {
            release({ png: new Uint8Array([1]), manifest: viewManifest("pan") })
            await Promise.resolve()
            await Promise.resolve()
            expect(host.dataset.masqueGestureFrame).toBeUndefined()
        } finally {
            Object.defineProperty(globalThis, "HTMLCanvasElement", { value: saved, configurable: true })
        }
    })

    it("an image error clears the photographic matrix", async () => {
        const { host, img, script } = setup()
        const requestFrame = vi.fn(async () => ({ png: new Uint8Array([1]), manifest: viewManifest("pan") }))
        mount(script, viewManifest("pan"), undefined, requestFrame)
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        wheelAt(surface, -120)
        expect(host.dataset.masquePhoto).not.toBe("")
        await Promise.resolve()
        await Promise.resolve()
        img.dispatchEvent(new Event("error"))
        expect(host.dataset.masquePhoto).toBe("")
        expect(host.dataset.masqueGestureFrame).toBeUndefined()
    })

    it("a thrown scene swap clears the photographic matrix", async () => {
        const m = viewManifest("pan")
        const host = document.createElement("div")
        const canvas = document.createElement("canvas") as HTMLCanvasElement & {
            masqueReplaceScene?: () => void
        }
        canvas.getBoundingClientRect = () =>
            ({ left: 0, top: 0, width: 600, height: 400, right: 600, bottom: 400, x: 0, y: 0, toJSON() {} }) as DOMRect
        canvas.masqueReplaceScene = () => { throw new Error("swap failed") }
        const script = document.createElement("script")
        host.append(canvas, script)
        document.body.append(host)
        const requestFrame = vi.fn(async () => ({ scene: { tag: "z" }, pxPerUnit: 1, width: 400, height: 300, manifest: m }))
        mount(script, m, undefined, requestFrame)
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        const err = vi.spyOn(console, "error").mockImplementation(() => {})
        try {
            wheelAt(surface, -120)
            expect(host.dataset.masquePhoto).not.toBe("")
            await Promise.resolve()
            await Promise.resolve()
            expect(host.dataset.masquePhoto).toBe("")
            expect(host.dataset.masqueGestureFrame).toBeUndefined()
        } finally {
            err.mockRestore()
        }
    })

    it("a frame during an ROI drag does not replace the box until the drag ends", async () => {
        const m: Manifest = {
            width: 1200, height: 800, scaling: 2,
            transforms: { ax1: { xlims: [0, 10], ylims: [0, 100], xscale: "identity", yscale: "identity",
                viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false } },
            layers: [
                { id: "roi", kind: "roi", axis: "ax1", events: ["drag"], payloads: [],
                    geometry: { x: 200, y: 200, w: 400, h: 400, handle: 16 } },
                { id: "view", kind: "view", axis: "ax1", events: ["drag"], payloads: [],
                    geometry: { x: 0, y: 0, w: 1200, h: 800, mode: "pan" } },
            ],
        }
        const moved: Manifest = {
            ...m,
            layers: [
                { ...m.layers[0], geometry: { x: 100, y: 100, w: 500, h: 500, handle: 16 } },
                m.layers[1],
            ],
        }
        const { host, img, script } = setup()
        let release!: (r: { png: Uint8Array; manifest: Manifest }) => void
        const requestFrame = vi.fn(() => new Promise<{ png: Uint8Array; manifest: Manifest }>((r) => { release = r }))
        mount(script, m, undefined, requestFrame)
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        const rect = shadow.querySelector("svg.masque-plain rect.masque-hi") as SVGRectElement
        expect(rect.getAttribute("x")).toBe("200")
        wheelAt(surface, -120)
        await Promise.resolve()
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 200, clientY: 200, bubbles: true }))
        release({ png: new Uint8Array([1, 2, 3]), manifest: moved })
        await Promise.resolve()
        await Promise.resolve()
        img.dispatchEvent(new Event("load"))
        expect(rect.isConnected).toBe(true)
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 260, clientY: 240, bubbles: true }))
        expect(rect.isConnected).toBe(true)
        expect(rect.getAttribute("x")).not.toBe("200")
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 260, clientY: 240, bubbles: true }))
        expect(rect.isConnected).toBe(false)
        const next = shadow.querySelector("svg.masque-plain rect.masque-hi") as SVGRectElement
        expect(next.getAttribute("x")).toBe("100")
    })

    it("a frame during a threshold drag does not replace the line until the drag ends", async () => {
        const m: Manifest = {
            width: 1200, height: 800, scaling: 2,
            transforms: { ax1: { xlims: [0, 10], ylims: [0, 100], xscale: "identity", yscale: "identity",
                viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false } },
            layers: [
                { id: "thr", kind: "threshold", axis: "ax1", events: ["drag"], payloads: [],
                    geometry: { orientation: "h", pos: 400, span: [0, 1200] } },
                { id: "view", kind: "view", axis: "ax1", events: ["drag"], payloads: [],
                    geometry: { x: 0, y: 0, w: 1200, h: 800, mode: "pan" } },
            ],
        }
        const moved: Manifest = {
            ...m,
            layers: [
                { ...m.layers[0], geometry: { orientation: "h", pos: 120, span: [0, 1200] } },
                m.layers[1],
            ],
        }
        const { host, img, script } = setup()
        let release!: (r: { png: Uint8Array; manifest: Manifest }) => void
        const requestFrame = vi.fn(() => new Promise<{ png: Uint8Array; manifest: Manifest }>((r) => { release = r }))
        mount(script, m, undefined, requestFrame)
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        const line = shadow.querySelector("line.masque-threshold-line") as SVGLineElement
        expect(line.getAttribute("y1")).toBe("400")
        wheelAt(surface, -120)
        await Promise.resolve()
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 300, clientY: 200, bubbles: true }))
        release({ png: new Uint8Array([1, 2, 3]), manifest: moved })
        await Promise.resolve()
        await Promise.resolve()
        img.dispatchEvent(new Event("load"))
        expect(line.isConnected).toBe(true)
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 300, clientY: 250, bubbles: true }))
        expect(line.isConnected).toBe(true)
        expect(line.getAttribute("y1")).not.toBe("400")
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 300, clientY: 250, bubbles: true }))
        expect(line.isConnected).toBe(false)
        const next = shadow.querySelector("line.masque-threshold-line") as SVGLineElement
        expect(next.getAttribute("y1")).toBe("120")
    })

    it("a live zoom hits the mark where it is drawn and keeps legend chrome outside the clip", () => {
        const m: Manifest = {
            width: 1200, height: 800, scaling: 2,
            transforms: { ax1: { xlims: [0, 10], ylims: [0, 100], xscale: "identity", yscale: "identity",
                viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false } },
            layers: [
                { id: "pts", kind: "circles", geometry: [600, 400, 20], payloads: [{ i: 0 }], axis: "ax1", events: ["click", "hover"] },
                { id: "legend", kind: "rects", bond: "legend", axis: "ax1", events: ["hover"],
                    geometry: [100, 100, 40, 20], payloads: [{ name: "a" }] },
                { id: "cb", kind: "axis", bond: "colorbar", axis: "ax1", events: ["click"], payloads: [],
                    geometry: [20, 600, 60, 80] },
                { id: "view", kind: "view", axis: "ax1", events: ["drag"], payloads: [],
                    geometry: { x: 0, y: 0, w: 1200, h: 800, mode: "pan" } },
            ],
        }
        const { host, script } = setup()
        mount(script, m, undefined, vi.fn(async () => ({})))
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        const zoom = new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: -800 })
        // happy-dom drops ctrlKey from a WheelEvent init (#526).
        Object.defineProperty(zoom, "ctrlKey", { value: true })
        Object.defineProperty(zoom, "clientX", { value: 100 })
        Object.defineProperty(zoom, "clientY", { value: 100 })
        surface.dispatchEvent(zoom)
        const parts = (host.dataset.masquePhoto ?? "").split(",").map(Number)
        const photo = { s: parts[0], tx: parts[1], ty: parts[2] }
        const screen = mapPoint(photo, { x: 600, y: 400 })
        const clickAt = (x: number, y: number) => {
            surface.dispatchEvent(new MouseEvent("click", {
                clientX: x / 1200 * 600, clientY: y / 800 * 400, bubbles: true,
            }))
        }
        clickAt(600, 400)
        expect((host as unknown as { value: unknown }).value).toEqual({ pts: null, cb: null })
        clickAt(screen.x, screen.y)
        expect((host as unknown as { value: unknown }).value).toEqual({ pts: { layer: "pts", index: 0 }, cb: null })
        // the pick is kept on ax1's fade canvases, which move with the photograph
        expect(fadeKept(shadow)).toEqual(["pts:0"])
        expect((shadow.querySelector('.masque-fade[data-axis="ax1"] canvas') as HTMLElement).style.transform).toContain("scale(")
        clickAt(50, 640)
        expect((host as unknown as { value: { cb: { layer: string } } }).value.cb.layer).toBe("cb")
        surface.dispatchEvent(new PointerEvent("pointermove", {
            clientX: 50, clientY: 50, bubbles: true,
        }))
        const ring = shadow.querySelector("g.masque-fixed .masque-hi")
        expect(ring).toBeTruthy()
        expect(ring!.closest("g.masque-clip")).toBeNull()
        expect(ring!.closest("g.masque-photo")).toBeNull()
    })

    it("an ROI drag grabs the handle where it is drawn", () => {
        // Fresh geometry each mount: the box aliases layer.geometry and a drag mutates it.
        const make = (): Manifest => ({
            width: 1200, height: 800, scaling: 2,
            transforms: { ax1: { xlims: [0, 10], ylims: [0, 100], xscale: "identity", yscale: "identity",
                viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false } },
            layers: [
                { id: "roi", kind: "roi", axis: "ax1", events: ["drag"], payloads: [],
                    geometry: { x: 200, y: 200, w: 400, h: 400, handle: 16 } },
                { id: "view", kind: "view", axis: "ax1", events: ["drag"], payloads: [],
                    geometry: { x: 0, y: 0, w: 1200, h: 800, mode: "pan" } },
            ],
        })
        const zoomed = () => {
            const { host, script } = setup()
            mount(script, make(), undefined, vi.fn(async () => ({})))
            const surface = shadowOf(host).querySelector(".surface") as HTMLElement
            const zoom = new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: -405 })
            // happy-dom drops ctrlKey from a WheelEvent init (#526).
            Object.defineProperty(zoom, "ctrlKey", { value: true })
            Object.defineProperty(zoom, "clientX", { value: 250 })
            Object.defineProperty(zoom, "clientY", { value: 250 })
            surface.dispatchEvent(zoom)
            const parts = (host.dataset.masquePhoto ?? "").split(",").map(Number)
            return { host, surface, photo: { s: parts[0], tx: parts[1], ty: parts[2] } }
        }
        const live = zoomed()
        const corner = mapPoint(live.photo, { x: 200, y: 200 })
        const down = { clientX: corner.x / 1200 * 600, clientY: corner.y / 800 * 400, bubbles: true }
        live.surface.dispatchEvent(new PointerEvent("pointerdown", down))
        live.surface.dispatchEvent(new PointerEvent("pointermove", {
            clientX: down.clientX + 40, clientY: down.clientY + 10, bubbles: true,
        }))
        const moved = shadowOf(live.host).querySelector("svg.masque-plain rect.masque-hi") as SVGRectElement
        expect(Number(moved.getAttribute("width"))).not.toBe(400)

        const old = zoomed()
        // Layout (200, 200) is where the corner was. The drawn handle has moved.
        expect(Math.hypot(corner.x - 200, corner.y - 200)).toBeGreaterThan(32)
        old.surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 100, clientY: 100, bubbles: true }))
        old.surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 140, clientY: 110, bubbles: true }))
        const stayed = shadowOf(old.host).querySelector("svg.masque-plain rect.masque-hi") as SVGRectElement
        expect(stayed.getAttribute("width")).toBe("400")
    })

    it("pointerleave flushes chrome deferred by an uncaptured ROI drag", async () => {
        const m: Manifest = {
            width: 1200, height: 800, scaling: 2,
            transforms: { ax1: { xlims: [0, 10], ylims: [0, 100], xscale: "identity", yscale: "identity",
                viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false } },
            layers: [
                { id: "roi", kind: "roi", axis: "ax1", events: ["drag"], payloads: [],
                    geometry: { x: 200, y: 200, w: 400, h: 400, handle: 16 } },
                { id: "view", kind: "view", axis: "ax1", events: ["drag"], payloads: [],
                    geometry: { x: 0, y: 0, w: 1200, h: 800, mode: "pan" } },
            ],
        }
        const moved: Manifest = {
            ...m,
            layers: [
                { ...m.layers[0], geometry: { x: 100, y: 100, w: 500, h: 500, handle: 16 } },
                m.layers[1],
            ],
        }
        const { host, img, script } = setup()
        let release!: (r: { png: Uint8Array; manifest: Manifest }) => void
        const requestFrame = vi.fn(() => new Promise<{ png: Uint8Array; manifest: Manifest }>((r) => { release = r }))
        mount(script, m, undefined, requestFrame)
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        surface.setPointerCapture = () => {
            throw new DOMException("No active pointer with the given id is found.", "InvalidPointerId")
        }
        const rect = shadow.querySelector("svg.masque-plain rect.masque-hi") as SVGRectElement
        wheelAt(surface, -120)
        await Promise.resolve()
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 200, clientY: 200, bubbles: true }))
        expect(surface.classList.contains("grabbing")).toBe(true)
        release({ png: new Uint8Array([1, 2, 3]), manifest: moved })
        await Promise.resolve()
        await Promise.resolve()
        img.dispatchEvent(new Event("load"))
        expect(rect.isConnected).toBe(true)
        expect(rect.getAttribute("x")).toBe("200")
        surface.dispatchEvent(new PointerEvent("pointerleave", { bubbles: true }))
        expect(rect.isConnected).toBe(false)
        const next = shadow.querySelector("svg.masque-plain rect.masque-hi") as SVGRectElement
        expect(next.getAttribute("x")).toBe("100")
    })

    it("a click outside the pan view does not commit a cell the clip has hidden", () => {
        const m: Manifest = {
            width: 1200, height: 800, scaling: 2,
            transforms: { ax1: { xlims: [0, 10], ylims: [0, 10], xscale: "identity", yscale: "identity",
                viewport: [0, 0, 800, 600], xreversed: false, yreversed: false } },
            layers: [
                { id: "cells", kind: "grid", axis: "ax1", events: ["click"], payloads: [],
                    geometry: { xedges: [0, 800], yedges: [0, 600], ncols: 1, nrows: 1, values: [1] } },
                { id: "cb", kind: "axis", bond: "colorbar", axis: "ax1", events: ["click"], payloads: [],
                    geometry: [900, 100, 80, 200] },
                { id: "view", kind: "view", axis: "ax1", events: ["drag"], payloads: [],
                    geometry: { x: 0, y: 0, w: 800, h: 600, mode: "pan" } },
            ],
        }
        const { host, script } = setup()
        mount(script, m, undefined, vi.fn(async () => ({})))
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        const zoom = new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: -693 })
        // happy-dom drops ctrlKey from a WheelEvent init (#526).
        Object.defineProperty(zoom, "ctrlKey", { value: true })
        Object.defineProperty(zoom, "clientX", { value: 200 })
        Object.defineProperty(zoom, "clientY", { value: 100 })
        surface.dispatchEvent(zoom)
        surface.dispatchEvent(new MouseEvent("click", { clientX: 470, clientY: 100, bubbles: true }))
        const v = (host as unknown as { value: { cb: { layer: string } | null; cells: unknown } }).value
        expect(v.cb!.layer).toBe("cb")
        expect(v.cells).toBeNull()
    })

    it("a pan samples the slid series in content pixels and leaves the hair on the axis frame", () => {
        const m: Manifest = {
            width: 1200, height: 800, scaling: 2,
            transforms: { ax1: { xlims: [0, 10], ylims: [0, 10], xscale: "identity", yscale: "identity",
                viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false } },
            layers: [
                { id: "thr", kind: "threshold", axis: "ax1", events: ["drag"], payloads: [],
                    geometry: { orientation: "h", pos: 100, span: [0, 1200] } },
                { id: "fill", kind: "polygons", axis: "ax1", events: ["hover"],
                    geometry: [[0, 0, 1200, 0, 1200, 800, 0, 800]], payloads: [{ name: "the-fill" }] },
                { id: "view", kind: "view", axis: "ax1", events: ["drag"], payloads: [],
                    geometry: { x: 0, y: 0, w: 1200, h: 800, mode: "pan" } },
                { id: "slice", kind: "slice", axis: "ax1", events: ["hover"], payloads: [],
                    geometry: {
                        orientation: "v", crosshair: true, covers: ["fill"],
                        series: [{ id: "wide", xy: [0, 0, 10, 10] }],
                    } },
            ],
        }
        const { host, script } = setup()
        mount(script, m, undefined, vi.fn(async () => ({})))
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        const at = (clientX: number, clientY: number, type: string) =>
            surface.dispatchEvent(new PointerEvent(type, { clientX, clientY, bubbles: true, pointerId: 1 }))
        at(100, 100, "pointerdown")
        at(300, 200, "pointermove")
        at(300, 200, "pointerup")
        at(300, 200, "pointermove")
        const tip = shadow.querySelector(".masque-tip") as HTMLElement
        expect(tip.innerHTML).toContain("1.667")
        expect(tip.innerHTML).not.toContain("5.000")
        expect(tip.innerHTML).not.toContain("the-fill")
        const hair = shadow.querySelector(".masque-cross-hair") as SVGLineElement
        expect(hair.getAttribute("x1")).toBe("600")
        expect(hair.closest("g.masque-photo")).toBeNull()
        const dot = shadow.querySelector(".masque-cross circle") as SVGCircleElement
        expect(dot.closest("g.masque-photo")).toBeTruthy()
        expect(Number(dot.getAttribute("cx"))).toBeCloseTo(200)
        expect(Number(dot.getAttribute("cy"))).toBeCloseTo(800 * 5 / 6)
        const line = shadow.querySelector("line") as SVGLineElement
        expect(line.classList.contains("masque-threshold-line")).toBe(true)
        expect(line.closest("g.masque-photo")).toBeTruthy()
    })
})

describe("chrome metrics are custom properties (#180)", () => {
    const shadowHostOf = (host: HTMLElement) => host.lastElementChild as HTMLElement
    const surfaceHover = (shadow: ShadowRoot, x: number, y: number) =>
        (shadow.querySelector(".surface") as HTMLElement)
            .dispatchEvent(new PointerEvent("pointermove", { clientX: x, clientY: y, bubbles: true }))

    it("a property on the shadow host changes that metric and leaves the rest at the recipe", () => {
        const { host, script } = setup()
        // A grid cell's pick keeps the SVG recipe, which the selected metrics style.
        const grid: HitLayer = { id: "g", kind: "grid", axis: "ax1", events: ["click", "hover"], payloads: [],
            geometry: { xedges: [0, 600, 1200], yedges: [0, 400, 800], ncols: 2, nrows: 2 } }
        const picked = { fields: ["g"], initial: { g: { layer: "g", index: 0 } } }
        mount(script, { ...manifest, layers: [grid], ...picked })
        const shadow = shadowOf(host)
        shadowHostOf(host).style.setProperty("--masque-selected-width", "5")
        // jsdom resolves no calc(): check the halo's core reads the property, inside the cell
        // (twice as wide, half clipped), with the one-device-pixel band of a 1x screen.
        const edge = edgeSelGroup(shadow).firstElementChild as SVGElement
        expect(edge.classList.contains("masque-halo-in")).toBe(true)
        expect(shadowHostOf(host).style.getPropertyValue("--masque-halo-u")).toBe("1px")
        expect(getComputedStyle(coreOf(edge)).strokeWidth).toBe("calc(2 * var(--masque-selected-width, calc(2 * 1px)) + 2 * 1px)")
        const plain = { ...manifest, ...picked, layers: [{ ...grid, style: { stroke: "#123456", width: 2 } }] }
        const { host: host2, script: script2 } = setup()
        mount(script2, plain)
        shadowHostOf(host2).style.setProperty("--masque-selected-fill-opacity", "0.5")
        const wash = plainSelGroup(shadowOf(host2)).firstElementChild as SVGElement
        expect(Number(getComputedStyle(wash).fillOpacity)).toBeCloseTo(0.5)
        // An unset property keeps the locked default.
        expect(getComputedStyle(wash).strokeWidth).toBe("2")
    })

    it("hover width and fill opacity follow the host's properties", () => {
        const { host, script } = setup()
        mount(script, manifest)
        const shadow = shadowOf(host)
        shadowHostOf(host).style.setProperty("--masque-hover-width", "3")
        surfaceHover(shadow, 300, 200)
        const edge = coreOf(edgeHiGroup(shadow).firstElementChild)
        expect(getComputedStyle(edge).strokeWidth).toBe("calc(2 * 3 + 2 * 1px)")
    })

    it("ROI outline and grips read the host's properties, and a hoverstyle width still wins", () => {
        const { host, script } = setup()
        const m = roiManifest()
        mount(script, m)
        const shadow = shadowOf(host)
        const sh = shadowHostOf(host)
        sh.style.setProperty("--masque-roi-width", "2.5")
        sh.style.setProperty("--masque-handle-width", "2")
        sh.style.setProperty("--masque-handle-fill", "#000000")
        const [box, grip] = [...shadow.querySelectorAll("rect")] as SVGRectElement[]
        expect(getComputedStyle(box).strokeWidth).toBe("2.5")
        expect(getComputedStyle(grip).strokeWidth).toBe("2")
        expect(getComputedStyle(grip).fill).toBe("#000000")

        const { host: host2, script: script2 } = setup()
        const m2 = roiManifest()
        m2.layers[0].style = { stroke: "#123456", width: 4 }
        mount(script2, m2)
        shadowHostOf(host2).style.setProperty("--masque-roi-width", "2.5")
        const box2 = shadowOf(host2).querySelector("rect") as SVGRectElement
        expect(getComputedStyle(box2).strokeWidth).toBe("4")
    })

    it("an explicit hoverstyle stroke's hover outline reads --masque-hover-width", () => {
        const { host, script } = setup()
        mount(script, { ...manifest, layers: [{ ...manifest.layers[0], style: { stroke: "#123456", width: 2 } }] })
        const shadow = shadowOf(host)
        surfaceHover(shadow, 300, 200)
        const el = plainHiGroup(shadow).firstElementChild as SVGElement
        expect(el.classList.contains("masque-w-hover")).toBe(true)
        expect(getComputedStyle(el).strokeWidth).toBe("1.5")
        shadowHostOf(host).style.setProperty("--masque-hover-width", "3")
        expect(getComputedStyle(el).strokeWidth).toBe("3")
    })

    it("no stroke-width or stroke-opacity presentation attribute is left on highlight chrome", () => {
        const { host, script } = setup()
        mount(script, manifest)
        const shadow = shadowOf(host)
        surfaceHover(shadow, 300, 200)
        for (const el of shadow.querySelectorAll(".masque-hi, .masque-handle")) {
            expect(el.getAttribute("stroke-width")).toBeNull()
            expect(el.getAttribute("stroke-opacity")).toBeNull()
        }
    })
})

describe("overlayStyle from Julia (#181)", () => {
    it("writes each property on the shadow host, after the derived chrome colours", () => {
        const { host, script } = setup()
        mount(script, {
            ...manifest,
            overlayStyle: { "--masque-chrome": "rgb(0,0,255)", "--masque-hover-width": "3px" },
        })
        const sh = host.lastElementChild as HTMLElement
        expect(sh.style.getPropertyValue("--masque-chrome")).toBe("rgb(0,0,255)") // wins over the derived grey
        expect(sh.style.getPropertyValue("--masque-hover-width")).toBe("3px")
        expect(sh.style.getPropertyValue("--masque-cross")).toBe("#b0b0b0") // unset keys keep the derivation
        const shadow = shadowOf(host)
        ;(shadow.querySelector(".surface") as HTMLElement)
            .dispatchEvent(new PointerEvent("pointermove", { clientX: 300, clientY: 200, bubbles: true }))
        const edge = coreOf(edgeHiGroup(shadow).firstElementChild)
        expect(getComputedStyle(edge).strokeWidth).toBe("calc(2 * 3px + 2 * 1px)")
        // overlaystyle `color` is the halo's core too.
        expect(sh.style.getPropertyValue("--masque-halo-ink")).toBe("rgb(0,0,255)")
    })

    it("no overlayStyle leaves the host with only the derived colours", () => {
        const { host, script } = setup()
        mount(script, manifest)
        const sh = host.lastElementChild as HTMLElement
        expect(sh.style.getPropertyValue("--masque-chrome")).toBe("#7a7a7a")
        expect(sh.style.getPropertyValue("--masque-hover-width")).toBe("")
    })
})

describe("select = :many and clearing picks (#335)", () => {
    // Two points on one axis, a `many` field; a second plot with a one-pick field.
    const many = (): Manifest => ({
        width: 1200, height: 800, scaling: 2,
        transforms: { ax1: { xlims: [0, 10], ylims: [0, 10], xscale: "identity", yscale: "identity",
            viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false } },
        fields: ["pts", "one"],
        initial: { pts: { items: [] }, one: null },
        layers: [
            { id: "pts", kind: "circles", geometry: [200, 200, 20, 600, 400, 20], payloads: [{}, {}], axis: "ax1", events: ["click", "hover"], many: true },
            { id: "one", kind: "circles", geometry: [1000, 600, 20], payloads: [{}], axis: "ax1", events: ["click", "hover"] },
        ],
    })
    const click = (s: HTMLElement, x: number, y: number, mod: MouseEventInit = {}) =>
        s.dispatchEvent(new MouseEvent("click", { clientX: x, clientY: y, bubbles: true, ...mod }))
    const val = (host: HTMLElement) => (host as unknown as { value: Record<string, unknown> }).value

    it("a plain click adds a pick or takes it out, and Ctrl-click does the same (#358)", () => {
        const { host, script } = setup()
        mount(script, many())
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        click(surface, 100, 100)
        expect(val(host).pts).toEqual({ items: [{ layer: "pts", index: 0 }] })
        click(surface, 300, 200) // a plain click on another mark adds it, keeping the first
        expect(val(host).pts).toEqual({ items: [{ layer: "pts", index: 0 }, { layer: "pts", index: 1 }] })
        expect(fadeKept(shadowOf(host)).length).toBeGreaterThan(0)
        click(surface, 100, 100) // a plain click on a held mark takes only that one out
        expect(val(host).pts).toEqual({ items: [{ layer: "pts", index: 1 }] })
        click(surface, 100, 100, { ctrlKey: true })
        expect(val(host).pts).toEqual({ items: [{ layer: "pts", index: 1 }, { layer: "pts", index: 0 }] })
        click(surface, 300, 200, { ctrlKey: true })
        expect(val(host).pts).toEqual({ items: [{ layer: "pts", index: 0 }] })
        click(surface, 100, 100)
        expect(val(host).pts).toEqual({ items: [] })
    })

    it("on a line, each pick is a point; a click adds and removes points, and a restored value rings them", () => {
        const m: Manifest = {
            ...many(),
            fields: ["fit"],
            initial: { fit: { items: [] } },
            layers: [{ id: "fit", kind: "lines", geometry: [[200, 400, 600, 400, 1000, 400]], points: [[0, 0, 1, 1, 2, 2]],
                payloads: [{ index: 1 }], axis: "ax1", events: ["click", "hover"], many: true }],
        }
        const { host, script } = setup()
        mount(script, m)
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        const rings = () => [...shadow.querySelectorAll("svg.masque-edge g.sel .masque-halo > circle.masque-hi")].map((c) => c.getAttribute("cx"))
        click(surface, 110, 200) // nearest point 0
        expect(val(host).fit).toEqual({ items: [{ layer: "fit", index: 0, sample: 0 }] })
        click(surface, 490, 200) // adds point 2
        expect(val(host).fit).toEqual({ items: [{ layer: "fit", index: 0, sample: 0 }, { layer: "fit", index: 0, sample: 2 }] })
        expect(rings().sort()).toEqual(["1000", "200"])
        // Each picked point keeps its own ring and mask: a mask shared with the group (#478)
        // would merge overlapping points into one outline.
        const sel = shadow.querySelector("svg.masque-edge g.sel")!
        const halos = [...sel.querySelectorAll(".masque-halo-out")]
        expect(halos.length).toBe(2)
        expect(halos.every((h) => h.getAttribute("mask") === `url(#${h.querySelector(":scope > mask")!.id})`)).toBe(true)
        expect(sel.hasAttribute("mask")).toBe(false)
        click(surface, 110, 200) // takes point 0 out, keeps the same line's point 2
        expect(val(host).fit).toEqual({ items: [{ layer: "fit", index: 0, sample: 2 }] })
        expect(rings()).toEqual(["1000"])

        const restored = setup()
        mount(restored.script, { ...m, initial: { fit: { items: [{ layer: "fit", index: 0, sample: 1 }, { layer: "fit", index: 0, sample: 7 }] } } })
        const r = [...shadowOf(restored.host).querySelectorAll("svg.masque-edge g.sel .masque-halo > circle.masque-hi")].map((c) => c.getAttribute("cx"))
        expect(r).toEqual(["600"]) // a point the line doesn't have is dropped
    })

    it("a click on an empty part of the plot clears a one-pick field and keeps the many picks (#384)", () => {
        const { host, script } = setup()
        mount(script, many())
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        let n = 0
        host.addEventListener("input", () => { n++ })
        click(surface, 400, 50) // empty, nothing held
        expect(n).toBe(0)
        click(surface, 100, 100)
        click(surface, 500, 300)
        expect(val(host)).toEqual({ pts: { items: [{ layer: "pts", index: 0 }] }, one: { layer: "one", index: 0 } })
        n = 0
        click(surface, 400, 50)
        expect(n).toBe(1)
        expect(val(host)).toEqual({ pts: { items: [{ layer: "pts", index: 0 }] }, one: null })
        expect(fadeKept(shadowOf(host)).length).toBeGreaterThan(0)
        n = 0
        click(surface, 400, 50) // the one-pick field is empty now: nothing to send
        expect(n).toBe(0)
    })

    it("Escape clears every pick", () => {
        const { host, script } = setup()
        mount(script, many())
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        click(surface, 100, 100)
        click(surface, 500, 300)
        surface.focus()
        surface.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
        expect(val(host)).toEqual({ pts: { items: [] }, one: null })
    })

    it("Enter on a focused mark adds it or takes it out, with or without Ctrl", () => {
        const { host, script } = setup()
        const m = many()
        m.layers = [m.layers[0]]; m.fields = ["pts"]; m.initial = { pts: { items: [] } }
        mount(script, m)
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        surface.focus()
        const key = (k: string, mod: KeyboardEventInit = {}) =>
            surface.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...mod }))
        key("Home"); key("Enter")
        key("ArrowRight"); key("Enter")
        expect(val(host).pts).toEqual({ items: [{ layer: "pts", index: 0 }, { layer: "pts", index: 1 }] })
        key("Enter", { ctrlKey: true })
        expect(val(host).pts).toEqual({ items: [{ layer: "pts", index: 0 }] })
    })

    it("a click on a hover-only mark, or a Cmd/Ctrl-click that misses, keeps the picks", () => {
        const { host, script } = setup()
        const m = many()
        m.layers.push({ id: "line", kind: "circles", geometry: [1000, 200, 20], payloads: [{}], axis: "ax1", events: ["hover"] })
        mount(script, m)
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        click(surface, 100, 100)
        click(surface, 500, 100) // the hover-only mark
        expect(val(host).pts).toEqual({ items: [{ layer: "pts", index: 0 }] })
        click(surface, 400, 50, { ctrlKey: true }) // a modified miss
        expect(val(host).pts).toEqual({ items: [{ layer: "pts", index: 0 }] })
        click(surface, 400, 50) // a plain miss keeps them too (#384)
        expect(val(host).pts).toEqual({ items: [{ layer: "pts", index: 0 }] })
    })

    it("an empty click clears the one-pick fields of every axis under it, and none inside a legend's box", () => {
        const { host, script } = setup()
        const m = many()
        const full = m.transforms.ax1
        // A twin axis over the same plot area, and a legend box in its top-right corner.
        m.transforms.ax2 = { ...full }
        m.transforms.leg = { ...full, viewport: [800, 0, 400, 200] }
        m.layers[1].axis = "ax2"
        m.layers.push({ id: "legend", kind: "rects", axis: "leg", events: ["click", "hover"], bond: "legend",
            geometry: [1100, 100, 40, 20], payloads: [{}] })
        m.fields = ["pts", "one", "legend"]; m.initial = { pts: { items: [] }, one: null, legend: null }
        mount(script, m)
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        click(surface, 100, 100); click(surface, 500, 300); click(surface, 550, 50)
        expect(val(host)).toEqual({ pts: { items: [{ layer: "pts", index: 0 }] }, one: { layer: "one", index: 0 }, legend: { layer: "legend", index: 0 } })
        click(surface, 425, 25) // legend padding
        expect(val(host).pts).toEqual({ items: [{ layer: "pts", index: 0 }] })
        expect(val(host).one).toEqual({ layer: "one", index: 0 })
        click(surface, 200, 350) // plot area: the twin's one-pick field clears, `many` and the legend keep theirs
        expect(val(host)).toEqual({ pts: { items: [{ layer: "pts", index: 0 }] }, one: null, legend: { layer: "legend", index: 0 } })
    })

    it("a click inside an opaque legend that takes no clicks reaches no mark under it, and clears nothing (#472)", () => {
        const { host, script } = setup()
        const m = many()
        m.occluders = [[900, 500, 200, 200]] // over `one` at (1000, 600)
        m.initial = { pts: { items: [] }, one: { layer: "one", index: 0 } }
        mount(script, m)
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        click(surface, 500, 300) // on `one`, under the legend
        expect(val(host).one).toEqual({ layer: "one", index: 0 })
        click(surface, 460, 260) // the legend's empty part
        expect(val(host).one).toEqual({ layer: "one", index: 0 })
        click(surface, 200, 350) // the plot area clears it
        expect(val(host).one).toBeNull()
        click(surface, 500, 300)
        expect(val(host).one).toBeNull()
    })

    it("Escape and an empty click leave a threshold and a box's target alone", () => {
        const { host, script } = setup()
        const m = many()
        m.layers.push({ id: "thr", kind: "threshold", axis: "ax1", events: ["drag"], payloads: [],
            geometry: { orientation: "h", pos: 790, span: [0, 1200] } })
        m.fields = ["pts", "one", "thr"]
        m.initial = { pts: { items: [] }, one: null, thr: { layer: "thr", index: 0, payload: 1.25 } }
        mount(script, m)
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        click(surface, 100, 100)
        click(surface, 400, 50)
        expect(val(host).thr).toEqual({ layer: "thr", index: 0, payload: 1.25 })
        click(surface, 100, 100)
        surface.focus()
        surface.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
        expect(val(host)).toEqual({ pts: { items: [] }, one: null, thr: { layer: "thr", index: 0, payload: 1.25 } })
    })

    it("a mouse click on a many plot moves the keyboard focus to that mark", () => {
        const { host, script } = setup()
        const m = many()
        m.layers = [m.layers[0]]; m.fields = ["pts"]; m.initial = { pts: { items: [] } }
        mount(script, m)
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        surface.focus()
        const key = (k: string) => surface.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }))
        key("Home") // focus on pts[0]
        click(surface, 300, 200) // the mouse picks pts[1]
        expect(val(host).pts).toEqual({ items: [{ layer: "pts", index: 1 }] })
        key("Enter") // on the focused mark, now pts[1]: held, so it comes out
        expect(val(host).pts).toEqual({ items: [] })
    })

    it("a press focuses the surface, so Escape clears picks made by mouse (#380)", () => {
        const { host, script } = setup()
        mount(script, many())
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        const press = (x: number, y: number, button = 0) => {
            const opts = { clientX: x, clientY: y, button, bubbles: true, cancelable: true }
            surface.dispatchEvent(new PointerEvent("pointerdown", opts))
            surface.dispatchEvent(new PointerEvent("pointerup", opts))
            if (button === 0) click(surface, x, y)
        }
        press(100, 100, 2) // a right-click leaves focus where it was
        expect(shadow.activeElement).toBeNull()
        press(100, 100) // the press starts a marquee, whose preventDefault cancels native focus
        expect(shadow.activeElement).toBe(surface)
        expect(val(host).pts).toEqual({ items: [{ layer: "pts", index: 0 }] })
        // The focus outline stays off after a press: a held modifier keeps it off, a key turns it on.
        expect(surface.classList.contains("pointer-focus")).toBe(true)
        const key = (k: string) => surface.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }))
        key("Control")
        expect(surface.classList.contains("pointer-focus")).toBe(true)
        // Undo and redo are chords, not navigation: they keep the outline off on either platform.
        const chord = (k: string, mods: KeyboardEventInit) => surface.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...mods }))
        chord("z", { ctrlKey: true })
        expect(surface.classList.contains("pointer-focus")).toBe(true)
        chord("z", { metaKey: true })
        expect(surface.classList.contains("pointer-focus")).toBe(true)
        chord("Z", { ctrlKey: true, shiftKey: true })
        expect(surface.classList.contains("pointer-focus")).toBe(true)
        chord("y", { ctrlKey: true })
        expect(surface.classList.contains("pointer-focus")).toBe(true)
        expect(shadow.activeElement).toBe(surface)
        key("ArrowRight")
        expect(surface.classList.contains("pointer-focus")).toBe(false)
        press(600, 600) // empty space in the axis: a marquee press that clears nothing until release
        expect(surface.classList.contains("pointer-focus")).toBe(true)
        key("Escape")
        expect(val(host).pts).toEqual({ items: [] })
        // Escape that clears picks keeps focus, so an undo can follow (#386); the next one leaves.
        expect(shadow.activeElement).toBe(surface)
        expect(surface.classList.contains("pointer-focus")).toBe(false)
        key("Escape")
        expect(shadow.activeElement).toBeNull()
    })

    it("a restored pick that names no element is dropped", () => {
        const { host, script } = setup()
        const m = many()
        m.initial = { pts: { items: [{ layer: "pts", index: 5 }, { layer: "pts", index: 1 }] }, one: null }
        mount(script, m)
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        click(surface, 100, 100, { ctrlKey: true })
        expect(val(host).pts).toEqual({ items: [{ layer: "pts", index: 1 }, { layer: "pts", index: 0 }] })
    })

    it("a legend with select = :many toggles its entries", () => {
        const { host, script } = setup()
        const m = many()
        m.layers = [{ id: "legend", kind: "rects", axis: "ax1", events: ["click", "hover"], bond: "legend", many: true,
            geometry: [1100, 100, 40, 20, 1100, 200, 40, 20], payloads: [{}, {}] }]
        m.fields = ["legend"]; m.initial = { legend: { items: [] } }
        mount(script, m)
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        click(surface, 550, 50)
        click(surface, 550, 100)
        expect(val(host).legend).toEqual({ items: [{ layer: "legend", index: 0 }, { layer: "legend", index: 1 }] })
        click(surface, 550, 50)
        expect(val(host).legend).toEqual({ items: [{ layer: "legend", index: 1 }] })
    })

    it("a restored value draws every pick and a click builds on it", () => {
        const { host, script } = setup()
        const m = many()
        m.initial = { pts: { items: [{ layer: "pts", index: 1 }] }, one: null }
        mount(script, m)
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        expect(fadeKept(shadowOf(host)).length).toBeGreaterThan(0)
        click(surface, 100, 100, { ctrlKey: true })
        expect(val(host).pts).toEqual({ items: [{ layer: "pts", index: 1 }, { layer: "pts", index: 0 }] })
    })
})

describe("marquee and legend picks under select = :many (#335)", () => {
    // Points at image (200,200), (600,400), (1000,600) in a `many` field; client px are half.
    const tf = { xlims: [0, 10] as [number, number], ylims: [0, 10] as [number, number], xscale: "identity", yscale: "identity",
        viewport: [0, 0, 1200, 800] as [number, number, number, number], xreversed: false, yreversed: false }
    const many = (): Manifest => ({
        width: 1200, height: 800, scaling: 2,
        transforms: { ax1: tf },
        fields: ["pts"],
        initial: { pts: { items: [] } },
        layers: [
            { id: "pts", kind: "circles", geometry: [200, 200, 20, 600, 400, 20, 1000, 600, 20], payloads: [{}, {}, {}], axis: "ax1", events: ["click", "hover"], many: true },
        ],
    })
    const val = (host: HTMLElement) => (host as unknown as { value: Record<string, unknown> }).value
    const items = (...ks: number[]) => ({ items: ks.map((index) => ({ layer: "pts", index })) })
    const ptr = (s: HTMLElement, type: string, x: number, y: number, mod: PointerEventInit = {}) =>
        s.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true, ...mod }))
    const click = (s: HTMLElement, x: number, y: number, mod: MouseEventInit = {}) =>
        s.dispatchEvent(new MouseEvent("click", { clientX: x, clientY: y, bubbles: true, ...mod }))
    // A full drag: press, move, release, and the click the browser sends after it.
    const drag = (s: HTMLElement, from: [number, number], to: [number, number], mod: PointerEventInit = {}) => {
        ptr(s, "pointerdown", from[0], from[1], mod)
        ptr(s, "pointermove", (from[0] + to[0]) / 2, (from[1] + to[1]) / 2, mod)
        ptr(s, "pointermove", to[0], to[1], mod)
        ptr(s, "pointerup", to[0], to[1], mod)
        click(s, to[0], to[1], mod)
    }
    const mounted = (m: Manifest) => {
        const { host, script } = setup()
        mount(script, m)
        const shadow = shadowOf(host)
        return { host, shadow, surface: shadow.querySelector(".surface") as HTMLElement }
    }

    it("a drag on a plot with no view adds the marks inside, and the box goes on release", () => {
        const { host, shadow, surface } = mounted(many())
        let n = 0
        host.addEventListener("input", () => { n++ })
        ptr(surface, "pointerdown", 50, 50)
        ptr(surface, "pointermove", 350, 250)
        const box = shadow.querySelector("rect.masque-marquee") as SVGRectElement
        expect(box).toBeTruthy()
        expect(box.classList.contains("masque-roi")).toBe(true)
        expect([box.getAttribute("x"), box.getAttribute("y"), box.getAttribute("width"), box.getAttribute("height")]).toEqual(["100", "100", "600", "400"])
        expect(n).toBe(0) // nothing commits mid-drag
        expect(fadeKept(shadow)).toEqual(["pts:0", "pts:1"]) // the preview
        ptr(surface, "pointerup", 350, 250)
        click(surface, 350, 250)
        expect(n).toBe(1)
        expect(val(host).pts).toEqual(items(0, 1))
        expect(shadow.querySelector("rect.masque-marquee")).toBeNull()
        // A second plain marquee adds to the picks (#358).
        drag(surface, [450, 250], [550, 350])
        expect(val(host).pts).toEqual(items(0, 1, 2))
    })

    it("a marquee can start inside an opaque legend, which hides marks but isn't a plot area (#472)", () => {
        const m = many()
        m.occluders = [[0, 0, 300, 300]] // over point 0
        const { host, surface } = mounted(m)
        drag(surface, [50, 50], [350, 250])
        expect(val(host).pts).toEqual(items(0, 1))
    })

    it("a marquee, with or without Ctrl, adds; a plain one that starts on a picked mark takes out what it covers", () => {
        const { host, surface } = mounted(many())
        drag(surface, [50, 50], [150, 150])
        expect(val(host).pts).toEqual(items(0))
        drag(surface, [250, 150], [550, 350], { ctrlKey: true })
        expect(val(host).pts).toEqual(items(0, 1, 2))
        // Starts on point 1 (image 600,400), which is picked: subtracts points 1 and 2.
        drag(surface, [300, 200], [550, 350])
        expect(val(host).pts).toEqual(items(0))
        // Ctrl always adds, even from the picked point 0 (#684).
        drag(surface, [100, 100], [550, 350], { ctrlKey: true })
        expect(val(host).pts).toEqual(items(0, 1, 2))
    })

    it("Alt-drag takes out what it covers on any plot, and shows the minus badge (#684)", () => {
        const { host, shadow, surface } = mounted(many())
        drag(surface, [50, 50], [550, 350])
        expect(val(host).pts).toEqual(items(0, 1, 2))
        ptr(surface, "pointerdown", 250, 150, { altKey: true })
        ptr(surface, "pointermove", 550, 350, { altKey: true })
        const badge = shadow.querySelector("g.masque-marquee-badge")
        expect(badge).toBeTruthy()
        // On the corner the box started from: client (250,150) is image (500,300).
        expect([badge!.children[0].getAttribute("cx"), badge!.children[0].getAttribute("cy")]).toEqual(["500", "300"])
        expect(surface.classList.contains("minus")).toBe(true)
        expect(fadeKept(shadow)).toEqual(["pts:0"]) // the preview
        ptr(surface, "pointerup", 550, 350, { altKey: true })
        click(surface, 550, 350, { altKey: true })
        expect(val(host).pts).toEqual(items(0))
        expect(shadow.querySelector("g.masque-marquee-badge")).toBeNull()
        expect(surface.classList.contains("minus")).toBe(false)
        // An adding box has no badge.
        ptr(surface, "pointerdown", 250, 150)
        ptr(surface, "pointermove", 550, 350)
        expect(shadow.querySelector("rect.masque-marquee")).toBeTruthy()
        expect(shadow.querySelector("g.masque-marquee-badge")).toBeNull()
        expect(surface.classList.contains("minus")).toBe(false)
        ptr(surface, "pointerup", 550, 350)
    })

    it("Alt pressed or let go mid-drag switches the box between adding and taking out (#684)", async () => {
        const { host, shadow, surface } = mounted(many())
        drag(surface, [50, 50], [350, 250])
        expect(val(host).pts).toEqual(items(0, 1))
        // A plain box from empty space adds; Alt on the next move takes out.
        ptr(surface, "pointerdown", 20, 20)
        ptr(surface, "pointermove", 550, 350)
        expect(fadeKept(shadow)).toEqual(["pts:0", "pts:1", "pts:2"])
        await flushFrame() // the next move is a new frame's, not coalesced into this one
        ptr(surface, "pointermove", 550, 350, { altKey: true })
        expect(fadeKept(shadow)).toEqual([])
        expect(shadow.querySelector("g.masque-marquee-badge")).toBeTruthy()
        // The key alone, with the pointer still, switches it back.
        const prevented = !window.dispatchEvent(new KeyboardEvent("keyup", { key: "Alt", bubbles: true, cancelable: true }))
        expect(prevented).toBe(true) // no menu-bar focus mid-box
        expect(fadeKept(shadow)).toEqual(["pts:0", "pts:1", "pts:2"])
        expect(shadow.querySelector("g.masque-marquee-badge")).toBeNull()
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "Alt", altKey: true, bubbles: true }))
        expect(fadeKept(shadow)).toEqual([])
        ptr(surface, "pointerup", 550, 350, { altKey: true })
        click(surface, 550, 350, { altKey: true })
        expect(val(host).pts).toEqual({ items: [] })
    })

    it("the cursor shows a minus while Alt is held over a plot a box can edit (#684)", () => {
        const m = many()
        m.layers.push({ id: "view", kind: "view", axis: "ax1", events: ["drag"], payloads: [],
            geometry: { mode: "pan", x: 0, y: 0, w: 1200, h: 800 } as unknown as HitLayer["geometry"] })
        const { surface } = mounted(m)
        ptr(surface, "pointermove", 400, 300)
        expect(surface.classList.contains("minus")).toBe(false)
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "Alt", altKey: true }))
        expect(surface.classList.contains("minus")).toBe(true)
        window.dispatchEvent(new KeyboardEvent("keyup", { key: "Alt" }))
        expect(surface.classList.contains("minus")).toBe(false)
        ptr(surface, "pointermove", 410, 300, { altKey: true })
        expect(surface.classList.contains("minus")).toBe(true)
        ptr(surface, "pointerleave", 700, 500, { altKey: true })
        expect(surface.classList.contains("minus")).toBe(false)
        // Off the plot, Alt shows nothing.
        ptr(surface, "pointermove", 700, 500)
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "Alt", altKey: true }))
        expect(surface.classList.contains("minus")).toBe(false)
    })

    it("an Alt press that stays a click leaves no minus; a held key's repeats redraw nothing", () => {
        const { host, shadow, surface } = mounted(many())
        ptr(surface, "pointerdown", 100, 100, { altKey: true })
        ptr(surface, "pointerup", 100, 100, { altKey: true })
        expect(surface.classList.contains("minus")).toBe(false)
        click(surface, 100, 100, { altKey: true })
        expect(val(host).pts).toEqual(items(0)) // an Alt-click is a plain click
        ptr(surface, "pointerdown", 20, 20)
        ptr(surface, "pointermove", 550, 350)
        const before = shadow.querySelector("rect.masque-marquee")!.getAttribute("width")
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "Alt", altKey: true, repeat: true }))
        expect(shadow.querySelector("g.masque-marquee-badge")).toBeNull()
        expect(shadow.querySelector("rect.masque-marquee")!.getAttribute("width")).toBe(before)
        ptr(surface, "pointerup", 550, 350)
    })

    it("with no many field the cursor never shows the minus", () => {
        const m = many()
        delete m.layers[0].many
        const { surface } = mounted(m)
        ptr(surface, "pointermove", 400, 300, { altKey: true })
        expect(surface.classList.contains("minus")).toBe(false)
    })

    it("a press that doesn't move is still a click", () => {
        const { host, surface } = mounted(many())
        ptr(surface, "pointerdown", 100, 100)
        ptr(surface, "pointerup", 100, 100)
        click(surface, 100, 100)
        expect(val(host).pts).toEqual(items(0))
    })

    it("a marquee on a plot with a pan view needs Ctrl or Alt; a plain drag still pans", () => {
        const m = many()
        m.layers.push({ id: "view", kind: "view", axis: "ax1", events: ["drag"], payloads: [],
            geometry: { mode: "pan", x: 0, y: 0, w: 1200, h: 800 } as unknown as HitLayer["geometry"] })
        const { host, shadow, surface } = mounted(m)
        drag(surface, [50, 50], [350, 250], { ctrlKey: true })
        expect(val(host).pts).toEqual(items(0, 1))
        // Alt draws a box that takes out (#684).
        drag(surface, [250, 150], [550, 350], { altKey: true })
        expect(val(host).pts).toEqual(items(0))
        drag(surface, [450, 250], [550, 350], { ctrlKey: true })
        expect(val(host).pts).toEqual(items(0, 2))
        // A Ctrl press that doesn't move is still a Ctrl-click, which toggles.
        ptr(surface, "pointerdown", 500, 300, { ctrlKey: true })
        ptr(surface, "pointerup", 500, 300, { ctrlKey: true })
        click(surface, 500, 300, { ctrlKey: true })
        expect(val(host).pts).toEqual(items(0))
        ptr(surface, "pointerdown", 300, 200, { ctrlKey: true })
        ptr(surface, "pointerup", 300, 200, { ctrlKey: true })
        click(surface, 300, 200, { ctrlKey: true })
        expect(val(host).pts).toEqual(items(0, 1))
        ptr(surface, "pointerdown", 50, 50)
        ptr(surface, "pointermove", 350, 250)
        expect(shadow.querySelector("rect.masque-marquee")).toBeNull()
        ptr(surface, "pointerup", 350, 250)
        click(surface, 350, 250)
        expect(val(host).pts).toEqual(items(0, 1)) // the pan picked nothing
    })

    it("on a Mac, Cmd-drag draws the box over a pan view (#682)", () => {
        const nav = navigator as Navigator & { userAgentData?: { platform?: string } }
        const prev = nav.userAgentData
        Object.defineProperty(navigator, "userAgentData", { configurable: true, value: { platform: "macOS" } })
        try {
            const m = many()
            m.layers.push({ id: "view", kind: "view", axis: "ax1", events: ["drag"], payloads: [],
                geometry: { mode: "pan", x: 0, y: 0, w: 1200, h: 800 } as unknown as HitLayer["geometry"] })
            const { host, shadow, surface } = mounted(m)
            // Ctrl on a Mac is the context click: no box, no pick.
            ptr(surface, "pointerdown", 50, 50, { ctrlKey: true })
            ptr(surface, "pointermove", 350, 250, { ctrlKey: true })
            expect(shadow.querySelector("rect.masque-marquee")).toBeNull()
            ptr(surface, "pointerup", 350, 250, { ctrlKey: true })
            expect(val(host).pts).toEqual({ items: [] })
            drag(surface, [50, 50], [350, 250], { metaKey: true })
            expect(val(host).pts).toEqual(items(0, 1))
            // Cmd from the picked point 1 still adds (#684); Option takes out.
            drag(surface, [300, 200], [550, 350], { metaKey: true })
            expect(val(host).pts).toEqual(items(0, 1, 2))
            drag(surface, [300, 200], [550, 350], { altKey: true })
            expect(val(host).pts).toEqual(items(0))
        } finally {
            if (prev === undefined) delete nav.userAgentData
            else Object.defineProperty(navigator, "userAgentData", { configurable: true, value: prev })
        }
    })

    it("a cancelled marquee puts the picks back and commits nothing", () => {
        const { host, shadow, surface } = mounted(many())
        drag(surface, [50, 50], [150, 150])
        let n = 0
        host.addEventListener("input", () => { n++ })
        ptr(surface, "pointerdown", 250, 150)
        ptr(surface, "pointermove", 550, 350)
        expect(fadeKept(shadow)).toEqual(["pts:0", "pts:1", "pts:2"]) // the preview adds points 1 and 2 to point 0
        ptr(surface, "pointercancel", 550, 350)
        expect(n).toBe(0)
        expect(val(host).pts).toEqual(items(0))
        expect(fadeKept(shadow)).toEqual(["pts:0"])
        expect(shadow.querySelector("rect.masque-marquee")).toBeNull()
    })

    it("edits a grid's cells with the same mode as the marks, previewing them live; an uncaptured leave cancels", () => {
        const m = many()
        m.fields = ["pts", "img"]
        m.initial = { pts: { items: [] }, img: { runs: [] } }
        // 2×2 cells: (i, j) spans x 600i..600(i+1), y 400j..400(j+1) image px.
        m.layers.push({ id: "img", kind: "grid", axis: "ax1", events: ["click", "hover"], many: true, payloads: [],
            geometry: { xedges: [0, 600, 1200], yedges: [0, 400, 800], ncols: 2, nrows: 2 } as unknown as HitLayer["geometry"] })
        const { host, shadow, surface } = mounted(m)
        let n = 0
        host.addEventListener("input", () => { n++ })
        // Image (100,100)-(300,300): point 0's centre, and the cell it touches.
        ptr(surface, "pointerdown", 50, 50)
        ptr(surface, "pointermove", 150, 150)
        expect(n).toBe(0)
        expect(fadeKept(shadow)).toEqual(["pts:0"]) // the mark previews in the fade
        expect(selChildren(shadow).length).toBe(2) // and the cell with the SVG region recipe
        ptr(surface, "pointerup", 150, 150)
        click(surface, 150, 150)
        expect(n).toBe(1)
        expect(val(host)).toEqual({ pts: items(0), img: { runs: [0, 0, 1] } })
        // Ctrl adds: point 2 and cell (1,1).
        drag(surface, [450, 250], [550, 350], { ctrlKey: true })
        expect(val(host)).toEqual({ pts: items(0, 2), img: { runs: [0, 0, 1, 1, 1, 1] } })
        // A plain box starting on a held cell (off any mark) subtracts from both.
        drag(surface, [60, 60], [150, 150])
        expect(val(host)).toEqual({ pts: items(2), img: { runs: [1, 1, 1] } })
        n = 0
        ptr(surface, "pointerdown", 50, 50)
        ptr(surface, "pointermove", 550, 350)
        expect(shadow.querySelector("rect.masque-marquee")).toBeTruthy()
        Object.defineProperty(surface, "hasPointerCapture", { value: () => false }) // a UA that refused capture
        surface.dispatchEvent(new PointerEvent("pointerleave", { bubbles: true }))
        expect(shadow.querySelector("rect.masque-marquee")).toBeNull()
        expect(n).toBe(0)
        expect(val(host)).toEqual({ pts: items(2), img: { runs: [1, 1, 1] } })
    })

    it("a plot whose field holds one pick takes no marquee", () => {
        const m = many()
        delete m.layers[0].many
        m.initial = { pts: null }
        const { host, shadow, surface } = mounted(m)
        ptr(surface, "pointerdown", 50, 50)
        ptr(surface, "pointermove", 350, 250)
        expect(shadow.querySelector("rect.masque-marquee")).toBeNull()
        ptr(surface, "pointerup", 350, 250)
        expect(val(host).pts).toBeNull()
    })

    it("bars and polygons count by their centre", () => {
        const m = many()
        m.fields = ["bars", "poly"]
        m.initial = { bars: { items: [] }, poly: { items: [] } }
        m.layers = [
            // bars centred at (200,600) and (600,600)
            { id: "bars", kind: "rects", geometry: [200, 600, 100, 300, 600, 600, 100, 300], payloads: [{}, {}], axis: "ax1", events: ["click", "hover"], many: true },
            // a triangle whose extent centres at (1000,200)
            { id: "poly", kind: "polygons", geometry: [[900, 100, 1100, 100, 1000, 300]], payloads: [{}], axis: "ax1", events: ["click", "hover"], many: true },
        ]
        const { host, surface } = mounted(m)
        drag(surface, [50, 250], [400, 390]) // image (100,500)-(800,780): both bar centres
        expect(val(host).bars).toEqual({ items: [{ layer: "bars", index: 0 }, { layer: "bars", index: 1 }] })
        expect(val(host).poly).toEqual({ items: [] })
        drag(surface, [440, 40], [560, 160]) // image (880,80)-(1120,320)
        expect(val(host).poly).toEqual({ items: [{ layer: "poly", index: 0 }] })
        expect(val(host).bars).toEqual({ items: [{ layer: "bars", index: 0 }, { layer: "bars", index: 1 }] }) // kept
    })

    // Two entries: (1100,100) → pts and (1100,150) → other, in a legend whose own field is `legendMany` or one pick.
    const withLegend = (legendMany = false) => {
        const m = many()
        m.fields = ["pts", "other", "legend"]
        m.initial = { pts: { items: [] }, other: { items: [] }, legend: legendMany ? { items: [] } : null }
        m.layers.push(
            { id: "other", kind: "circles", geometry: [1100, 700, 20], payloads: [{}], axis: "ax1", events: ["click", "hover"], many: true },
            { id: "legend", kind: "rects", axis: "leg", events: ["click", "hover"], geometry: [1100, 100, 40, 20, 1100, 150, 40, 20],
                payloads: [{}, {}], links: [["pts"], ["other"]], ...(legendMany ? { many: true } : {}) },
        )
        return m
    }

    it("a legend click picks every mark of its plot; again takes them out; Ctrl-click adds them", () => {
        const { host, surface } = mounted(withLegend())
        click(surface, 550, 50)
        expect(val(host).pts).toEqual(items(0, 1, 2))
        expect(val(host).legend).toEqual({ layer: "legend", index: 0 })
        click(surface, 550, 50) // the entry turns off and its marks go
        expect(val(host)).toMatchObject({ pts: items(), legend: null })
        click(surface, 300, 200) // a plain click on a mark adds it
        expect(val(host).pts).toEqual(items(1))
        click(surface, 550, 50, { ctrlKey: true })
        expect(val(host)).toMatchObject({ pts: items(1, 0, 2), legend: { layer: "legend", index: 0 } })
        click(surface, 550, 75, { ctrlKey: true })
        expect(val(host).other).toEqual({ items: [{ layer: "other", index: 0 }] })
        expect(val(host).pts).toEqual(items(1, 0, 2)) // another entry leaves this plot alone
    })

    it("the legend and its plot agree after a marquee or a mark click (review round 1)", () => {
        // A: the plot already holds all its marks, and the entry turns on: it keeps them.
        const a = mounted(withLegend())
        drag(a.surface, [50, 50], [550, 350])
        expect(val(a.host).pts).toEqual(items(0, 1, 2))
        click(a.surface, 550, 50)
        expect(val(a.host)).toMatchObject({ pts: items(0, 1, 2), legend: { layer: "legend", index: 0 } })
        // B: entry on, one mark clicked out, entry again: the entry turns off and so do its marks.
        const b = mounted(withLegend())
        click(b.surface, 550, 50)
        click(b.surface, 100, 100)
        expect(val(b.host).pts).toEqual(items(1, 2))
        click(b.surface, 550, 50)
        expect(val(b.host)).toMatchObject({ pts: items(), legend: null })
    })

    it("a legend that holds several entries drives its plots from whether the entry is in it", () => {
        const { host, surface } = mounted(withLegend(true))
        const legend = (...ks: number[]) => ({ items: ks.map((index) => ({ layer: "legend", index })) })
        click(surface, 550, 50, { ctrlKey: true })
        expect(val(host)).toMatchObject({ pts: items(0, 1, 2), legend: legend(0) })
        click(surface, 550, 75, { ctrlKey: true })
        expect(val(host)).toMatchObject({ pts: items(0, 1, 2), other: { items: [{ layer: "other", index: 0 }] }, legend: legend(0, 1) })
        click(surface, 550, 50, { ctrlKey: true })
        expect(val(host)).toMatchObject({ pts: items(), other: { items: [{ layer: "other", index: 0 }] }, legend: legend(1) })
    })

    it("a drag that starts on a legend inside the axis draws no box", () => {
        const m = many()
        m.fields = ["pts", "legend"]
        m.initial = { pts: { items: [] }, legend: null }
        m.layers.push({ id: "legend", kind: "rects", axis: "ax1", events: ["click", "hover"], geometry: [1100, 100, 40, 20],
            payloads: [{}], links: [["pts"]] })
        const { host, shadow, surface } = mounted(m)
        ptr(surface, "pointerdown", 550, 50)
        ptr(surface, "pointermove", 300, 300)
        expect(shadow.querySelector("rect.masque-marquee")).toBeNull()
        ptr(surface, "pointerup", 300, 300)
        expect(val(host).pts).toEqual(items())
    })

    it("a legend click leaves a plot that holds one pick, or isn't bound, alone", () => {
        const m = many()
        delete m.layers[0].many
        m.fields = ["pts", "legend"]
        m.initial = { pts: null, legend: null }
        m.layers.push({ id: "legend", kind: "rects", axis: "leg", events: ["click", "hover"], geometry: [1100, 100, 40, 20],
            payloads: [{}], links: [["pts"]] })
        const { host, surface } = mounted(m)
        click(surface, 550, 50)
        expect(val(host)).toEqual({ pts: null, legend: { layer: "legend", index: 0 } })
    })

    it("a press that jitters under the drag threshold stays a click (review round 1)", () => {
        const { host, shadow, surface } = mounted(many())
        // 2 CSS px left of point 1's centre, then 2 more: a box there would miss it and clear.
        ptr(surface, "pointerdown", 298, 200)
        ptr(surface, "pointermove", 296, 200)
        expect(shadow.querySelector("rect.masque-marquee")).toBeNull()
        ptr(surface, "pointerup", 296, 200)
        click(surface, 296, 200)
        expect(val(host).pts).toEqual(items(1))
        // 4 CSS px is a drag.
        ptr(surface, "pointerdown", 50, 50)
        ptr(surface, "pointermove", 54, 50)
        expect(shadow.querySelector("rect.masque-marquee")).toBeTruthy()
        ptr(surface, "pointercancel", 54, 50)
    })

    it("Escape during a marquee drops the box, keeps the picks, and swallows the release's click", () => {
        const { host, shadow, surface } = mounted(many())
        drag(surface, [50, 50], [150, 150])
        let n = 0
        host.addEventListener("input", () => { n++ })
        surface.focus()
        ptr(surface, "pointerdown", 250, 150)
        ptr(surface, "pointermove", 550, 350)
        surface.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
        expect(shadow.querySelector("rect.masque-marquee")).toBeNull()
        ptr(surface, "pointerup", 550, 350)
        click(surface, 550, 350)
        expect(n).toBe(0)
        expect(val(host).pts).toEqual(items(0))
        expect(fadeKept(shadow)).toEqual(["pts:0"])
    })

    it("Ctrl-drag and Alt-drag over an orbit view draw the box; a plain drag orbits", () => {
        const m = many()
        m.transforms.ax1 = { ...tf, is3d: true } as typeof tf
        m.layers.push({ id: "view", kind: "view", axis: "ax1", events: ["drag"], payloads: [],
            geometry: { x: 0, y: 0, w: 1200, h: 800, mode: "orbit", azimuth: 0.4, elevation: 0.5 } as unknown as HitLayer["geometry"] })
        const { host, shadow, surface } = mounted(m)
        drag(surface, [50, 50], [350, 250], { ctrlKey: true })
        expect(val(host).pts).toEqual(items(0, 1))
        drag(surface, [250, 150], [350, 250], { altKey: true })
        expect(val(host).pts).toEqual(items(0))
        drag(surface, [50, 50], [350, 250], { ctrlKey: true })
        expect(val(host).pts).toEqual(items(0, 1))
        ptr(surface, "pointerdown", 50, 50)
        ptr(surface, "pointermove", 350, 250)
        expect(shadow.querySelector("rect.masque-marquee")).toBeNull()
        ptr(surface, "pointercancel", 350, 250)
        expect(val(host).pts).toEqual(items(0, 1))
    })

    it("a box started in an inset stays in the inset; one over twin axes edits both", () => {
        const m = many()
        m.fields = ["pts", "twin", "ins"]
        m.initial = { pts: { items: [] }, twin: { items: [] }, ins: { items: [] } }
        m.transforms.twin = { ...tf }
        m.transforms.inset = { ...tf, viewport: [800, 0, 400, 300] as [number, number, number, number] }
        m.layers.push(
            { id: "twin", kind: "circles", geometry: [400, 300, 20], payloads: [{}], axis: "twin", events: ["click", "hover"], many: true },
            { id: "ins", kind: "circles", geometry: [1000, 150, 20], payloads: [{}], axis: "inset", events: ["click", "hover"], many: true },
        )
        const { host, shadow, surface } = mounted(m)
        drag(surface, [50, 50], [350, 250])
        expect(val(host)).toEqual({ pts: items(0, 1), twin: { items: [{ layer: "twin", index: 0 }] }, ins: { items: [] } })
        ptr(surface, "pointerdown", 450, 50)
        ptr(surface, "pointermove", 100, 300)
        const box = shadow.querySelector("rect.masque-marquee") as SVGRectElement
        expect([box.getAttribute("x"), box.getAttribute("y"), box.getAttribute("width"), box.getAttribute("height")]).toEqual(["800", "100", "100", "200"])
        ptr(surface, "pointermove", 600, 120)
        ptr(surface, "pointerup", 600, 120)
        click(surface, 600, 120)
        expect(val(host)).toEqual({ pts: items(0, 1), twin: { items: [{ layer: "twin", index: 0 }] }, ins: { items: [{ layer: "ins", index: 0 }] } })
    })

    it("on a line that takes points, a box and a legend entry pick its data points, as a click does", () => {
        const m = many()
        m.fields = ["ln", "legend"]
        m.initial = { ln: { items: [] }, legend: null }
        m.layers = [
            // one line through image (200,200), (600,400), (1000,600)
            { id: "ln", kind: "lines", geometry: [[200, 200, 600, 400, 1000, 600]], points: [[1, 2, 3, 4, 5, 6]],
                payloads: [{}], axis: "ax1", events: ["click", "hover"], many: true } as unknown as HitLayer,
            { id: "legend", kind: "rects", axis: "leg", events: ["click", "hover"], geometry: [1100, 100, 40, 20],
                payloads: [{}], links: [["ln"]] },
        ]
        const pts = (...ss: number[]) => ({ items: ss.map((sample) => ({ layer: "ln", index: 0, sample })) })
        const { host, surface } = mounted(m)
        drag(surface, [50, 50], [350, 250]) // image (100,100)-(700,500): points 0 and 1
        expect(val(host).ln).toEqual(pts(0, 1))
        // A plain box from the held point 1 takes out the points it covers.
        drag(surface, [300, 200], [550, 350])
        expect(val(host).ln).toEqual(pts(0))
        click(surface, 550, 50) // the legend entry: every point of its line
        expect(val(host).ln).toEqual(pts(0, 1, 2))
        click(surface, 550, 50)
        expect(val(host).ln).toEqual(pts())
    })

    it("a click-only plot with a `many` field leaves page scrolling to a finger", () => {
        const { surface } = mounted(many())
        expect(surface.style.touchAction).not.toBe("none")
    })
})

describe("undo and redo for picks (#386)", () => {
    // Points at image (200,200), (600,400), (1000,600) in a `many` field; client px are half.
    // A one-pick field, a 2×2 `many` grid, and a slider round it out.
    const tf = { xlims: [0, 10] as [number, number], ylims: [0, 10] as [number, number], xscale: "identity", yscale: "identity",
        viewport: [0, 0, 1200, 800] as [number, number, number, number], xreversed: false, yreversed: false }
    const manifest = (): Manifest => ({
        width: 1200, height: 800, scaling: 2,
        transforms: { ax1: tf },
        fields: ["pts", "one", "img"],
        initial: { pts: { items: [] }, one: null, img: { runs: [] } },
        layers: [
            { id: "pts", kind: "circles", geometry: [200, 200, 20, 600, 400, 20, 1000, 600, 20], payloads: [{}, {}, {}], axis: "ax1", events: ["click", "hover"], many: true },
            { id: "one", kind: "rects", geometry: [1100, 100, 40, 40], payloads: [{}], axis: "ax1", events: ["click", "hover"] },
            { id: "img", kind: "grid", axis: "ax1", events: ["click"], many: true, payloads: [],
                geometry: { xedges: [0, 600, 1200], yedges: [0, 400, 800], ncols: 2, nrows: 2 } as unknown as HitLayer["geometry"] },
        ],
    })
    const val = (host: HTMLElement) => (host as unknown as { value: Record<string, unknown> }).value
    const items = (...ks: number[]) => ({ items: ks.map((index) => ({ layer: "pts", index })) })
    const ptr = (s: HTMLElement, type: string, x: number, y: number, mod: PointerEventInit = {}) =>
        s.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true, ...mod }))
    const click = (s: HTMLElement, x: number, y: number, mod: MouseEventInit = {}) =>
        s.dispatchEvent(new MouseEvent("click", { clientX: x, clientY: y, bubbles: true, ...mod }))
    const drag = (s: HTMLElement, from: [number, number], to: [number, number]) => {
        ptr(s, "pointerdown", from[0], from[1])
        ptr(s, "pointermove", (from[0] + to[0]) / 2, (from[1] + to[1]) / 2)
        ptr(s, "pointermove", to[0], to[1])
        ptr(s, "pointerup", to[0], to[1])
        click(s, to[0], to[1])
    }
    // The test platform is not Apple's, so the modifier is Ctrl.
    const key = (s: HTMLElement, k: string, mod: KeyboardEventInit = {}): KeyboardEvent => {
        const e = new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, composed: true, ...mod })
        s.dispatchEvent(e)
        return e
    }
    const undo = (s: HTMLElement) => key(s, "z", { ctrlKey: true })
    const redo = (s: HTMLElement) => key(s, "Z", { ctrlKey: true, shiftKey: true })
    const mounted = (m: Manifest = manifest()) => {
        const { host, script } = setup()
        mount(script, m)
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        let n = 0
        host.addEventListener("input", () => { n++ })
        return { host, shadow, surface, inputs: () => n }
    }

    it("Ctrl+Z steps back through clicks and Escape, one value each; Shift+Ctrl+Z and Ctrl+Y step forward", () => {
        const { host, shadow, surface, inputs } = mounted()
        surface.focus()
        click(surface, 100, 100)
        click(surface, 300, 200)
        click(surface, 550, 50) // the one-pick field
        expect(val(host)).toEqual({ pts: items(0, 1), one: { layer: "one", index: 0 }, img: { runs: [] } })
        key(surface, "Escape")
        expect(val(host)).toEqual({ pts: items(), one: null, img: { runs: [] } })
        expect(shadow.activeElement).toBe(surface) // Escape that cleared picks keeps focus
        expect(selChildren(shadow).length).toBe(0)
        expect(fadeKept(shadow)).toEqual([])
        const before = inputs()
        const e = undo(surface)
        expect(e.defaultPrevented).toBe(true)
        expect(inputs()).toBe(before + 1)
        expect(val(host)).toEqual({ pts: items(0, 1), one: { layer: "one", index: 0 }, img: { runs: [] } })
        // The points and the bar are drawn by the fade (#394).
        expect(fadeKept(shadow).sort()).toEqual(["one:0", "pts:0", "pts:1"])
        undo(surface)
        expect(val(host)).toEqual({ pts: items(0, 1), one: null, img: { runs: [] } })
        undo(surface)
        expect(val(host).pts).toEqual(items(0))
        redo(surface)
        expect(val(host).pts).toEqual(items(0, 1))
        key(surface, "y", { ctrlKey: true })
        expect(val(host).one).toEqual({ layer: "one", index: 0 })
        expect(inputs()).toBe(before + 5)
        // The redone pick toggles off as a fresh click on it would.
        click(surface, 550, 50)
        expect(val(host).one).toBeNull()
    })

    it("passes the key through when there is nothing to undo or redo, or the figure is not focused", () => {
        const { host, surface, inputs } = mounted()
        surface.focus()
        expect(undo(surface).defaultPrevented).toBe(false)
        expect(redo(surface).defaultPrevented).toBe(false)
        click(surface, 100, 100)
        surface.blur()
        expect(undo(surface).defaultPrevented).toBe(false)
        expect(val(host).pts).toEqual(items(0))
        surface.focus()
        expect(key(surface, "z").defaultPrevented).toBe(false) // a plain z is not undo
        expect(key(surface, "z", { ctrlKey: true, altKey: true }).defaultPrevented).toBe(false)
        expect(key(surface, "z", { metaKey: true }).defaultPrevented).toBe(false) // Cmd is Apple's
        expect(val(host).pts).toEqual(items(0))
        const n = inputs()
        expect(undo(surface).defaultPrevented).toBe(true)
        expect(inputs()).toBe(n + 1)
        expect(redo(surface).defaultPrevented).toBe(true)
        expect(redo(surface).defaultPrevented).toBe(false) // nothing left to redo
    })

    it("a new pick after an undo drops the redo steps", () => {
        const { host, surface } = mounted()
        surface.focus()
        click(surface, 100, 100)
        click(surface, 300, 200)
        undo(surface)
        click(surface, 500, 300)
        expect(val(host).pts).toEqual(items(0, 2))
        expect(redo(surface).defaultPrevented).toBe(false)
        undo(surface)
        expect(val(host).pts).toEqual(items(0))
    })

    it("a marquee is one step, and a grid's cells come back with its marks", () => {
        const { host, surface, inputs } = mounted()
        surface.focus()
        drag(surface, [50, 50], [150, 150]) // point 0 and cell (0,0)
        expect(val(host)).toEqual({ pts: items(0), one: null, img: { runs: [0, 0, 1] } })
        drag(surface, [60, 60], [150, 150]) // starts on a held cell: takes both out
        expect(val(host)).toEqual({ pts: items(), one: null, img: { runs: [] } })
        const n = inputs()
        undo(surface)
        expect(inputs()).toBe(n + 1)
        expect(val(host)).toEqual({ pts: items(0), one: null, img: { runs: [0, 0, 1] } })
        undo(surface)
        expect(val(host)).toEqual({ pts: items(), one: null, img: { runs: [] } })
        // The restored mask is the one a click edits next.
        redo(surface)
        click(surface, 450, 350) // cell (1,1)
        expect(val(host).img).toEqual({ runs: [0, 0, 1, 1, 1, 1] })
    })

    it("keeps the latest steps once the history is full", () => {
        const { host, surface } = mounted()
        surface.focus()
        for (let k = 0; k < 60; k++) { click(surface, 100, 100) } // 60 toggles of point 0
        for (let k = 0; k < 60; k++) { click(surface, 300, 200) }
        let steps = 0
        while (undo(surface).defaultPrevented) steps++
        expect(steps).toBe(100)
        expect(val(host).pts).toEqual(items()) // 100 steps back is after 20 toggles of 0, an even number
    })

    it("an undo pressed mid-drag waits for the drag to end", () => {
        const { host, surface } = mounted()
        surface.focus()
        click(surface, 100, 100)
        ptr(surface, "pointerdown", 400, 300)
        ptr(surface, "pointermove", 500, 350)
        expect(undo(surface).defaultPrevented).toBe(false)
        ptr(surface, "pointercancel", 500, 350)
        expect(val(host).pts).toEqual(items(0))
        expect(undo(surface).defaultPrevented).toBe(true)
        expect(val(host).pts).toEqual(items())
    })
})

describe("a grid with select = :many holds a cell mask (#335)", () => {
    // A 4×3 grid filling the axis: cell (i, j) spans x 300i..300(i+1), y 200j..200(j+1) image px.
    const grid = (initial: unknown = { runs: [] }): Manifest => ({
        width: 1200, height: 800, scaling: 2,
        transforms: { ax1: { xlims: [0, 4], ylims: [0, 4], xscale: "identity", yscale: "identity",
            viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false } },
        fields: ["region"],
        initial: { region: initial },
        layers: [{ id: "region", kind: "grid", axis: "ax1", events: ["click", "hover"], payloads: [], many: true,
            geometry: { xedges: [0, 300, 600, 900, 1200], yedges: [0, 200, 400, 600], ncols: 4, nrows: 3, values: Array.from({ length: 12 }, (_, k) => k) } }],
    })
    // Client px of cell (i, j)'s centre: image px / scaling.
    const cell = (s: HTMLElement, i: number, j: number, mod: MouseEventInit = {}) =>
        s.dispatchEvent(new MouseEvent("click", { clientX: (300 * i + 150) / 2, clientY: (200 * j + 100) / 2, bubbles: true, ...mod }))
    const val = (host: HTMLElement) => (host as unknown as { value: Record<string, unknown> }).value

    it("a click flips one cell, with or without Ctrl, and the value is row runs (#358)", () => {
        const { host, script } = setup()
        mount(script, grid())
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        cell(surface, 1, 1)
        expect(val(host).region).toEqual({ runs: [1, 1, 1] })
        cell(surface, 2, 1)
        expect(val(host).region).toEqual({ runs: [1, 1, 2] })
        cell(surface, 0, 2, { ctrlKey: true })
        expect(val(host).region).toEqual({ runs: [1, 1, 2, 2, 0, 1] })
        cell(surface, 1, 1)
        expect(val(host).region).toEqual({ runs: [1, 2, 1, 2, 0, 1] })
        cell(surface, 2, 1, { ctrlKey: true })
        cell(surface, 0, 2)
        expect(val(host).region).toEqual({ runs: [] })
        expect(selChildren(shadow).length).toBe(0)
    })

    it("draws one fill and one outline, and a selected cell takes no hover", () => {
        const { host, script } = setup()
        mount(script, grid())
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        cell(surface, 0, 0)
        cell(surface, 1, 0, { ctrlKey: true })
        const fill = fillSelGroup(shadow).querySelector("path")!
        expect(fill.getAttribute("d")).toBe("M0 0H600V200H0Z")
        expect(fill.classList.contains("masque-fillshape")).toBe(true)
        const edge = coreOf(selGroupEls(shadow).find((g) => g.closest("svg")!.classList.contains("masque-edge"))!.firstElementChild)
        // The outline only: no side between the two cells.
        expect(edge.getAttribute("d")).toBe("M0 0H600M0 200H600M0 0V200M600 0V200")
        expect(edge.classList.contains("masque-w-selected")).toBe(true)
        expect(hiChildren(shadow).length).toBe(0)
    })

    it("an explicit hoverstyle stroke draws the cells unblended, as one tinted area and its outline", () => {
        const { host, script } = setup()
        const m = grid({ runs: [0, 0, 1] })
        m.layers[0].style = { stroke: "#123456", width: 2 }
        mount(script, m)
        const shadow = shadowOf(host)
        const wrap = selGroupEls(shadow).find((g) => g.closest("svg")!.classList.contains("masque-plain"))!.firstElementChild as SVGGElement
        expect(wrap.tagName.toLowerCase()).toBe("g")
        expect(wrap.style.getPropertyValue("--masque-hi-stroke")).toBe("#123456")
        const [fill, edge] = [...wrap.children] as SVGElement[]
        expect(fill.getAttribute("d")).toBe("M0 0H300V200H0Z")
        expect(fill.classList.contains("masque-nostroke")).toBe(true)
        expect(edge.classList.contains("masque-w-selected")).toBe(true)
        expect(edge.style.getPropertyValue("fill")).toBe("none")
        expect(fillSelGroup(shadow).children.length).toBe(0)
    })

    it("a frame that moves the grid redraws the held cells at the new edges", async () => {
        const m = grid()
        m.layers.push({ id: "view", kind: "view", axis: "ax1", events: ["drag"], payloads: [],
            geometry: { x: 0, y: 0, w: 1200, h: 800, mode: "pan" } })
        const g0 = m.layers[0].geometry as GridGeometry
        const moved: Manifest = { ...m, initial: undefined,
            layers: [{ ...m.layers[0], geometry: { ...g0, xedges: g0.xedges.map((x) => x - 200) } }, m.layers[1]] }
        const { host, script } = setup()
        const requestFrame = vi.fn(async () => ({ png: new Uint8Array([1, 2, 3]), manifest: moved }))
        mount(script, m, undefined, requestFrame)
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        cell(surface, 1, 0)
        expect(fillSelGroup(shadow).querySelector("path")!.getAttribute("d")).toBe("M300 0H600V200H300Z")
        // A pan from a point off the grid's cells, so the press lands on the view.
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 100, clientY: 350, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 200, clientY: 350, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 200, clientY: 350, bubbles: true }))
        await Promise.resolve(); await Promise.resolve(); await Promise.resolve()
        host.querySelector("img")!.dispatchEvent(new Event("load"))
        expect(requestFrame).toHaveBeenCalled()
        expect(fillSelGroup(shadow).querySelector("path")!.getAttribute("d")).toBe("M100 0H400V200H100Z")
        expect(val(host).region).toEqual({ runs: [0, 1, 1] })
    })

    it("a frame whose grid changed size draws no held cells, and the next click starts over", async () => {
        const m = grid()
        m.layers.push({ id: "view", kind: "view", axis: "ax1", events: ["drag"], payloads: [],
            geometry: { x: 0, y: 0, w: 1200, h: 800, mode: "pan" } })
        const g0 = m.layers[0].geometry as GridGeometry
        const resized: Manifest = { ...m, initial: undefined,
            layers: [{ ...m.layers[0], geometry: { ...g0, xedges: [0, 600, 1200], ncols: 2, values: g0.values!.slice(0, 6) } }, m.layers[1]] }
        const { host, script } = setup()
        const requestFrame = vi.fn(async () => ({ png: new Uint8Array([1, 2, 3]), manifest: resized }))
        mount(script, m, undefined, requestFrame)
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        cell(surface, 1, 0)
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 100, clientY: 350, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 200, clientY: 350, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 200, clientY: 350, bubbles: true }))
        await Promise.resolve(); await Promise.resolve(); await Promise.resolve()
        host.querySelector("img")!.dispatchEvent(new Event("load"))
        expect(requestFrame).toHaveBeenCalled()
        expect(fillSelGroup(shadow).children.length).toBe(0)
        // The pan's own click, which the overlay swallows.
        surface.dispatchEvent(new MouseEvent("click", { clientX: 200, clientY: 350, bubbles: true }))
        // Ctrl-click adds to nothing: the old 4-column mask doesn't carry over.
        surface.dispatchEvent(new MouseEvent("click", { clientX: 150 / 2, clientY: 100 / 2, bubbles: true, ctrlKey: true }))
        expect(val(host).region).toEqual({ runs: [0, 0, 1] })
    })

    it("a click on an empty part of the axis keeps it, Escape clears it; a restored value draws", () => {
        const { host, script } = setup()
        mount(script, grid({ runs: [0, 0, 2] }))
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        expect(fillSelGroup(shadow).querySelector("path")!.getAttribute("d")).toBe("M0 0H600V200H0Z")
        cell(surface, 2, 2, { ctrlKey: true })
        expect(val(host).region).toEqual({ runs: [0, 0, 2, 2, 2, 1] })
        // y = 700 image px is inside the axis, below the grid.
        surface.dispatchEvent(new MouseEvent("click", { clientX: 100, clientY: 350, bubbles: true }))
        expect(val(host).region).toEqual({ runs: [0, 0, 2, 2, 2, 1] })
        cell(surface, 1, 1)
        surface.focus()
        surface.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
        expect(val(host).region).toEqual({ runs: [] })
    })
})

describe("onchange (#334)", () => {
    // A threshold and a clickable point; with `onchange` both are state, and `bind` keeps only the line.
    const onchangeManifest = (extra: Partial<Manifest> = {}, geom: Record<string, unknown> = {}): Manifest => ({
        width: 1200, height: 800, scaling: 2,
        transforms: { ax1: { xlims: [0, 10], ylims: [0, 100], xscale: "identity", yscale: "identity",
            viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false } },
        layers: [
            { id: "thr", kind: "threshold", axis: "ax1", events: ["drag"], payloads: [],
                geometry: { orientation: "h", pos: 400, span: [0, 1200], ...geom } },
            { id: "pts", kind: "circles", geometry: [900, 200, 20], payloads: [{ i: 0 }], axis: "ax1", events: ["click", "hover"] },
        ],
        fields: ["thr", "pts"], bind: ["thr"], onchange: true,
        initial: { thr: { layer: "thr", index: 0, payload: 50 }, pts: null },
        ...extra,
    })
    const val = (host: HTMLElement) => (host as unknown as { value: Record<string, unknown> }).value
    const frame = (m: Manifest) => async (_input: Record<string, unknown>) => ({ png: new Uint8Array([1, 2, 3]), manifest: m })

    it("the bond holds the bind's fields; a click on a field outside it still reaches onchange", async () => {
        const m = onchangeManifest()
        const { host, script } = setup()
        const requestFrame = vi.fn(frame(m))
        mount(script, m, undefined, requestFrame)
        expect(val(host)).toEqual({ thr: { layer: "thr", index: 0, payload: 50 } })
        let inputs = 0
        host.addEventListener("input", () => { inputs += 1 })
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        surface.dispatchEvent(new MouseEvent("click", { clientX: 450, clientY: 100, bubbles: true }))
        await Promise.resolve()
        // The bound part didn't change, so the cells reading it have nothing new.
        expect(inputs).toBe(0)
        expect(val(host)).toEqual({ thr: { layer: "thr", index: 0, payload: 50 } })
        expect(requestFrame).toHaveBeenCalledTimes(1)
        expect(requestFrame.mock.calls[0][0]).toMatchObject({
            onchange: true, settle: true,
            state: { thr: { layer: "thr", index: 0, payload: 50 }, pts: { layer: "pts", index: 0 } },
        })
    })

    it("a threshold drag sends in-drag state, and its release commits and settles", async () => {
        const m = onchangeManifest()
        const { host, script } = setup()
        const requestFrame = vi.fn(frame(m))
        mount(script, m, undefined, requestFrame)
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 300, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 300, clientY: 300, bubbles: true }))
        await Promise.resolve()
        expect(requestFrame).toHaveBeenCalledTimes(1)
        const mid = requestFrame.mock.calls[0][0] as { settle: boolean; state: { thr: { payload: number } } }
        expect(mid.settle).toBe(false)
        expect(mid.state.thr.payload).toBeCloseTo(25)
        // The bond waits for the release.
        expect((val(host).thr as { payload: number }).payload).toBe(50)
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 300, clientY: 300, bubbles: true }))
        await new Promise((r) => setTimeout(r, 0))
        expect((val(host).thr as { payload: number }).payload).toBeCloseTo(25)
        const last = requestFrame.mock.calls[requestFrame.mock.calls.length - 1][0] as { settle: boolean; state: { thr: { payload: number } } }
        expect(last.settle).toBe(true)
        expect(last.state.thr.payload).toBeCloseTo(25)
    })

    it("update_while_dragging = false sends only the release", async () => {
        const m = onchangeManifest({}, { settleOnly: true })
        const { host, script } = setup()
        const requestFrame = vi.fn(frame(m))
        mount(script, m, undefined, requestFrame)
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 300, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 300, clientY: 300, bubbles: true }))
        await Promise.resolve()
        expect(requestFrame).not.toHaveBeenCalled()
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 300, clientY: 300, bubbles: true }))
        await Promise.resolve()
        expect(requestFrame).toHaveBeenCalledTimes(1)
        expect(requestFrame.mock.calls[0][0]).toMatchObject({ onchange: true, settle: true })
    })

    it("without onchange no commit reaches the channel", async () => {
        const m = onchangeManifest({ onchange: undefined, bind: undefined, fields: ["thr"] })
        const { host, script } = setup()
        const requestFrame = vi.fn(frame(m))
        mount(script, m, undefined, requestFrame)
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 300, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 300, clientY: 300, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 300, clientY: 300, bubbles: true }))
        await Promise.resolve()
        expect(requestFrame).not.toHaveBeenCalled()
        expect((val(host).thr as { payload: number }).payload).toBeCloseTo(25)
    })

    it("an error keeps the picture and shows a note; the next frame still lands", async () => {
        const m = onchangeManifest()
        const { host, img, script } = setup()
        let fail = true
        const requestFrame = vi.fn(async () => fail ? { error: "too high: 5.0" } : { png: new Uint8Array([1, 2, 3]), manifest: m })
        mount(script, m, undefined, requestFrame)
        const src0 = img.src
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        surface.dispatchEvent(new MouseEvent("click", { clientX: 450, clientY: 100, bubbles: true }))
        await new Promise((r) => setTimeout(r, 0))
        const note = shadowOf(host).querySelector(".masque-note") as HTMLElement
        expect(note.textContent).toBe("too high: 5.0")
        expect(note.classList.contains("show")).toBe(true)
        expect(img.src).toBe(src0)
        expect(host.dataset.masqueOnchangeError).toBe("too high: 5.0")
        fail = false
        surface.dispatchEvent(new MouseEvent("click", { clientX: 450, clientY: 100, bubbles: true }))
        await new Promise((r) => setTimeout(r, 0))
        expect(requestFrame).toHaveBeenCalledTimes(2)
        expect(img.src).not.toBe(src0)
    })

    it("on a static page a docs player's replay answers onchange; view gestures stay without a kernel", async () => {
        const w = window as unknown as { pluto_disable_ui?: boolean; masqueReplayFrame?: unknown }
        const m = onchangeManifest()
        const replay = vi.fn(async (_input: Record<string, unknown>) => ({ error: "This setting wasn't computed for the docs." }))
        const requestFrame = vi.fn(frame(m))
        w.pluto_disable_ui = true
        w.masqueReplayFrame = replay
        try {
            const { host, script } = setup()
            mount(script, m, undefined, requestFrame)
            const surface = shadowOf(host).querySelector(".surface") as HTMLElement
            surface.dispatchEvent(new MouseEvent("click", { clientX: 450, clientY: 100, bubbles: true }))
            await new Promise((r) => setTimeout(r, 0))
            expect(replay).toHaveBeenCalledTimes(1)
            expect(replay.mock.calls[0][0]).toMatchObject({ onchange: true, settle: true, state: { pts: { layer: "pts", index: 0 } } })
            expect(requestFrame).not.toHaveBeenCalled()
            const note = shadowOf(host).querySelector(".masque-note") as HTMLElement
            expect(note.textContent).toBe("This setting wasn't computed for the docs.")
        } finally {
            delete w.pluto_disable_ui
            delete w.masqueReplayFrame
        }
    })

    it("without onchange a replay on the page is not used", async () => {
        const w = window as unknown as { masqueReplayFrame?: unknown }
        const m = onchangeManifest({ onchange: undefined, bind: undefined })
        const replay = vi.fn(async () => ({}))
        w.masqueReplayFrame = replay
        try {
            const { host, script } = setup()
            mount(script, m, undefined, vi.fn(frame(m)))
            const surface = shadowOf(host).querySelector(".surface") as HTMLElement
            surface.dispatchEvent(new MouseEvent("click", { clientX: 450, clientY: 100, bubbles: true }))
            await new Promise((r) => setTimeout(r, 0))
            expect(replay).not.toHaveBeenCalled()
        } finally {
            delete w.masqueReplayFrame
        }
    })

    it("a frame that clears a field drops its picks without another onchange round", async () => {
        const m = onchangeManifest({ bind: ["thr", "pts"] })
        const { host, img, script } = setup()
        const requestFrame = vi.fn(async () => ({ png: new Uint8Array([1, 2, 3]), manifest: m, clear: ["pts"] }))
        mount(script, m, undefined, requestFrame)
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        surface.dispatchEvent(new MouseEvent("click", { clientX: 450, clientY: 100, bubbles: true }))
        expect(val(host).pts).toMatchObject({ layer: "pts", index: 0 })
        await new Promise((r) => setTimeout(r, 0))
        img.dispatchEvent(new Event("load"))
        expect(val(host).pts).toBeNull()
        expect(requestFrame).toHaveBeenCalledTimes(1)
    })

    // Three points the keyboard can walk, and a frame that answers with a fresh copy of the manifest.
    const threePoints = (): Manifest => onchangeManifest({
        initial: { thr: { layer: "thr", index: 0, payload: 50 }, pts: null },
    })
    const withThree = (m: Manifest): Manifest => {
        m.layers[1] = { ...m.layers[1], geometry: [300, 200, 20, 600, 200, 20, 900, 200, 20], payloads: [{ i: 0 }, { i: 1 }, { i: 2 }] }
        return m
    }
    const flush = () => new Promise((r) => setTimeout(r, 0))

    it("a frame whose marks changed resets the undo history, even for a field with no picks (#386)", async () => {
        const m = withThree(threePoints())
        const { host, img, script } = setup()
        const one = onchangeManifest() // one point now: pts index 2 is gone
        let calls = 0
        const requestFrame = vi.fn(async (_input: Record<string, unknown>) => {
            calls += 1
            return calls === 1 ? { png: new Uint8Array([1]), manifest: withThree(threePoints()) } : { png: new Uint8Array([2]), manifest: one, clear: ["pts"] }
        })
        mount(script, m, undefined, requestFrame)
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        surface.focus()
        const key = (k: string, mod: KeyboardEventInit = {}) => {
            const e = new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...mod })
            surface.dispatchEvent(e)
            return e
        }
        surface.dispatchEvent(new MouseEvent("click", { clientX: 450, clientY: 100, bubbles: true })) // point 2
        await flush()
        img.dispatchEvent(new Event("load"))
        key("Escape") // clears it: pts is null when the next frame names it
        await flush()
        img.dispatchEvent(new Event("load"))
        expect(requestFrame).toHaveBeenCalledTimes(2)
        expect(key("z", { ctrlKey: true }).defaultPrevented).toBe(false)
        expect(val(host).pts ?? null).toBeNull()
    })

    it("Enter and Escape reach onchange, and the focus stays on its mark across the frame", async () => {
        const m = withThree(threePoints())
        const { host, img, script } = setup()
        const requestFrame = vi.fn(async (_input: Record<string, unknown>) => ({ png: new Uint8Array([1, 2, 3]), manifest: withThree(threePoints()) }))
        mount(script, m, undefined, requestFrame)
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        surface.focus()
        const key = (k: string) => surface.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }))
        key("Home"); key("ArrowRight"); key("Enter")
        await flush()
        img.dispatchEvent(new Event("load"))
        expect(requestFrame).toHaveBeenCalledTimes(1)
        expect(requestFrame.mock.calls[0][0]).toMatchObject({ onchange: true, state: { pts: { layer: "pts", index: 1 } } })
        expect(surface.classList.contains("kbd-ring")).toBe(true)
        // The next key goes on from the second point, not from the first.
        key("ArrowRight"); key("Enter")
        await flush()
        img.dispatchEvent(new Event("load"))
        expect(requestFrame.mock.calls[1][0]).toMatchObject({ state: { pts: { layer: "pts", index: 2 } } })
        key("Escape")
        await flush()
        expect(requestFrame).toHaveBeenCalledTimes(3)
        expect((requestFrame.mock.calls[2][0] as { state: Record<string, unknown> }).state.pts).toBeNull()
    })

    it("the hover under the pointer comes back on the new picture", async () => {
        const m = onchangeManifest()
        const { host, img, script } = setup()
        const requestFrame = vi.fn(frame(onchangeManifest()))
        mount(script, m, undefined, requestFrame)
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        const tip = shadow.querySelector(".masque-tip") as HTMLElement
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 450, clientY: 100, bubbles: true }))
        expect(tip.classList.contains("show")).toBe(true)
        surface.dispatchEvent(new MouseEvent("click", { clientX: 450, clientY: 100, bubbles: true }))
        await flush()
        img.dispatchEvent(new Event("load"))
        expect(requestFrame).toHaveBeenCalledTimes(1)
        expect(tip.classList.contains("show")).toBe(true)
    })

    it("a pick a frame clears is not sent with a settle queued behind that frame", async () => {
        const m = onchangeManifest({ bind: ["thr", "pts"] })
        const { host, script } = setup()
        let release!: () => void
        const first = new Promise<void>((r) => { release = r })
        const requestFrame = vi.fn(async (_input: Record<string, unknown>) => {
            if (requestFrame.mock.calls.length === 1) { await first; return { png: new Uint8Array([1]), manifest: onchangeManifest({ bind: ["thr", "pts"] }), clear: ["pts"] } }
            return { png: new Uint8Array([2]), manifest: onchangeManifest({ bind: ["thr", "pts"] }) }
        })
        mount(script, m, undefined, requestFrame)
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        surface.dispatchEvent(new MouseEvent("click", { clientX: 450, clientY: 100, bubbles: true }))
        await Promise.resolve()
        expect(requestFrame).toHaveBeenCalledTimes(1)
        // While that frame is out, the threshold moves; its settle waits behind it.
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 300, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 300, clientY: 300, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 300, clientY: 300, bubbles: true }))
        release()
        await flush(); await flush()
        expect(requestFrame).toHaveBeenCalledTimes(2)
        const second = requestFrame.mock.calls[1][0] as { settle: boolean; state: Record<string, unknown> }
        expect(second.settle).toBe(true)
        expect(second.state.pts).toBeNull()
        expect((second.state.thr as { payload: number }).payload).toBeCloseTo(25)
        expect(val(host).pts).toBeNull()
    })

    it("an in-drag frame that lands after the release leaves the line where it was let go", async () => {
        const m = onchangeManifest()
        const { host, img, script } = setup()
        let release!: () => void, settle!: () => void
        const late = new Promise<void>((r) => { release = r })
        const settled = new Promise<void>((r) => { settle = r })
        // The in-drag frame answers with the line back at its start (pos 400).
        const requestFrame = vi.fn(async (input: Record<string, unknown>) => {
            if (input.settle !== true) { await late; return { png: new Uint8Array([1]), manifest: onchangeManifest() } }
            await settled
            return { png: new Uint8Array([2]), manifest: onchangeManifest({}, { pos: 600 }) }
        })
        mount(script, m, undefined, requestFrame)
        const shadow = shadowOf(host)
        const surface = shadow.querySelector(".surface") as HTMLElement
        const lineY = () => Number(shadow.querySelector(".masque-threshold-line")!.getAttribute("y1"))
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 300, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 300, clientY: 300, bubbles: true }))
        await Promise.resolve()
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: 300, clientY: 300, bubbles: true }))
        expect(lineY()).toBe(600)
        // The late in-drag picture shows before the settle frame comes back.
        release()
        await flush()
        img.dispatchEvent(new Event("load"))
        expect(lineY()).toBe(600)
        settle()
        await flush()
        img.dispatchEvent(new Event("load"))
        expect(lineY()).toBe(600)
        expect((val(host).thr as { payload: number }).payload).toBeCloseTo(25)
    })

    it("a box drag sends the box and what it holds", async () => {
        const m: Manifest = {
            width: 1200, height: 800, scaling: 2,
            transforms: { ax1: { xlims: [0, 10], ylims: [0, 100], xscale: "identity", yscale: "identity",
                viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false } },
            layers: [
                { id: "pts", kind: "circles", geometry: [300, 300, 10, 500, 500, 10, 900, 700, 10],
                    payloads: [{ i: 0 }, { i: 1 }, { i: 2 }], axis: "ax1", events: ["hover"], brush: "elements" },
                { id: "roi", kind: "roi", axis: "ax1", events: ["drag"], payloads: [],
                    selects: "pts", geometry: { x: 200, y: 200, w: 400, h: 400, handle: 16 } },
            ],
            fields: ["roi", "pts"], bind: ["roi"], onchange: true,
            initial: { roi: { layer: "roi", index: 0, payload: [1.67, 5, 25, 75] }, pts: { items: [{ layer: "pts", index: 0 }, { layer: "pts", index: 1 }] } },
        }
        const { host, script } = setup()
        const requestFrame = vi.fn(frame(m))
        mount(script, m, undefined, requestFrame)
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        // Move the box right by 200 image px: it now holds pts[1] only.
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: 200, clientY: 200, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: 300, clientY: 200, bubbles: true }))
        await Promise.resolve()
        expect(requestFrame).toHaveBeenCalledTimes(1)
        const mid = requestFrame.mock.calls[0][0] as { settle: boolean; state: Record<string, { items?: unknown[] }> }
        expect(mid.settle).toBe(false)
        expect(mid.state.pts.items).toEqual([{ layer: "pts", index: 1 }])
        expect(mid.state.roi).toMatchObject({ layer: "roi", index: 0 })
    })

    it("after a restored value, a commit back to the mount value still reaches Pluto", async () => {
        const m = onchangeManifest({ bind: ["thr", "pts"] })
        const { host, script } = setup()
        mount(script, m, undefined, vi.fn(frame(m)))
        // Pluto restores a pick the kernel holds.
        ;(host as unknown as { value: unknown }).value = { thr: { layer: "thr", index: 0, payload: 50 }, pts: { layer: "pts", index: 0 } }
        await Promise.resolve()
        let inputs = 0
        host.addEventListener("input", () => { inputs += 1 })
        // A click on the picked point clears it: the value is the mount one again.
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        surface.dispatchEvent(new MouseEvent("click", { clientX: 450, clientY: 100, bubbles: true }))
        expect(val(host).pts).toBeNull()
        expect(inputs).toBe(1)
    })

    it("a value Pluto restores at mount redraws the figure", async () => {
        const m = onchangeManifest()
        const { host, script } = setup()
        const requestFrame = vi.fn(frame(m))
        mount(script, m, undefined, requestFrame)
        ;(host as unknown as { value: unknown }).value = { thr: { layer: "thr", index: 0, payload: 80 } }
        await Promise.resolve()
        expect(requestFrame).toHaveBeenCalledTimes(1)
        expect(requestFrame.mock.calls[0][0]).toMatchObject({
            onchange: true, settle: true, state: { thr: { payload: 80 }, pts: null },
        })
    })
})

describe("a grid with regions picks and outlines whole regions (#359)", () => {
    // The 4×3 grid of the cell-mask tests above, cut into regions (row j, then i):
    //   row 0: 1 1 2 0
    //   row 1: 1 3 2 0
    //   row 2: 3 3 2 2
    // Cell (i, j) spans x 300i..300(i+1), y 200j..200(j+1) image px; region 0 is no region.
    const regions = [1, 2, 2, 1, 0, 1, 1, 1, 3, 1, 2, 1, 0, 1, 3, 2, 2, 2]
    const grid = (many = true): Manifest => ({
        width: 1200, height: 800, scaling: 2,
        transforms: { ax1: { xlims: [0, 4], ylims: [0, 4], xscale: "identity", yscale: "identity",
            viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false } },
        fields: ["cells"],
        initial: { cells: many ? { runs: [] } : null },
        layers: [{ id: "cells", kind: "grid", axis: "ax1", events: ["click", "hover"], payloads: [], ...(many ? { many: true as const } : {}),
            geometry: { xedges: [0, 300, 600, 900, 1200], yedges: [0, 200, 400, 600], ncols: 4, nrows: 3,
                values: Array.from({ length: 12 }, (_, k) => k), regions } }],
    })
    // Client px of cell (i, j)'s centre: image px / scaling.
    const at = (i: number, j: number): [number, number] => [(300 * i + 150) / 2, (200 * j + 100) / 2]
    const cell = (s: HTMLElement, i: number, j: number, mod: MouseEventInit = {}) =>
        s.dispatchEvent(new MouseEvent("click", { clientX: at(i, j)[0], clientY: at(i, j)[1], bubbles: true, ...mod }))
    const move = (s: HTMLElement, x: number, y: number) =>
        s.dispatchEvent(new PointerEvent("pointermove", { clientX: x, clientY: y, bubbles: true }))
    const ptr = (s: HTMLElement, type: string, x: number, y: number) =>
        s.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true }))
    const val = (host: HTMLElement) => (host as unknown as { value: Record<string, unknown> }).value
    const mounted = (m: Manifest) => {
        const { host, script } = setup()
        mount(script, m)
        const shadow = shadowOf(host)
        return { host, shadow, surface: shadow.querySelector(".surface") as HTMLElement }
    }

    it("a click adds or drops the cell's whole region, with or without Ctrl, and a cell in none acts alone", () => {
        const { host, surface } = mounted(grid())
        cell(surface, 0, 0)
        expect(val(host).cells).toEqual({ runs: [0, 0, 2, 1, 0, 1] }) // region 1
        cell(surface, 2, 2)
        expect(val(host).cells).toEqual({ runs: [0, 0, 3, 1, 0, 1, 1, 2, 1, 2, 2, 2] }) // + region 2
        cell(surface, 1, 0, { ctrlKey: true })
        expect(val(host).cells).toEqual({ runs: [0, 2, 1, 1, 2, 1, 2, 2, 2] }) // − region 1
        cell(surface, 3, 0)
        expect(val(host).cells).toEqual({ runs: [0, 2, 2, 1, 2, 1, 2, 2, 2] }) // + a cell in no region, alone
    })

    it("a click on any cell of a selected region takes the whole region out", () => {
        const { host, surface } = mounted(grid())
        cell(surface, 1, 1)
        expect(val(host).cells).toEqual({ runs: [1, 1, 1, 2, 0, 2] }) // region 3
        cell(surface, 0, 2)
        expect(val(host).cells).toEqual({ runs: [] })
    })

    it("a box takes every region it touches, whole", () => {
        const { host, surface } = mounted(grid())
        // A small box inside cell (1, 1) alone, of region 3.
        const [x, y] = at(1, 1)
        ptr(surface, "pointerdown", x - 20, y - 20)
        ptr(surface, "pointermove", x, y)
        ptr(surface, "pointermove", x + 20, y + 20)
        ptr(surface, "pointerup", x + 20, y + 20)
        expect(val(host).cells).toEqual({ runs: [1, 1, 1, 2, 0, 2] })
    })

    it("hover outlines the whole region, keeps one highlight across it, and names it", async () => {
        const { shadow, surface } = mounted(grid())
        move(surface, ...at(0, 0))
        const halo = edgeHiGroup(shadow).firstElementChild as SVGElement
        const edge = coreOf(halo)
        // Region 1: cells (0,0), (1,0), (0,1).
        expect(edge.getAttribute("d")).toBe("M0 0H600M300 200H600M0 400H300M600 0V200M0 0V400M300 200V400")
        expect(edge.classList.contains("masque-w-hover")).toBe(true)
        move(surface, ...at(1, 0))
        await flushFrame()
        expect(edgeHiGroup(shadow).firstElementChild).toBe(halo)
        expect((shadow.querySelector(".masque-tip") as HTMLElement).textContent).toBe("region 1")
    })

    it("a seed that cuts through a region still lets hover outline it", () => {
        // `selected=` holds cell (0, 0) only, one of region 1's three cells.
        const m = grid()
        m.initial = { cells: { runs: [0, 0, 1] } }
        const { shadow, surface } = mounted(m)
        move(surface, ...at(1, 0))
        expect(edgeHiGroup(shadow).firstElementChild).not.toBeNull()
    })

    it("with select = :one, the picked cell is drawn as its region", () => {
        const { shadow, surface } = mounted(grid(false))
        cell(surface, 2, 1)
        // Region 2: cells (2,0), (2,1), (2,2), (3,2).
        expect(fillSelGroup(shadow).querySelector("path")!.getAttribute("d")).toBe("M600 0H900V200H600ZM600 200H900V400H600ZM600 400H1200V600H600Z")
    })
})

describe("block controls (#345)", () => {
    // A slider over 0:0.5:5 (start 1.0, index 2), a toggle, an interval slider and a menu.
    const controlsManifest = (extra: Partial<Manifest> = {}, sl: Record<string, unknown> = {}): Manifest => ({
        width: 1200, height: 800, scaling: 2, transforms: {},
        layers: [
            { id: "deg", kind: "control", axis: "", events: ["change"], payloads: [], label: "deg",
                geometry: { control: "slider", x: 100, y: 700, w: 400, h: 20, value: 2, n: 11, horizontal: true, range: [0, 0.5], color: "rgb(1,2,3)", ...sl } },
            { id: "show", kind: "control", axis: "", events: ["change"], payloads: [], label: "show",
                geometry: { control: "toggle", x: 600, y: 700, w: 60, h: 30, value: true } },
            { id: "span", kind: "control", axis: "", events: ["change"], payloads: [], label: "span",
                geometry: { control: "intervalslider", x: 100, y: 740, w: 400, h: 20, value: [1, 4], n: 6, horizontal: true, labels: ["a", "b", "c", "d", "e", "f"] } },
            { id: "pick", kind: "control", axis: "", events: ["change"], payloads: [], label: "pick",
                geometry: { control: "menu", x: 700, y: 700, w: 200, h: 40, value: 0, n: 2, labels: ["red", "blue"] } },
        ],
        fields: ["deg", "show", "span", "pick"],
        initial: {
            deg: { layer: "deg", index: 0, payload: 2 }, show: { layer: "show", index: 0, payload: true },
            span: { layer: "span", index: 0, payload: [1, 4] }, pick: { layer: "pick", index: 0, payload: 0 },
        },
        ...extra,
    })
    const val = (host: HTMLElement) => (host as unknown as { value: Record<string, unknown> }).value
    const ctl = (host: HTMLElement, id: string) => shadowOf(host).querySelector(`[data-masque-control="${id}"]`) as HTMLElement
    const frame = (m: Manifest) => async (_input: Record<string, unknown>) => ({ png: new Uint8Array([1, 2, 3]), manifest: m })

    it("draws one native control per block over its box, at its starting value", () => {
        const m = controlsManifest()
        const { host, script } = setup()
        mount(script, m)
        const slider = ctl(host, "deg")
        expect(slider.style.left).toBe(`${100 * 100 / 1200}%`)
        expect(slider.style.width).toBe(`${100 * 400 / 1200}%`)
        expect(slider.style.top).toBe(`${100 * 700 / 800}%`)
        expect(slider.style.getPropertyValue("--masque-ctl")).toBe("rgb(1,2,3)")
        const range = slider.querySelector("input") as HTMLInputElement
        expect(range.type).toBe("range")
        expect(range.max).toBe("10")
        expect(range.value).toBe("2")
        expect(range.getAttribute("aria-valuetext")).toBe("1")
        expect(range.getAttribute("aria-label")).toBe("deg")
        const toggle = ctl(host, "show").querySelector("input") as HTMLInputElement
        expect(toggle.getAttribute("role")).toBe("switch")
        expect(toggle.checked).toBe(true)
        const [lo, hi] = [...ctl(host, "span").querySelectorAll("input")] as HTMLInputElement[]
        expect([lo.value, hi.value]).toEqual(["1", "4"])
        expect(hi.getAttribute("aria-valuetext")).toBe("e")
        const menu = ctl(host, "pick").querySelector("input") as HTMLInputElement
        expect(menu.getAttribute("role")).toBe("combobox")
        expect([...ctl(host, "pick").querySelectorAll("[role=option]")].map((o) => o.textContent)).toEqual(["red", "blue"])
        expect(menu.value).toBe("red")
    })

    it("a toggle draws Makie's turned track and slides its knob between the ends (#427)", () => {
        // A vertical toggle: Makie's track starts at the bottom and turns a quarter, and the
        // knob sits at the bottom when off and the top when on.
        const m = controlsManifest()
        m.layers[1].geometry = {
            control: "toggle", x: 600, y: 640, w: 36, h: 64, value: false,
            theta: Math.PI / 2, track: [18, 46, 64, 36], knobOff: [18, 46], knobOn: [18, 18], knob: 24, duration: 0.3,
        }
        m.initial!.show = { layer: "show", index: 0, payload: false }
        const { host, script } = setup()
        mount(script, m)
        const box = ctl(host, "show")
        const track = box.querySelector(".masque-toggle-track") as HTMLElement
        const knob = box.querySelector(".masque-toggle-knob") as HTMLElement
        const v = (el: HTMLElement, name: string) => el.style.getPropertyValue(`--${name}`)
        expect(v(track, "u")).toBe(`${100 / 36}cqw`)
        expect(["x", "y", "len", "th", "turn"].map((n) => v(track, n))).toEqual(["0", "28", "64", "36", `${-Math.PI / 2}rad`])
        expect(v(knob, "d")).toBe("24")
        expect([v(knob, "x"), v(knob, "y")]).toEqual(["18", "46"])
        expect(v(knob, "dur")).toBe("0.3s")
        const input = box.querySelector("input") as HTMLInputElement
        input.checked = true
        input.dispatchEvent(new Event("change", { bubbles: true }))
        expect([v(knob, "x"), v(knob, "y")]).toEqual(["18", "18"])
        expect(val(host).show).toEqual({ layer: "show", index: 0, payload: true })
    })

    it("a menu shows Makie's prompt before a choice, in its font size and colours (#429)", () => {
        const m = controlsManifest()
        Object.assign(m.layers[3].geometry as object, { value: -1, prompt: "Pick a colour", fontsize: 32, padding: 16, text: "rgb(9,9,9)", off: "rgb(200,200,200)" })
        m.initial!.pick = { layer: "pick", index: 0, payload: -1 }
        const { host, script } = setup()
        mount(script, m)
        const box = ctl(host, "pick")
        const menu = box.querySelector("input") as HTMLInputElement
        expect(menu.value).toBe("Pick a colour")
        expect(box.querySelectorAll("[role=option][aria-selected=true]").length).toBe(0)
        expect(box.style.getPropertyValue("--fs")).toBe(`${(100 * 32) / 200}cqw`)
        expect(box.style.getPropertyValue("--pad")).toBe(`${(100 * 16) / 200}cqw`)
        expect(box.style.getPropertyValue("--masque-ctl-text")).toBe("rgb(9,9,9)")
        expect(box.style.getPropertyValue("--masque-ctl-off")).toBe("rgb(200,200,200)")
    })

    it("a menu restyled in onchange takes its new text colour and size (#429)", async () => {
        const m = controlsManifest({ onchange: true })
        Object.assign(m.layers[3].geometry as object, { fontsize: 32, padding: 16, text: "rgb(9,9,9)", off: "rgb(200,200,200)" })
        const after = controlsManifest({ onchange: true })
        Object.assign(after.layers[3].geometry as object, { fontsize: 20, padding: 16, text: "rgb(0,128,0)", off: "rgb(1,1,1)" })
        after.layers[1].geometry = { ...(after.layers[1].geometry as ControlGeometry), value: false }
        const { host, img, script } = setup()
        mount(script, m, undefined, vi.fn(frame(after)))
        const toggle = ctl(host, "show").querySelector("input") as HTMLInputElement
        toggle.checked = false
        toggle.dispatchEvent(new Event("change", { bubbles: true }))
        await new Promise((r) => setTimeout(r, 0))
        img.dispatchEvent(new Event("load"))
        const box = ctl(host, "pick")
        expect(box.style.getPropertyValue("--masque-ctl-text")).toBe("rgb(0,128,0)")
        expect(box.style.getPropertyValue("--fs")).toBe(`${(100 * 20) / 200}cqw`)
        expect(box.style.getPropertyValue("--masque-ctl-off")).toBe("rgb(1,1,1)")
    })

    // A menu as Makie draws it (#429): three options, cells 40 px high, the second chosen.
    const menuManifest = (geo: Partial<ControlGeometry> = {}): Manifest => {
        const m = controlsManifest()
        Object.assign(m.layers[3].geometry as object, {
            y: 300, labels: ["Apple", "Banana", "cherry"], n: 3, value: 1, cell: 40, fontsize: 32, padding: 16,
            cellColors: ["rgb(1,1,1)", "rgb(2,2,2)", "rgb(3,3,3)", "rgb(4,4,4)"], optionText: ["rgb(5,5,5)", "rgb(6,6,6)"],
            arrow: { path: "M0 -0.5L0.5 0.5Z", flip: "M0 0.5L0.5 -0.5Z", size: 20, inset: 20, color: "rgba(0,0,0,0.2)" },
            ...geo,
        })
        m.initial!.pick = { layer: "pick", index: 0, payload: 1 }
        return m
    }
    const menuParts = (host: HTMLElement) => {
        const box = ctl(host, "pick")
        const input = box.querySelector("input") as HTMLInputElement
        const list = box.querySelector("[role=listbox]") as HTMLElement
        const options = [...box.querySelectorAll("[role=option]")] as HTMLElement[]
        return { box, input, list, options }
    }
    const key = (el: HTMLElement, k: string) => el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }))

    it("a menu opens Makie's list of cells under its box and picks the option clicked (#429)", () => {
        const { host, script } = setup()
        mount(script, menuManifest())
        const { box, input, list, options } = menuParts(host)
        expect(input.value).toBe("Banana")
        expect(input.readOnly).toBe(true)
        expect(list.hidden).toBe(true)
        // Lengths: cells as a share of the box's 40 px height, text and arrow of its 200 px width.
        expect(box.style.getPropertyValue("--ch")).toBe("100cqh")
        expect(box.style.getPropertyValue("--as")).toBe(`${(100 * 20) / 200}cqw`)
        expect(box.style.getPropertyValue("--c1")).toBe("rgb(2,2,2)")
        expect(box.style.getPropertyValue("--o1")).toBe("rgb(6,6,6)")
        // Room below (800 − 340 = 460 px) for the list's 120: it opens down, stopping at the edge.
        expect(box.style.getPropertyValue("--lmax")).toBe(`${(100 * 460) / 40}cqh`)
        input.dispatchEvent(new PointerEvent("pointerdown", { button: 0, bubbles: true }))
        expect(list.hidden).toBe(false)
        expect(list.classList.contains("down")).toBe(true)
        expect(box.classList.contains("open")).toBe(true)
        expect(input.getAttribute("aria-expanded")).toBe("true")
        // The arrow turns up while the list is open.
        expect(box.querySelector("svg path")!.getAttribute("d")).toBe("M0 0.5L0.5 -0.5Z")
        expect(options.map((o) => o.getAttribute("aria-selected"))).toEqual(["false", "true", "false"])
        // Odd and even cells, counted from the first.
        expect(options.map((o) => o.classList.contains("even"))).toEqual([false, true, false])
        options[2].dispatchEvent(new PointerEvent("pointermove", { bubbles: true }))
        expect(options[2].classList.contains("act")).toBe(true)
        // A press on one option released on another picks the second, as in Makie.
        options[0].dispatchEvent(new PointerEvent("pointerdown", { button: 0, bubbles: true }))
        options[2].dispatchEvent(new PointerEvent("pointerup", { button: 0, bubbles: true }))
        expect(list.hidden).toBe(true)
        expect(input.value).toBe("cherry")
        expect(val(host).pick).toEqual({ layer: "pick", index: 0, payload: 2 })
    })

    it("a menu opens up when there is less room below, or as `direction` says (#429)", () => {
        const { host, script } = setup()
        mount(script, menuManifest({ y: 700 }))
        expect(menuParts(host).box.dataset.direction).toBe("up")
        expect(menuParts(host).box.style.getPropertyValue("--lmax")).toBe(`${(100 * 700) / 40}cqh`)
        const b = setup()
        mount(b.script, menuManifest({ direction: "up" }))
        expect(menuParts(b.host).box.dataset.direction).toBe("up")
    })

    it("a menu is a listbox the keys work: arrows, Enter, Escape and type-ahead (#429)", () => {
        const { host, script } = setup()
        mount(script, menuManifest())
        const { input, list, options } = menuParts(host)
        // ArrowDown opens on the chosen option, and again moves on.
        key(input, "ArrowDown")
        expect(list.hidden).toBe(false)
        expect(input.getAttribute("aria-activedescendant")).toBe(options[1].id)
        key(input, "ArrowDown")
        expect(input.getAttribute("aria-activedescendant")).toBe(options[2].id)
        key(input, "Home")
        expect(input.getAttribute("aria-activedescendant")).toBe(options[0].id)
        key(input, "Enter")
        expect(list.hidden).toBe(true)
        expect(val(host).pick).toEqual({ layer: "pick", index: 0, payload: 0 })
        // Escape closes without a pick.
        key(input, "ArrowUp")
        key(input, "Escape")
        expect(list.hidden).toBe(true)
        expect(val(host).pick).toEqual({ layer: "pick", index: 0, payload: 0 })
        // Typing a letter jumps to the option it starts, ignoring case.
        key(input, "c")
        expect(input.getAttribute("aria-activedescendant")).toBe(options[2].id)
        key(input, " ")
        expect(val(host).pick).toEqual({ layer: "pick", index: 0, payload: 2 })
    })

    it("a searchable menu filters its options by what the reader types, ignoring case (#429)", () => {
        const { host, script } = setup()
        mount(script, menuManifest({ search: "Search...", placeholderColor: "rgba(0,0,0,0.4)" }))
        const { input, list, options } = menuParts(host)
        expect(input.readOnly).toBe(false)
        input.dispatchEvent(new PointerEvent("pointerdown", { button: 0, bubbles: true }))
        expect(input.value).toBe("")
        expect(input.placeholder).toBe("Search...")
        input.value = "AN"
        input.dispatchEvent(new Event("input", { bubbles: true }))
        expect(options.map((o) => o.hidden)).toEqual([true, false, true])
        // The cells showing count odd and even afresh.
        expect(options[1].classList.contains("even")).toBe(false)
        // Enter with no option active closes the list, as Makie's does, and picks nothing.
        key(input, "Enter")
        expect(list.hidden).toBe(true)
        expect(input.value).toBe("Banana")
        expect(val(host).pick).toEqual({ layer: "pick", index: 0, payload: 1 })
        input.dispatchEvent(new PointerEvent("pointerdown", { button: 0, bubbles: true }))
        input.value = "ch"
        input.dispatchEvent(new Event("input", { bubbles: true }))
        key(input, "ArrowDown")
        expect(input.getAttribute("aria-activedescendant")).toBe(options[2].id)
        key(input, "Enter")
        expect(val(host).pick).toEqual({ layer: "pick", index: 0, payload: 2 })
    })

    it("a checkbox draws Makie's square and checkmark on the square alone (#428)", () => {
        const m = controlsManifest()
        m.layers.push({ id: "fine", kind: "control", axis: "", events: ["change"], payloads: [], label: "fine",
            geometry: { control: "checkbox", x: 950, y: 700, w: 40, h: 30, value: false, size: 22, radius: 1.65, stroke: 3,
                color: "rgb(1,1,1)", off: "rgb(2,2,2)", strokeOn: "rgb(3,3,3)", strokeOff: "rgb(4,4,4)",
                markOn: "rgb(5,5,5)", markOff: "rgb(6,6,6)", markSize: 18.7, mark: "M0 0L1 1Z" } })
        m.fields = [...(m.fields ?? []), "fine"]
        m.initial!.fine = { layer: "fine", index: 0, payload: false }
        m.layers.push({ id: "ex", kind: "control", axis: "", events: ["change"], payloads: [], label: "ex",
            geometry: { control: "checkbox", x: 950, y: 750, w: 30, h: 30, value: true, size: 30, markSize: 20, markChar: "x",
                color: "rgb(1,1,1)", off: "rgb(2,2,2)", markOn: "rgb(5,5,5)", markOff: "rgb(6,6,6)" } })
        m.fields = [...(m.fields ?? []), "ex"]
        m.initial!.ex = { layer: "ex", index: 0, payload: true }
        const { host, script } = setup()
        mount(script, m)
        const box = ctl(host, "fine")
        const svg = box.querySelector("svg") as SVGSVGElement
        const rect = box.querySelector("svg rect") as SVGRectElement
        const mark = box.querySelector("svg path") as SVGPathElement
        const input = box.querySelector("input") as HTMLInputElement
        // The square, 22 of the box's 40 × 30, sits in its middle, and the input covers it alone.
        for (const el of [svg, input] as (HTMLElement | SVGElement)[]) {
            expect([el.style.left, el.style.top, el.style.width, el.style.height]).toEqual(["22.5%", `${(50 * 8) / 30}%`, "55%", `${(100 * 22) / 30}%`])
        }
        expect([rect.getAttribute("width"), rect.getAttribute("rx")]).toEqual(["22", "1.65"])
        expect([rect.getAttribute("fill"), rect.getAttribute("stroke"), rect.getAttribute("stroke-width")]).toEqual(["rgb(2,2,2)", "rgb(4,4,4)", "3"])
        expect(mark.getAttribute("d")).toBe("M0 0L1 1Z")
        expect(mark.getAttribute("transform")).toBe("translate(11 11) scale(18.7 -18.7)")
        expect(mark.getAttribute("fill")).toBe("rgb(6,6,6)")
        input.checked = true
        input.dispatchEvent(new Event("change", { bubbles: true }))
        expect(val(host).fine).toEqual({ layer: "fine", index: 0, payload: true })
        expect([rect.getAttribute("fill"), rect.getAttribute("stroke"), mark.getAttribute("fill")]).toEqual(["rgb(1,1,1)", "rgb(3,3,3)", "rgb(5,5,5)"])
        // A character mark is drawn as text, in the mark's colour.
        const text = ctl(host, "ex").querySelector("svg text") as SVGTextElement
        expect([text.textContent, text.getAttribute("font-size"), text.getAttribute("fill")]).toEqual(["x", "20", "rgb(5,5,5)"])
    })

    it("a radio group and a checkbox group pick on the option's whole row, and commit as one field (#592)", () => {
        const opt = (i: number, dx = 0) => ({ x: 100 + dx, y: 700 + 30 * i, w: 120, h: 22, label: `opt ${i}`,
            box: [100 + dx, 702 + 30 * i, 22, 18] as [number, number, number, number] })
        const button = { size: 22, radius: 11, stroke: 3, color: "rgb(1,1,1)", off: "rgb(2,2,2)", strokeOn: "rgb(3,3,3)",
            strokeOff: "rgb(4,4,4)", markOn: "rgb(5,5,5)", markOff: "rgb(6,6,6)", markSize: 10, mark: "M0 0L1 1Z" }
        const m = controlsManifest()
        m.layers.push({ id: "scale", kind: "control", axis: "", events: ["change"], payloads: [], label: "scale",
            geometry: { control: "radiogroup", x: 100, y: 700, w: 120, h: 82, value: 1, button, options: [opt(0), opt(1), opt(2)] } })
        m.layers.push({ id: "series", kind: "control", axis: "", events: ["change"], payloads: [], label: "series",
            geometry: { control: "checkboxgroup", x: 300, y: 700, w: 120, h: 52, value: [true, false], button, options: [opt(0, 200), opt(1, 200)] } })
        m.fields = [...(m.fields ?? []), "scale", "series"]
        m.initial!.scale = { layer: "scale", index: 0, payload: 1 }
        m.initial!.series = { layer: "series", index: 0, payload: [true, false] }
        const { host, script } = setup()
        mount(script, m)
        const group = ctl(host, "scale")
        expect(group.getAttribute("role")).toBe("radiogroup")
        const rows = [...group.querySelectorAll<HTMLLabelElement>(":scope > label.masque-opt")]
        expect(rows.length).toBe(3)
        // Each row is its option's box in the group's, and the button's cell sits in the row.
        expect([rows[2].style.top, rows[2].style.height]).toEqual([`${(100 * 60) / 82}%`, `${(100 * 22) / 82}%`])
        const cell = rows[0].querySelector(".masque-opt-cell") as HTMLElement
        expect([cell.style.top, cell.style.width]).toEqual([`${(100 * 2) / 22}%`, `${(100 * 22) / 120}%`])
        const radios = rows.map((r) => r.querySelector("input") as HTMLInputElement)
        expect(radios.map((r) => [r.type, r.checked, r.getAttribute("aria-label")])).toEqual([["radio", false, "opt 0"], ["radio", true, "opt 1"], ["radio", false, "opt 2"]])
        expect(new Set(radios.map((r) => r.name)).size).toBe(1)
        // A finger reaches past each row, up to half the 8 px gap to the next row.
        expect(rows[0].style.getPropertyValue("--cb")).toBe(`${(100 * 4) / 22}cqh`)
        // A click on the row (its label text, in the picture) chooses it; the others clear.
        rows[2].click()
        expect(val(host).scale).toEqual({ layer: "scale", index: 0, payload: 2 })
        const fills = rows.map((r) => r.querySelector("svg rect")!.getAttribute("fill"))
        expect(fills).toEqual(["rgb(2,2,2)", "rgb(2,2,2)", "rgb(1,1,1)"])
        // A checkbox group sends one Bool per option.
        const boxes = [...ctl(host, "series").querySelectorAll<HTMLLabelElement>("label.masque-opt")]
        expect(ctl(host, "series").getAttribute("role")).toBe("group")
        boxes[1].click()
        expect(val(host).series).toEqual({ layer: "series", index: 0, payload: [true, true] })
        boxes[0].click()
        expect(val(host).series).toEqual({ layer: "series", index: 0, payload: [false, true] })
        // A key in the group marks it, so the ring follows the focus where WebKit's arrow keys
        // drop :focus-visible (#596); a press or the focus leaving the group clears the mark.
        radios[2].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }))
        expect(group.classList.contains("masque-keyed")).toBe(true)
        radios[2].dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: radios[1] }))
        expect(group.classList.contains("masque-keyed")).toBe(true)
        rows[0].dispatchEvent(new Event("pointerdown", { bubbles: true }))
        expect(group.classList.contains("masque-keyed")).toBe(false)
        radios[2].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }))
        radios[2].dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: null }))
        expect(group.classList.contains("masque-keyed")).toBe(false)
    })

    it("a button draws Makie's box and label, and counts its clicks (#431)", () => {
        const m = controlsManifest()
        m.layers.push({ id: "go", kind: "control", axis: "", events: ["change"], payloads: [], label: "go",
            geometry: { control: "button", x: 100, y: 700, w: 200, h: 50, value: 2, caption: "Go", fontsize: 28, radius: 8, stroke: 2,
                strokeColor: "rgb(9,9,9)", colors: ["rgb(1,1,1)", "rgb(2,2,2)", "rgb(3,3,3)"], textColors: ["rgb(4,4,4)", "rgb(5,5,5)", "rgb(6,6,6)"] } })
        m.fields = [...(m.fields ?? []), "go"]
        m.initial!.go = { layer: "go", index: 0, payload: 2 }
        const { host, script } = setup()
        mount(script, m)
        const el = ctl(host, "go").querySelector("button") as HTMLButtonElement
        expect(el.textContent).toBe("Go")
        const v = (name: string) => el.style.getPropertyValue(`--${name}`)
        expect([v("fs"), v("r"), v("sw"), v("sc")]).toEqual(["14cqw", "4cqw", "0.5cqw", "rgb(9,9,9)"])
        expect([v("b0"), v("b1"), v("b2"), v("t0"), v("t2")]).toEqual(["rgb(1,1,1)", "rgb(2,2,2)", "rgb(3,3,3)", "rgb(4,4,4)", "rgb(6,6,6)"])
        el.click()
        expect(val(host).go).toEqual({ layer: "go", index: 0, payload: 3 })
        el.click()
        expect(val(host).go).toEqual({ layer: "go", index: 0, payload: 4 })
    })

    it("a text box stores its text on Enter, checks it as the reader types, and drops refused characters (#433)", () => {
        const m = controlsManifest()
        m.layers.push({ id: "word", kind: "control", axis: "", events: ["change"], payloads: [], label: "word",
            geometry: { control: "textbox", x: 100, y: 700, w: 200, h: 40, value: null, placeholder: "Type…", fontsize: 32, pad: [16, 16, 8, 8],
                radius: 10, stroke: 2, colors: ["rgb(1,1,1)", "rgb(2,2,2)", "rgb(3,3,3)", "rgb(4,4,4)"],
                borders: ["rgb(5,5,5)", "rgb(6,6,6)", "rgb(7,7,7)", "rgb(8,8,8)"], text: "rgb(9,9,9)", placeholderColor: "rgb(10,10,10)",
                cursor: "rgb(11,11,11)", check: { pattern: "\\d+", flags: "" }, allowed: "0123456789x" } })
        m.fields = [...(m.fields ?? []), "word"]
        m.initial!.word = { layer: "word", index: 0, payload: null }
        const { host, script } = setup()
        mount(script, m)
        const el = ctl(host, "word").querySelector("input") as HTMLInputElement
        expect(el.placeholder).toBe("Type…")
        const v = (name: string) => el.style.getPropertyValue(`--${name}`)
        expect([v("fs"), v("pl"), v("pt"), v("r"), v("sw")]).toEqual(["16cqw", "8cqw", "4cqw", "5cqw", "0.5cqw"])
        expect([v("b3"), v("e2"), v("tx"), v("ph"), v("cc")]).toEqual(["rgb(4,4,4)", "rgb(7,7,7)", "rgb(9,9,9)", "rgb(10,10,10)", "rgb(11,11,11)"])
        const type = (text: string) => { el.value = text; el.dispatchEvent(new Event("input", { bubbles: true, composed: true })) }
        const enter = () => el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }))
        // Pluto sends the bond on every `input` the host sees: typing must not reach it, only a
        // commit's own event does.
        let sent = 0
        host.addEventListener("input", () => { sent += 1 })
        // A refused character is dropped; one the check fails turns the box invalid, and Enter
        // stores nothing.
        type("1a2x")
        expect(el.value).toBe("12x")
        expect(el.classList.contains("invalid")).toBe(true)
        enter()
        expect(val(host).word).toEqual({ layer: "word", index: 0, payload: null })
        expect(sent).toBe(0)
        type("12")
        expect(el.classList.contains("invalid")).toBe(false)
        expect(el.classList.contains("unstored")).toBe(true)
        enter()
        expect(val(host).word).toEqual({ layer: "word", index: 0, payload: "12" })
        expect(el.classList.contains("unstored")).toBe(false)
        expect(sent).toBe(1)
    })

    it("a finger's reach past each control stops halfway to the next control or axis (#531)", () => {
        // An axis above the slider, 100 image px up.
        const m = controlsManifest({ transforms: { ax: { viewport: [100, 100, 400, 500] } as unknown as Manifest["transforms"][string] } })
        m.layers.push({ id: "fine", kind: "control", axis: "", events: ["change"], payloads: [], label: "fine",
            geometry: { control: "checkbox", x: 950, y: 700, w: 40, h: 30, value: false, size: 20 } })
        m.fields = [...(m.fields ?? []), "fine"]
        m.initial!.fine = { layer: "fine", index: 0, payload: false }
        const { host, script } = setup()
        mount(script, m)
        const v = (id: string, name: string) => ctl(host, id).style.getPropertyValue(name)
        // The slider: the axis 100 px above, the interval slider 20 px below, the toggle 100 px
        // to the right. Room is half each gap, as a share of the slider's own box.
        expect(v("deg", "--ct")).toBe(`${(100 * 50) / 20}cqh`)
        expect(v("deg", "--cb")).toBe(`${(100 * 10) / 20}cqh`)
        expect(v("deg", "--cr")).toBe(`${(100 * 50) / 400}cqw`)
        // Left, nothing but the figure's edge 100 px away: the whole distance, not half.
        expect(v("deg", "--cl")).toBe(`${(100 * 100) / 400}cqw`)
        expect(v("span", "--ct")).toBe(`${(100 * 10) / 20}cqh`)
        // Below, the figure's bottom edge 40 px away.
        expect(v("span", "--cb")).toBe(`${(100 * 40) / 20}cqh`)
        // The toggle sits between the slider and the menu; nothing above or below it.
        expect(v("show", "--cl")).toBe(`${(100 * 50) / 60}cqw`)
        expect(v("show", "--cr")).toBe(`${(100 * 20) / 60}cqw`)
        expect(v("show", "--ct")).toBe(`${(100 * 700) / 30}cqh`)
        // A menu is a neighbour but doesn't reach itself.
        expect(v("pick", "--cl")).toBe("")
        // A checkbox reaches from its square, 10 px in from its box: 60 px from the menu.
        expect(v("fine", "--ew")).toBe(`${(100 * 20) / 40}cqw`)
        expect(v("fine", "--eh")).toBe(`${(100 * 20) / 30}cqh`)
        expect(v("fine", "--cl")).toBe(`${(100 * 30) / 40}cqw`)
        // Only where some input is coarse, and nothing drawn grows.
        expect(CONTROLS_STYLE).toContain("@media (any-pointer: coarse)")
        expect(reachCaps([0, 0, 10, 10], [[0, 30, 10, 10], [20, 0, 10, 10], [20, 30, 10, 10], [2, 2, 4, 4]])).toEqual({ t: Infinity, b: 10, l: Infinity, r: 5 })
        // A control at the figure's edge reaches no further than the picture.
        expect(reachCaps([0, 5, 10, 10], [], [100, 20])).toEqual({ t: 5, b: 5, l: 0, r: 90 })
    })

    it("a slider grid's rows split the gap between them, and a new frame moves the room with the boxes (#531)", async () => {
        const grid = (dy: number): Manifest["layers"][number] => ({ id: "grid", kind: "control", axis: "", events: ["change"], payloads: [], label: "grid",
            geometry: { control: "slidergrid", x: 100, y: 500, w: 600, h: 100, value: [2, 1], sliders: [
                { control: "slider", x: 200, y: 500, w: 400, h: 20, value: 2, n: 5, horizontal: true },
                { control: "slider", x: 200, y: 530 + dy, w: 400, h: 20, value: 1, n: 5, horizontal: true },
            ] } })
        const m = controlsManifest({ onchange: true })
        m.layers.push(grid(0))
        m.fields = [...(m.fields ?? []), "grid"]
        m.initial!.grid = { layer: "grid", index: 0, payload: [2, 1] }
        const next = controlsManifest({ onchange: true })
        next.layers.push(grid(20))
        const { host, script } = setup()
        mount(script, m, undefined, vi.fn(frame(next)))
        const kids = () => [...ctl(host, "grid").querySelectorAll(".masque-control")] as HTMLElement[]
        expect(kids()[0].style.getPropertyValue("--cb")).toBe(`${(100 * 5) / 20}cqh`)
        expect(kids()[1].style.getPropertyValue("--ct")).toBe(`${(100 * 5) / 20}cqh`)
        const range = kids()[0].querySelector("input") as HTMLInputElement
        range.value = "3"
        range.dispatchEvent(new Event("change", { bubbles: true }))
        await new Promise((r) => setTimeout(r, 0))
        host.querySelector("img")!.dispatchEvent(new Event("load"))
        expect(kids()[1].style.getPropertyValue("--ct")).toBe(`${(100 * 15) / 20}cqh`)
    })

    it("a slider grid draws each slider and its value label, and commits all its values together (#430)", () => {
        const m = controlsManifest()
        m.layers.push({ id: "grid", kind: "control", axis: "", events: ["change"], payloads: [], label: "grid",
            geometry: { control: "slidergrid", x: 100, y: 500, w: 600, h: 100, value: [2, [1, 3]], sliders: [
                { control: "slider", x: 200, y: 500, w: 400, h: 20, value: 2, n: 5, horizontal: true, range: [0, 0.5], name: "freq",
                    valueLabel: { x: 620, y: 500, w: 80, h: 20, fontsize: 28, color: "rgb(7,7,7)", labels: ["0 Hz", "0.5 Hz", "1 Hz", "1.5 Hz", "2 Hz"] } },
                { control: "intervalslider", x: 200, y: 560, w: 400, h: 20, value: [1, 3], n: 4, horizontal: true, range: [1, 1],
                    valueLabel: { x: 620, y: 560, w: 80, h: 20, fontsize: 28, color: "rgb(7,7,7)",
                        pairs: ["p11", "p12", "p13", "p14", "p22", "p23", "p24", "p33", "p34", "p44"] } },
            ] } })
        m.fields = [...(m.fields ?? []), "grid"]
        m.initial!.grid = { layer: "grid", index: 0, payload: [2, [1, 3]] }
        const { host, script } = setup()
        mount(script, m)
        const grid = ctl(host, "grid")
        const kids = [...grid.querySelectorAll(".masque-control")] as HTMLElement[]
        expect(kids.length).toBe(2)
        // Each slider sits in the grid's box at its own place.
        expect(kids[0].style.left).toBe(`${(100 * 100) / 600}%`)
        expect(kids[1].style.top).toBe(`${(100 * 60) / 100}%`)
        const labels = [...grid.querySelectorAll(".masque-vlabel")] as HTMLElement[]
        expect(labels.map((l) => l.textContent)).toEqual(["1 Hz", "p24"])
        // A slider is named by its own label; one without falls back to the field and its place.
        expect(kids[0].querySelector("input")!.getAttribute("aria-label")).toBe("freq")
        expect(kids[1].querySelector("input")!.getAttribute("aria-label")).toBe("grid 2, low")
        expect(labels[0].style.getPropertyValue("--fs")).toBe(`${(100 * 28) / 600}cqw`)
        const range = kids[0].querySelector("input") as HTMLInputElement
        range.value = "4"
        range.dispatchEvent(new Event("input", { bubbles: true }))
        expect(labels[0].textContent).toBe("2 Hz")
        range.dispatchEvent(new Event("change", { bubbles: true }))
        expect(val(host).grid).toEqual({ layer: "grid", index: 0, payload: [4, [1, 3]] })
        const hi = kids[1].querySelectorAll("input")[1] as HTMLInputElement
        hi.value = "2"
        hi.dispatchEvent(new Event("change", { bubbles: true }))
        expect(val(host).grid).toEqual({ layer: "grid", index: 0, payload: [4, [1, 2]] })
        expect(labels[1].textContent).toBe("p23")
    })

    it("a release commits the field; moving alone doesn't", () => {
        const m = controlsManifest()
        const { host, script } = setup()
        mount(script, m)
        let inputs = 0
        host.addEventListener("input", () => { inputs += 1 })
        const range = ctl(host, "deg").querySelector("input") as HTMLInputElement
        range.value = "7"
        range.dispatchEvent(new Event("input", { bubbles: true }))
        expect(range.getAttribute("aria-valuetext")).toBe("3.5")
        expect(val(host).deg).toEqual({ layer: "deg", index: 0, payload: 2 })
        range.dispatchEvent(new Event("change", { bubbles: true }))
        expect(val(host).deg).toEqual({ layer: "deg", index: 0, payload: 7 })
        const toggle = ctl(host, "show").querySelector("input") as HTMLInputElement
        toggle.checked = false
        toggle.dispatchEvent(new Event("change", { bubbles: true }))
        expect(val(host).show).toEqual({ layer: "show", index: 0, payload: false })
        ;(ctl(host, "pick").querySelectorAll("[role=option]")[1] as HTMLElement).click()
        expect(val(host).pick).toEqual({ layer: "pick", index: 0, payload: 1 })
        expect(inputs).toBe(3)
    })

    it("an interval slider sends its two ends in order, whichever knob crossed", () => {
        const m = controlsManifest()
        const { host, script } = setup()
        mount(script, m)
        const [lo] = [...ctl(host, "span").querySelectorAll("input")] as HTMLInputElement[]
        lo.value = "5"
        lo.dispatchEvent(new Event("change", { bubbles: true }))
        expect(val(host).span).toEqual({ layer: "span", index: 0, payload: [4, 5] })
    })

    it("under onchange a moving slider redraws without committing, and its release settles", async () => {
        const m = controlsManifest({ onchange: true, bind: ["deg"] })
        const { host, script } = setup()
        const requestFrame = vi.fn(frame(m))
        mount(script, m, undefined, requestFrame)
        const range = ctl(host, "deg").querySelector("input") as HTMLInputElement
        range.value = "4"
        range.dispatchEvent(new Event("input", { bubbles: true }))
        await Promise.resolve()
        expect(requestFrame).toHaveBeenCalledTimes(1)
        expect(requestFrame.mock.calls[0][0]).toMatchObject({ onchange: true, settle: false, state: { deg: { payload: 4 }, show: { payload: true } } })
        expect(val(host)).toEqual({ deg: { layer: "deg", index: 0, payload: 2 } })
        range.dispatchEvent(new Event("change", { bubbles: true }))
        await new Promise((r) => setTimeout(r, 0))
        expect(val(host)).toEqual({ deg: { layer: "deg", index: 0, payload: 4 } })
        const last = requestFrame.mock.calls[requestFrame.mock.calls.length - 1][0] as Record<string, unknown>
        expect(last).toMatchObject({ onchange: true, settle: true, state: { deg: { payload: 4 } } })
    })

    it("a frame whose range is a plain array keeps the control it replaces the picture under", async () => {
        // A kernel frame decodes the range as a typed array; a docs player's JSON frame doesn't.
        const m = controlsManifest({ onchange: true }, { range: new Float64Array([0, 0.5]) })
        const next = controlsManifest({ onchange: true }, { value: 4 })
        const { host, script } = setup()
        mount(script, m, undefined, vi.fn(frame(next)))
        const range = ctl(host, "deg").querySelector("input") as HTMLInputElement
        range.focus()
        range.value = "4"
        range.dispatchEvent(new Event("change", { bubbles: true }))
        await new Promise((r) => setTimeout(r, 0))
        host.querySelector("img")!.dispatchEvent(new Event("load"))
        expect(host.dataset.masqueGestureFrame).toBeDefined()
        expect(ctl(host, "deg").querySelector("input")).toBe(range)
        expect(range.isConnected).toBe(true)
    })

    it("update_while_dragging = false waits for the release", async () => {
        const m = controlsManifest({ onchange: true }, { settleOnly: true })
        const { host, script } = setup()
        const requestFrame = vi.fn(frame(m))
        mount(script, m, undefined, requestFrame)
        const range = ctl(host, "deg").querySelector("input") as HTMLInputElement
        range.value = "4"
        range.dispatchEvent(new Event("input", { bubbles: true }))
        await Promise.resolve()
        expect(requestFrame).not.toHaveBeenCalled()
    })

    it("a control's pointer and key events never reach the overlay's gestures", () => {
        const m = controlsManifest()
        const { host, script } = setup()
        mount(script, m)
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        const seen: string[] = []
        for (const t of ["pointerdown", "keydown", "wheel"]) surface.addEventListener(t, () => seen.push(t))
        const shadowHost = host.lastElementChild as HTMLElement
        shadowHost.addEventListener("pointerdown", () => seen.push("host"))
        const range = ctl(host, "deg").querySelector("input") as HTMLInputElement
        range.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, composed: true }))
        range.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, composed: true }))
        expect(seen).toEqual([])
    })

    it("a value Pluto restores moves the control", () => {
        const m = controlsManifest()
        const { host, script } = setup()
        mount(script, m)
        ;(host as unknown as { value: unknown }).value = { ...m.initial, deg: { layer: "deg", index: 0, payload: 9 }, show: { layer: "show", index: 0, payload: false } }
        expect((ctl(host, "deg").querySelector("input") as HTMLInputElement).value).toBe("9")
        expect((ctl(host, "show").querySelector("input") as HTMLInputElement).checked).toBe(false)
    })

    it("a frame moves the boxes and keeps the values the reader set", async () => {
        const m = controlsManifest({ onchange: true })
        const moved = controlsManifest({ onchange: true }, { x: 200, value: 6 })
        const { host, img, script } = setup()
        const requestFrame = vi.fn(frame(moved))
        mount(script, m, undefined, requestFrame)
        const range = ctl(host, "deg").querySelector("input") as HTMLInputElement
        range.value = "6"
        range.dispatchEvent(new Event("change", { bubbles: true }))
        await new Promise((r) => setTimeout(r, 0))
        img.dispatchEvent(new Event("load"))
        expect(ctl(host, "deg").style.left).toBe(`${100 * 200 / 1200}%`)
        expect(range.value).toBe("6")
    })

    it("a press on an interval's bar moves the nearer knob; each knob takes its own drag", () => {
        const m = controlsManifest()
        const { host, script } = setup()
        mount(script, m)
        const box = ctl(host, "span")
        // 6 indices over a 220 × 20 px box: the knob is 20 px, so index k sits at 10 + 40k.
        box.getBoundingClientRect = () => ({ left: 0, top: 0, right: 220, bottom: 20, width: 220, height: 20, x: 0, y: 0, toJSON: () => ({}) })
        box.dispatchEvent(new PointerEvent("pointerdown", { clientX: 10, clientY: 10, button: 0, bubbles: true }))
        expect(val(host).span).toEqual({ layer: "span", index: 0, payload: [0, 4] })
        box.dispatchEvent(new PointerEvent("pointerdown", { clientX: 210, clientY: 10, button: 0, bubbles: true }))
        expect(val(host).span).toEqual({ layer: "span", index: 0, payload: [0, 5] })
        // Only the thumbs take the pointer, so the low knob isn't under the high input.
        expect(CONTROLS_STYLE).toMatch(/\.masque-interval \.masque-range \{ pointer-events: none; \}/)
        expect(CONTROLS_STYLE).toMatch(/\.masque-interval \.masque-range::-webkit-slider-thumb \{ pointer-events: auto; \}/)
    })

    it("when onchange changes a menu's options, the menu is built again and the field takes the author's value", async () => {
        const m = controlsManifest({ onchange: true })
        const after = controlsManifest({ onchange: true })
        after.layers = after.layers.map((l): HitLayer => l.id === "pick" ? { ...l, geometry: { ...(l.geometry as ControlGeometry), labels: ["kale", "leek"], value: -1 } }
            : l.id === "show" ? { ...l, geometry: { ...(l.geometry as ControlGeometry), value: false } } : l)
        const { host, img, script } = setup()
        const requestFrame = vi.fn(frame(after))
        mount(script, m, undefined, requestFrame)
        const toggle = ctl(host, "show").querySelector("input") as HTMLInputElement
        toggle.checked = false
        toggle.dispatchEvent(new Event("change", { bubbles: true }))
        await new Promise((r) => setTimeout(r, 0))
        img.dispatchEvent(new Event("load"))
        const box = ctl(host, "pick")
        expect([...box.querySelectorAll("[role=option]")].map((o) => o.textContent)).toEqual(["kale", "leek"])
        expect((box.querySelector("input") as HTMLInputElement).value).toBe("Select...")
        expect(val(host).pick).toEqual({ layer: "pick", index: 0, payload: -1 })
        // The toggle the reader clicked keeps its value; the frame echoes it.
        expect(val(host).show).toEqual({ layer: "show", index: 0, payload: false })
    })

    it("a late frame doesn't pull back a control the reader has moved since", async () => {
        const m = controlsManifest({ onchange: true })
        const { host, img, script } = setup()
        let release!: () => void
        const requestFrame = vi.fn(async () => {
            await new Promise<void>((r) => { release = r })
            return { png: new Uint8Array([1, 2, 3]), manifest: controlsManifest({ onchange: true }, { value: 4 }) }
        })
        mount(script, m, undefined, requestFrame)
        const range = ctl(host, "deg").querySelector("input") as HTMLInputElement
        range.value = "4"
        range.dispatchEvent(new Event("input", { bubbles: true }))
        await Promise.resolve()
        range.value = "8"
        range.dispatchEvent(new Event("input", { bubbles: true }))
        release()
        await new Promise((r) => setTimeout(r, 0))
        img.dispatchEvent(new Event("load"))
        expect(range.value).toBe("8")
    })

    it("cleanup takes the controls down", () => {
        const m = controlsManifest()
        const { host, script } = setup()
        const { cleanup } = mount(script, m)
        const shadow = shadowOf(host)
        expect(shadow.querySelector(".masque-controls")).not.toBeNull()
        cleanup()
        expect(shadow.querySelector(".masque-controls")).toBeNull()
    })
})

describe("a grid pick is inset or centred by its own size, not the grid's smallest cell (#463)", () => {
    // A 40×10 grid of 6 px cells over a 240×60 image px plot, scaling 1, so every cell is
    // narrower than the 12 px an area needs for an inset halo.
    const n = 40, m = 10, w = 6
    const grid = (runs: number[], xedges = Array.from({ length: n + 1 }, (_, k) => w * k)): Manifest => ({
        width: 240, height: 60, scaling: 1,
        transforms: { ax1: { xlims: [0, n], ylims: [0, m], xscale: "identity", yscale: "identity",
            viewport: [0, 0, 240, 60], xreversed: false, yreversed: false } },
        fields: ["cells"],
        initial: { cells: { runs } },
        layers: [{ id: "cells", kind: "grid", axis: "ax1", events: ["click", "hover"], payloads: [], many: true,
            geometry: { xedges, yedges: Array.from({ length: m + 1 }, (_, k) => w * k), ncols: n, nrows: m } }],
    })
    const align = (man: Manifest): string => {
        const { host, script } = setup()
        mount(script, man)
        const halo = edgeSelGroup(shadowOf(host)).firstElementChild as SVGElement
        return ["in", "mid"].find((a) => halo.classList.contains(`masque-halo-${a}`))!
    }

    it("a large region of small cells is inset", () => {
        // Rows 2..5, columns 4..13: 60 × 24 image px.
        expect(align(grid([2, 4, 10, 3, 4, 10, 4, 4, 10, 5, 4, 10]))).toBe("in")
        // The same block with a one-cell bump above it, and a ragged blob: each holds a square
        // of 2 × 2 cells or more, so its ragged edge doesn't make it thin.
        expect(align(grid([1, 8, 1, 2, 4, 10, 3, 4, 10, 4, 4, 10, 5, 4, 10]))).toBe("in")
        expect(align(grid([2, 6, 3, 3, 4, 6, 4, 5, 7, 5, 7, 2]))).toBe("in")
    })

    it("a pick with any piece narrower than 12 px is centred", () => {
        expect(align(grid([3, 4, 1]))).toBe("mid") // one 6 px cell
        expect(align(grid([3, 0, 40]))).toBe("mid") // a whole row: 240 × 6
        expect(align(grid([3, 4, 1, 7, 30, 1]))).toBe("mid") // two lone cells far apart
        // An L of one-cell-wide arms: column 4 down rows 2..7, then row 7 out to column 13.
        expect(align(grid([2, 4, 1, 3, 4, 1, 4, 4, 1, 5, 4, 1, 6, 4, 1, 7, 4, 10]))).toBe("mid")
        // A wide block and a lone cell apart from it: one outline, as wide as its narrowest piece.
        expect(align(grid([2, 4, 10, 3, 4, 10, 4, 4, 10, 5, 4, 10, 8, 30, 1]))).toBe("mid")
    })

    it("one thin cell elsewhere on the grid leaves a large cell inset", () => {
        // Column 0 is 2 px wide; the rest 6 px. Picks two rows of three columns: 18 × 12.
        const xedges = [0, 2, ...Array.from({ length: n - 1 }, (_, k) => 2 + w * (k + 1))]
        expect(align(grid([1, 5, 3, 2, 5, 3], xedges))).toBe("in")
        expect(align(grid([1, 0, 1, 2, 0, 1], xedges))).toBe("mid") // the thin column itself
    })
})

// #559: an inset axis with its own view sits inside its parent's. The pointer over the inset
// drives the inset's view, by wheel, by drag and by Shift+drag; outside it, the parent's.
describe("nested views", () => {
    const nested = (): Manifest => ({
        width: 1200, height: 800, scaling: 2,
        transforms: {
            outer: { xlims: [0, 10], ylims: [0, 100], xscale: "identity", yscale: "identity",
                viewport: [0, 0, 1200, 800], xreversed: false, yreversed: false },
            inset: { xlims: [0, 1], ylims: [0, 1], xscale: "identity", yscale: "identity",
                viewport: [500, 300, 300, 200], xreversed: false, yreversed: false },
        },
        // The parent is listed first, as Makie lists the axes it was given.
        layers: [
            { id: "vout", kind: "view", axis: "outer", events: ["drag"], payloads: [],
                geometry: { x: 0, y: 0, w: 1200, h: 800, mode: "pan" } },
            { id: "vin", kind: "view", axis: "inset", events: ["drag"], payloads: [],
                geometry: { x: 500, y: 300, w: 300, h: 200, mode: "pan" } },
        ],
    })
    const wheel = (surface: HTMLElement, x: number, y: number) => {
        const ev = new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: -120 })
        Object.defineProperty(ev, "ctrlKey", { value: true })
        Object.defineProperty(ev, "clientX", { value: x })
        Object.defineProperty(ev, "clientY", { value: y })
        surface.dispatchEvent(ev)
    }
    const drag = (surface: HTMLElement, x: number, y: number, shiftKey = false) => {
        surface.dispatchEvent(new PointerEvent("pointerdown", { clientX: x, clientY: y, shiftKey, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointermove", { clientX: x + 20, clientY: y + 10, shiftKey, bubbles: true }))
        surface.dispatchEvent(new PointerEvent("pointerup", { clientX: x + 20, clientY: y + 10, shiftKey, bubbles: true }))
    }
    // Each frame's picture loads (happy-dom never fires the load itself).
    const landFrames = async (a: { host: HTMLElement; img: HTMLImageElement }) => {
        for (let i = 0; i < 10 && a.host.dataset.masquePhoto; i++) {
            a.img.dispatchEvent(new Event("load"))
            for (let k = 0; k < 10; k++) await Promise.resolve()
        }
    }
    const mounted = () => {
        const { host, img, script } = setup()
        const requestFrame = vi.fn(async () => ({ png: new Uint8Array([1]), manifest: nested() }))
        mount(script, nested(), undefined, requestFrame)
        // display scale 1200/600 = 2: client (300, 200) is image (600, 400), inside the inset
        img.getBoundingClientRect = () =>
            ({ left: 0, top: 0, width: 600, height: 400, right: 600, bottom: 400, x: 0, y: 0, toJSON() {} }) as DOMRect
        const surface = shadowOf(host).querySelector(".surface") as HTMLElement
        const calls = () => requestFrame.mock.calls.map((c) => (c as unknown[])[0] as { id: string; settle?: boolean })
        const ids = () => calls().map((c) => c.id)
        return { surface, ids, calls, host, img }
    }

    it("a wheel over the inset zooms the inset, and outside it the parent", async () => {
        const a = mounted()
        wheel(a.surface, 300, 200)
        await Promise.resolve()
        expect(a.ids()[0]).toBe("vin")
        const b = mounted()
        wheel(b.surface, 100, 100)
        await Promise.resolve()
        expect(b.ids()[0]).toBe("vout")
    })

    it("a wheel gesture that drifts onto the inset keeps zooming the parent", async () => {
        vi.useFakeTimers()
        try {
            const a = mounted()
            wheel(a.surface, 100, 100)
            wheel(a.surface, 100, 100)
            wheel(a.surface, 300, 200) // over the inset, inside the idle window
            await vi.advanceTimersByTimeAsync(2000)
            expect(a.ids().length).toBeGreaterThan(0)
            expect(new Set(a.ids())).toEqual(new Set(["vout"]))
            const settles = a.calls().filter((i) => i.settle === true)
            expect(settles).toHaveLength(1)
            await landFrames(a)
            // Once that gesture has settled, a new one over the inset is the inset's.
            wheel(a.surface, 300, 200)
            await vi.advanceTimersByTimeAsync(2000)
            expect(a.ids()[a.ids().length - 1]).toBe("vin")
        } finally {
            vi.useRealTimers()
        }
    })

    it("a pan on the inset waits while the parent's preview is still on screen", async () => {
        const a = mounted()
        drag(a.surface, 100, 100) // the parent: its frame arrives but its picture hasn't loaded
        for (let i = 0; i < 20; i++) await Promise.resolve()
        expect(a.host.dataset.masquePhoto).not.toBe("")
        drag(a.surface, 300, 200) // the inset, still under the parent's photograph
        wheel(a.surface, 300, 200) // nor does a zoom start there
        for (let i = 0; i < 20; i++) await Promise.resolve()
        expect(new Set(a.ids())).toEqual(new Set(["vout"]))
        // Once the parent's picture is in, the inset pans from its own place.
        await landFrames(a)
        expect(a.host.dataset.masquePhoto).toBe("")
        drag(a.surface, 300, 200)
        for (let i = 0; i < 20; i++) await Promise.resolve()
        const pan = a.calls().filter((c) => c.id === "vin")
        expect(pan.length).toBeGreaterThan(0)
        // A 20 px drag across the inset's 300 px, a third of a unit wide... in image px: 40 of 300.
        const last = pan[pan.length - 1] as unknown as { xmin: number; xmax: number }
        expect(last.xmax - last.xmin).toBeCloseTo(1)
        expect(last.xmin).toBeCloseTo(-40 / 300)
    })

    it("a drag over the inset pans the inset, and outside it the parent", async () => {
        for (const shift of [false, true]) {
            const a = mounted()
            drag(a.surface, 300, 200, shift)
            await Promise.resolve()
            expect(a.ids().length).toBeGreaterThan(0)
            expect(new Set(a.ids())).toEqual(new Set(["vin"]))
            const b = mounted()
            drag(b.surface, 100, 100, shift)
            await Promise.resolve()
            expect(new Set(b.ids())).toEqual(new Set(["vout"]))
        }
    })
})
