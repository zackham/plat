import { useLayoutEffect, useRef, useState } from "react"
import type { AnyNode, ImageNode, TextNode, LinkNode } from "../types"
import type { PlatNodeType } from "../nodeTypes"
import { MeasureContent } from "./MeasureNode"
import { VideoContent } from "./VideoNode"

export interface NodeContentProps {
  node: AnyNode
  readOnly: boolean
}

// Cap synthetic backing dimensions so huge images cannot bloat GPU memory when
// an engine falls back to painting the img into its own layer.
export const MAX_IMAGE_BACKING_EDGE = 4096

export function imageBackingSize(
  naturalW: number,
  naturalH: number,
  boxW: number,
  boxH: number,
): { w: number; h: number } | null {
  if (
    !Number.isFinite(naturalW) ||
    !Number.isFinite(naturalH) ||
    naturalW <= 0 ||
    naturalH <= 0 ||
    !Number.isFinite(boxW) ||
    !Number.isFinite(boxH) ||
    boxW <= 0 ||
    boxH <= 0
  ) {
    return null
  }
  if (naturalW <= boxW && naturalH <= boxH) return null
  const maxEdge = Math.max(naturalW, naturalH)
  const cap = maxEdge > MAX_IMAGE_BACKING_EDGE ? MAX_IMAGE_BACKING_EDGE / maxEdge : 1
  const w = Math.max(boxW, Math.round(naturalW * cap))
  const h = Math.max(boxH, Math.round(naturalH * cap))
  if (w <= boxW && h <= boxH) return null
  return { w, h }
}

function ImageContent({ node }: NodeContentProps) {
  const n = node as ImageNode
  const imgRef = useRef<HTMLImageElement | null>(null)
  const [nat, setNat] = useState<{ src: string; w: number; h: number } | null>(null)

  const recordNat = (src: string, w: number, h: number) => {
    if (w > 0 && h > 0) {
      setNat((prev) =>
        prev && prev.src === src && prev.w === w && prev.h === h ? prev : { src, w, h },
      )
    }
  }

  // Pick up cached images whose load completed before mount, and drop stale
  // dimensions whenever src changes.
  useLayoutEffect(() => {
    const el = imgRef.current
    if (el && el.complete && el.naturalWidth > 0 && el.naturalHeight > 0) {
      recordNat(n.src, el.naturalWidth, el.naturalHeight)
    } else {
      setNat((prev) => (prev && prev.src === n.src ? prev : null))
    }
  }, [n.src])

  const activeNat = nat && nat.src === n.src ? nat : null
  const backing = activeNat ? imageBackingSize(activeNat.w, activeNat.h, n.w, n.h) : null

  // WebKit's GraphicsLayerCA disables root-relative contentsScale under CSS
  // transform: scale(z), so images painted into the world layer rasterize at
  // 1x node-box size and blur when zoomed in. Keeping <img> free of box
  // decorations + promoting it via translateZ(0) hits WebKit's direct-image
  // CALayer path (raw full-res CGImage); sizing <img> to its native backing
  // box and scaling down covers non-direct fallbacks (SVG / EXIF-rotated).
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        overflow: "hidden",
        borderRadius: 2,
        isolation: "isolate",
        pointerEvents: "none",
      }}
    >
      <img
        ref={imgRef}
        src={n.src}
        alt={n.name ?? ""}
        draggable={false}
        onLoad={(e) => recordNat(n.src, e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)}
        style={{
          width: backing ? backing.w : "100%",
          height: backing ? backing.h : "100%",
          maxWidth: "none",
          maxHeight: "none",
          objectFit: "fill",
          transformOrigin: "0 0",
          transform: backing
            ? `scale(${n.w / backing.w}, ${n.h / backing.h}) translateZ(0)`
            : "translateZ(0)",
          pointerEvents: "none",
          userSelect: "none",
          display: "block",
        }}
      />
    </div>
  )
}

function TextContent({ node }: NodeContentProps) {
  const n = node as TextNode
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        fontSize: n.fontSize,
        lineHeight: 1.3,
        color: n.color ?? "var(--plat-text)", // unset = theme-following; authored colors render as-is
        textAlign: n.align ?? "left",
        whiteSpace: "pre-wrap",
        wordBreak: "break-word",
        overflow: "hidden",
        pointerEvents: "none",
        userSelect: "none",
        padding: 2,
      }}
    >
      {n.text || (
        <span style={{ color: "var(--plat-text-faint)" }}>text</span>
      )}
    </div>
  )
}

function LinkContent({ node, readOnly }: NodeContentProps) {
  const n = node as LinkNode
  const label = n.label || n.url
  return (
    <div
      title={n.url}
      style={{
        width: "100%",
        height: "100%",
        boxSizing: "border-box",
        display: "flex",
        alignItems: "center",
        gap: 6,
        padding: "0 6px 0 10px",
        background: "#eff6ff",
        border: "1px solid #bfdbfe",
        borderRadius: 6,
        color: n.color ?? "#2563eb",
        fontSize: n.fontSize ?? 13,
        fontWeight: 500,
        whiteSpace: "nowrap",
        overflow: "hidden",
        userSelect: "none",
        // label area: clickable only when viewing; editor handles selection/move
        pointerEvents: readOnly ? "auto" : "none",
      }}
    >
      <span style={{ flexShrink: 0 }}>🔗</span>
      <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis" }}>{label}</span>
      {/* always-clickable open affordance (works even in the editor) */}
      <a
        href={n.url}
        target="_blank"
        rel="noopener noreferrer"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        style={{
          pointerEvents: "auto",
          flexShrink: 0,
          display: "inline-flex",
          alignItems: "center",
          gap: 3,
          padding: "3px 8px",
          borderRadius: 4,
          background: "#2563eb",
          color: "#fff",
          fontSize: 11,
          fontWeight: 700,
          textDecoration: "none",
          cursor: "pointer",
        }}
      >
        open ↗
      </a>
    </div>
  )
}

// Built-in content node types, registered through the SAME PlatNodeType
// machinery hosts use for custom types (custom types are not second-class).
// group/frame/arrow are structural — owned by the engine, not listed here.
export const BUILTIN_NODE_TYPES: PlatNodeType[] = [
  { type: "image", render: ImageContent, defaultSize: { w: 400, h: 300 } },
  { type: "video", render: VideoContent, defaultSize: { w: 480, h: 270 } },
  {
    type: "text",
    render: TextContent,
    defaultProps: { text: "", fontSize: 16 },
    defaultSize: { w: 240, h: 48 },
  },
  {
    type: "measure",
    render: MeasureContent,
    defaultSize: { w: 240, h: 160 },
  },
  {
    type: "link",
    render: LinkContent,
    defaultProps: { url: "", label: "" },
    defaultSize: { w: 220, h: 36 },
  },
]
