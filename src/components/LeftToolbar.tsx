import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  CreditCard,
  Frame,
  Hand,
  Highlighter,
  ImagePlus,
  LayoutTemplate,
  MessageSquarePlus,
  MousePointer2,
  Pen,
  Redo2,
  Shapes,
  StickyNote,
  Type,
  Undo2,
} from "lucide-react";
import { flowlab_PALETTE, type RouteStyle, type ShapeKind } from "../../shared/types";
import { BOARD_TEMPLATES, type BoardTemplate } from "../utils/templates";

export type ToolMode =
  | "select"
  | "hand"
  | "sticky"
  | "shape"
  | "connector"
  | "text"
  | "pen"
  | "highlighter"
  | "frame"
  | "card"
  | "comment";

interface LeftToolbarProps {
  tool: ToolMode;
  onSelectTool: (tool: ToolMode) => void;
  stickyColor: string;
  onChangeStickyColor: (color: string) => void;
  shapeKind: ShapeKind;
  onChangeShapeKind: (kind: ShapeKind) => void;
  routeStyle: RouteStyle;
  onChangeRouteStyle: (style: RouteStyle) => void;
  penColor: string;
  onChangePenColor: (color: string) => void;
  onInsertTemplate: (tpl: BoardTemplate) => void;
  onUploadImage: (file: File) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
}

const SHAPE_OPTIONS: Array<{ kind: ShapeKind; label: string }> = [
  { kind: "rectangle", label: "Rectangle" },
  { kind: "rounded", label: "Rounded" },
  { kind: "circle", label: "Circle" },
  { kind: "diamond", label: "Diamond" },
  { kind: "triangle", label: "Triangle" },
  { kind: "pill", label: "Pill" },
  { kind: "parallelogram", label: "Data / IO" },
  { kind: "cylinder", label: "Database" },
];

