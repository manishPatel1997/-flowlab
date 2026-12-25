import {
  ArrowDownToLine,
  ArrowUpToLine,
  Copy,
  Group,
  Minus,
  Plus,
  RotateCcw,
  ThumbsUp,
  Trash2,
  Ungroup,
} from "lucide-react";
import { type BoardItem, flowlab_PALETTE, type RouteStyle, type ShapeKind } from "../../shared/types";

interface SelectionToolbarProps {
  selectedItems: BoardItem[];
  screenAnchor: { x: number; y: number } | null;
  onPatchSelected: (patch: Record<string, unknown>) => void;
  onGroupSelected: () => void;
  onUngroupSelected: () => void;
  onVoteSelected: () => void;
  onBringForward: () => void;
  onSendBackward: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}

export function SelectionToolbar({
  selectedItems,
  screenAnchor,
  onPatchSelected,
  onGroupSelected,
  onUngroupSelected,
  onVoteSelected,
  onBringForward,
  onSendBackward,
  onDuplicate,
  onDelete,
}: SelectionToolbarProps) {
  if (selectedItems.length === 0 || !screenAnchor) return null;

  const first = selectedItems[0];
  const left = Math.max(120, Math.min(window.innerWidth - 360, screenAnchor.x));
  const top = Math.max(72, screenAnchor.y - 60);
  const hasGroup = selectedItems.some((i) => Boolean(i.groupId));

  return (
    <div
      className="flowlab-pill"
      style={{
        position: "fixed",
        left,
        top,
        transform: "translateX(-50%)",
        display: "flex",
        alignItems: "center",
        gap: 6,
        padding: "5px 8px",
        zIndex: 48,
        boxShadow: "var(--flowlab-shadow-lg)",
      }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {/* Sticky Colors */}
      {first.type === "sticky" && (
        <div style={{ display: "flex", alignItems: "center", gap: 4, paddingRight: 6, borderRight: "1px solid #e0e2e8" }}>
          {flowlab_PALETTE.stickyColors.slice(0, 7).map((c) => (
            <button
              key={c.fill}
              title={c.name}
              onClick={() => onPatchSelected({ color: c.fill, textColor: c.text })}
              style={{
                width: 20,
                height: 20,
                borderRadius: "50%",
                background: c.fill,
                border: first.color === c.fill ? "2px solid #3859ff" : "1px solid rgba(0,0,0,0.16)",
                cursor: "pointer",
              }}
            />
          ))}
        </div>
      )}

      {/* Shape Fill & Kind */}
      {first.type === "shape" && (
        <>
          <select
            value={first.shapeKind}
            onChange={(e) => onPatchSelected({ shapeKind: e.target.value as ShapeKind })}
            style={{
              height: 28,
              borderRadius: 6,
              border: "1px solid #d8dae2",
              fontSize: 12,
              padding: "0 6px",
              background: "#fff",
            }}
          >
            <option value="rectangle">Rectangle</option>
            <option value="rounded">Rounded</option>
            <option value="circle">Circle</option>
            <option value="diamond">Diamond</option>
            <option value="triangle">Triangle</option>
            <option value="pill">Pill</option>
            <option value="parallelogram">Data / IO</option>
            <option value="cylinder">Database</option>
          </select>
          <div style={{ display: "flex", alignItems: "center", gap: 4, paddingRight: 6, borderRight: "1px solid #e0e2e8" }}>
            {["#ffffff", "#eef2ff", "#ffdf6f", "#7ed996", "#85b6ff", "#eda2f3", "#ff8080", "#3859ff"].map((fill) => (
              <button
                key={fill}
                onClick={() =>
                  onPatchSelected({
                    fill,
                    textColor: fill === "#3859ff" ? "#ffffff" : "#1c1c1e",
                  })
                }
                style={{
                  width: 19,
                  height: 19,
                  borderRadius: "50%",
                  background: fill,
                  border: first.fill === fill ? "2px solid #3859ff" : "1px solid rgba(0,0,0,0.2)",
                  cursor: "pointer",
                }}
              />
            ))}
          </div>
        </>
      )}

      {/* Connector controls */}
      {first.type === "connector" && (
        <div style={{ display: "flex", alignItems: "center", gap: 4, paddingRight: 6, borderRight: "1px solid #e0e2e8" }}>
          {(["curved", "elbow", "straight"] as RouteStyle[]).map((st) => (
            <button
              key={st}
              onClick={() => onPatchSelected({ routeStyle: st })}
              style={{
                height: 26,
                padding: "0 8px",
                borderRadius: 6,
                border: "1px solid #d8dae2",
                background: first.routeStyle === st ? "#eef2ff" : "#fff",
                color: first.routeStyle === st ? "#3859ff" : "#1c1c1e",
                fontSize: 11,
                fontWeight: 600,
                textTransform: "capitalize",
                cursor: "pointer",
              }}
            >
              {st}
            </button>
          ))}
          <button
            onClick={() => onPatchSelected({ dashed: !first.dashed })}
            style={{
              height: 26,
              padding: "0 8px",
              borderRadius: 6,
              border: "1px solid #d8dae2",
              background: first.dashed ? "#eef2ff" : "#fff",
              color: first.dashed ? "#3859ff" : "#1c1c1e",
              fontSize: 11,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Dashed
          </button>
        </div>
      )}

      {/* Font Size */}
      {(first.type === "sticky" || first.type === "shape" || first.type === "text") && (
        <div style={{ display: "flex", alignItems: "center", gap: 2, paddingRight: 6, borderRight: "1px solid #e0e2e8" }}>
          <button
            className="flowlab-btn-icon"
            style={{ width: 26, height: 26 }}
            onClick={() => onPatchSelected({ fontSize: Math.max(10, (first.fontSize || 14) - 2) })}
            title="Decrease font size"
          >
            <Minus size={13} />
          </button>
          <span style={{ fontSize: 11, fontWeight: 600, minWidth: 22, textAlign: "center" }}>{first.fontSize || 14}</span>
          <button
            className="flowlab-btn-icon"
            style={{ width: 26, height: 26 }}
            onClick={() => onPatchSelected({ fontSize: Math.min(48, (first.fontSize || 14) + 2) })}
            title="Increase font size"
          >
            <Plus size={13} />
          </button>
        </div>
      )}

      {/* Vote +1 for Sticky / Card */}
      {(first.type === "sticky" || first.type === "card") && (
        <button
          className="flowlab-btn-icon"
          style={{ width: 28, height: 28 }}
          onClick={onVoteSelected}
          title="Vote +1"
        >
          <ThumbsUp size={15} />
        </button>
      )}

      {/* Reset Rotation when rotated */}
      {selectedItems.length === 1 && Boolean(first.rotation) && (
        <button
          className="flowlab-btn-icon"
          style={{ width: 28, height: 28 }}
          onClick={() => onPatchSelected({ rotation: 0 })}
          title={`Reset rotation (${Math.round(first.rotation || 0)}°)`}
        >
          <RotateCcw size={14} />
        </button>
      )}

      {/* Group / Ungroup */}
      {selectedItems.length > 1 && (
        <button className="flowlab-btn-icon" style={{ width: 28, height: 28 }} onClick={onGroupSelected} title="Group (Ctrl+G)">
          <Group size={15} />
        </button>
      )}
      {hasGroup && (
        <button className="flowlab-btn-icon" style={{ width: 28, height: 28 }} onClick={onUngroupSelected} title="Ungroup (Ctrl+Shift+G)">
          <Ungroup size={15} />
        </button>
      )}

      <button className="flowlab-btn-icon" style={{ width: 28, height: 28 }} onClick={onBringForward} title="Bring to front">
        <ArrowUpToLine size={15} />
      </button>
      <button className="flowlab-btn-icon" style={{ width: 28, height: 28 }} onClick={onSendBackward} title="Send to back">
        <ArrowDownToLine size={15} />
      </button>
      <button className="flowlab-btn-icon" style={{ width: 28, height: 28 }} onClick={onDuplicate} title="Duplicate (Ctrl+D)">
        <Copy size={15} />
      </button>
      <button className="flowlab-btn-icon" style={{ width: 28, height: 28, color: "#dc2626" }} onClick={onDelete} title="Delete (Del)">
        <Trash2 size={15} />
      </button>
    </div>
  );
}
