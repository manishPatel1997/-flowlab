import { useState } from "react";
import { HelpCircle, Layers, Map as MapIcon, Maximize2, Minus, Plus, Presentation } from "lucide-react";
import { computeBounds } from "../../shared/geometry";
import type { BoardItem } from "../../shared/types";

interface Viewport {
  x: number;
  y: number;
  zoom: number;
}

interface BottomRightControlsProps {
  items: BoardItem[];
  viewport: Viewport;
  onChangeViewport: (v: Viewport) => void;
  onFitToScreen: () => void;
  onFocusItem: (item: BoardItem) => void;
  onStartPresent: () => void;
}

export function BottomRightControls({
  items,
  viewport,
  onChangeViewport,
  onFitToScreen,
  onFocusItem,
  onStartPresent,
}: BottomRightControlsProps) {
  const [showMinimap, setShowMinimap] = useState(true);
  const [showOutline, setShowOutline] = useState(false);
  const [showHelp, setShowHelp] = useState(false);

  const bounds = computeBounds(items);
  const pad = 160;
  const worldMinX = bounds.minX - pad;
  const worldMinY = bounds.minY - pad;
  const worldW = Math.max(800, bounds.width + pad * 2);
  const worldH = Math.max(500, bounds.height + pad * 2);

  const mapW = 196;
  const mapH = 122;
  const scale = Math.min(mapW / worldW, mapH / worldH);

  const viewWorldLeft = -viewport.x / viewport.zoom;
  const viewWorldTop = -viewport.y / viewport.zoom;
  const viewWorldW = window.innerWidth / viewport.zoom;
  const viewWorldH = window.innerHeight / viewport.zoom;

  const zoomAroundCenter = (factor: number) => {
    const nextZoom = Math.max(0.15, Math.min(3.5, viewport.zoom * factor));
    const cx = window.innerWidth / 2;
    const cy = window.innerHeight / 2;
    const worldX = (cx - viewport.x) / viewport.zoom;
    const worldY = (cy - viewport.y) / viewport.zoom;
    onChangeViewport({
      zoom: nextZoom,
      x: cx - worldX * nextZoom,
      y: cy - worldY * nextZoom,
    });
  };

  const framesAndKeyItems = items.filter(
    (i) =>
      i.type === "frame" ||
      i.type === "sticky" ||
      i.type === "card" ||
      i.type === "comment" ||
      i.type === "image" ||
      (i.type === "shape" && i.text),
  );
  const frameCount = items.filter((i) => i.type === "frame").length;

  return (
    <div
      style={{
        position: "fixed",
        right: 14,
        bottom: 14,
        zIndex: 45,
        display: "flex",
        flexDirection: "column",
        alignItems: "flex-end",
        gap: 10,
      }}
    >
      {/* Frames / Outline Panel */}
      {showOutline && (
        <div className="flowlab-pill" style={{ width: 260, padding: 12, boxShadow: "var(--flowlab-shadow-lg)" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: "#555a6a" }}>
              FRAMES & ELEMENTS ({framesAndKeyItems.length})
            </div>
            {frameCount > 0 && (
              <button
                className="flowlab-secondary-btn"
                style={{ height: 24, padding: "0 8px", fontSize: 11 }}
                onClick={onStartPresent}
              >
                <Presentation size={12} /> Present
              </button>
            )}
          </div>
          <div className="flowlab-scroll" style={{ maxHeight: 220, overflowY: "auto", display: "flex", flexDirection: "column", gap: 4 }}>
            {framesAndKeyItems.length === 0 && (
              <div style={{ fontSize: 12, color: "#8b90a0", padding: "8px 0" }}>No elements yet</div>
            )}
            {framesAndKeyItems.map((item) => {
              const label =
                item.type === "frame" || item.type === "card"
                  ? item.title
                  : item.type === "image"
                    ? item.alt || "Image"
                    : item.type === "sticky" || item.type === "shape" || item.type === "text" || item.type === "comment"
                      ? item.text
                      : item.type;
              return (
                <button
                  key={item.id}
                  onClick={() => onFocusItem(item)}
                  style={{
                    textAlign: "left",
                    padding: "6px 8px",
                    borderRadius: 7,
                    border: "none",
                    background: item.type === "frame" ? "#eef2ff" : "transparent",
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    fontSize: 12,
                    color: "#1c1c1e",
                  }}
                >
                  <span
                    style={{
                      fontSize: 10,
                      fontWeight: 700,
                      textTransform: "uppercase",
                      color: item.type === "frame" ? "#3859ff" : "#555a6a",
                      minWidth: 50,
                    }}
                  >
                    {item.type}
                  </span>
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {label || "Untitled"}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Interactive Minimap */}
      {showMinimap && (
        <div
          className="flowlab-pill"
          style={{ padding: 6, boxShadow: "var(--flowlab-shadow)", cursor: "crosshair" }}
          title="Click or drag to pan"
          onPointerDown={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const panTo = (clientX: number, clientY: number) => {
              const mx = clientX - rect.left - 6;
              const my = clientY - rect.top - 6;
              const wx = worldMinX + mx / scale;
              const wy = worldMinY + my / scale;
              onChangeViewport({
                ...viewport,
                x: window.innerWidth / 2 - wx * viewport.zoom,
                y: window.innerHeight / 2 - wy * viewport.zoom,
              });
            };
            panTo(e.clientX, e.clientY);
            const onMove = (ev: PointerEvent) => panTo(ev.clientX, ev.clientY);
            const onUp = () => {
              window.removeEventListener("pointermove", onMove);
              window.removeEventListener("pointerup", onUp);
            };
            window.addEventListener("pointermove", onMove);
            window.addEventListener("pointerup", onUp);
          }}
        >
          <svg width={mapW} height={mapH} style={{ background: "#f8f9fb", borderRadius: 7, display: "block" }}>
            {items.map((item) => {
              if (item.type === "connector") return null;
              const rx = (item.x - worldMinX) * scale;
              const ry = (item.y - worldMinY) * scale;
              const rw = Math.max(3, item.width * scale);
              const rh = Math.max(3, item.height * scale);
              const fill =
                item.type === "sticky"
                  ? item.color
                  : item.type === "frame"
                    ? "rgba(56, 89, 255, 0.08)"
                    : item.type === "shape"
                      ? item.fill
                      : item.type === "comment"
                        ? "#3859ff"
                        : "#94a3b8";
              return (
                <rect
                  key={item.id}
                  x={rx}
                  y={ry}
                  width={rw}
                  height={rh}
                  fill={fill}
                  stroke={item.type === "frame" ? "#3859ff" : "rgba(0,0,0,0.18)"}
                  strokeWidth={0.7}
                  rx={1.5}
                />
              );
            })}
            <rect
              x={(viewWorldLeft - worldMinX) * scale}
              y={(viewWorldTop - worldMinY) * scale}
              width={Math.max(10, viewWorldW * scale)}
              height={Math.max(8, viewWorldH * scale)}
              fill="rgba(56, 89, 255, 0.1)"
              stroke="#3859ff"
              strokeWidth={1.5}
              rx={2}
            />
          </svg>
        </div>
      )}

      {/* Zoom & Controls Pill */}
      <div className="flowlab-pill" style={{ display: "flex", alignItems: "center", gap: 4, padding: "4px 6px" }}>
        <button
          className={`flowlab-btn-icon ${showOutline ? "active" : ""}`}
          style={{ width: 32, height: 32 }}
          onClick={() => setShowOutline((v) => !v)}
          title="Frames & Layers"
        >
          <Layers size={16} />
        </button>
        <button
          className={`flowlab-btn-icon ${showMinimap ? "active" : ""}`}
          style={{ width: 32, height: 32 }}
          onClick={() => setShowMinimap((v) => !v)}
          title="Toggle Minimap"
        >
          <MapIcon size={16} />
        </button>
        <button className="flowlab-btn-icon" style={{ width: 32, height: 32 }} onClick={onFitToScreen} title="Fit to screen (1)">
          <Maximize2 size={15} />
        </button>
        <div style={{ width: 1, height: 18, background: "#e0e2e8", margin: "0 2px" }} />
        <button className="flowlab-btn-icon" style={{ width: 30, height: 30 }} onClick={() => zoomAroundCenter(1 / 1.2)} title="Zoom out">
          <Minus size={15} />
        </button>
        <button
          onClick={() =>
            onChangeViewport({
              zoom: 1,
              x: window.innerWidth / 2 - (viewWorldLeft + viewWorldW / 2),
              y: window.innerHeight / 2 - (viewWorldTop + viewWorldH / 2),
            })
          }
          title="Reset zoom to 100%"
          style={{
            border: "none",
            background: "transparent",
            fontSize: 12,
            fontWeight: 600,
            minWidth: 46,
            cursor: "pointer",
            color: "#1c1c1e",
          }}
        >
          {Math.round(viewport.zoom * 100)}%
        </button>
        <button className="flowlab-btn-icon" style={{ width: 30, height: 30 }} onClick={() => zoomAroundCenter(1.2)} title="Zoom in">
          <Plus size={15} />
        </button>
        <button
          className={`flowlab-btn-icon ${showHelp ? "active" : ""}`}
          style={{ width: 30, height: 30 }}
          onClick={() => setShowHelp((v) => !v)}
          title="Keyboard shortcuts"
        >
          <HelpCircle size={15} />
        </button>
      </div>

      {showHelp && (
        <div
          className="flowlab-pill"
          style={{
            position: "fixed",
            right: 14,
            bottom: 66,
            width: 285,
            padding: 14,
            boxShadow: "var(--flowlab-shadow-lg)",
            fontSize: 12,
          }}
        >
          <div style={{ fontWeight: 700, marginBottom: 8 }}>Keyboard Shortcuts</div>
          {[
            ["V / H", "Select / Pan (or Space+Drag)"],
            ["N / S / L", "Sticky / Shape / Connector"],
            ["X / F / C", "Text / Frame / Card"],
            ["K / I", "Comment Pin / Upload Image"],
            ["P / M", "Pen / Highlighter"],
            ["Double-click item", "Edit text inline"],
            ["Ctrl+C / X / V", "Copy / Cut / Paste (+Images)"],
            ["Ctrl+G / Shift+G", "Group / Ungroup"],
            ["Ctrl+Z / Ctrl+Y", "Undo / Redo"],
            ["Ctrl+D / Del", "Duplicate / Delete"],
            ["1", "Fit all items to screen"],
          ].map(([k, v]) => (
            <div key={k} style={{ display: "flex", justifyContent: "space-between", padding: "3px 0", color: "#555a6a" }}>
              <code style={{ fontFamily: "JetBrains Mono, monospace", color: "#1c1c1e", fontWeight: 600 }}>{k}</code>
              <span>{v}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