export function LeftToolbar({
  tool,
  onSelectTool,
  stickyColor,
  onChangeStickyColor,
  shapeKind,
  onChangeShapeKind,
  routeStyle,
  onChangeRouteStyle,
  penColor,
  onChangePenColor,
  onInsertTemplate,
  onUploadImage,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
}: LeftToolbarProps) {
  const [openMenu, setOpenMenu] = useState<"templates" | "sticky" | "shape" | "connector" | "pen" | null>(null);
  const imgInputRef = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  // The line style menu gets out of the way as soon as drawing starts on the board.
  useEffect(() => {
    if (openMenu !== "connector") return;
    const close = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpenMenu(null);
    };
    window.addEventListener("pointerdown", close, true);
    return () => window.removeEventListener("pointerdown", close, true);
  }, [openMenu]);

  const chooseTool = (next: ToolMode, menu?: typeof openMenu) => {
    onSelectTool(next);
    setOpenMenu((cur) => (menu && cur !== menu ? menu : null));
  };

  return (
    <div
      ref={rootRef}
      style={{
        position: "fixed",
        left: 14,
        top: "50%",
        transform: "translateY(-50%)",
        zIndex: 45,
        display: "flex",
        alignItems: "center",
        gap: 10,
      }}
    >
      <div className="flowlab-pill" style={{ display: "flex", flexDirection: "column", gap: 3, padding: 6 }}>
        <button
          className={`flowlab-btn-icon ${tool === "select" ? "active" : ""}`}
          onClick={() => chooseTool("select")}
          title="Select (V)"
        >
          <MousePointer2 size={18} />
        </button>

        <button
          className={`flowlab-btn-icon ${tool === "hand" ? "active" : ""}`}
          onClick={() => chooseTool("hand")}
          title="Pan / Hand (H or Space)"
        >
          <Hand size={18} />
        </button>

        <button
          className={`flowlab-btn-icon ${openMenu === "templates" ? "active" : ""}`}
          onClick={() => setOpenMenu((m) => (m === "templates" ? null : "templates"))}
          title="Templates (T)"
        >
          <LayoutTemplate size={18} />
        </button>

        <div style={{ height: 1, background: "#eceef2", margin: "2px 4px" }} />

        <button
          className={`flowlab-btn-icon ${tool === "sticky" ? "active" : ""}`}
          onClick={() => chooseTool("sticky", "sticky")}
          title="Sticky Note (N)"
          style={{ position: "relative" }}
        >
          <StickyNote size={18} />
          <span
            style={{
              position: "absolute",
              right: 5,
              bottom: 5,
              width: 7,
              height: 7,
              borderRadius: "50%",
              background: stickyColor,
              border: "1px solid rgba(0,0,0,0.25)",
            }}
          />
        </button>

        <button
          className={`flowlab-btn-icon ${tool === "shape" ? "active" : ""}`}
          onClick={() => chooseTool("shape", "shape")}
          title="Shapes (S)"
        >
          <Shapes size={18} />
        </button>

        <button
          className={`flowlab-btn-icon ${tool === "connector" ? "active" : ""}`}
          onClick={() => chooseTool("connector", "connector")}
          title="Connection Line (L)"
        >
          <ArrowUpRight size={18} />
        </button>

        <button
          className={`flowlab-btn-icon ${tool === "text" ? "active" : ""}`}
          onClick={() => chooseTool("text")}
          title="Text (X)"
        >
          <Type size={18} />
        </button>

        <button
          className={`flowlab-btn-icon ${tool === "pen" ? "active" : ""}`}
          onClick={() => chooseTool("pen", "pen")}
          title="Pen (P)"
        >
          <Pen size={18} />
        </button>

        <button
          className={`flowlab-btn-icon ${tool === "highlighter" ? "active" : ""}`}
          onClick={() => chooseTool("highlighter", "pen")}
          title="Highlighter (M)"
        >
          <Highlighter size={18} />
        </button>

        <button
          className={`flowlab-btn-icon ${tool === "frame" ? "active" : ""}`}
          onClick={() => chooseTool("frame")}
          title="Frame (F)"
        >
          <Frame size={18} />
        </button>

        <button
          className={`flowlab-btn-icon ${tool === "card" ? "active" : ""}`}
          onClick={() => chooseTool("card")}
          title="Card (C)"
        >
          <CreditCard size={18} />
        </button>

        <button
          className={`flowlab-btn-icon ${tool === "comment" ? "active" : ""}`}
          onClick={() => chooseTool("comment")}
          title="Comment Pin (K)"
        >
          <MessageSquarePlus size={18} />
        </button>

        <button
          className="flowlab-btn-icon"
          onClick={() => imgInputRef.current?.click()}
          title="Upload Local Image (I)"
        >
          <ImagePlus size={18} />
        </button>
        <input
          ref={imgInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
          style={{ display: "none" }}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onUploadImage(file);
            e.target.value = "";
          }}
        />

        <div style={{ height: 1, background: "#eceef2", margin: "2px 4px" }} />

        <button className="flowlab-btn-icon" disabled={!canUndo} onClick={onUndo} title="Undo (Ctrl+Z)">
          <Undo2 size={17} />
        </button>
        <button className="flowlab-btn-icon" disabled={!canRedo} onClick={onRedo} title="Redo (Ctrl+Y)">
          <Redo2 size={17} />
        </button>
      </div>

      {/* Contextual Popover Drawer */}
      {openMenu === "templates" && (
        <div className="flowlab-pill" style={{ width: 260, padding: 12, boxShadow: "var(--flowlab-shadow-lg)" }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: "#555a6a", marginBottom: 8 }}>INSERT TEMPLATE</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {BOARD_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                onClick={() => {
                  onInsertTemplate(tpl);
                  setOpenMenu(null);
                  onSelectTool("select");
                }}
                style={{
                  textAlign: "left",
                  border: "1px solid #e0e2e8",
                  borderRadius: 9,
                  padding: "9px 10px",
                  background: "#fff",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                }}
              >
                <span style={{ width: 14, height: 32, borderRadius: 4, background: tpl.previewColor, border: "1px solid #d8dae2" }} />
                <div>
                  <div style={{ fontSize: 13, fontWeight: 600, color: "#1c1c1e" }}>{tpl.name}</div>
                  <div style={{ fontSize: 11, color: "#555a6a" }}>{tpl.description}</div>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {openMenu === "sticky" && (
        <div className="flowlab-pill" style={{ width: 176, padding: 12, boxShadow: "var(--flowlab-shadow-lg)" }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: "#555a6a", marginBottom: 8 }}>STICKY COLOR</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8 }}>
            {flowlab_PALETTE.stickyColors.map((c) => (
              <button
                key={c.fill}
                title={c.name}
                onClick={() => {
                  onChangeStickyColor(c.fill);
                  onSelectTool("sticky");
                  setOpenMenu(null);
                }}
                style={{
                  width: 30,
                  height: 30,
                  borderRadius: 7,
                  background: c.fill,
                  border: stickyColor === c.fill ? "2px solid #3859ff" : "1px solid rgba(0,0,0,0.12)",
                  cursor: "pointer",
                }}
              />
            ))}
          </div>
        </div>
      )}

      {openMenu === "shape" && (
        <div className="flowlab-pill" style={{ width: 205, padding: 12, boxShadow: "var(--flowlab-shadow-lg)" }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: "#555a6a", marginBottom: 8 }}>SHAPE TYPE</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 6 }}>
            {SHAPE_OPTIONS.map((opt) => (
              <button
                key={opt.kind}
                onClick={() => {
                  onChangeShapeKind(opt.kind);
                  onSelectTool("shape");
                  setOpenMenu(null);
                }}
                style={{
                  padding: "7px 8px",
                  borderRadius: 7,
                  border: shapeKind === opt.kind ? "1.5px solid #3859ff" : "1px solid #e0e2e8",
                  background: shapeKind === opt.kind ? "#eef2ff" : "#fff",
                  color: "#1c1c1e",
                  fontSize: 12,
                  fontWeight: 500,
                  cursor: "pointer",
                }}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {openMenu === "connector" && (
        <div className="flowlab-pill" style={{ width: 170, padding: 10, boxShadow: "var(--flowlab-shadow-lg)" }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: "#555a6a", marginBottom: 8 }}>LINE STYLE</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            {(["curved", "elbow", "straight"] as RouteStyle[]).map((style) => (
              <button
                key={style}
                onClick={() => {
                  onChangeRouteStyle(style);
                  onSelectTool("connector");
                  setOpenMenu(null);
                }}
                style={{
                  padding: "7px 10px",
                  borderRadius: 7,
                  border: routeStyle === style ? "1.5px solid #3859ff" : "1px solid #e0e2e8",
                  background: routeStyle === style ? "#eef2ff" : "#fff",
                  fontSize: 12,
                  fontWeight: 500,
                  textTransform: "capitalize",
                  cursor: "pointer",
                  textAlign: "left",
                }}
              >
                {style} connector
              </button>
            ))}
          </div>
        </div>
      )}

      {openMenu === "pen" && (
        <div className="flowlab-pill" style={{ width: 168, padding: 12, boxShadow: "var(--flowlab-shadow-lg)" }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: "#555a6a", marginBottom: 8 }}>INK COLOR</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8 }}>
            {flowlab_PALETTE.strokeColors.map((c) => (
              <button
                key={c}
                onClick={() => {
                  onChangePenColor(c);
                  setOpenMenu(null);
                }}
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: "50%",
                  background: c,
                  border: penColor === c ? "2px solid #3859ff" : "1px solid rgba(0,0,0,0.15)",
                  cursor: "pointer",
                }}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
