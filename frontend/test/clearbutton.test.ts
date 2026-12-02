// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from "vitest"
import { mount } from "../src/overlay"
import { clearTargets, clearWidth, placeClear, UNDO_MS, CLEAR_STYLE } from "../src/clearbutton"
import { boxBreadth, cornerLength, INSET, PAN_GAP, VB_IDLE_OPACITY } from "../src/viewbuttons"
import type { AxisTransform, HitLayer, Manifest } from "../src/types"
import { withFields } from "./fields"

// The Clear button (#681).

const tf = (viewport: [number, number, number, number]): AxisTransform => ({
    xlims: [0, 10], ylims: [0, 100], xscale: "identity", yscale: "identity",
    viewport, xreversed: false, yreversed: false,
})
// Three marks at CSS (50, 50), (100, 50), (150, 50) on a 1200×800 picture shown at 600×400.
const pts = (extra: Partial<HitLayer> = {}): HitLayer => ({
    id: "pts", kind: "circles", geometry: [100, 100, 10, 200, 100, 10, 300, 100, 10] as never,
    payloads: [{ v: 1 }, { v: 2 }, { v: 3 }], axis: "ax1", events: ["click", "hover"], many: true, ...extra,
})
const view = (rect: [number, number, number, number]): HitLayer =>
    ({ id: "view", kind: "view", axis: "ax1", events: ["drag"], payloads: [], geometry: { x: rect[0], y: rect[1], w: rect[2], h: rect[3], mode: "pan" } as never })
const manifestOf = (opts: { many?: boolean; withView?: boolean; rect?: [number, number, number, number] } = {}): Manifest => {
    const rect = opts.rect ?? [0, 0, 1200, 800]
    const layers: HitLayer[] = [pts(opts.many === false ? { many: undefined } : {})]
    if (opts.withView) layers.push(view(rect))
    return { width: 1200, height: 800, scaling: 2, transforms: { ax1: tf(rect) }, layers }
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
    const requestFrame = vi.fn(async () => ({ scene: {}, pxPerUnit: 1, width: 600, height: 400, manifest }))
    mount(script, withFields(manifest), undefined, live ? requestFrame as never : undefined)
    const shadow = (host.lastElementChild as HTMLElement).shadowRoot!
    const surface = shadow.querySelector(".surface") as HTMLElement
    const box = shadow.querySelector(".masque-clr") as HTMLElement | null
    const btn = box?.querySelector("button") as HTMLButtonElement | null
    const value = () => (host as unknown as { value: Record<string, unknown> }).value
    const picks = () => ((value().pts as { items?: unknown[] } | null)?.items ?? []).length
    const click = (x: number, y: number, extra: MouseEventInit = {}) =>
        surface.dispatchEvent(new MouseEvent("click", { clientX: x, clientY: y, bubbles: true, cancelable: true, ...extra }))
    return { host, shadow, surface, box, btn, value, picks, click }
}
const pointer = (el: HTMLElement, type: string, x: number, y: number, pointerType = "mouse") =>
    el.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true, pointerId: 1, pointerType }))

afterEach(() => { vi.useRealTimers() })

describe("which plots get a Clear button", () => {
    it("a plot with a select = :many field the value carries; not a :one plot, a legend or a box's target", () => {
        expect(clearTargets(withFields(manifestOf())).map((t) => t.key)).toEqual(["ax1"])
        expect(clearTargets(withFields(manifestOf({ many: false })))).toEqual([])
        const legend: Manifest = withFields({ ...manifestOf(), layers: [pts({ bond: "legend" })] })
        expect(clearTargets(legend)).toEqual([])
        const brush: Manifest = withFields({ ...manifestOf(), layers: [pts({ brush: "elements" })] })
        expect(clearTargets(brush)).toEqual([])
    })

    it("twin axes on one viewport share one button that clears both", () => {
        const m: Manifest = withFields({
            width: 1200, height: 800, scaling: 2, transforms: { ax1: tf([0, 0, 1200, 800]), ax2: tf([0, 0, 1200, 800]) },
            layers: [pts(), pts({ id: "pts2", axis: "ax2" })],
        })
        const t = clearTargets(m)
        expect(t).toHaveLength(1)
        expect(t[0].axes).toEqual(["ax1", "ax2"])
        expect(t[0].fields).toEqual(["pts", "pts2"])
    })
})

