import { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, MessageSquare, RotateCw, Send, ThumbsUp, Trash2, X } from "lucide-react";
import { getAnchorPoint, resolveConnectorEndpoints, isInsideFrame } from "../../shared/geometry";
import {
  type AnchorSide,
  type Board,
  type BoardItem,
  type CollaboratorPresence,
  type CommentItem,
  type ConnectorItem,
  flowlab_PALETTE,
  type PenItem,
  type Point,
  type RouteStyle,
  type ShapeKind,
} from "../../shared/types";
import type { ToolMode } from "./LeftToolbar";
import { buildConnectorPath, ShapeSvg } from "./ShapeSvg";

export interface Viewport {
  x: number;
  y: number;
  zoom: number;
}

interface CanvasStageProps {
  board: Board;
  tool: ToolMode;
  stickyColor: string;
  shapeKind: ShapeKind;
  routeStyle: RouteStyle;
  penColor: string;
  viewport: Viewport;
  selectedIds: string[];
  presence: CollaboratorPresence[];
  selfClientId: string | null;
  selfName: string;
  onChangeViewport: (v: Viewport) => void;
  onSelectIds: (ids: string[]) => void;
  onCommitItems: (items: BoardItem[], recordHistory?: boolean, undoItems?: BoardItem[]) => void;
  onPreviewItems: (items: BoardItem[]) => void;
  onSelectTool: (tool: ToolMode) => void;
  onSelectionScreenAnchor: (anchor: { x: number; y: number } | null) => void;
  onCursorMove: (pt: Point) => void;
  onDropImageFile: (file: File, worldPt: Point) => void;
}

type ResizeHandle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";

function uid(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

function isTextField(target: EventTarget): boolean {
  return target instanceof Element && target.closest("input, textarea, select, [contenteditable='true']") !== null;
}

function pointsToSvgPath(points: Point[]): string {
  if (points.length === 0) return "";
  if (points.length === 1) return `M ${points[0].x} ${points[0].y} L ${points[0].x + 0.1} ${points[0].y}`;
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length - 1; i++) {
    const mx = (points[i].x + points[i + 1].x) / 2;
    const my = (points[i].y + points[i + 1].y) / 2;
    d += ` Q ${points[i].x} ${points[i].y}, ${mx} ${my}`;
  }
  const last = points[points.length - 1];
  d += ` L ${last.x} ${last.y}`;
  return d;
}

/** Below this zoom even large text is under 4px on screen. */
const LOW_DETAIL_ZOOM = 0.2;

function lowDetailStyle(item: BoardItem): React.CSSProperties {
  const color =
    item.type === "sticky"
      ? item.color
      : item.type === "shape"
        ? item.fill
        : item.type === "frame"
          ? item.fill || "#ffffff"
          : item.type === "text"
            ? "rgba(28, 28, 30, 0.22)"
            : item.type === "image"
              ? "#cbd5e1"
              : "#ffffff";
  const border = item.type === "frame" ? item.borderColor || "#c7cad5" : item.type === "shape" && item.strokeWidth ? item.stroke : "transparent";
  // A text line becomes a thin bar, so a screen still reads as a screen.
  const bar = item.type === "text" ? item.height * 0.25 : 0;
  return {
    position: "absolute",
    left: item.x,
    top: item.y + bar,
    width: item.width,
    height: item.height - bar * 2,
    boxSizing: "border-box",
    background: color,
    border: `${item.type === "frame" ? 8 : 3}px solid ${border}`,
    borderRadius: item.type === "shape" && item.shapeKind === "circle" ? "50%" : 6,
    transform: item.rotation ? `rotate(${item.rotation}deg)` : undefined,
  };
}

