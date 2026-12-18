import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { Plat } from "../Plat"
import { BUILTIN_NODE_TYPES, imageBackingSize, MAX_IMAGE_BACKING_EDGE } from "../nodes"
import type { ImageNode, PlatDoc, PlatHost } from "../index"

afterEach(cleanup)

function setNaturalSize(img: HTMLImageElement, w: number, h: number, complete = true) {
  Object.defineProperty(img, "naturalWidth", { value: w, configurable: true })
  Object.defineProperty(img, "naturalHeight", { value: h, configurable: true })
  Object.defineProperty(img, "complete", { value: complete, configurable: true })
}

describe("imageBackingSize", () => {
  it("returns natural dimensions when source exceeds the node box", () => {
    expect(imageBackingSize(582, 1300, 240, 536)).toEqual({ w: 582, h: 1300 })
  })

  it("returns null when source fits inside the node box or is unknown", () => {
    expect(imageBackingSize(240, 536, 240, 536)).toBeNull()
    expect(imageBackingSize(120, 200, 240, 536)).toBeNull()
    expect(imageBackingSize(0, 0, 240, 536)).toBeNull()
    expect(imageBackingSize(NaN, 100, 240, 536)).toBeNull()
  })

  it("caps oversized images at MAX_IMAGE_BACKING_EDGE preserving aspect", () => {
    const res = imageBackingSize(8192, 4096, 400, 200)
    expect(res).toEqual({ w: MAX_IMAGE_BACKING_EDGE, h: MAX_IMAGE_BACKING_EDGE / 2 })
  })

  it("never shrinks either axis below the node box on extreme aspect ratios", () => {
    expect(imageBackingSize(8192, 100, 400, 200)).toEqual({
      w: MAX_IMAGE_BACKING_EDGE,
      h: 200,
    })
  })
})

describe("ImageContent rendering", () => {
  const imageDoc = (src: string, w = 240, h = 536): PlatDoc => ({
    format: "plat",
    version: 1,
    nodes: [
      {
        id: "img1",
        type: "image",
        x: 0,
        y: 0,
        w,
        h,
        index: "a0",
        src,
        name: "phone-shot",
      },
    ],
  })

  it("promotes <img> with translateZ(0) and scales down from native pixels on load", async () => {
    const host: PlatHost = { loadDoc: async () => imageDoc("/assets/shot.png") }
    render(<Plat host={host} readOnly />)

    const img = (await screen.findByAltText("phone-shot")) as HTMLImageElement
    // Before load: fills wrapper and stays composited with no border-radius on <img> itself.
    expect(img.style.width).toBe("100%")
    expect(img.style.height).toBe("100%")
    expect(img.style.transform).toBe("translateZ(0)")
    expect(img.style.borderRadius).toBe("")
    expect(img.style.maxWidth).toBe("none")
    expect(img.style.maxHeight).toBe("none")

    // After load with 582x1300 natural size inside a 240x536 box:
    setNaturalSize(img, 582, 1300)
    fireEvent.load(img)

    expect(img.style.width).toBe("582px")
    expect(img.style.height).toBe("1300px")
    expect(img.style.transformOrigin).toBe("0 0")
    expect(img.style.transform).toBe(`scale(${240 / 582}, ${536 / 1300}) translateZ(0)`)
    expect(img.parentElement?.style.overflow).toBe("hidden")
    expect(img.parentElement?.style.borderRadius).toBe("2px")
  })

  it("keeps 100% sizing when the image is no larger than the node box", async () => {
    const host: PlatHost = { loadDoc: async () => imageDoc("/assets/small.png", 400, 300) }
    render(<Plat host={host} readOnly />)

    const img = (await screen.findByAltText("phone-shot")) as HTMLImageElement
    setNaturalSize(img, 200, 150)
    fireEvent.load(img)

    expect(img.style.width).toBe("100%")
    expect(img.style.height).toBe("100%")
    expect(img.style.transform).toBe("translateZ(0)")
  })

  it("recalculates scale on resize and drops stale dimensions when src changes", () => {
    const ImageRenderer = BUILTIN_NODE_TYPES.find((t) => t.type === "image")!.render
    const baseNode: ImageNode = {
      id: "img1",
      type: "image",
      x: 0,
      y: 0,
      w: 240,
      h: 536,
      index: "a0",
      src: "/assets/shot-a.png",
      name: "phone-shot",
    }
    const { rerender } = render(<ImageRenderer node={baseNode} readOnly />)

    const img = screen.getByAltText("phone-shot") as HTMLImageElement
    setNaturalSize(img, 582, 1300)
    fireEvent.load(img)
    expect(img.style.width).toBe("582px")

    // Resizing node up past native dimensions drops the scale-down transform.
    rerender(<ImageRenderer node={{ ...baseNode, w: 600, h: 1400 }} readOnly />)
    expect(img.style.width).toBe("100%")
    expect(img.style.transform).toBe("translateZ(0)")

    // Shrinking back restores native backing; swapping src clears stale dims until load.
    rerender(<ImageRenderer node={{ ...baseNode, w: 240, h: 536 }} readOnly />)
    expect(img.style.width).toBe("582px")

    setNaturalSize(img, 0, 0, false)
    rerender(<ImageRenderer node={{ ...baseNode, src: "/assets/shot-b.png" }} readOnly />)
    expect(img.style.width).toBe("100%")
    expect(img.style.transform).toBe("translateZ(0)")
  })
})