describe("where it goes", () => {
    const K = 2
    it("alone, the first free corner; beside the view buttons when the plot has them", () => {
        const m = withFields(manifestOf())
        const t = clearTargets(m)[0]
        expect(placeClear(m, t, K, false, null)).toEqual({ corner: "tr", size: 24, dx: 0, dy: 0 })
        // Beside a stack at the top right, toward the middle, level with its top: not past its
        // far end, which keeps room for reset.
        const stack = { corner: "tr" as const, row: false, size: 24, length: cornerLength(24, 3, false) }
        expect(placeClear(m, t, K, false, stack)).toEqual({ corner: "tr", size: 24, dx: boxBreadth(24) + PAN_GAP, dy: 0 })
        // Below a row.
        const row = { ...stack, row: true }
        expect(placeClear(m, t, K, false, row)).toEqual({ corner: "tr", size: 24, dx: 0, dy: boxBreadth(24) + PAN_GAP })
    })

    it("a plot too short to put it below a row of view buttons gets another corner", () => {
        // 60 CSS px tall: the row's 26 px, the gap, the button's 26 px and the insets run past it.
        const m = withFields(manifestOf({ rect: [0, 0, 1200, 120] }))
        const t = clearTargets(m)[0]
        const row = { corner: "tr" as const, row: true, size: 24, length: cornerLength(24, 3, false) }
        expect(INSET + boxBreadth(24) + PAN_GAP + boxBreadth(24) + INSET).toBeGreaterThan(60)
        expect(placeClear(m, t, K, false, row)?.corner).toBe("tl")
    })

    it("on touch 44 px tall when it fits; none on a tiny plot", () => {
        const m = withFields(manifestOf())
        const t = clearTargets(m)[0]
        expect(placeClear(m, t, K, true, null)?.size).toBe(44)
        expect(clearWidth(44)).toBeGreaterThan(clearWidth(24))
        const tiny = withFields(manifestOf({ rect: [0, 0, 100, 40] }))
        expect(placeClear(tiny, clearTargets(tiny)[0], K, false, null)).toBeNull()
    })
})