export function CanvasStage({
  board,
  tool,
  stickyColor,
  shapeKind,
  routeStyle,
  penColor,
  viewport,
  selectedIds,
  presence,
  selfClientId,
  selfName,
  onChangeViewport,
  onSelectIds,
  onCommitItems,
  onPreviewItems,
  onSelectTool,
  onSelectionScreenAnchor,
  onCursorMove,
  onDropImageFile,
}: CanvasStageProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [spacePressed, setSpacePressed] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [openCommentId, setOpenCommentId] = useState<string | null>(null);
  const [commentDraft, setCommentDraft] = useState("");
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [guides, setGuides] = useState<{ vx?: number; hy?: number }>({});
  const textSaveTimerRef = useRef<number | null>(null);
  // Items as they were before the current text edit, for undo.
  const textUndoRef = useRef<BoardItem[] | null>(null);

  const [marquee, setMarquee] = useState<{ start: Point; end: Point } | null>(null);
  const [draftPen, setDraftPen] = useState<{ points: Point[]; stroke: string; strokeWidth: number; isHighlighter: boolean } | null>(null);
  const [draftConnector, setDraftConnector] = useState<{
    fromId?: string;
    fromAnchor: AnchorSide;
    start: Point;
    end: Point;
    toId?: string;
    toAnchor: AnchorSide;
  } | null>(null);
  const [draftBox, setDraftBox] = useState<{ start: Point; end: Point; mode: ToolMode } | null>(null);

  const dragRef = useRef<{
    kind: "pan" | "move" | "resize" | "rotate" | "marquee" | "pen" | "connector" | "create" | "connector-endpoint";
    startClient: Point;
    startWorld: Point;
    startViewport: Viewport;
    initialItems: BoardItem[];
    movingIds: Set<string>;
    resizeHandle?: ResizeHandle;
    resizeItem?: BoardItem;
    rotateItem?: BoardItem;
    rotateCenter?: Point;
    endpointWhich?: "start" | "end";
    endpointConnId?: string;
  } | null>(null);

  const itemMap = useMemo(() => new Map(board.items.map((it) => [it.id, it])), [board.items]);
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const sortedItems = useMemo(
    () =>
      [...board.items].sort((a, b) => {
        if (a.type === "frame" && b.type !== "frame") return -1;
        if (a.type !== "frame" && b.type === "frame") return 1;
        if (a.type === "comment" && b.type !== "comment") return 1;
        if (a.type !== "comment" && b.type === "comment") return -1;
        return (a.zIndex ?? 0) - (b.zIndex ?? 0);
      }),
    [board.items],
  );

  // Only what is on or near the screen is drawn: large boards have thousands of items,
  // and rebuilding all of them on every zoom or pan step makes the canvas lag.
  const view = {
    left: (-viewport.x - window.innerWidth / 2) / viewport.zoom,
    top: (-viewport.y - window.innerHeight / 2) / viewport.zoom,
    right: (-viewport.x + window.innerWidth * 1.5) / viewport.zoom,
    bottom: (-viewport.y + window.innerHeight * 1.5) / viewport.zoom,
  };
  const inView = (x1: number, y1: number, x2: number, y2: number) =>
    x2 >= view.left && x1 <= view.right && y2 >= view.top && y1 <= view.bottom;
  const shownItems = sortedItems.filter((item) => {
    // Whatever is being worked on stays, even when it is off screen.
    if (selectedSet.has(item.id) || item.id === editingId || item.id === openCommentId || item.id === draftConnector?.fromId) return true;
    if (item.type === "connector") {
      const { start, end } = resolveConnectorEndpoints(item, itemMap);
      const bend = 200; // curves and corners can reach past the two ends
      return inView(Math.min(start.x, end.x) - bend, Math.min(start.y, end.y) - bend, Math.max(start.x, end.x) + bend, Math.max(start.y, end.y) + bend);
    }
    const reach = item.rotation ? Math.max(item.width, item.height) : 60;
    return inView(item.x - reach, item.y - reach, item.x + item.width + reach, item.y + item.height + reach);
  });

  // Far out, text and details are too small to read, but painting all of them on every
  // zoom step is what makes a large board lag. Items are then drawn as plain boxes.
  const lowDetail = viewport.zoom < LOW_DETAIL_ZOOM;

  // Native non-passive wheel listener for smooth cursor-centered zoom
  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;

  useEffect(() => {
    textUndoRef.current = null;
  }, [editingId]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onNativeWheel = (e: WheelEvent) => {
      e.preventDefault();
      const vp = viewportRef.current;
      const rect = el.getBoundingClientRect();
      const lx = e.clientX - rect.left;
      const ly = e.clientY - rect.top;

      if (e.shiftKey && !e.ctrlKey) {
        onChangeViewport({
          ...vp,
          x: vp.x - e.deltaY,
          y: vp.y - e.deltaX,
        });
        return;
      }

      const zoomFactor = e.deltaY < 0 ? 1.1 : 1 / 1.1;
      const nextZoom = Math.max(0.02, Math.min(3.5, vp.zoom * zoomFactor));
      const wx = (lx - vp.x) / vp.zoom;
      const wy = (ly - vp.y) / vp.zoom;

      onChangeViewport({
        zoom: nextZoom,
        x: lx - wx * nextZoom,
        y: ly - wy * nextZoom,
      });
    };
    el.addEventListener("wheel", onNativeWheel, { passive: false });
    return () => el.removeEventListener("wheel", onNativeWheel);
  }, [onChangeViewport]);

  // Compute screen-space anchor for contextual selection toolbar
  useEffect(() => {
    if (selectedIds.length === 0 || editingId) {
      onSelectionScreenAnchor(null);
      return;
    }
    const sel = board.items.filter((i) => selectedSet.has(i.id));
    if (sel.length === 0) {
      onSelectionScreenAnchor(null);
      return;
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    for (const item of sel) {
      if (item.type === "connector") {
        const { start, end } = resolveConnectorEndpoints(item, itemMap);
        minX = Math.min(minX, start.x, end.x);
        maxX = Math.max(maxX, start.x, end.x);
        minY = Math.min(minY, start.y, end.y);
      } else {
        minX = Math.min(minX, item.x);
        maxX = Math.max(maxX, item.x + item.width);
        minY = Math.min(minY, item.y);
      }
    }
    onSelectionScreenAnchor({
      x: ((minX + maxX) / 2) * viewport.zoom + viewport.x,
      y: minY * viewport.zoom + viewport.y,
    });
  }, [board.items, editingId, itemMap, onSelectionScreenAnchor, selectedIds, selectedSet, viewport]);

  // Track spacebar pan
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code === "Space" && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) {
        setSpacePressed(true);
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === "Space") setSpacePressed(false);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, []);

  const toWorld = (clientX: number, clientY: number): Point => {
    const rect = containerRef.current?.getBoundingClientRect();
    const lx = clientX - (rect?.left ?? 0);
    const ly = clientY - (rect?.top ?? 0);
    return {
      x: (lx - viewport.x) / viewport.zoom,
      y: (ly - viewport.y) / viewport.zoom,
    };
  };

  /**
   * What an arrow end would attach to. The smallest item under the pointer wins, so a
   * button beats the panel behind it. Only a release on a port dot fixes the side;
   * anywhere else on the item the side stays "auto" and faces the other end.
   */
  const findSnapTarget = (worldPt: Point, excludeId?: string): { item: BoardItem; side: AnchorSide; pt: Point } | null => {
    const sides: Array<Exclude<AnchorSide, "auto" | "center">> = ["top", "right", "bottom", "left"];
    const reach = 12 / viewport.zoom; // the same distance on screen at every zoom level
    const area = (item: BoardItem) => item.width * item.height;
    // A whole screen (frame) is a target too, but not the one the arrow is leaving from.
    const source = excludeId ? itemMap.get(excludeId) : undefined;
    const targets = board.items.filter(
      (item) =>
        item.type !== "connector" && item.type !== "pen" && item.type !== "comment" && !(item.type === "frame" && source && isInsideFrame(source, item)),
    );
    const under = targets
      .filter(
        (item) =>
          worldPt.x >= item.x - reach &&
          worldPt.x <= item.x + item.width + reach &&
          worldPt.y >= item.y - reach &&
          worldPt.y <= item.y + item.height + reach,
      )
      .sort((a, b) => area(a) - area(b) || (b.zIndex ?? 0) - (a.zIndex ?? 0))[0];
    if (!under || under.id === excludeId) return null;

    let port: { side: AnchorSide; pt: Point; d: number } | null = null;
    for (const side of sides) {
      const pt = getAnchorPoint(under, side);
      const d = Math.hypot(pt.x - worldPt.x, pt.y - worldPt.y);
      // Small items keep a free middle, so "auto" can still be chosen.
      if (d <= Math.min(reach, Math.min(under.width, under.height) * 0.4) && (!port || d < port.d)) port = { side, pt, d };
    }
    return port ? { item: under, side: port.side, pt: port.pt } : { item: under, side: "auto", pt: worldPt };
  };

  const startConnectorFromPort = (item: BoardItem, side: Exclude<AnchorSide, "auto" | "center">, e: React.PointerEvent) => {
    e.stopPropagation();
    const pt = getAnchorPoint(item, side);
    dragRef.current = {
      kind: "connector",
      startClient: { x: e.clientX, y: e.clientY },
      startWorld: pt,
      startViewport: viewport,
      initialItems: board.items,
      movingIds: new Set(),
    };
    e.currentTarget.setPointerCapture(e.pointerId);
    setDraftConnector({
      fromId: item.id,
      fromAnchor: side,
      start: pt,
      end: pt,
      toAnchor: "auto",
    });
  };

  const handleCanvasPointerDown = (e: React.PointerEvent) => {
    if (editingId) setEditingId(null);
    if (openCommentId) setOpenCommentId(null);

    const worldPt = toWorld(e.clientX, e.clientY);

    if (e.button === 1 || tool === "hand" || spacePressed) {
      dragRef.current = {
        kind: "pan",
        startClient: { x: e.clientX, y: e.clientY },
        startWorld: worldPt,
        startViewport: viewport,
        initialItems: board.items,
        movingIds: new Set(),
      };
      return;
    }

    if (e.button !== 0) return;

    if (tool === "comment") {
      const maxZ = board.items.reduce((m, i) => Math.max(m, i.zIndex ?? 0), 0);
      const comment: CommentItem = {
        id: uid("cmt"),
        type: "comment",
        x: Math.round(worldPt.x - 17),
        y: Math.round(worldPt.y - 17),
        width: 34,
        height: 34,
        author: selfName || "You",
        text: "",
        resolved: false,
        color: "#3859ff",
        replies: [],
        createdAt: new Date().toISOString(),
        zIndex: maxZ + 1,
        createdBy: "user",
      };
      onCommitItems([...board.items, comment]);
      onSelectIds([comment.id]);
      setOpenCommentId(comment.id);
      onSelectTool("select");
      return;
    }

    if (tool === "pen" || tool === "highlighter") {
      dragRef.current = {
        kind: "pen",
        startClient: { x: e.clientX, y: e.clientY },
        startWorld: worldPt,
        startViewport: viewport,
        initialItems: board.items,
        movingIds: new Set(),
      };
      setDraftPen({
        points: [worldPt],
        stroke: tool === "highlighter" ? "#fde050" : penColor,
        strokeWidth: tool === "highlighter" ? 18 : 3,
        isHighlighter: tool === "highlighter",
      });
      return;
    }

    if (tool === "connector") {
      const snap = findSnapTarget(worldPt);
      const start = snap ? snap.pt : worldPt;
      dragRef.current = {
        kind: "connector",
        startClient: { x: e.clientX, y: e.clientY },
        startWorld: start,
        startViewport: viewport,
        initialItems: board.items,
        movingIds: new Set(),
      };
      e.currentTarget.setPointerCapture(e.pointerId);
      setDraftConnector({
        fromId: snap?.item.id,
        fromAnchor: snap?.side ?? "auto",
        start,
        end: start,
        toAnchor: "auto",
      });
      return;
    }

    if (tool === "sticky" || tool === "shape" || tool === "text" || tool === "frame" || tool === "card") {
      dragRef.current = {
        kind: "create",
        startClient: { x: e.clientX, y: e.clientY },
        startWorld: worldPt,
        startViewport: viewport,
        initialItems: board.items,
        movingIds: new Set(),
      };
      setDraftBox({ start: worldPt, end: worldPt, mode: tool });
      return;
    }

    onSelectIds([]);
    dragRef.current = {
      kind: "marquee",
      startClient: { x: e.clientX, y: e.clientY },
      startWorld: worldPt,
      startViewport: viewport,
      initialItems: board.items,
      movingIds: new Set(),
    };
    setMarquee({ start: worldPt, end: worldPt });
    // Keep following the mouse while it passes over toolbars and the minimap.
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  // Right-drag pans with any tool, even when it starts on an item or a handle.
  // Text fields keep their own right-click menu.
  const handleRightPanStart = (e: React.PointerEvent) => {
    if (e.button !== 2 || isTextField(e.target)) return;
    e.preventDefault();
    e.stopPropagation();
    dragRef.current = {
      kind: "pan",
      startClient: { x: e.clientX, y: e.clientY },
      startWorld: toWorld(e.clientX, e.clientY),
      startViewport: viewport,
      initialItems: board.items,
      movingIds: new Set(),
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleItemPointerDown = (item: BoardItem, e: React.PointerEvent) => {
    if (tool === "hand" || spacePressed || e.button === 1) return;
    if (tool === "pen" || tool === "highlighter") return;

    if (tool === "connector" && item.type !== "connector" && item.type !== "frame" && item.type !== "comment") {
      e.stopPropagation();
      const worldPt = toWorld(e.clientX, e.clientY);
      const snap = findSnapTarget(worldPt);
      const start = snap ? snap.pt : worldPt;
      dragRef.current = {
        kind: "connector",
        startClient: { x: e.clientX, y: e.clientY },
        startWorld: start,
        startViewport: viewport,
        initialItems: board.items,
        movingIds: new Set(),
      };
      e.currentTarget.setPointerCapture(e.pointerId);
      setDraftConnector({
        fromId: snap?.item.id ?? item.id,
        fromAnchor: snap?.side ?? "auto",
        start,
        end: start,
        toAnchor: "auto",
      });
      return;
    }

    if (tool !== "select") return;
    e.stopPropagation();

    const worldPt = toWorld(e.clientX, e.clientY);
    const groupSiblings = item.groupId ? board.items.filter((i) => i.groupId === item.groupId).map((i) => i.id) : [item.id];

    let nextSelected: string[];
    if (e.shiftKey) {
      nextSelected = selectedSet.has(item.id)
        ? selectedIds.filter((id) => id !== item.id)
        : [...selectedIds, item.id];
    } else if (selectedSet.has(item.id)) {
      nextSelected = selectedIds;
    } else {
      nextSelected = groupSiblings;
    }
    onSelectIds(nextSelected);

    if (item.type === "comment") {
      setOpenCommentId((cur) => (cur === item.id ? null : item.id));
    } else {
      setOpenCommentId(null);
    }

    const movingIds = new Set(nextSelected);
    for (const id of nextSelected) {
      const selItem = itemMap.get(id);
      if (selItem?.type === "frame") {
        for (const candidate of board.items) {
          if (isInsideFrame(candidate, selItem)) {
            movingIds.add(candidate.id);
          }
        }
      }
    }

    dragRef.current = {
      kind: "move",
      startClient: { x: e.clientX, y: e.clientY },
      startWorld: worldPt,
      startViewport: viewport,
      initialItems: board.items,
      movingIds,
    };
  };

  const handleResizePointerDown = (item: BoardItem, handle: ResizeHandle, e: React.PointerEvent) => {
    e.stopPropagation();
    const worldPt = toWorld(e.clientX, e.clientY);
    dragRef.current = {
      kind: "resize",
      startClient: { x: e.clientX, y: e.clientY },
      startWorld: worldPt,
      startViewport: viewport,
      initialItems: board.items,
      movingIds: new Set([item.id]),
      resizeHandle: handle,
      resizeItem: item,
    };
  };

  const handleRotatePointerDown = (item: BoardItem, e: React.PointerEvent) => {
    e.stopPropagation();
    const worldPt = toWorld(e.clientX, e.clientY);
    dragRef.current = {
      kind: "rotate",
      startClient: { x: e.clientX, y: e.clientY },
      startWorld: worldPt,
      startViewport: viewport,
      initialItems: board.items,
      movingIds: new Set([item.id]),
      rotateItem: item,
      rotateCenter: { x: item.x + item.width / 2, y: item.y + item.height / 2 },
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const worldPt = toWorld(e.clientX, e.clientY);
    onCursorMove(worldPt);

    const drag = dragRef.current;
    if (!drag) return;

    if (drag.kind === "pan") {
      onChangeViewport({
        ...drag.startViewport,
        x: drag.startViewport.x + (e.clientX - drag.startClient.x),
        y: drag.startViewport.y + (e.clientY - drag.startClient.y),
      });
      return;
    }

    if (drag.kind === "marquee") {
      setMarquee({ start: drag.startWorld, end: worldPt });
      return;
    }

    if (drag.kind === "pen") {
      setDraftPen((prev) => {
        if (!prev) return prev;
        const last = prev.points[prev.points.length - 1];
        if (Math.hypot(worldPt.x - last.x, worldPt.y - last.y) < 3) return prev;
        return { ...prev, points: [...prev.points, worldPt] };
      });
      return;
    }

    if (drag.kind === "connector") {
      setDraftConnector((prev) => {
        if (!prev) return prev;
        const snap = findSnapTarget(worldPt, prev.fromId);
        return {
          ...prev,
          end: snap ? snap.pt : worldPt,
          toId: snap?.item.id,
          toAnchor: snap?.side ?? "auto",
        };
      });
      return;
    }

    if (drag.kind === "create") {
      setDraftBox((prev) => (prev ? { ...prev, end: worldPt } : prev));
      return;
    }

    if (drag.kind === "rotate" && drag.rotateItem && drag.rotateCenter) {
      const angleRad = Math.atan2(worldPt.y - drag.rotateCenter.y, worldPt.x - drag.rotateCenter.x);
      let deg = (angleRad * 180) / Math.PI + 90;
      if (e.shiftKey) deg = Math.round(deg / 15) * 15;
      else deg = Math.round(deg);
      const updated = drag.initialItems.map((it) =>
        it.id === drag.rotateItem!.id ? ({ ...it, rotation: deg } as BoardItem) : it,
      );
      onPreviewItems(updated);
      return;
    }

    if (drag.kind === "connector-endpoint" && drag.endpointConnId && drag.endpointWhich) {
      const moving = drag.initialItems.find((it) => it.id === drag.endpointConnId);
      const otherEnd = moving?.type === "connector" ? (drag.endpointWhich === "start" ? moving.toId : moving.fromId) : undefined;
      const snap = findSnapTarget(worldPt, otherEnd ?? undefined);
      const updated = drag.initialItems.map((it) => {
        if (it.id !== drag.endpointConnId || it.type !== "connector") return it;
        if (drag.endpointWhich === "start") {
          return {
            ...it,
            fromId: snap ? snap.item.id : null,
            fromAnchor: snap ? snap.side : ("auto" as const),
            startX: snap ? snap.pt.x : worldPt.x,
            startY: snap ? snap.pt.y : worldPt.y,
          };
        }
        return {
          ...it,
          toId: snap ? snap.item.id : null,
          toAnchor: snap ? snap.side : ("auto" as const),
          endX: snap ? snap.pt.x : worldPt.x,
          endY: snap ? snap.pt.y : worldPt.y,
        };
      });
      onPreviewItems(updated);
      return;
    }

    if (drag.kind === "move") {
      let dx = worldPt.x - drag.startWorld.x;
      let dy = worldPt.y - drag.startWorld.y;

      let vx: number | undefined;
      let hy: number | undefined;
      if (drag.movingIds.size === 1) {
        const onlyId = [...drag.movingIds][0];
        const orig = drag.initialItems.find((i) => i.id === onlyId);
        if (orig && orig.type !== "connector") {
          const candCenterX = orig.x + dx + orig.width / 2;
          const candCenterY = orig.y + dy + orig.height / 2;
          for (const other of drag.initialItems) {
            if (other.id === onlyId || other.type === "connector" || other.type === "frame") continue;
            const ocx = other.x + other.width / 2;
            const ocy = other.y + other.height / 2;
            if (Math.abs(candCenterX - ocx) < 6) {
              dx += ocx - candCenterX;
              vx = ocx;
            }
            if (Math.abs(candCenterY - ocy) < 6) {
              dy += ocy - candCenterY;
              hy = ocy;
            }
          }
        }
      }
      setGuides({ vx, hy });

      const updated = drag.initialItems.map((it) => {
        if (!drag.movingIds.has(it.id)) return it;
        if (it.type === "connector") {
          return {
            ...it,
            startX: it.startX + dx,
            startY: it.startY + dy,
            endX: it.endX + dx,
            endY: it.endY + dy,
          };
        }
        if (it.type === "pen") {
          return {
            ...it,
            x: it.x + dx,
            y: it.y + dy,
            points: it.points.map((p) => ({ x: p.x + dx, y: p.y + dy })),
          };
        }
        return { ...it, x: it.x + dx, y: it.y + dy };
      });
      onPreviewItems(updated);
      return;
    }

    if (drag.kind === "resize" && drag.resizeItem && drag.resizeHandle) {
      const orig = drag.resizeItem;
      const dx = worldPt.x - drag.startWorld.x;
      const dy = worldPt.y - drag.startWorld.y;
      const h = drag.resizeHandle;

      let nx = orig.x;
      let ny = orig.y;
      let nw = orig.width;
      let nh = orig.height;

      if (h.includes("e")) nw = Math.max(48, orig.width + dx);
      if (h.includes("s")) nh = Math.max(36, orig.height + dy);
      if (h.includes("w")) {
        const nextW = Math.max(48, orig.width - dx);
        nx = orig.x + (orig.width - nextW);
        nw = nextW;
      }
      if (h.includes("n")) {
        const nextH = Math.max(36, orig.height - dy);
        ny = orig.y + (orig.height - nextH);
        nh = nextH;
      }

      const updated = drag.initialItems.map((it) =>
        it.id === orig.id ? ({ ...it, x: Math.round(nx), y: Math.round(ny), width: Math.round(nw), height: Math.round(nh) } as BoardItem) : it,
      );
      onPreviewItems(updated);
    }
  };

  const handlePointerUp = () => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    setGuides({});

    if (drag.kind === "marquee" && marquee) {
      const minX = Math.min(marquee.start.x, marquee.end.x);
      const maxX = Math.max(marquee.start.x, marquee.end.x);
      const minY = Math.min(marquee.start.y, marquee.end.y);
      const maxY = Math.max(marquee.start.y, marquee.end.y);
      if (maxX - minX > 4 || maxY - minY > 4) {
        const hits = board.items
          .filter((it) => {
            if (it.type === "connector") {
              const { start, end } = resolveConnectorEndpoints(it, itemMap);
              return [start, end].every((p) => p.x >= minX && p.x <= maxX && p.y >= minY && p.y <= maxY);
            }
            if (it.type === "frame") {
              return it.x >= minX && it.x + it.width <= maxX && it.y >= minY && it.y + it.height <= maxY;
            }
            return it.x + it.width >= minX && it.x <= maxX && it.y + it.height >= minY && it.y <= maxY;
          })
          .map((it) => it.id);
        onSelectIds(hits);
      }
      setMarquee(null);
      return;
    }

    if (drag.kind === "pen" && draftPen) {
      if (draftPen.points.length >= 2) {
        const xs = draftPen.points.map((p) => p.x);
        const ys = draftPen.points.map((p) => p.y);
        const minX = Math.min(...xs);
        const minY = Math.min(...ys);
        const maxZ = board.items.reduce((m, i) => Math.max(m, i.zIndex ?? 0), 0);
        const item: PenItem = {
          id: uid("pen"),
          type: "pen",
          x: minX,
          y: minY,
          width: Math.max(4, Math.max(...xs) - minX),
          height: Math.max(4, Math.max(...ys) - minY),
          points: draftPen.points,
          stroke: draftPen.stroke,
          strokeWidth: draftPen.strokeWidth,
          isHighlighter: draftPen.isHighlighter,
          zIndex: maxZ + 1,
          createdBy: "user",
        };
        onCommitItems([...board.items, item]);
      }
      setDraftPen(null);
      return;
    }

    if (drag.kind === "connector" && draftConnector) {
      const dist = Math.hypot(draftConnector.end.x - draftConnector.start.x, draftConnector.end.y - draftConnector.start.y);
      const source = draftConnector.fromId ? itemMap.get(draftConnector.fromId) : undefined;
      const { end } = draftConnector;
      const backOnSource =
        !draftConnector.toId && !!source && end.x >= source.x && end.x <= source.x + source.width && end.y >= source.y && end.y <= source.y + source.height;
      if (!backOnSource && (dist > 14 || (draftConnector.fromId && draftConnector.toId && draftConnector.fromId !== draftConnector.toId))) {
        const maxZ = board.items.reduce((m, i) => Math.max(m, i.zIndex ?? 0), 0);
        const conn: ConnectorItem = {
          id: uid("con"),
          type: "connector",
          x: 0,
          y: 0,
          width: 0,
          height: 0,
          fromId: draftConnector.fromId ?? null,
          toId: draftConnector.toId ?? null,
          fromAnchor: draftConnector.fromAnchor,
          toAnchor: draftConnector.toAnchor,
          startX: draftConnector.start.x,
          startY: draftConnector.start.y,
          endX: draftConnector.end.x,
          endY: draftConnector.end.y,
          routeStyle,
          stroke: "#1c1c1e",
          strokeWidth: 2,
          startArrow: "none",
          endArrow: "arrow",
          zIndex: maxZ + 1,
          createdBy: "user",
        };
        onCommitItems([...board.items, conn]);
        onSelectIds([conn.id]);
      }
      setDraftConnector(null);
      return;
    }

    if (drag.kind === "create" && draftBox) {
      const rawW = Math.abs(draftBox.end.x - draftBox.start.x);
      const rawH = Math.abs(draftBox.end.y - draftBox.start.y);
      const isClick = rawW < 12 && rawH < 12;
      const maxZ = board.items.reduce((m, i) => Math.max(m, i.zIndex ?? 0), 0);

      let newItem: BoardItem | null = null;
      if (draftBox.mode === "sticky") {
        const w = isClick ? 210 : Math.max(110, rawW);
        const h = isClick ? 190 : Math.max(110, rawH);
        const x = isClick ? draftBox.start.x - w / 2 : Math.min(draftBox.start.x, draftBox.end.x);
        const y = isClick ? draftBox.start.y - h / 2 : Math.min(draftBox.start.y, draftBox.end.y);
        const preset = flowlab_PALETTE.stickyColors.find((c) => c.fill === stickyColor);
        newItem = {
          id: uid("stk"),
          type: "sticky",
          x: Math.round(x),
          y: Math.round(y),
          width: Math.round(w),
          height: Math.round(h),
          text: "",
          color: stickyColor,
          textColor: preset?.text ?? "#1c1c1e",
          fontSize: 16,
          votes: 0,
          zIndex: maxZ + 1,
          createdBy: "user",
        };
      } else if (draftBox.mode === "shape") {
        const w = isClick ? 200 : Math.max(60, rawW);
        const h = isClick ? 100 : Math.max(48, rawH);
        const x = isClick ? draftBox.start.x - w / 2 : Math.min(draftBox.start.x, draftBox.end.x);
        const y = isClick ? draftBox.start.y - h / 2 : Math.min(draftBox.start.y, draftBox.end.y);
        newItem = {
          id: uid("shp"),
          type: "shape",
          shapeKind,
          x: Math.round(x),
          y: Math.round(y),
          width: Math.round(w),
          height: Math.round(h),
          fill: "#ffffff",
          stroke: "#1c1c1e",
          strokeWidth: 2,
          text: "",
          textColor: "#1c1c1e",
          fontSize: 14,
          zIndex: maxZ + 1,
          createdBy: "user",
        };
      } else if (draftBox.mode === "text") {
        const w = isClick ? 240 : Math.max(100, rawW);
        const h = isClick ? 48 : Math.max(36, rawH);
        const x = isClick ? draftBox.start.x - w / 2 : Math.min(draftBox.start.x, draftBox.end.x);
        const y = isClick ? draftBox.start.y - h / 2 : Math.min(draftBox.start.y, draftBox.end.y);
        newItem = {
          id: uid("txt"),
          type: "text",
          x: Math.round(x),
          y: Math.round(y),
          width: Math.round(w),
          height: Math.round(h),
          text: "Double-click to edit",
          fontSize: 20,
          fontWeight: "semibold",
          color: "#1c1c1e",
          align: "left",
          zIndex: maxZ + 1,
          createdBy: "user",
        };
      } else if (draftBox.mode === "frame") {
        const w = isClick ? 620 : Math.max(200, rawW);
        const h = isClick ? 400 : Math.max(160, rawH);
        const x = isClick ? draftBox.start.x - w / 2 : Math.min(draftBox.start.x, draftBox.end.x);
        const y = isClick ? draftBox.start.y - h / 2 : Math.min(draftBox.start.y, draftBox.end.y);
        newItem = {
          id: uid("frm"),
          type: "frame",
          title: "Frame",
          x: Math.round(x),
          y: Math.round(y),
          width: Math.round(w),
          height: Math.round(h),
          fill: "#ffffff",
          borderColor: "#d8dae2",
          zIndex: 0,
          createdBy: "user",
        };
      } else if (draftBox.mode === "card") {
        const w = isClick ? 260 : Math.max(180, rawW);
        const h = isClick ? 140 : Math.max(100, rawH);
        const x = isClick ? draftBox.start.x - w / 2 : Math.min(draftBox.start.x, draftBox.end.x);
        const y = isClick ? draftBox.start.y - h / 2 : Math.min(draftBox.start.y, draftBox.end.y);
        newItem = {
          id: uid("crd"),
          type: "card",
          x: Math.round(x),
          y: Math.round(y),
          width: Math.round(w),
          height: Math.round(h),
          title: "New Card",
          description: "Double-click to edit notes...",
          tag: "Task",
          tagColor: flowlab_PALETTE.blue,
          status: "todo",
          votes: 0,
          zIndex: maxZ + 1,
          createdBy: "user",
        };
      }

      setDraftBox(null);
      if (newItem) {
        onCommitItems([...board.items, newItem]);
        onSelectIds([newItem.id]);
        onSelectTool("select");
        if (newItem.type === "sticky" || newItem.type === "text" || newItem.type === "shape") {
          setEditingId(newItem.id);
        }
      }
      return;
    }

    if (drag.kind === "move" || drag.kind === "resize" || drag.kind === "rotate" || drag.kind === "connector-endpoint") {
      // A click without movement changes nothing, so it must not add an undo step.
      if (board.items !== drag.initialItems) onCommitItems(board.items, true, drag.initialItems);
    }
  };

  // The mouse can be released over a toolbar or the minimap; finish the drag there too.
  const pointerUpRef = useRef(handlePointerUp);
  pointerUpRef.current = handlePointerUp;
  useEffect(() => {
    const finish = () => pointerUpRef.current();
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
    return () => {
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
    };
  }, []);

  const commitItemText = (id: string, patch: Record<string, unknown>) => {
    if (textSaveTimerRef.current) {
      clearTimeout(textSaveTimerRef.current);
      textSaveTimerRef.current = null;
    }
    const next = board.items.map((it) => (it.id === id ? ({ ...it, ...patch } as BoardItem) : it));
    onCommitItems(next, true, textUndoRef.current ?? undefined);
    textUndoRef.current = null;
  };

  const scheduleTextSave = (id: string, patch: Record<string, unknown>) => {
    textUndoRef.current ??= board.items;
    if (textSaveTimerRef.current) clearTimeout(textSaveTimerRef.current);
    textSaveTimerRef.current = window.setTimeout(() => {
      const next = board.items.map((it) => (it.id === id ? ({ ...it, ...patch } as BoardItem) : it));
      onCommitItems(next, false);
    }, 350);
  };

  const submitCommentMessage = (comment: CommentItem) => {
    const text = commentDraft.trim();
    if (!text) return;
    if (!comment.text) {
      commitItemText(comment.id, { text });
    } else {
      commitItemText(comment.id, {
        replies: [
          ...comment.replies,
          { id: uid("rep"), author: selfName || "You", text, createdAt: new Date().toISOString() },
        ],
      });
    }
    setCommentDraft("");
  };

  // Far out, draw every 2nd, 4th... line so the background stays readable.
  let step = 28 * viewport.zoom;
  while (step < 14) step *= 2;
  const bgStyle: React.CSSProperties =
    board.background === "dots"
      ? {
        backgroundColor: board.backgroundColor || "#f4f5f7",
        backgroundImage: `radial-gradient(circle, rgba(28, 28, 30, 0.16) ${Math.max(1, 1.2 * viewport.zoom)}px, transparent ${Math.max(1, 1.2 * viewport.zoom)}px)`,
        backgroundSize: `${step}px ${step}px`,
        backgroundPosition: `${viewport.x}px ${viewport.y}px`,
      }
      : board.background === "grid"
        ? {
          backgroundColor: board.backgroundColor || "#f4f5f7",
          backgroundImage: `linear-gradient(to right, rgba(28, 28, 30, 0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(28, 28, 30, 0.06) 1px, transparent 1px)`,
          backgroundSize: `${step}px ${step}px`,
          backgroundPosition: `${viewport.x}px ${viewport.y}px`,
        }
        : { backgroundColor: board.backgroundColor || "#f4f5f7" };

  const cursor =
    spacePressed || tool === "hand"
      ? "grab"
      : tool === "pen" || tool === "highlighter" || tool === "connector" || tool !== "select"
        ? "crosshair"
        : "default";

  const singleSelected = selectedIds.length === 1 ? itemMap.get(selectedIds[0]) : undefined;
  const otherCursors = presence.filter((p) => p.clientId !== selfClientId && p.boardId === board.id && p.cursor);

  return (
    <div
      ref={containerRef}
      style={{
        position: "fixed",
        inset: 0,
        overflow: "hidden",
        userSelect: editingId || openCommentId ? "text" : "none",
        cursor,
        ...bgStyle,
      }}
      onPointerDownCapture={handleRightPanStart}
      onPointerDown={handleCanvasPointerDown}
      onContextMenu={(e) => {
        if (!isTextField(e.target)) e.preventDefault();
      }}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) e.preventDefault();
      }}
      onDrop={(e) => {
        const files = [...e.dataTransfer.files].filter((f) => f.type.startsWith("image/"));
        if (files.length === 0) return;
        e.preventDefault();
        const pt = toWorld(e.clientX, e.clientY);
        files.forEach((file, idx) => onDropImageFile(file, { x: pt.x + idx * 30, y: pt.y + idx * 30 }));
      }}
    >
      {/* Transformed World Layer */}
      <div
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          transformOrigin: "0 0",
          transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})`,
        }}
      >
        {shownItems.map((item) => {
          if (item.type === "connector" || item.type === "pen") return null;
          const isSelected = selectedSet.has(item.id);
          const isEditing = editingId === item.id;
          const showPorts =
            item.type !== "frame" &&
            item.type !== "comment" &&
            (hoveredId === item.id || isSelected || tool === "connector" || draftConnector !== null);
          const canRotate =
            isSelected &&
            selectedIds.length === 1 &&
            item.type !== "frame" &&
            item.type !== "comment";

          if (lowDetail && !isSelected && !isEditing && item.type !== "comment") {
            return (
              <div
                key={item.id}
                onPointerDown={(e) => handleItemPointerDown(item, e)}
                style={lowDetailStyle(item)}
              />
            );
          }

          return (
            <div
              key={item.id}
              onPointerEnter={() => setHoveredId(item.id)}
              onPointerLeave={() => setHoveredId((c) => (c === item.id ? null : c))}
              onPointerDown={(e) => handleItemPointerDown(item, e)}
              onDoubleClick={(e) => {
                e.stopPropagation();
                if (item.type === "comment") {
                  setOpenCommentId(item.id);
                } else if (item.type !== "image") {
                  setEditingId(item.id);
                }
              }}
              style={{
                position: "absolute",
                left: item.x,
                top: item.y,
                width: item.width,
                height: item.height,
                transform: item.rotation ? `rotate(${item.rotation}deg)` : undefined,
                transformOrigin: "center center",
                outline: isSelected ? `2px ${item.groupId ? "dashed" : "solid"} #3859ff` : "none",
                outlineOffset: item.type === "frame" ? 0 : 2,
                borderRadius: item.type === "frame" ? 12 : item.type === "card" ? 10 : 4,
              }}
            >
              {/* Frame */}
              {item.type === "frame" && (
                <>
                  <div
                    style={{
                      position: "absolute",
                      inset: 0,
                      background: item.fill || "#ffffff",
                      border: `2px solid ${isSelected ? "#3859ff" : item.borderColor || "#d8dae2"}`,
                      borderRadius: 12,
                      boxShadow: "0 2px 12px rgba(28, 28, 30, 0.04)",
                    }}
                  />
                  {isEditing ? (
                    <input
                      autoFocus
                      defaultValue={item.title}
                      onPointerDown={(e) => e.stopPropagation()}
                      onChange={(e) => scheduleTextSave(item.id, { title: e.target.value || "Frame" })}
                      onBlur={(e) => {
                        commitItemText(item.id, { title: e.target.value || "Frame" });
                        setEditingId(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          commitItemText(item.id, { title: e.currentTarget.value || "Frame" });
                          setEditingId(null);
                        }
                      }}
                      style={{
                        position: "absolute",
                        top: -32,
                        left: 0,
                        fontSize: 13,
                        fontWeight: 700,
                        padding: "3px 8px",
                        borderRadius: 6,
                        border: "1.5px solid #3859ff",
                        outline: "none",
                        background: "#fff",
                      }}
                    />
                  ) : (
                    <div
                      style={{
                        position: "absolute",
                        top: -26,
                        left: 4,
                        fontSize: 13,
                        fontWeight: 700,
                        color: "#555a6a",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {item.title}
                    </div>
                  )}
                </>
              )}

              {/* Sticky Note */}
              {item.type === "sticky" && (
                <div
                  className="sticky-note-shadow sticky-font"
                  style={{
                    width: "100%",
                    height: "100%",
                    background: item.color,
                    color: item.textColor || "#1c1c1e",
                    padding: 16,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    position: "relative",
                    borderRadius: 2,
                    backgroundImage: "linear-gradient(135deg, rgba(255,255,255,0.22) 0%, rgba(0,0,0,0.03) 100%)",
                  }}
                >
                  {isEditing ? (
                    <textarea
                      autoFocus
                      defaultValue={item.text}
                      onPointerDown={(e) => e.stopPropagation()}
                      onChange={(e) => scheduleTextSave(item.id, { text: e.target.value })}
                      onBlur={(e) => {
                        commitItemText(item.id, { text: e.target.value });
                        setEditingId(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Escape") setEditingId(null);
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          commitItemText(item.id, { text: e.currentTarget.value });
                          setEditingId(null);
                        }
                      }}
                      style={{
                        width: "100%",
                        height: "100%",
                        border: "none",
                        background: "transparent",
                        resize: "none",
                        outline: "none",
                        textAlign: "center",
                        fontSize: item.fontSize || 15,
                        color: item.textColor || "#1c1c1e",
                        fontWeight: 500,
                        lineHeight: 1.38,
                      }}
                    />
                  ) : (
                    <div
                      style={{
                        fontSize: item.fontSize || 15,
                        fontWeight: 500,
                        lineHeight: 1.38,
                        textAlign: "center",
                        whiteSpace: "pre-wrap",
                        wordBreak: "break-word",
                      }}
                    >
                      {(item.text || "").replace(/\\n/g, "\n") || <span style={{ opacity: 0.45 }}>Double-click to type...</span>}
                    </div>
                  )}
                  {item.author && (
                    <span style={{ position: "absolute", left: 10, bottom: 8, fontSize: 10, fontWeight: 600, opacity: 0.55 }}>
                      {item.author}
                    </span>
                  )}
                  {(item.votes ?? 0) > 0 && (
                    <button
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        commitItemText(item.id, { votes: (item.votes ?? 0) + 1 });
                      }}
                      title="Click to vote +1"
                      style={{
                        position: "absolute",
                        right: 18,
                        bottom: 6,
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 3,
                        padding: "2px 6px",
                        borderRadius: 999,
                        border: "none",
                        background: "rgba(255,255,255,0.82)",
                        color: "#1c1c1e",
                        fontSize: 11,
                        fontWeight: 700,
                        cursor: "pointer",
                      }}
                    >
                      <ThumbsUp size={10} /> {item.votes}
                    </button>
                  )}
                  <span
                    style={{
                      position: "absolute",
                      right: 0,
                      bottom: 0,
                      width: 18,
                      height: 18,
                      background: "linear-gradient(225deg, rgba(0,0,0,0.12) 50%, transparent 50%)",
                      pointerEvents: "none",
                    }}
                  />
                </div>
              )}

              {/* Shape */}
              {item.type === "shape" && (
                <div style={{ width: "100%", height: "100%", position: "relative" }}>
                  <ShapeSvg item={item} />
                  <div
                    style={{
                      position: "absolute",
                      inset: 0,
                      padding: item.height <= 36 ? "1px 6px" : "8px 12px",
                      display: "flex",
                      alignItems: item.verticalAlign === "top" ? "flex-start" : "center",
                      justifyContent:
                        item.textAlign === "left"
                          ? "flex-start"
                          : item.textAlign === "right"
                            ? "flex-end"
                            : "center",
                    }}
                  >
                    {isEditing ? (
                      <textarea
                        autoFocus
                        defaultValue={item.text}
                        onPointerDown={(e) => e.stopPropagation()}
                        onChange={(e) => scheduleTextSave(item.id, { text: e.target.value })}
                        onBlur={(e) => {
                          commitItemText(item.id, { text: e.target.value });
                          setEditingId(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Escape") setEditingId(null);
                          if (e.key === "Enter" && !e.shiftKey) {
                            e.preventDefault();
                            commitItemText(item.id, { text: e.currentTarget.value });
                            setEditingId(null);
                          }
                        }}
                        style={{
                          width: "100%",
                          height: "85%",
                          border: "none",
                          background: "transparent",
                          resize: "none",
                          outline: "none",
                          textAlign: item.textAlign ?? "center",
                          fontSize: item.fontSize || 14,
                          fontWeight: 600,
                          color: item.textColor || "#1c1c1e",
                        }}
                      />
                    ) : (
                      <div
                        style={{
                          width: "100%",
                          fontSize: item.fontSize || 14,
                          fontWeight: 500,
                          color: item.textColor || "#1c1c1e",
                          textAlign: item.textAlign ?? "center",
                          whiteSpace: "pre-wrap",
                          wordBreak: "break-word",
                          lineHeight: 1.32,
                        }}
                      >
                        {(item.text || "").replace(/\\n/g, "\n")}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Text */}
              {item.type === "text" && (
                <div style={{ width: "100%", height: "100%", padding: 4 }}>
                  {isEditing ? (
                    <textarea
                      autoFocus
                      defaultValue={item.text}
                      onPointerDown={(e) => e.stopPropagation()}
                      onChange={(e) => scheduleTextSave(item.id, { text: e.target.value || "Text" })}
                      onBlur={(e) => {
                        commitItemText(item.id, { text: e.target.value || "Text" });
                        setEditingId(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Escape") setEditingId(null);
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          commitItemText(item.id, { text: e.currentTarget.value || "Text" });
                          setEditingId(null);
                        }
                      }}
                      style={{
                        width: "100%",
                        height: "100%",
                        border: "none",
                        background: "transparent",
                        resize: "none",
                        outline: "none",
                        fontSize: item.fontSize || 20,
                        fontWeight: item.fontWeight === "bold" ? 700 : item.fontWeight === "semibold" ? 600 : 400,
                        color: item.color || "#1c1c1e",
                        textAlign: item.align || "left",
                      }}
                    />
                  ) : (
                    <div
                      style={{
                        fontSize: item.fontSize || 20,
                        fontWeight: item.fontWeight === "bold" ? 700 : item.fontWeight === "semibold" ? 600 : 400,
                        color: item.color || "#1c1c1e",
                        textAlign: item.align || "left",
                        whiteSpace: "pre-wrap",
                        lineHeight: 1.28,
                      }}
                    >
                      {item.text}
                    </div>
                  )}
                </div>
              )}

              {/* Local Uploaded Image */}
              {item.type === "image" && (
                <img
                  src={item.src}
                  alt={item.alt || "Board image"}
                  draggable={false}
                  style={{
                    width: "100%",
                    height: "100%",
                    objectFit: "contain",
                    borderRadius: 6,
                    background: "rgba(255,255,255,0.6)",
                    boxShadow: "0 4px 14px rgba(28, 28, 30, 0.08)",
                    pointerEvents: "none",
                  }}
                />
              )}

              {/* Card */}
              {item.type === "card" && (
                <div
                  style={{
                    width: "100%",
                    height: "100%",
                    background: "#ffffff",
                    border: "1px solid #e0e2e8",
                    borderRadius: 10,
                    boxShadow: "0 4px 12px rgba(28, 28, 30, 0.08)",
                    padding: "12px 14px 12px 18px",
                    position: "relative",
                    overflow: "hidden",
                    display: "flex",
                    flexDirection: "column",
                    gap: 6,
                  }}
                >
                  <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: 5, background: item.tagColor || "#3859ff" }} />
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                    <span
                      style={{
                        fontSize: 10,
                        fontWeight: 700,
                        textTransform: "uppercase",
                        padding: "2px 7px",
                        borderRadius: 999,
                        background: "#eef2ff",
                        color: "#3859ff",
                      }}
                    >
                      {item.tag || "Card"}
                    </span>
                    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      {(item.votes ?? 0) > 0 && (
                        <span style={{ fontSize: 10, fontWeight: 700, color: "#3859ff", display: "inline-flex", alignItems: "center", gap: 2 }}>
                          <ThumbsUp size={10} /> {item.votes}
                        </span>
                      )}
                      <span style={{ fontSize: 10, fontWeight: 600, color: "#555a6a", textTransform: "capitalize" }}>
                        {item.status.replace("_", " ")}
                      </span>
                    </div>
                  </div>
                  {isEditing ? (
                    <div style={{ display: "flex", flexDirection: "column", gap: 4, flex: 1 }} onPointerDown={(e) => e.stopPropagation()}>
                      <input
                        autoFocus
                        defaultValue={item.title}
                        onBlur={(e) => commitItemText(item.id, { title: e.target.value || "Card" })}
                        style={{ fontSize: 14, fontWeight: 700, border: "1px solid #d8dae2", borderRadius: 4, padding: "2px 6px" }}
                      />
                      <textarea
                        defaultValue={item.description}
                        onBlur={(e) => {
                          commitItemText(item.id, { description: e.target.value });
                          setEditingId(null);
                        }}
                        style={{ flex: 1, fontSize: 12, border: "1px solid #d8dae2", borderRadius: 4, padding: "4px 6px", resize: "none" }}
                      />
                    </div>
                  ) : (
                    <>
                      <div style={{ fontSize: 14, fontWeight: 700, color: "#1c1c1e" }}>{item.title}</div>
                      <div style={{ fontSize: 12, color: "#555a6a", lineHeight: 1.4, whiteSpace: "pre-wrap" }}>{item.description}</div>
                    </>
                  )}
                </div>
              )}

              {/* Pinned Comment Thread */}
              {item.type === "comment" && (
                <div style={{ position: "relative", width: 34, height: 34 }}>
                  <div
                    style={{
                      width: 34,
                      height: 34,
                      borderRadius: "50% 50% 50% 4px",
                      background: item.resolved ? "#16a34a" : item.color || "#3859ff",
                      color: "#ffffff",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      boxShadow: "0 4px 12px rgba(28, 28, 30, 0.2)",
                      border: "2px solid #ffffff",
                      cursor: "pointer",
                    }}
                    title={item.text || "Open comment"}
                  >
                    {item.resolved ? <CheckCircle2 size={16} /> : <MessageSquare size={15} />}
                  </div>

                  {openCommentId === item.id && (
                    <div
                      className="flowlab-pill"
                      onPointerDown={(e) => e.stopPropagation()}
                      style={{
                        position: "absolute",
                        left: 42,
                        top: -6,
                        width: 270,
                        padding: 12,
                        zIndex: 60,
                        boxShadow: "var(--flowlab-shadow-lg)",
                        cursor: "default",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
                        <span style={{ fontSize: 11, fontWeight: 700, color: "#3859ff" }}>{item.author}</span>
                        <div style={{ display: "flex", gap: 4 }}>
                          <button
                            className="flowlab-btn-icon"
                            style={{ width: 24, height: 24 }}
                            onClick={() => commitItemText(item.id, { resolved: !item.resolved })}
                            title={item.resolved ? "Reopen thread" : "Resolve thread"}
                          >
                            <CheckCircle2 size={14} color={item.resolved ? "#16a34a" : "#555a6a"} />
                          </button>
                          <button
                            className="flowlab-btn-icon"
                            style={{ width: 24, height: 24 }}
                            onClick={() => {
                              onCommitItems(board.items.filter((x) => x.id !== item.id));
                              setOpenCommentId(null);
                            }}
                            title="Delete comment"
                          >
                            <Trash2 size={13} color="#dc2626" />
                          </button>
                          <button className="flowlab-btn-icon" style={{ width: 24, height: 24 }} onClick={() => setOpenCommentId(null)}>
                            <X size={13} />
                          </button>
                        </div>
                      </div>

                      {item.text && (
                        <div style={{ fontSize: 12.5, color: "#1c1c1e", lineHeight: 1.4, marginBottom: 8, whiteSpace: "pre-wrap" }}>
                          {item.text}
                        </div>
                      )}

                      {item.replies.length > 0 && (
                        <div style={{ borderTop: "1px solid #eceef2", paddingTop: 6, marginBottom: 8, display: "flex", flexDirection: "column", gap: 6 }}>
                          {item.replies.map((r) => (
                            <div key={r.id} style={{ fontSize: 12 }}>
                              <span style={{ fontWeight: 600, color: "#555a6a" }}>{r.author}: </span>
                              <span style={{ color: "#1c1c1e" }}>{r.text}</span>
                            </div>
                          ))}
                        </div>
                      )}

                      <div style={{ display: "flex", gap: 6 }}>
                        <input
                          autoFocus={!item.text}
                          value={commentDraft}
                          onChange={(e) => setCommentDraft(e.target.value)}
                          placeholder={item.text ? "Reply..." : "Write a comment..."}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") submitCommentMessage(item);
                          }}
                          style={{
                            flex: 1,
                            height: 30,
                            padding: "0 8px",
                            borderRadius: 6,
                            border: "1px solid #d8dae2",
                            fontSize: 12,
                            outline: "none",
                          }}
                        />
                        <button
                          className="flowlab-primary-btn"
                          style={{ height: 30, padding: "0 10px" }}
                          onClick={() => submitCommentMessage(item)}
                        >
                          <Send size={13} />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* 4 Connection Anchor Ports */}
              {showPorts &&
                (["top", "right", "bottom", "left"] as const).map((side) => {
                  const posStyle: React.CSSProperties =
                    side === "top"
                      ? { left: "50%", top: -12, transform: "translateX(-50%)" }
                      : side === "right"
                        ? { right: -12, top: "50%", transform: "translateY(-50%)" }
                        : side === "bottom"
                          ? { left: "50%", bottom: -12, transform: "translateX(-50%)" }
                          : { left: -12, top: "50%", transform: "translateY(-50%)" };
                  return (
                    <div
                      key={side}
                      onPointerDown={(e) => startConnectorFromPort(item, side, e)}
                      title="Drag to connect"
                      style={{
                        position: "absolute",
                        width: 11,
                        height: 11,
                        borderRadius: "50%",
                        background: "#ffffff",
                        border: "2px solid #3859ff",
                        cursor: "crosshair",
                        zIndex: 20,
                        ...posStyle,
                      }}
                    />
                  );
                })}

              {/* Rotation Handle */}
              {canRotate && (
                <div
                  onPointerDown={(e) => handleRotatePointerDown(item, e)}
                  title="Drag to rotate (Shift snaps 15°)"
                  style={{
                    position: "absolute",
                    left: "50%",
                    top: -28,
                    transform: "translateX(-50%)",
                    width: 18,
                    height: 18,
                    borderRadius: "50%",
                    background: "#ffffff",
                    border: "1.5px solid #3859ff",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    cursor: "grab",
                    zIndex: 25,
                    boxShadow: "0 1px 4px rgba(0,0,0,0.12)",
                  }}
                >
                  <RotateCw size={10} color="#3859ff" />
                </div>
              )}

              {/* 8 Resize Handles when singly selected */}
              {isSelected &&
                selectedIds.length === 1 &&
                item.type !== "comment" &&
                (["nw", "n", "ne", "e", "se", "s", "sw", "w"] as ResizeHandle[]).map((handle) => {
                  const pos: React.CSSProperties = {
                    top: handle.includes("n") ? -5 : handle.includes("s") ? undefined : "50%",
                    bottom: handle.includes("s") ? -5 : undefined,
                    left: handle.includes("w") ? -5 : handle.includes("e") ? undefined : "50%",
                    right: handle.includes("e") ? -5 : undefined,
                    transform:
                      !handle.includes("n") && !handle.includes("s")
                        ? "translateY(-50%)"
                        : !handle.includes("w") && !handle.includes("e")
                          ? "translateX(-50%)"
                          : undefined,
                    cursor: `${handle}-resize`,
                  };
                  return (
                    <div
                      key={handle}
                      onPointerDown={(e) => handleResizePointerDown(item, handle, e)}
                      style={{
                        position: "absolute",
                        width: 9,
                        height: 9,
                        background: "#ffffff",
                        border: "2px solid #3859ff",
                        borderRadius: 2,
                        zIndex: 25,
                        ...pos,
                      }}
                    />
                  );
                })}
            </div>
          );
        })}

        {/* World-Space SVG Overlay */}
        <svg
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            width: 1,
            height: 1,
            overflow: "visible",
            pointerEvents: "none",
          }}
        >
          <defs>
            <marker id="arrow-end" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
              <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="context-stroke" />
            </marker>
            <marker id="dot-end" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="6" markerHeight="6">
              <circle cx="5" cy="5" r="3.5" fill="context-stroke" />
            </marker>
          </defs>

          {shownItems
            .filter((i): i is PenItem => i.type === "pen")
            .map((pen) => (
              <path
                key={pen.id}
                d={pointsToSvgPath(pen.points)}
                fill="none"
                stroke={pen.stroke}
                strokeWidth={pen.strokeWidth}
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity={pen.isHighlighter ? 0.36 : 1}
                style={{ pointerEvents: tool === "select" ? "stroke" : "none", cursor: "pointer" }}
                onPointerDown={(e) => handleItemPointerDown(pen, e)}
              />
            ))}

          {draftPen && (
            <path
              d={pointsToSvgPath(draftPen.points)}
              fill="none"
              stroke={draftPen.stroke}
              strokeWidth={draftPen.strokeWidth}
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity={draftPen.isHighlighter ? 0.36 : 1}
            />
          )}

          {shownItems
            .filter((i): i is ConnectorItem => i.type === "connector")
            .map((conn) => {
              const { start, end, startSide, endSide } = resolveConnectorEndpoints(conn, itemMap);
              const { d, mid } = buildConnectorPath(start, end, conn.routeStyle, startSide, endSide);
              const isSelected = selectedSet.has(conn.id);
              const stroke = isSelected ? "#3859ff" : conn.stroke || "#1c1c1e";

              if (lowDetail && !isSelected) {
                return <path key={conn.id} d={d} fill="none" stroke={stroke} strokeWidth={conn.strokeWidth || 2} />;
              }

              return (
                <g key={conn.id}>
                  <path
                    d={d}
                    fill="none"
                    stroke="transparent"
                    strokeWidth={14}
                    style={{ pointerEvents: tool === "select" ? "stroke" : "none", cursor: "pointer" }}
                    onPointerDown={(e) => handleItemPointerDown(conn, e)}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      const nextLabel = window.prompt("Connector label:", conn.label || "");
                      if (nextLabel !== null) {
                        commitItemText(conn.id, { label: nextLabel.trim() || undefined });
                      }
                    }}
                  />
                  <path
                    d={d}
                    fill="none"
                    stroke={stroke}
                    strokeWidth={isSelected ? (conn.strokeWidth || 2) + 1 : conn.strokeWidth || 2}
                    strokeDasharray={conn.dashed ? "7 5" : undefined}
                    markerStart={conn.startArrow === "arrow" ? "url(#arrow-end)" : conn.startArrow === "dot" ? "url(#dot-end)" : undefined}
                    markerEnd={conn.endArrow === "arrow" ? "url(#arrow-end)" : conn.endArrow === "dot" ? "url(#dot-end)" : undefined}
                  />
                  {conn.label && (
                    <g transform={`translate(${mid.x}, ${mid.y})`}>
                      <rect
                        x={-(conn.label.length * 3.6 + 10)}
                        y={-12}
                        width={conn.label.length * 7.2 + 20}
                        height={24}
                        rx={12}
                        fill="#ffffff"
                        stroke={isSelected ? "#3859ff" : "#e0e2e8"}
                        strokeWidth={1.2}
                      />
                      <text x={0} y={4} textAnchor="middle" fontSize={11.5} fontWeight={600} fill="#1c1c1e" fontFamily="Inter, sans-serif">
                        {conn.label}
                      </text>
                    </g>
                  )}

                  {isSelected && singleSelected?.id === conn.id && (
                    <>
                      {(["start", "end"] as const).map((which) => {
                        const pt = which === "start" ? start : end;
                        return (
                          <circle
                            key={which}
                            cx={pt.x}
                            cy={pt.y}
                            r={6}
                            fill="#ffffff"
                            stroke="#3859ff"
                            strokeWidth={2}
                            style={{ pointerEvents: "all", cursor: "grab" }}
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              e.currentTarget.setPointerCapture(e.pointerId);
                              dragRef.current = {
                                kind: "connector-endpoint",
                                startClient: { x: e.clientX, y: e.clientY },
                                startWorld: pt,
                                startViewport: viewport,
                                initialItems: board.items,
                                movingIds: new Set(),
                                endpointWhich: which,
                                endpointConnId: conn.id,
                              };
                            }}
                          />
                        );
                      })}
                    </>
                  )}
                </g>
              );
            })}

          {draftConnector &&
            (() => {
              const draft = {
                type: "connector",
                routeStyle,
                fromId: draftConnector.fromId ?? null,
                toId: draftConnector.toId ?? null,
                fromAnchor: draftConnector.fromAnchor,
                toAnchor: draftConnector.toAnchor,
                startX: draftConnector.start.x,
                startY: draftConnector.start.y,
                endX: draftConnector.end.x,
                endY: draftConnector.end.y,
              } as ConnectorItem;
              const { start, end, startSide, endSide } = resolveConnectorEndpoints(draft, itemMap);
              const target = draft.toId ? itemMap.get(draft.toId) : undefined;
              return (
                <>
                  {target && (
                    <rect x={target.x - 4} y={target.y - 4} width={target.width + 8} height={target.height + 8} rx={8} fill="rgba(56, 89, 255, 0.08)" stroke="#3859ff" strokeWidth={2} />
                  )}
                  <path
                    d={buildConnectorPath(start, end, routeStyle, startSide, endSide).d}
                    fill="none"
                    stroke="#3859ff"
                    strokeWidth={2.2}
                    strokeDasharray="6 4"
                    markerEnd="url(#arrow-end)"
                  />
                </>
              );
            })()}

          {guides.vx !== undefined && <line x1={guides.vx} y1={-5000} x2={guides.vx} y2={5000} stroke="#3859ff" strokeWidth={1} strokeDasharray="4 4" />}
          {guides.hy !== undefined && <line x1={-5000} y1={guides.hy} x2={5000} y2={guides.hy} stroke="#3859ff" strokeWidth={1} strokeDasharray="4 4" />}

          {marquee && (
            <rect
              x={Math.min(marquee.start.x, marquee.end.x)}
              y={Math.min(marquee.start.y, marquee.end.y)}
              width={Math.abs(marquee.end.x - marquee.start.x)}
              height={Math.abs(marquee.end.y - marquee.start.y)}
              fill="rgba(56, 89, 255, 0.09)"
              stroke="#3859ff"
              strokeWidth={1.5}
            />
          )}

          {draftBox && (
            <rect
              x={Math.min(draftBox.start.x, draftBox.end.x)}
              y={Math.min(draftBox.start.y, draftBox.end.y)}
              width={Math.abs(draftBox.end.x - draftBox.start.x)}
              height={Math.abs(draftBox.end.y - draftBox.start.y)}
              fill="rgba(56, 89, 255, 0.08)"
              stroke="#3859ff"
              strokeWidth={1.5}
              strokeDasharray="5 4"
              rx={6}
            />
          )}
        </svg>

        {/* Live Collaborator Cursors */}
        {otherCursors.map((peer) => (
          <div
            key={peer.clientId}
            style={{
              position: "absolute",
              left: peer.cursor!.x,
              top: peer.cursor!.y,
              pointerEvents: "none",
              zIndex: 90,
              transition: "left 60ms linear, top 60ms linear",
            }}
          >
            <svg width="18" height="22" viewBox="0 0 18 22" style={{ display: "block" }}>
              <path d="M 1 1 L 1 17 L 6 13 L 10 20 L 13 18.5 L 9 11.5 L 15.5 11.5 Z" fill={peer.color} stroke="#ffffff" strokeWidth="1.4" />
            </svg>
            <div
              style={{
                marginLeft: 12,
                marginTop: -2,
                padding: "2px 7px",
                borderRadius: 6,
                background: peer.color,
                color: "#ffffff",
                fontSize: 10.5,
                fontWeight: 600,
                whiteSpace: "nowrap",
              }}
            >
              {peer.name}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
