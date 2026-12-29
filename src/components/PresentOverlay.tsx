import { useEffect, useState, type MouseEvent } from "react";
import { type Destination, type Hotspot, hotspotAt } from "../../shared/prototype";
import type { FrameItem } from "../../shared/types";
import type { Viewport } from "./CanvasStage";

interface PresentOverlayProps {
  viewport: Viewport;
  hotspots: Hotspot[];
  frames: FrameItem[];
  onOpenFrame: (frameId: string) => void;
}

/** Covers the canvas while presenting: shows what can be clicked and blocks editing. */
export function PresentOverlay({ viewport, hotspots, frames, onOpenFrame }: PresentOverlayProps) {
  const [menu, setMenu] = useState<{ x: number; y: number; destinations: Destination[] } | null>(null);
  const [hovering, setHovering] = useState(false);
  useEffect(() => setMenu(null), [hotspots]);

  const hit = (e: MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return hotspotAt(hotspots, {
      x: (e.clientX - rect.left - viewport.x) / viewport.zoom,
      y: (e.clientY - rect.top - viewport.y) / viewport.zoom,
    });
  };

  return (
    <div
      style={{ position: "absolute", inset: 0, zIndex: 80, cursor: hovering ? "pointer" : "default" }}
      onContextMenu={(e) => e.preventDefault()}
      onMouseMove={(e) => setHovering(Boolean(hit(e)))}
      onClick={(e) => {
        const found = hit(e);
        if (!found) return setMenu(null);
        if (found.destinations.length === 1) return onOpenFrame(found.destinations[0].frameId);
        setMenu({ x: e.clientX, y: e.clientY, destinations: found.destinations });
      }}
    >
      {hotspots
        .filter((h) => h.item.type !== "frame")
        .map(({ item }) => (
          <div
            key={item.id}
            style={{
              position: "absolute",
              left: item.x * viewport.zoom + viewport.x,
              top: item.y * viewport.zoom + viewport.y,
              width: item.width * viewport.zoom,
              height: item.height * viewport.zoom,
              border: "2px solid rgba(66, 98, 255, 0.75)",
              background: "rgba(66, 98, 255, 0.08)",
              borderRadius: 6,
              pointerEvents: "none",
            }}
          />
        ))}

      {menu && (
        <div
          className="flowlab-pill"
          style={{
            position: "fixed",
            left: Math.min(menu.x, window.innerWidth - 300),
            top: Math.min(menu.y, window.innerHeight - 60 - menu.destinations.length * 40),
            display: "flex",
            flexDirection: "column",
            gap: 4,
            padding: 8,
            width: 280,
            borderRadius: 12,
            boxShadow: "var(--flowlab-shadow-lg)",
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {menu.destinations.map((d) => {
            const title = frames.find((f) => f.id === d.frameId)?.title ?? "Screen";
            return (
              <button
                key={d.frameId}
                onClick={() => onOpenFrame(d.frameId)}
                style={{ textAlign: "left", padding: "8px 10px", fontSize: 13, border: "1px solid #e0e2e8", borderRadius: 8, background: "#fff", cursor: "pointer" }}
              >
                <strong>{title}</strong>
                {d.label && <div style={{ fontSize: 11, color: "#6b7080" }}>{d.label}</div>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