describe("the Clear button on a widget", () => {
    it("shows only while the plot holds picks and the pointer is over it", () => {
        const { surface, box, click, picks } = setup(manifestOf())
        expect(box).not.toBeNull()
        pointer(surface, "pointermove", 300, 200)
        expect(box!.classList.contains("show")).toBe(false)
        click(50, 50)
        click(100, 50)
        expect(picks()).toBe(2)
        expect(box!.classList.contains("show")).toBe(true)
        expect(box!.classList.contains("full")).toBe(false)
        pointer(surface, "pointerleave", 700, 200)
        expect(box!.classList.contains("show")).toBe(false)
    })

    it("a press clears the picks as one step, then reads Undo, which puts them back", () => {
        const { surface, btn, box, click, picks } = setup(manifestOf())
        click(50, 50); click(100, 50); click(150, 50)
        pointer(surface, "pointermove", 300, 200)
        expect(btn!.textContent).toBe("Clear")
        btn!.click()
        expect(picks()).toBe(0)
        expect(btn!.textContent).toBe("Undo")
        expect(btn!.getAttribute("aria-label")).toBe("Undo clear")
        // Undo stays up, at full strength, even with the pointer gone.
        pointer(surface, "pointerleave", 700, 200)
        expect(box!.classList.contains("show")).toBe(true)
        expect(box!.classList.contains("full")).toBe(true)
        btn!.click()
        expect(picks()).toBe(3)
        expect(btn!.textContent).toBe("Clear")
        expect(box!.classList.contains("show")).toBe(false)
    })

    it("Undo goes back to Clear after a few seconds, and goes at once when another pick comes first", () => {
        vi.useFakeTimers()
        const { surface, btn, click, picks } = setup(manifestOf())
        click(50, 50); click(100, 50)
        pointer(surface, "pointermove", 300, 200)
        btn!.click()
        expect(btn!.textContent).toBe("Undo")
        vi.advanceTimersByTime(UNDO_MS + 10)
        expect(btn!.textContent).toBe("Clear")
        // A new pick makes the clear's Undo stale: pressing now would undo the pick, so it goes.
        click(50, 50); click(100, 50)
        btn!.click()
        expect(btn!.textContent).toBe("Undo")
        click(150, 50)
        expect(btn!.textContent).toBe("Clear")
        expect(picks()).toBe(1)
    })

    it("a press is not a click on the plot: nothing picked or cleared beyond the button's own", () => {
        const { host, surface, box, btn, click, picks } = setup(manifestOf())
        click(50, 50)
        pointer(surface, "pointermove", 300, 200)
        const seen: string[] = []
        for (const t of ["pointerdown", "pointerup", "mousedown", "click", "dblclick"]) host.addEventListener(t, () => seen.push(t))
        for (const t of ["pointerdown", "pointerup"]) btn!.dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true, composed: true }))
        btn!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, composed: true }))
        btn!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, composed: true }))
        expect(seen).toEqual([])
        expect(picks()).toBe(1)
        expect(box!.classList.contains("show")).toBe(true)
    })

    it("after a touch on the plot it shows at full strength, and a touch outside puts it away", () => {
        const { surface, box, click } = setup(manifestOf())
        click(50, 50)
        pointer(surface, "pointerdown", 300, 200, "touch")
        pointer(surface, "pointerup", 300, 200, "touch")
        pointer(surface, "pointerleave", 300, 200, "touch")
        expect(box!.classList.contains("show")).toBe(true)
        expect(box!.classList.contains("full")).toBe(true)
        document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, composed: true, pointerType: "touch" }))
        expect(box!.classList.contains("show")).toBe(false)
    })

    it("sits beside the view buttons' stack, level with its top", () => {
        const { shadow } = setup(manifestOf({ withView: true }))
        const vb = shadow.querySelector(".masque-vb") as HTMLElement
        const box = shadow.querySelector(".masque-clr") as HTMLElement
        expect(vb.dataset.corner).toBe("tr")
        expect(box.dataset.corner).toBe("tr")
        expect(box.style.top).toBe(`calc(0% + ${INSET}px)`)
        expect(box.style.left).toContain(`${INSET + boxBreadth(24) + PAN_GAP + clearWidth(24)}px`)
    })

    it("a select = :many grid: a cell picked shows it, and a press clears the cells", () => {
        const grid: HitLayer = {
            id: "cells", kind: "grid", axis: "ax1", events: ["click", "hover"], payloads: [], many: true,
            geometry: { xedges: [0, 600, 1200], yedges: [0, 400, 800], ncols: 2, nrows: 2 } as never,
        }
        const { host, shadow, surface, click } = setup({ ...manifestOf(), layers: [grid] })
        const box = shadow.querySelector(".masque-clr") as HTMLElement
        const btn = box.querySelector("button") as HTMLButtonElement
        click(100, 100)
        const runs = () => ((host as unknown as { value: Record<string, { runs?: unknown[] }> }).value.cells?.runs ?? []).length
        expect(runs()).toBeGreaterThan(0)
        pointer(surface, "pointermove", 300, 200)
        expect(box.classList.contains("show")).toBe(true)
        btn.click()
        expect(runs()).toBe(0)
        expect(btn.textContent).toBe("Undo")
    })

    it("keyboard focus on the figure shows it at full strength; a pointer's focus does not", () => {
        const { surface, box, click } = setup(manifestOf())
        click(50, 50)
        surface.classList.add("pointer-focus")
        surface.dispatchEvent(new FocusEvent("focusin", { bubbles: true, composed: true }))
        expect(box!.classList.contains("show")).toBe(false)
        surface.classList.remove("pointer-focus")
        surface.dispatchEvent(new FocusEvent("focusin", { bubbles: true, composed: true }))
        expect(box!.classList.contains("show")).toBe(true)
        expect(box!.classList.contains("full")).toBe(true)
        surface.dispatchEvent(new FocusEvent("focusout", { bubbles: true, composed: true }))
        expect(box!.classList.contains("show")).toBe(false)
    })

    it("a wheel over it is the plot's, and the pointer leaving it for the page hides it", () => {
        const { surface, box, click } = setup(manifestOf())
        click(50, 50)
        pointer(surface, "pointermove", 300, 200)
        const seen: WheelEvent[] = []
        surface.addEventListener("wheel", (e) => seen.push(e as WheelEvent))
        box!.dispatchEvent(new WheelEvent("wheel", { deltaY: 40, ctrlKey: true, bubbles: true, cancelable: true }))
        expect(seen).toHaveLength(1)
        expect(box!.classList.contains("show")).toBe(true)
        box!.dispatchEvent(new PointerEvent("pointerleave", { pointerType: "mouse", relatedTarget: document.body }))
        expect(box!.classList.contains("show")).toBe(false)
    })

    it("a modifier held for Cmd/Ctrl-click, or Cmd/Ctrl+Z after a click, is not keyboard use", () => {
        const { surface, box, click } = setup(manifestOf())
        click(50, 50)
        // As a press on the plot leaves it: focused, marked as a pointer's focus.
        surface.classList.add("pointer-focus")
        surface.focus()
        const key = (k: string, extra: KeyboardEventInit = {}) =>
            surface.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...extra }))
        for (const k of ["Meta", "Control", "Shift"]) key(k)
        expect(box!.classList.contains("show")).toBe(false)
        key("z", { metaKey: true })
        key("z", { ctrlKey: true })
        expect(box!.classList.contains("show")).toBe(false)
        // Ctrl+Z undid the pick (off a Mac); pick again for the plain key below.
        click(50, 50)
        expect(box!.classList.contains("show")).toBe(false)
        // A plain key is keyboard use: the button shows at full strength.
        key("ArrowRight")
        expect(box!.classList.contains("show")).toBe(true)
        expect(box!.classList.contains("full")).toBe(true)
    })

    it("works without a live channel, as Escape does", () => {
        const { surface, btn, click, picks } = setup(manifestOf(), false)
        click(50, 50)
        pointer(surface, "pointermove", 300, 200)
        btn!.click()
        expect(picks()).toBe(0)
    })

    it("the stylesheet: the view buttons' idle opacity and press tint", () => {
        expect(CLEAR_STYLE).toContain(`.masque-clr.show { opacity: ${VB_IDLE_OPACITY};`)
        expect(CLEAR_STYLE).toContain(".masque-clr.show:hover, .masque-clr.show.full { opacity: 1; }")
        expect(CLEAR_STYLE).toContain(".masque-clr button:active { background: color-mix(in srgb, var(--masque-tip-bg-resolved), var(--masque-tip-color-resolved) 20%); }")
    })
})
