import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { computeBounds, isInsideFrame } from "../shared/geometry";
import { frameHotspots } from "../shared/prototype";
import { applyPatch, type BoardPatch, diffItems, isEmptyPatch } from "../shared/merge";
import type {
  Board,
  BoardBackground,
  BoardItem,
  BoardSummary,
  CollaboratorPresence,
  FrameItem,
  ImageItem,
  McpActivityEntry,
  Point,
  RouteStyle,
  ShapeKind,
  TimerState,
  WsServerMessage,
} from "../shared/types";
import { BottomRightControls } from "./components/BottomRightControls";
import { CanvasStage, type Viewport } from "./components/CanvasStage";
import { LeftToolbar, type ToolMode } from "./components/LeftToolbar";
import { McpConnectModal } from "./components/McpConnectModal";
import { PresentOverlay } from "./components/PresentOverlay";
import { SelectionToolbar } from "./components/SelectionToolbar";
import { TopBar } from "./components/TopBar";
import { exportBoardAsJson, exportBoardAsPng, exportBoardAsSvg, exportScreensAsZip, uploadLocalImageFile } from "./utils/exportBoard";
import type { BoardTemplate } from "./utils/templates";

interface HistoryStep {
  before: BoardItem[];
  after: BoardItem[];
}

interface QueuedPatch {
  id: string;
  patch: BoardPatch;
}

const OUTBOX_PREFIX = "flowlab_outbox_";
// Used only when the browser refuses to store (full or blocked storage).
const outboxMemory = new Map<string, QueuedPatch[]>();

function readOutbox(boardId: string): QueuedPatch[] {
  const held = outboxMemory.get(boardId);
  if (held) return held;
  try {
    return JSON.parse(localStorage.getItem(OUTBOX_PREFIX + boardId) ?? "[]") as QueuedPatch[];
  } catch {
    return [];
  }
}

function writeOutbox(boardId: string, queue: QueuedPatch[]): void {
  try {
    if (queue.length === 0) localStorage.removeItem(OUTBOX_PREFIX + boardId);
    else localStorage.setItem(OUTBOX_PREFIX + boardId, JSON.stringify(queue));
    outboxMemory.delete(boardId);
  } catch {
    outboxMemory.set(boardId, queue);
  }
}

function outboxBoardIds(): string[] {
  const stored = Object.keys(localStorage)
    .filter((key) => key.startsWith(OUTBOX_PREFIX))
    .map((key) => key.slice(OUTBOX_PREFIX.length));
  return [...new Set([...stored, ...outboxMemory.keys()])];
}

/** The server's board plus the edits it has not received yet. */
function withQueued(board: Board): Board {
  return { ...board, items: readOutbox(board.id).reduce((items, e) => applyPatch(items, e.patch), board.items) };
}

export function App() {
  const [board, setBoard] = useState<Board | null>(null);
  const [boards, setBoards] = useState<BoardSummary[]>([]);
  const [wsConnected, setWsConnected] = useState(false);
  const [selfClientId, setSelfClientId] = useState<string | null>(null);
  const [presence, setPresence] = useState<CollaboratorPresence[]>([]);
  const [followingClientId, setFollowingClientId] = useState<string | null>(null);
  const [timer, setTimer] = useState<TimerState>({ running: false, durationSec: 300, remainingSec: 300, startedAt: null });

  const [recentActivity, setRecentActivity] = useState<McpActivityEntry[]>([]);
  const [aiPulse, setAiPulse] = useState(false);
  const [lastAiMessage, setLastAiMessage] = useState<string | null>(null);

  const [tool, setTool] = useState<ToolMode>("select");
  const [stickyColor, setStickyColor] = useState("#ffdf6f");
  const [shapeKind, setShapeKind] = useState<ShapeKind>("rounded");
  const [routeStyle, setRouteStyle] = useState<RouteStyle>("curved");
  const [penColor, setPenColor] = useState("#1c1c1e");

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectionScreenAnchor, setSelectionScreenAnchor] = useState<{ x: number; y: number } | null>(null);
  const [viewport, setViewport] = useState<Viewport>({ x: 80, y: 80, zoom: 0.92 });
  const [mcpModalOpen, setMcpModalOpen] = useState(false);
  const [presentingIdx, setPresentingIdx] = useState<number | null>(null);
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  // Screens left by following arrows, for the Back button.
  const [presentTrail, setPresentTrail] = useState<string[]>([]);
  const [clipboardItems, setClipboardItems] = useState<BoardItem[]>([]);

  const [historyPast, setHistoryPast] = useState<HistoryStep[]>([]);
  const [historyFuture, setHistoryFuture] = useState<HistoryStep[]>([]);
  const [saveStatus, setSaveStatus] = useState<"saved" | "saving" | "offline">("saved");
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [dataDir, setDataDir] = useState<string>("");
  const wsRef = useRef<WebSocket | null>(null);
  const boardRef = useRef<Board | null>(null);
  const followingRef = useRef<string | null>(null);
  const sendingRef = useRef(new Set<string>());
  const lastCursorSentRef = useRef(0);
  boardRef.current = board;
  followingRef.current = followingClientId;

  const fitViewportToItems = useCallback((items: BoardItem[], padding = 90) => {
    const bounds = computeBounds(items);
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const scale = Math.max(0.02, Math.min(1.25, Math.min((vw - padding * 2) / bounds.width, (vh - padding * 2) / bounds.height)));
    setViewport({
      zoom: scale,
      x: (vw - bounds.width * scale) / 2 - bounds.minX * scale,
      y: (vh - bounds.height * scale) / 2 - bounds.minY * scale,
    });
  }, []);

  // Sends the waiting patches of one board in order. They stay stored until the server has them.
  const flushOutbox = useCallback(async (boardId: string) => {
    if (sendingRef.current.has(boardId)) return;
    sendingRef.current.add(boardId);
    try {
      for (let next = readOutbox(boardId)[0]; next; next = readOutbox(boardId)[0]) {
        setSaveStatus("saving");
        const res = await fetch(`/api/boards/${encodeURIComponent(boardId)}/items`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ patch: next.patch }),
        });
        const data = (await res.json()) as { savedAt?: string; dataDir?: string; error?: string };
        if (!res.ok) {
          // A deleted board can never accept the change; anything else is retried later.
          if (data.error?.startsWith("Board not found")) writeOutbox(boardId, []);
          throw new Error(data.error ?? `HTTP ${res.status}`);
        }
        const sentId = next.id;
        writeOutbox(boardId, readOutbox(boardId).filter((e) => e.id !== sentId));
        if (data.savedAt) setLastSavedAt(data.savedAt);
        if (data.dataDir) setDataDir(data.dataDir);
      }
      setSaveStatus("saved");
    } catch {
      setSaveStatus("offline");
    } finally {
      sendingRef.current.delete(boardId);
    }
  }, []);

  const sendPatch = useCallback(
    (boardId: string, patch: BoardPatch) => {
      if (!isEmptyPatch(patch)) {
        writeOutbox(boardId, [...readOutbox(boardId), { id: Math.random().toString(36).slice(2), patch }]);
      }
      void flushOutbox(boardId);
    },
    [flushOutbox],
  );

  useEffect(() => {
    let disposed = false;
    let reconnectTimer: number | undefined;

    const connect = () => {
      const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
      const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (!disposed) setWsConnected(true);
      };

      ws.onclose = () => {
        if (!disposed) {
          setWsConnected(false);
          reconnectTimer = window.setTimeout(connect, 1500);
        }
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as WsServerMessage;
          if (msg.type === "init") {
            setSelfClientId(msg.clientId);
            setBoards(msg.boards);
            setRecentActivity(msg.recentActivity);
            setPresence(msg.presence);
            setTimer(msg.timer);
            if (msg.dataDir) setDataDir(msg.dataDir);
            setLastSavedAt(msg.board.updatedAt);

            const initialBoard = withQueued(msg.board);
            setBoard(initialBoard);
            fitViewportToItems(initialBoard.items);
            outboxBoardIds().forEach((id) => void flushOutbox(id));
          } else if (msg.type === "board:updated") {
            setBoard((cur) => {
              if (cur && cur.id !== msg.board.id && msg.source !== "ai") return cur;
              // Keep edits that are still on their way to the server.
              return withQueued(msg.board);
            });
            setLastSavedAt(msg.board.updatedAt);
            if (msg.source === "ai") {
              setAiPulse(true);
              setLastAiMessage(msg.summary || `AI called ${msg.tool || "MCP"}`);
              setTimeout(() => setAiPulse(false), 2600);
            }
          } else if (msg.type === "board:saved") {
            setSaveStatus("saved");
            setLastSavedAt(msg.savedAt);
          } else if (msg.type === "boards:list") {
            setBoards(msg.boards);
            if (boardRef.current?.id !== msg.activeBoardId) {
              fetch(`/api/boards/${encodeURIComponent(msg.activeBoardId)}`)
                .then((r) => r.json())
                .then((next: Board) => {
                  setBoard(withQueued(next));
                  setSelectedIds([]);
                  fitViewportToItems(next.items);
                })
                .catch(() => { });
            }
          } else if (msg.type === "viewport:focus") {
            const cur = boardRef.current;
            if (!cur || cur.id !== msg.boardId) return;
            const targets = msg.itemIds?.length ? cur.items.filter((i) => msg.itemIds!.includes(i.id)) : cur.items;
            if (targets.length > 0) fitViewportToItems(targets, msg.padding ?? 90);
          } else if (msg.type === "mcp:activity") {
            setRecentActivity((prev) => [msg.entry, ...prev].slice(0, 30));
          } else if (msg.type === "presence:list") {
            setPresence(msg.presence);
            const targetId = followingRef.current;
            if (targetId) {
              const target = msg.presence.find((p) => p.clientId === targetId);
              if (target?.viewport) setViewport(target.viewport);
            }
          } else if (msg.type === "timer:updated") {
            setTimer(msg.timer);
          }
        } catch {
          // Ignore malformed ws message
        }
      };
    };

    connect();
    return () => {
      disposed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, [fitViewportToItems, flushOutbox]);

  const sendPresence = useCallback((patch: { name?: string; boardId?: string; cursor?: Point; viewport?: Viewport }) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: "presence:update", ...patch }));
    }
  }, []);

  const handleViewportChange = useCallback(
    (next: Viewport) => {
      setViewport(next);
      sendPresence({ viewport: next });
    },
    [sendPresence],
  );

  const handleCursorMove = useCallback(
    (pt: Point) => {
      const now = Date.now();
      if (now - lastCursorSentRef.current < 50) return;
      lastCursorSentRef.current = now;
      sendPresence({ cursor: pt });
    },
    [sendPresence],
  );

  // Undo history belongs to one board, also when the AI switches boards.
  const boardId = board?.id;
  useEffect(() => {
    setHistoryPast([]);
    setHistoryFuture([]);
  }, [boardId]);

  const commitItems = useCallback(
    (nextItems: BoardItem[], recordHistory = true, undoItems?: BoardItem[]) => {
      const cur = boardRef.current;
      if (!cur) return;
      // After a drag or live typing the board already holds the new state, so the caller passes the old one.
      const before = undoItems ?? cur.items;
      if (recordHistory) {
        setHistoryPast((h) => [...h.slice(-39), { before, after: nextItems }]);
        setHistoryFuture([]);
      }
      setBoard({ ...cur, items: nextItems });
      sendPatch(cur.id, diffItems(before, nextItems));
    },
    [sendPatch],
  );

  const previewItems = useCallback((nextItems: BoardItem[]) => {
    setBoard((prev) => (prev ? { ...prev, items: nextItems } : prev));
  }, []);

  // Undo and redo only touch what that step changed, so later AI edits stay.
  const handleUndo = useCallback(() => {
    if (!board || historyPast.length === 0) return;
    const step = historyPast[historyPast.length - 1];
    const patch = diffItems(step.after, step.before);
    setHistoryPast((h) => h.slice(0, -1));
    setHistoryFuture((f) => [step, ...f]);
    setBoard({ ...board, items: applyPatch(board.items, patch) });
    sendPatch(board.id, patch);
  }, [board, historyPast, sendPatch]);

  const handleRedo = useCallback(() => {
    if (!board || historyFuture.length === 0) return;
    const step = historyFuture[0];
    const patch = diffItems(step.before, step.after);
    setHistoryFuture((f) => f.slice(1));
    setHistoryPast((h) => [...h, step]);
    setBoard({ ...board, items: applyPatch(board.items, patch) });
    sendPatch(board.id, patch);
  }, [board, historyFuture, sendPatch]);

  const selectedItems = useMemo(() => {
    if (!board) return [];
    const set = new Set(selectedIds);
    return board.items.filter((i) => set.has(i.id));
  }, [board, selectedIds]);

  const frames = useMemo(
    () => (board ? board.items.filter((i): i is FrameItem => i.type === "frame").sort((a, b) => a.x - b.x) : []),
    [board],
  );

  const presentFrame = presentingIdx === null ? undefined : frames[presentingIdx];
  const hotspots = useMemo(
    () => (board && presentFrame ? frameHotspots(board.items, presentFrame) : []),
    [board, presentFrame],
  );

  const showFrame = useCallback(
    (frameId: string) => {
      const idx = frames.findIndex((f) => f.id === frameId);
      if (idx < 0) return;
      setPresentingIdx(idx);
      fitViewportToItems([frames[idx]], 40);
    },
    [fitViewportToItems, frames],
  );

  const followArrow = (frameId: string) => {
    if (presentFrame) setPresentTrail((trail) => [...trail, presentFrame.id]);
    showFrame(frameId);
  };

  const goBack = useCallback(() => {
    const previous = presentTrail[presentTrail.length - 1];
    if (!previous) return;
    setPresentTrail(presentTrail.slice(0, -1));
    showFrame(previous);
  }, [presentTrail, showFrame]);

  const deleteSelected = useCallback(() => {
    if (!board || selectedIds.length === 0) return;
    const set = new Set(selectedIds);
    const next = board.items.filter((i) => {
      if (set.has(i.id)) return false;
      if (i.type === "connector" && ((i.fromId && set.has(i.fromId)) || (i.toId && set.has(i.toId)))) return false;
      return true;
    });
    commitItems(next, true);
    setSelectedIds([]);
  }, [board, commitItems, selectedIds]);

  const cloneWithOffset = useCallback(
    (sourceItems: BoardItem[], existingItems: BoardItem[]) => {
      let maxZ = existingItems.reduce((m, i) => Math.max(m, i.zIndex ?? 0), 0);
      const idMap = new Map<string, string>();
      const clones: BoardItem[] = [];

      // Copying a frame copies what is inside it.
      const picked = new Set(sourceItems.map((i) => i.id));
      for (const frame of sourceItems) {
        if (frame.type !== "frame") continue;
        const inside = existingItems.filter((i) => !picked.has(i.id) && isInsideFrame(i, frame));
        inside.forEach((i) => picked.add(i.id));
        sourceItems = [...sourceItems, ...inside];
      }

      for (const item of sourceItems) {
        if (item.type === "connector") continue;
        const newId = `${item.type.slice(0, 3)}_${Math.random().toString(36).slice(2, 9)}`;
        idMap.set(item.id, newId);
        if (item.type === "pen") {
          clones.push({
            ...item,
            id: newId,
            groupId: null,
            x: item.x + 28,
            y: item.y + 28,
            points: item.points.map((p) => ({ x: p.x + 28, y: p.y + 28 })),
            zIndex: ++maxZ,
          });
        } else {
          clones.push({ ...item, id: newId, groupId: null, x: item.x + 28, y: item.y + 28, zIndex: ++maxZ });
        }
      }
      for (const item of sourceItems) {
        if (item.type !== "connector") continue;
        const newFrom = item.fromId ? idMap.get(item.fromId) : null;
        const newTo = item.toId ? idMap.get(item.toId) : null;
        {
          clones.push({
            ...item,
            id: `con_${Math.random().toString(36).slice(2, 9)}`,
            fromId: newFrom ?? null,
            toId: newTo ?? null,
            startX: item.startX + 28,
            startY: item.startY + 28,
            endX: item.endX + 28,
            endY: item.endY + 28,
            zIndex: ++maxZ,
          });
        }
      }
      return clones.map((c) => (c.frameId && idMap.has(c.frameId) ? { ...c, frameId: idMap.get(c.frameId)! } : c));
    },
    [],
  );

  const duplicateSelected = useCallback(() => {
    if (!board || selectedIds.length === 0) return;
    const set = new Set(selectedIds);
    const source = board.items.filter((i) => set.has(i.id));
    const clones = cloneWithOffset(source, board.items);
    commitItems([...board.items, ...clones], true);
    setSelectedIds(clones.map((c) => c.id));
  }, [board, cloneWithOffset, commitItems, selectedIds]);

  const groupSelected = useCallback(() => {
    if (!board || selectedIds.length < 2) return;
    const groupId = `grp_${Math.random().toString(36).slice(2, 9)}`;
    const set = new Set(selectedIds);
    commitItems(board.items.map((it) => (set.has(it.id) ? { ...it, groupId } : it)), true);
  }, [board, commitItems, selectedIds]);

  const ungroupSelected = useCallback(() => {
    if (!board || selectedIds.length === 0) return;
    const set = new Set(selectedIds);
    const groupIds = new Set(board.items.filter((i) => set.has(i.id) && i.groupId).map((i) => i.groupId!));
    commitItems(
      board.items.map((it) => (set.has(it.id) || (it.groupId && groupIds.has(it.groupId)) ? { ...it, groupId: null } : it)),
      true,
    );
  }, [board, commitItems, selectedIds]);

  const handleUploadImageAt = useCallback(
    async (file: File, worldPt?: Point) => {
      const cur = boardRef.current;
      if (!cur) return;
      try {
        const uploaded = await uploadLocalImageFile(file);
        const cx = worldPt?.x ?? (-viewport.x + window.innerWidth / 2) / viewport.zoom - uploaded.width / 2;
        const cy = worldPt?.y ?? (-viewport.y + window.innerHeight / 2) / viewport.zoom - uploaded.height / 2;
        const maxZ = cur.items.reduce((m, i) => Math.max(m, i.zIndex ?? 0), 0);
        const item: ImageItem = {
          id: `img_${Math.random().toString(36).slice(2, 9)}`,
          type: "image",
          x: Math.round(cx),
          y: Math.round(cy),
          width: uploaded.width,
          height: uploaded.height,
          src: uploaded.url,
          alt: file.name,
          zIndex: maxZ + 1,
          createdBy: "user",
        };
        commitItems([...cur.items, item], true);
        setSelectedIds([item.id]);
        setTool("select");
      } catch (err) {
        alert(err instanceof Error ? err.message : "Image upload failed");
      }
    },
    [commitItems, viewport],
  );

  // OS Clipboard Paste (images or copied items)
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const items = [...(e.clipboardData?.items ?? [])];
      const imgEntry = items.find((i) => i.type.startsWith("image/"));
      if (imgEntry) {
        const file = imgEntry.getAsFile();
        if (file) {
          e.preventDefault();
          void handleUploadImageAt(file);
        }
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [handleUploadImageAt]);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) {
        return;
      }
      if (presentingIdx !== null) {
        if (e.key === "Escape") setPresentingIdx(null);
        else if (e.key === "Backspace") {
          e.preventDefault();
          goBack();
        } else if (e.key === "ArrowRight" || e.key === " ") {
          const next = Math.min(frames.length - 1, presentingIdx + 1);
          setPresentingIdx(next);
          if (frames[next]) fitViewportToItems([frames[next]], 40);
        } else if (e.key === "ArrowLeft") {
          const prev = Math.max(0, presentingIdx - 1);
          setPresentingIdx(prev);
          if (frames[prev]) fitViewportToItems([frames[prev]], 40);
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (board) void flushOutbox(board.id);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        handleRedo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c") {
        if (board && selectedIds.length > 0) {
          const set = new Set(selectedIds);
          const picked = board.items.filter((i) => set.has(i.id));
          const frameList = picked.filter((i): i is FrameItem => i.type === "frame");
          setClipboardItems(board.items.filter((i) => set.has(i.id) || frameList.some((f) => isInsideFrame(i, f))));
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "x") {
        if (board && selectedIds.length > 0) {
          const set = new Set(selectedIds);
          setClipboardItems(board.items.filter((i) => set.has(i.id)));
          deleteSelected();
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "v") {
        if (board && clipboardItems.length > 0) {
          e.preventDefault();
          const clones = cloneWithOffset(clipboardItems, board.items);
          commitItems([...board.items, ...clones], true);
          setClipboardItems(clones);
          setSelectedIds(clones.map((c) => c.id));
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "g") {
        e.preventDefault();
        if (e.shiftKey) ungroupSelected();
        else groupSelected();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d") {
        e.preventDefault();
        duplicateSelected();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
        e.preventDefault();
        if (board) setSelectedIds(board.items.map((i) => i.id));
        return;
      }
      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        deleteSelected();
        return;
      }
      if (e.key === "Escape") {
        setTool("select");
        setSelectedIds([]);
        setMcpModalOpen(false);
        return;
      }

      const k = e.key.toLowerCase();
      if (k === "v") setTool("select");
      else if (k === "h") setTool("hand");
      else if (k === "n") setTool("sticky");
      else if (k === "s") setTool("shape");
      else if (k === "l") setTool("connector");
      else if (k === "x") setTool("text");
      else if (k === "p") setTool("pen");
      else if (k === "m") setTool("highlighter");
      else if (k === "f") setTool("frame");
      else if (k === "c") setTool("card");
      else if (k === "k") setTool("comment");
      else if (k === "1" && board) fitViewportToItems(board.items);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    board,
    clipboardItems,
    cloneWithOffset,
    commitItems,
    deleteSelected,
    duplicateSelected,
    fitViewportToItems,
    frames,
    goBack,
    groupSelected,
    handleRedo,
    handleUndo,
    presentingIdx,
    selectedIds,
    flushOutbox,
    ungroupSelected,
  ]);

  if (!board) {
    return (
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "100%", fontSize: 14, color: "#555a6a" }}>
        Loading Flowlab...
      </div>
    );
  }

  const selfName = presence.find((p) => p.clientId === selfClientId)?.name ?? "Local User";

  const handleRenameBoard = async (title: string) => {
    const res = await fetch(`/api/boards/${encodeURIComponent(board.id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title }),
    });
    if (res.ok) setBoard(await res.json());
  };

  const handleChangeBackground = async (background: BoardBackground) => {
    const res = await fetch(`/api/boards/${encodeURIComponent(board.id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ background }),
    });
    if (res.ok) setBoard(await res.json());
  };

  const handleSwitchBoard = async (boardId: string) => {
    const res = await fetch(`/api/boards/${encodeURIComponent(boardId)}/activate`, { method: "POST" });
    if (res.ok) {
      const next = (await res.json()) as Board;
      setBoard(withQueued(next));
      setSelectedIds([]);
      setHistoryPast([]);
      setHistoryFuture([]);
      sendPresence({ boardId: next.id });
      fitViewportToItems(next.items);
    }
  };

  const handleCreateBoard = async (title: string) => {
    const res = await fetch("/api/boards", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title, setActive: true }),
    });
    if (res.ok) {
      const next = (await res.json()) as Board;
      setBoard(next);
      setSelectedIds([]);
      setHistoryPast([]);
      setHistoryFuture([]);
      sendPresence({ boardId: next.id });
      setViewport({ x: 80, y: 80, zoom: 1 });
    }
  };

  const handleDeleteBoard = async (boardId: string) => {
    const res = await fetch(`/api/boards/${encodeURIComponent(boardId)}`, { method: "DELETE" });
    if (res.ok) {
      const data = (await res.json()) as { activeBoardId: string };
      await handleSwitchBoard(data.activeBoardId);
    }
  };

  const handleImportJson = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Partial<Board>;
      if (Array.isArray(parsed.items)) {
        commitItems(parsed.items, true);
        fitViewportToItems(parsed.items);
      }
    } catch {
      alert("Invalid Flowlab JSON file.");
    }
  };

  const handleInsertTemplate = (tpl: BoardTemplate) => {
    const cx = (-viewport.x + window.innerWidth / 2) / viewport.zoom - 420;
    const cy = (-viewport.y + window.innerHeight / 2) / viewport.zoom - 220;
    const maxZ = board.items.reduce((m, i) => Math.max(m, i.zIndex ?? 0), 0);
    const created = tpl.build(Math.round(cx), Math.round(cy), maxZ + 1);
    commitItems([...board.items, ...created], true);
    setSelectedIds(created.map((c) => c.id));
    fitViewportToItems(created, 90);
  };

  const patchSelected = (patch: Record<string, unknown>) => {
    const set = new Set(selectedIds);
    const next = board.items.map((it) => (set.has(it.id) ? ({ ...it, ...patch } as BoardItem) : it));
    commitItems(next, true);
  };

  const voteSelected = () => {
    const set = new Set(selectedIds);
    const next = board.items.map((it) =>
      set.has(it.id) && (it.type === "sticky" || it.type === "card") ? { ...it, votes: (it.votes ?? 0) + 1 } : it,
    );
    commitItems(next, true);
  };

  const bringForward = () => {
    const maxZ = board.items.reduce((m, i) => Math.max(m, i.zIndex ?? 0), 0);
    patchSelected({ zIndex: maxZ + 1 });
  };

  const sendBackward = () => {
    const minZ = board.items.reduce((m, i) => Math.min(m, i.zIndex ?? 1), 1);
    patchSelected({ zIndex: Math.max(0, minZ - 1) });
  };

  const runExport = async (message: string, task: () => Promise<void>) => {
    setExportStatus(message);
    try {
      await task();
      setExportStatus(null);
    } catch (error) {
      setExportStatus(`Export failed: ${error instanceof Error ? error.message : String(error)}`);
      setTimeout(() => setExportStatus(null), 6000);
    }
  };

  // Play starts at the selected screen (or the screen of the selected element), else at the first one.
  const startPresentation = () => {
    if (frames.length === 0) return;
    const selected = board.items.find((i) => selectedIds.includes(i.id));
    const frameId = selected?.type === "frame" ? selected.id : selected?.frameId;
    const start = Math.max(0, frames.findIndex((f) => f.id === frameId));
    setSelectedIds([]);
    setPresentTrail([]);
    setPresentingIdx(start);
    fitViewportToItems([frames[start]], 40);
  };

  return (
    <div style={{ width: "100%", height: "100%", position: "relative" }}>
      <CanvasStage
        board={board}
        tool={tool}
        stickyColor={stickyColor}
        shapeKind={shapeKind}
        routeStyle={routeStyle}
        penColor={penColor}
        viewport={viewport}
        selectedIds={selectedIds}
        presence={presence}
        selfClientId={selfClientId}
        selfName={selfName}
        onChangeViewport={handleViewportChange}
        onSelectIds={setSelectedIds}
        onCommitItems={commitItems}
        onPreviewItems={previewItems}
        onSelectTool={setTool}
        onSelectionScreenAnchor={setSelectionScreenAnchor}
        onCursorMove={handleCursorMove}
        onDropImageFile={(file, pt) => void handleUploadImageAt(file, pt)}
      />

      {presentingIdx !== null && (
        <PresentOverlay viewport={viewport} hotspots={hotspots} frames={frames} onOpenFrame={followArrow} />
      )}

      {presentingIdx === null ? (
        <>
          <TopBar
            board={board}
            boards={boards}
            wsConnected={wsConnected}
            saveStatus={saveStatus}
            lastSavedAt={lastSavedAt}
            dataDir={dataDir}
            aiPulse={aiPulse}
            lastAiMessage={lastAiMessage}
            presence={presence}
            selfClientId={selfClientId}
            followingClientId={followingClientId}
            timer={timer}
            frameCount={frames.length}
            onSaveNow={() => void flushOutbox(board.id)}
            onRenameBoard={handleRenameBoard}
            onSwitchBoard={handleSwitchBoard}
            onCreateBoard={handleCreateBoard}
            onDeleteBoard={handleDeleteBoard}
            onChangeBackground={handleChangeBackground}
            onExportPng={() => void runExport("Creating PNG...", () => exportBoardAsPng(board, selectedIds))}
            onExportScreens={() =>
              void runExport("Preparing screens...", () =>
                exportScreensAsZip(board, (done, total) => setExportStatus(`Screen ${done} / ${total}`)),
              )
            }
            onExportSvg={() => void exportBoardAsSvg(board)}
            onExportJson={() => exportBoardAsJson(board)}
            onImportJson={handleImportJson}
            onToggleFollow={(cid) => {
              setFollowingClientId((cur) => {
                const next = cur === cid ? null : cid;
                if (next) {
                  const target = presence.find((p) => p.clientId === next);
                  if (target?.viewport) setViewport(target.viewport);
                }
                return next;
              });
            }}
            onChangeDisplayName={(name) => sendPresence({ name })}
            onControlTimer={(action, durationSec) => {
              if (wsRef.current?.readyState === WebSocket.OPEN) {
                wsRef.current.send(JSON.stringify({ type: "timer:control", action, durationSec }));
              }
            }}
            onStartPresent={startPresentation}
            onOpenMcpModal={() => setMcpModalOpen(true)}
          />

          <LeftToolbar
            tool={tool}
            onSelectTool={setTool}
            stickyColor={stickyColor}
            onChangeStickyColor={setStickyColor}
            shapeKind={shapeKind}
            onChangeShapeKind={setShapeKind}
            routeStyle={routeStyle}
            onChangeRouteStyle={setRouteStyle}
            penColor={penColor}
            onChangePenColor={setPenColor}
            onInsertTemplate={handleInsertTemplate}
            onUploadImage={(file) => void handleUploadImageAt(file)}
            canUndo={historyPast.length > 0}
            canRedo={historyFuture.length > 0}
            onUndo={handleUndo}
            onRedo={handleRedo}
          />

          <SelectionToolbar
            selectedItems={selectedItems}
            screenAnchor={selectionScreenAnchor}
            onPatchSelected={patchSelected}
            onGroupSelected={groupSelected}
            onUngroupSelected={ungroupSelected}
            onVoteSelected={voteSelected}
            onBringForward={bringForward}
            onSendBackward={sendBackward}
            onDuplicate={duplicateSelected}
            onDelete={deleteSelected}
          />

          <BottomRightControls
            items={board.items}
            viewport={viewport}
            onChangeViewport={handleViewportChange}
            onFitToScreen={() => fitViewportToItems(board.items)}
            onFocusItem={(item) => fitViewportToItems([item], 120)}
            onStartPresent={startPresentation}
          />
        </>
      ) : (
        <div
          className="flowlab-pill"
          style={{
            position: "fixed",
            bottom: 22,
            left: "50%",
            transform: "translateX(-50%)",
            display: "flex",
            alignItems: "center",
            gap: 10,
            padding: "8px 14px",
            zIndex: 90,
            boxShadow: "var(--flowlab-shadow-lg)",
          }}
        >
          <button
            className="flowlab-btn-icon"
            disabled={presentTrail.length === 0}
            onClick={goBack}
            title="Back (Backspace)"
            style={{ width: "auto", padding: "0 8px", fontSize: 12, fontWeight: 600, opacity: presentTrail.length ? 1 : 0.4 }}
          >
            ↩ Back
          </button>
          <div style={{ width: 1, height: 18, background: "#e0e2e8" }} />
          <button
            className="flowlab-btn-icon"
            disabled={presentingIdx <= 0}
            onClick={() => {
              const prev = Math.max(0, presentingIdx - 1);
              setPresentingIdx(prev);
              if (frames[prev]) fitViewportToItems([frames[prev]], 40);
            }}
          >
            <ChevronLeft size={18} />
          </button>
          <span style={{ fontSize: 13, fontWeight: 600 }}>
            {frames[presentingIdx]?.title || "Frame"} ({presentingIdx + 1} / {frames.length})
          </span>
          <button
            className="flowlab-btn-icon"
            disabled={presentingIdx >= frames.length - 1}
            onClick={() => {
              const next = Math.min(frames.length - 1, presentingIdx + 1);
              setPresentingIdx(next);
              if (frames[next]) fitViewportToItems([frames[next]], 40);
            }}
          >
            <ChevronRight size={18} />
          </button>
          <div style={{ width: 1, height: 18, background: "#e0e2e8" }} />
          <button className="flowlab-btn-icon" onClick={() => setPresentingIdx(null)} title="Exit presentation (Esc)">
            <X size={16} />
          </button>
        </div>
      )}

      {exportStatus && (
        <div
          className="flowlab-pill"
          style={{ position: "fixed", bottom: 22, left: "50%", transform: "translateX(-50%)", padding: "10px 16px", fontSize: 13, fontWeight: 600, zIndex: 95, boxShadow: "var(--flowlab-shadow-lg)" }}
        >
          {exportStatus}
        </div>
      )}

      <McpConnectModal
        open={mcpModalOpen}
        boardId={board.id}
        boardTitle={board.title}
        recentActivity={recentActivity}
        onClose={() => setMcpModalOpen(false)}
      />
    </div>
  );
}
