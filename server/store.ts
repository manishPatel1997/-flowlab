import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import {
  type AnchorSide,
  type ArrowHead,
  type Board,
  type BoardBackground,
  type BoardItem,
  type BoardSummary,
  type CardItem,
  type CommentItem,
  type ConnectorItem,
  type FrameItem,
  type ImageItem,
  type McpActivityEntry,
  flowlab_PALETTE,
  type PenItem,
  type RouteStyle,
  type ShapeItem,
  type ShapeKind,
  type StickyItem,
  type TextItem,
  type TimerState,
} from "../shared/types.js";
import { computeBounds } from "../shared/geometry.js";

interface PersistedState {
  activeBoardId: string;
  boards: Board[];
}

export interface DiagramNodeInput {
  key?: string;
  kind?: "shape" | "sticky" | "text" | "card";
  shapeKind?: ShapeKind;
  text: string;
  subtitle?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  dashed?: boolean;
  textColor?: string;
  fontSize?: number;
  textAlign?: "left" | "center" | "right";
  verticalAlign?: "top" | "middle";
  tag?: string;
  status?: CardItem["status"];
}

function normalizeText(value?: string): string {
  return value ? value.replace(/\\n/g, "\n") : "";
}

export interface DiagramEdgeInput {
  from: string;
  to: string;
  label?: string;
  routeStyle?: RouteStyle;
  stroke?: string;
  strokeWidth?: number;
  dashed?: boolean;
  startArrow?: ArrowHead;
  endArrow?: ArrowHead;
  fromAnchor?: AnchorSide;
  toAnchor?: AnchorSide;
}

export interface DrawDiagramInput {
  frameTitle?: string;
  frameFill?: string;
  layout?: "manual" | "flowchart-lr" | "flowchart-tb" | "grid" | "mindmap";
  originX?: number;
  originY?: number;
  gapX?: number;
  gapY?: number;
  nodes: DiagramNodeInput[];
  edges?: DiagramEdgeInput[];
}

type BoardChangeListener = (event: {
  type: "board:updated" | "boards:list" | "viewport:focus" | "mcp:activity" | "timer:updated";
  board?: Board;
  boardId?: string;
  source?: "user" | "ai";
  tool?: string;
  summary?: string;
  senderClientId?: string;
  itemIds?: string[];
  padding?: number;
  entry?: McpActivityEntry;
  timer?: TimerState;
}) => void;

function nowIso(): string {
  return new Date().toISOString();
}

function makeId(prefix = "it"): string {
  return `${prefix}_${randomUUID().slice(0, 8)}`;
}

function createWelcomeBoard(): Board {
  const ts = nowIso();
  const boardId = "board_welcome";
  const frameId = "frm_welcome";

  const frame: FrameItem = {
    id: frameId,
    type: "frame",
    title: "Flowlab — Local Workspace + MCP Overview",
    x: 80,
    y: 70,
    width: 1120,
    height: 610,
    fill: "#ffffff",
    borderColor: "#d8dae2",
    zIndex: 0,
    createdBy: "ai",
  };

  const titleText: TextItem = {
    id: "txt_welcome",
    type: "text",
    x: 120,
    y: 115,
    width: 660,
    height: 48,
    text: "100% Local Whiteboard — Connect any AI via MCP",
    fontSize: 26,
    fontWeight: "bold",
    color: flowlab_PALETTE.ink,
    align: "left",
    zIndex: 2,
    frameId,
    createdBy: "ai",
  };

  const n1: ShapeItem = {
    id: "shp_ai_client",
    type: "shape",
    shapeKind: "rounded",
    x: 130,
    y: 220,
    width: 220,
    height: 110,
    fill: "#eef2ff",
    stroke: "#3859ff",
    strokeWidth: 2,
    text: "Any AI Coding Agent\n(Antigravity, Cursor, Claude, Codex)",
    textColor: "#1c1c1e",
    fontSize: 14,
    zIndex: 3,
    frameId,
    createdBy: "ai",
  };

  const n2: ShapeItem = {
    id: "shp_mcp",
    type: "shape",
    shapeKind: "diamond",
    x: 450,
    y: 210,
    width: 200,
    height: 130,
    fill: "#ffdf6f",
    stroke: "#1c1c1e",
    strokeWidth: 2,
    text: "Local MCP\n/mcp & stdio",
    textColor: "#1c1c1e",
    fontSize: 14,
    zIndex: 3,
    frameId,
    createdBy: "ai",
  };

  const n3: ShapeItem = {
    id: "shp_canvas",
    type: "shape",
    shapeKind: "rounded",
    x: 760,
    y: 220,
    width: 230,
    height: 110,
    fill: "#dcfce7",
    stroke: "#15803d",
    strokeWidth: 2,
    text: "Infinite Flowlab Canvas\nLocal Disk + WS Sync",
    textColor: "#1c1c1e",
    fontSize: 14,
    zIndex: 3,
    frameId,
    createdBy: "ai",
  };

  const c1: ConnectorItem = {
    id: "con_1",
    type: "connector",
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    fromId: n1.id,
    toId: n2.id,
    fromAnchor: "right",
    toAnchor: "left",
    startX: 350,
    startY: 275,
    endX: 450,
    endY: 275,
    routeStyle: "curved",
    stroke: "#3859ff",
    strokeWidth: 2,
    startArrow: "none",
    endArrow: "arrow",
    label: "JSON-RPC",
    zIndex: 4,
    createdBy: "ai",
  };

  const c2: ConnectorItem = {
    id: "con_2",
    type: "connector",
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    fromId: n2.id,
    toId: n3.id,
    fromAnchor: "right",
    toAnchor: "left",
    startX: 650,
    startY: 275,
    endX: 760,
    endY: 275,
    routeStyle: "curved",
    stroke: "#15803d",
    strokeWidth: 2,
    startArrow: "none",
    endArrow: "arrow",
    label: "draw_diagram",
    zIndex: 4,
    createdBy: "ai",
  };

  const s1: StickyItem = {
    id: "stk_1",
    type: "sticky",
    x: 130,
    y: 430,
    width: 210,
    height: 190,
    text: "1. Click 'AI / MCP Connect' in the top-right bar to copy your local MCP endpoint URL.",
    color: "#ffdf6f",
    textColor: "#1c1c1e",
    fontSize: 15,
    author: "Setup",
    votes: 1,
    zIndex: 5,
    frameId,
    createdBy: "ai",
  };

  const s2: StickyItem = {
    id: "stk_2",
    type: "sticky",
    x: 380,
    y: 430,
    width: 210,
    height: 190,
    text: "2. Drop images, pin comments (K), rotate & group (Ctrl+G), or present Frames like slides!",
    color: "#85b6ff",
    textColor: "#1c1c1e",
    fontSize: 15,
    author: "Features",
    votes: 2,
    zIndex: 5,
    frameId,
    createdBy: "ai",
  };

  const s3: StickyItem = {
    id: "stk_3",
    type: "sticky",
    x: 630,
    y: 430,
    width: 210,
    height: 190,
    text: "3. Everything saves locally in data/boards.json and data/uploads/ with zero cloud lock-in.",
    color: "#7ed996",
    textColor: "#1c1c1e",
    fontSize: 15,
    author: "Local First",
    votes: 1,
    zIndex: 5,
    frameId,
    createdBy: "ai",
  };

  const card1: CardItem = {
    id: "crd_1",
    type: "card",
    x: 880,
    y: 430,
    width: 270,
    height: 175,
    title: "Shortcuts Cheat-Sheet",
    description:
      "V: Select | H/Space: Pan | N: Sticky | S: Shape | L: Line | I: Image | K: Comment | F: Frame | Ctrl+G: Group | Ctrl+C/V: Copy/Paste",
    tag: "Tips",
    tagColor: "#3859ff",
    status: "note",
    votes: 0,
    zIndex: 5,
    frameId,
    createdBy: "ai",
  };

  const comment1: CommentItem = {
    id: "cmt_welcome",
    type: "comment",
    x: 1005,
    y: 205,
    width: 34,
    height: 34,
    author: "AI Assistant",
    text: "Click any comment pin like this to add review notes or mark threads resolved.",
    resolved: false,
    color: "#3859ff",
    replies: [],
    createdAt: ts,
    zIndex: 8,
    frameId,
    createdBy: "ai",
  };

  return {
    id: boardId,
    title: "Architecture & AI Whiteboard",
    background: "dots",
    backgroundColor: flowlab_PALETTE.canvasBg,
    items: [frame, titleText, n1, n2, n3, c1, c2, s1, s2, s3, card1, comment1],
    createdAt: ts,
    updatedAt: ts,
  };
}

export function resolveProjectRoot(): string {
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i++) {
    if (fs.existsSync(path.join(dir, "package.json"))) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return process.cwd();
}

export function resolveDefaultDataDir(): string {
  return process.env.FLOWLAB_DATA_DIR || process.env.flowlab_DATA_DIR || path.join(resolveProjectRoot(), "data");
}

export class BoardStore {
  readonly dataDir: string;
  readonly uploadsDir: string;
  private readonly filePath: string;
  private readonly backupPath: string;
  private state: PersistedState;
  private listeners = new Set<BoardChangeListener>();
  private recentActivity: McpActivityEntry[] = [];
  private timer: TimerState = {
    running: false,
    durationSec: 300,
    remainingSec: 300,
    startedAt: null,
  };

  constructor(dataDir = resolveDefaultDataDir()) {
    this.dataDir = dataDir;
    this.uploadsDir = path.join(dataDir, "uploads");
    fs.mkdirSync(this.dataDir, { recursive: true });
    fs.mkdirSync(this.uploadsDir, { recursive: true });
    this.filePath = path.join(dataDir, "boards.json");
    this.backupPath = path.join(dataDir, "boards.json.bak");
    this.state = this.loadOrInit();
  }

  private tryReadState(targetPath: string): PersistedState | null {
    if (!fs.existsSync(targetPath)) return null;
    try {
      const raw = fs.readFileSync(targetPath, "utf8");
      const parsed = JSON.parse(raw) as PersistedState;
      if (Array.isArray(parsed.boards) && parsed.boards.length > 0) {
        const activeExists = parsed.boards.some((b) => b.id === parsed.activeBoardId);
        return {
          activeBoardId: activeExists ? parsed.activeBoardId : parsed.boards[0].id,
          boards: parsed.boards,
        };
      }
    } catch {
      return null;
    }
    return null;
  }

  private loadOrInit(): PersistedState {
    const primary = this.tryReadState(this.filePath);
    if (primary) return primary;

    if (fs.existsSync(this.filePath)) {
      // Preserve unreadable primary file instead of overwriting it silently
      const corruptPath = path.join(this.dataDir, `boards.corrupt.${Date.now()}.json`);
      try {
        fs.copyFileSync(this.filePath, corruptPath);
      } catch {
        // Best-effort preservation
      }
    }

    const backup = this.tryReadState(this.backupPath);
    if (backup) {
      this.persist(backup);
      return backup;
    }

    const welcome = createWelcomeBoard();
    const initial: PersistedState = {
      activeBoardId: welcome.id,
      boards: [welcome],
    };
    this.persist(initial);
    return initial;
  }

  private persist(state = this.state): void {
    fs.mkdirSync(this.dataDir, { recursive: true });
    const json = JSON.stringify(state, null, 2);
    const tmp = `${this.filePath}.${randomUUID().slice(0, 6)}.tmp`;
    fs.writeFileSync(tmp, json, "utf8");

    try {
      fs.renameSync(tmp, this.filePath);
    } catch {
      // Windows antivirus / indexer can occasionally hold a file handle during rename
      fs.writeFileSync(this.filePath, json, "utf8");
      try {
        fs.unlinkSync(tmp);
      } catch {
        // Ignore cleanup error
      }
    }

    // Mirror the newly committed state into boards.json.bak so recovery never lags behind by 1 edit
    try {
      fs.copyFileSync(this.filePath, this.backupPath);
    } catch {
      // Best-effort backup
    }
  }

  flushSync(): void {
    this.persist(this.state);
  }

  subscribe(listener: BoardChangeListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(event: Parameters<BoardChangeListener>[0]): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // Keep other listeners running
      }
    }
  }

  getTimerState(): TimerState {
    if (this.timer.running && this.timer.startedAt !== null) {
      const elapsed = Math.floor((Date.now() - this.timer.startedAt) / 1000);
      const rem = Math.max(0, this.timer.remainingSec - elapsed);
      if (rem === 0) {
        this.timer = { ...this.timer, running: false, remainingSec: 0, startedAt: null };
      } else {
        return { ...this.timer, remainingSec: rem };
      }
    }
    return this.timer;
  }

  controlTimer(action: "start" | "pause" | "reset" | "set", durationSec?: number): TimerState {
    const current = this.getTimerState();
    if (action === "set") {
      const nextDur = Math.max(10, Math.min(3600, Math.round(durationSec ?? 300)));
      this.timer = { running: false, durationSec: nextDur, remainingSec: nextDur, startedAt: null };
    } else if (action === "start") {
      const rem = current.remainingSec > 0 ? current.remainingSec : current.durationSec;
      this.timer = { ...current, running: true, remainingSec: rem, startedAt: Date.now() };
    } else if (action === "pause") {
      this.timer = { ...current, running: false, startedAt: null };
    } else if (action === "reset") {
      this.timer = { running: false, durationSec: current.durationSec, remainingSec: current.durationSec, startedAt: null };
    }
    const snapshot = this.getTimerState();
    this.emit({ type: "timer:updated", timer: snapshot });
    return snapshot;
  }

  getRecentActivity(): McpActivityEntry[] {
    return this.recentActivity;
  }

  recordActivity(tool: string, boardId: string, summary: string): McpActivityEntry {
    const entry: McpActivityEntry = {
      id: makeId("act"),
      timestamp: nowIso(),
      tool,
      boardId,
      summary,
    };
    this.recentActivity = [entry, ...this.recentActivity].slice(0, 30);
    this.emit({ type: "mcp:activity", entry });
    return entry;
  }

  getActiveBoardId(): string {
    return this.state.activeBoardId;
  }

  listBoards(): BoardSummary[] {
    return this.state.boards.map((b) => ({
      id: b.id,
      title: b.title,
      itemCount: b.items.length,
      background: b.background,
      updatedAt: b.updatedAt,
    }));
  }

  getBoard(boardId?: string): Board {
    const targetId = boardId || this.state.activeBoardId;
    const found = this.state.boards.find((b) => b.id === targetId);
    if (!found) {
      throw new Error(`Board not found: ${targetId}`);
    }
    return found;
  }

  setActiveBoard(boardId: string): Board {
    const board = this.getBoard(boardId);
    this.state.activeBoardId = board.id;
    this.persist();
    this.emit({ type: "boards:list", boardId: board.id });
    return board;
  }

  createBoard(opts: {
    title: string;
    background?: BoardBackground;
    backgroundColor?: string;
    setActive?: boolean;
  }): Board {
    const ts = nowIso();
    const board: Board = {
      id: makeId("board"),
      title: opts.title.trim() || "Untitled Board",
      background: opts.background ?? "dots",
      backgroundColor: opts.backgroundColor ?? flowlab_PALETTE.canvasBg,
      items: [],
      createdAt: ts,
      updatedAt: ts,
    };
    this.state.boards.unshift(board);
    if (opts.setActive ?? true) {
      this.state.activeBoardId = board.id;
    }
    this.persist();
    this.emit({ type: "boards:list", boardId: this.state.activeBoardId });
    return board;
  }

  updateBoardMeta(
    boardId: string,
    patch: { title?: string; background?: BoardBackground; backgroundColor?: string },
    source: "user" | "ai" = "user",
  ): Board {
    const board = this.getBoard(boardId);
    if (patch.title !== undefined) board.title = patch.title.trim() || "Untitled Board";
    if (patch.background !== undefined) board.background = patch.background;
    if (patch.backgroundColor !== undefined) board.backgroundColor = patch.backgroundColor;
    board.updatedAt = nowIso();
    this.persist();
    this.emit({ type: "board:updated", board, source });
    this.emit({ type: "boards:list", boardId: this.state.activeBoardId });
    return board;
  }

  deleteBoard(boardId: string): { deletedId: string; activeBoardId: string } {
    if (this.state.boards.length <= 1) {
      throw new Error("Cannot delete the last remaining board");
    }
    const idx = this.state.boards.findIndex((b) => b.id === boardId);
    if (idx === -1) throw new Error(`Board not found: ${boardId}`);
    this.state.boards.splice(idx, 1);
    if (this.state.activeBoardId === boardId) {
      this.state.activeBoardId = this.state.boards[0].id;
    }
    this.persist();
    this.emit({ type: "boards:list", boardId: this.state.activeBoardId });
    return { deletedId: boardId, activeBoardId: this.state.activeBoardId };
  }

  replaceItems(
    boardId: string,
    items: BoardItem[],
    source: "user" | "ai" = "user",
    tool?: string,
    summary?: string,
    senderClientId?: string,
  ): Board {
    const board = this.getBoard(boardId);
    board.items = items;
    board.updatedAt = nowIso();
    this.persist();
    this.emit({ type: "board:updated", board, source, tool, summary, senderClientId });
    this.emit({ type: "boards:list", boardId: this.state.activeBoardId });
    return board;
  }

  private nextZ(board: Board): number {
    return board.items.reduce((max, item) => Math.max(max, item.zIndex ?? 0), 0) + 1;
  }

  clearBoard(boardId: string | undefined, frameId?: string, source: "user" | "ai" = "ai"): Board {
    const board = this.getBoard(boardId);
    if (frameId) {
      const removedIds = new Set(
        board.items.filter((i) => i.id === frameId || i.frameId === frameId).map((i) => i.id),
      );
      board.items = board.items.filter((i) => {
        if (removedIds.has(i.id)) return false;
        if (i.type === "connector" && (removedIds.has(i.fromId ?? "") || removedIds.has(i.toId ?? ""))) {
          return false;
        }
        return true;
      });
    } else {
      board.items = [];
    }
    board.updatedAt = nowIso();
    this.persist();
    const summary = frameId ? `Cleared frame ${frameId}` : `Cleared all items on "${board.title}"`;
    this.emit({ type: "board:updated", board, source, tool: "clear_board", summary });
    this.emit({ type: "boards:list", boardId: this.state.activeBoardId });
    return board;
  }

  addItems(
    boardId: string | undefined,
    newItems: Array<Partial<BoardItem> & { type: BoardItem["type"] }>,
    source: "user" | "ai" = "ai",
    tool = "add_items",
    summary?: string,
  ): { board: Board; added: BoardItem[] } {
    const board = this.getBoard(boardId);
    let z = this.nextZ(board);
    const added: BoardItem[] = [];

    const knownIds = new Set([...board.items.map((i) => i.id), ...newItems.map((i) => i.id)]);
    for (const raw of newItems) {
      if (raw.type !== "connector") continue;
      const { fromId, toId } = raw as Partial<ConnectorItem>;
      for (const ref of [fromId, toId]) {
        if (ref && !knownIds.has(ref)) throw new Error(`Connector target not found: ${ref}`);
      }
    }

    for (const raw of newItems) {
      const id = raw.id || makeId(raw.type.slice(0, 3));
      const base = {
        id,
        x: raw.x ?? 100,
        y: raw.y ?? 100,
        width: raw.width ?? 200,
        height: raw.height ?? 140,
        zIndex: raw.zIndex ?? (raw.type === "frame" ? 0 : z++),
        rotation: raw.rotation ?? 0,
        groupId: raw.groupId ?? null,
        frameId: raw.frameId ?? null,
        createdBy: raw.createdBy ?? source,
      };

      let item: BoardItem;
      switch (raw.type) {
        case "sticky": {
          const s = raw as Partial<StickyItem>;
          item = {
            ...base,
            type: "sticky",
            width: s.width ?? 200,
            height: s.height ?? 200,
            text: normalizeText(s.text),
            color: s.color ?? "#ffdf6f",
            textColor: s.textColor ?? "#1c1c1e",
            fontSize: s.fontSize ?? 16,
            author: s.author,
            votes: s.votes ?? 0,
          };
          break;
        }
        case "shape": {
          const s = raw as Partial<ShapeItem>;
          item = {
            ...base,
            type: "shape",
            shapeKind: s.shapeKind ?? "rounded",
            width: s.width ?? 200,
            height: s.height ?? 100,
            fill: s.fill ?? "#ffffff",
            stroke: s.stroke ?? "#1c1c1e",
            strokeWidth: s.strokeWidth ?? 2,
            dashed: s.dashed ?? false,
            text: normalizeText(s.text),
            textColor: s.textColor ?? "#1c1c1e",
            fontSize: s.fontSize ?? 14,
            textAlign: s.textAlign ?? "center",
            verticalAlign: s.verticalAlign ?? "middle",
          };
          break;
        }
        case "text": {
          const t = raw as Partial<TextItem>;
          item = {
            ...base,
            type: "text",
            width: t.width ?? 260,
            // 1.28 line height plus 4px padding, as the canvas draws it.
            height: Math.max(t.height ?? 48, Math.ceil(normalizeText(t.text).split("\n").length * (t.fontSize ?? 20) * 1.28 + 8)),
            text: normalizeText(t.text) || "Text",
            fontSize: t.fontSize ?? 20,
            fontWeight: t.fontWeight ?? "semibold",
            color: t.color ?? "#1c1c1e",
            align: t.align ?? "left",
          };
          break;
        }
        case "frame": {
          const f = raw as Partial<FrameItem>;
          item = {
            ...base,
            type: "frame",
            zIndex: f.zIndex ?? 0,
            width: f.width ?? 640,
            height: f.height ?? 420,
            title: f.title ?? "Frame",
            fill: f.fill ?? "#ffffff",
            borderColor: f.borderColor ?? "#d8dae2",
          };
          break;
        }
        case "card": {
          const c = raw as Partial<CardItem>;
          item = {
            ...base,
            type: "card",
            width: c.width ?? 260,
            height: c.height ?? 140,
            title: c.title ?? "Card",
            description: c.description ?? "",
            tag: c.tag ?? "Note",
            tagColor: c.tagColor ?? "#3859ff",
            status: c.status ?? "todo",
            votes: c.votes ?? 0,
          };
          break;
        }
        case "image": {
          const img = raw as Partial<ImageItem>;
          item = {
            ...base,
            type: "image",
            width: img.width ?? 320,
            height: img.height ?? 220,
            src: img.src ?? "",
            alt: img.alt ?? "Image",
          };
          break;
        }
        case "comment": {
          const cmt = raw as Partial<CommentItem>;
          item = {
            ...base,
            type: "comment",
            width: 34,
            height: 34,
            rotation: 0,
            author: cmt.author ?? (source === "ai" ? "AI Reviewer" : "You"),
            text: cmt.text ?? "",
            resolved: cmt.resolved ?? false,
            color: cmt.color ?? "#3859ff",
            replies: cmt.replies ?? [],
            createdAt: cmt.createdAt ?? nowIso(),
          };
          break;
        }
        case "pen": {
          const p = raw as Partial<PenItem>;
          const pts = p.points && p.points.length > 0 ? p.points : [{ x: base.x, y: base.y }];
          const xs = pts.map((pt) => pt.x);
          const minX = Math.min(...xs);
          const ys = pts.map((pt) => pt.y);
          const minY = Math.min(...ys);
          item = {
            ...base,
            type: "pen",
            x: minX,
            y: minY,
            width: Math.max(4, Math.max(...xs) - minX),
            height: Math.max(4, Math.max(...ys) - minY),
            points: pts,
            stroke: p.stroke ?? "#1c1c1e",
            strokeWidth: p.strokeWidth ?? 3,
            isHighlighter: p.isHighlighter ?? false,
          };
          break;
        }
        case "connector": {
          const cn = raw as Partial<ConnectorItem>;
          item = {
            ...base,
            type: "connector",
            x: 0,
            y: 0,
            width: 0,
            height: 0,
            rotation: 0,
            fromId: cn.fromId ?? null,
            toId: cn.toId ?? null,
            fromAnchor: cn.fromAnchor ?? "auto",
            toAnchor: cn.toAnchor ?? "auto",
            startX: cn.startX ?? 100,
            startY: cn.startY ?? 100,
            endX: cn.endX ?? 280,
            endY: cn.endY ?? 100,
            routeStyle: cn.routeStyle ?? "curved",
            stroke: cn.stroke ?? "#1c1c1e",
            strokeWidth: cn.strokeWidth ?? 2,
            dashed: cn.dashed ?? false,
            startArrow: cn.startArrow ?? "none",
            endArrow: cn.endArrow ?? "arrow",
            label: cn.label,
          };
          break;
        }
      }
      board.items.push(item);
      added.push(item);
    }

    board.updatedAt = nowIso();
    this.persist();
    const msg = summary ?? `Added ${added.length} item(s)`;
    this.emit({ type: "board:updated", board, source, tool, summary: msg });
    this.emit({ type: "boards:list", boardId: this.state.activeBoardId });
    return { board, added };
  }

  updateItems(
    boardId: string | undefined,
    patches: Array<{ id: string } & Record<string, unknown>>,
    source: "user" | "ai" = "ai",
    tool = "update_items",
  ): { board: Board; updatedIds: string[] } {
    const board = this.getBoard(boardId);
    const patchMap = new Map(patches.map((p) => [p.id, p]));
    const updatedIds: string[] = [];

    board.items = board.items.map((item) => {
      const patch = patchMap.get(item.id);
      if (!patch) return item;
      updatedIds.push(item.id);
      const { id: _ignoreId, type: _ignoreType, ...rest } = patch;
      return { ...item, ...rest } as BoardItem;
    });

    board.updatedAt = nowIso();
    this.persist();
    this.emit({
      type: "board:updated",
      board,
      source,
      tool,
      summary: `Updated ${updatedIds.length} item(s)`,
    });
    return { board, updatedIds };
  }

  deleteItems(
    boardId: string | undefined,
    ids: string[],
    source: "user" | "ai" = "ai",
    tool = "delete_items",
  ): { board: Board; deletedCount: number } {
    const board = this.getBoard(boardId);
    const idSet = new Set(ids);
    const before = board.items.length;
    board.items = board.items.filter((item) => {
      if (idSet.has(item.id)) return false;
      if (item.type === "connector") {
        if (item.fromId && idSet.has(item.fromId)) return false;
        if (item.toId && idSet.has(item.toId)) return false;
      }
      return true;
    });
    const deletedCount = before - board.items.length;
    board.updatedAt = nowIso();
    this.persist();
    this.emit({
      type: "board:updated",
      board,
      source,
      tool,
      summary: `Deleted ${deletedCount} item(s)`,
    });
    this.emit({ type: "boards:list", boardId: this.state.activeBoardId });
    return { board, deletedCount };
  }

  groupItems(boardId: string | undefined, ids: string[], source: "user" | "ai" = "ai"): { board: Board; groupId: string } {
    const board = this.getBoard(boardId);
    const groupId = makeId("grp");
    const idSet = new Set(ids);
    board.items = board.items.map((it) => (idSet.has(it.id) ? { ...it, groupId } : it));
    board.updatedAt = nowIso();
    this.persist();
    this.emit({ type: "board:updated", board, source, tool: "group_items", summary: `Grouped ${ids.length} items` });
    return { board, groupId };
  }

  ungroupItems(boardId: string | undefined, ids: string[], source: "user" | "ai" = "ai"): Board {
    const board = this.getBoard(boardId);
    const idSet = new Set(ids);
    const groupIds = new Set(board.items.filter((i) => idSet.has(i.id) && i.groupId).map((i) => i.groupId!));
    board.items = board.items.map((it) =>
      idSet.has(it.id) || (it.groupId && groupIds.has(it.groupId)) ? { ...it, groupId: null } : it,
    );
    board.updatedAt = nowIso();
    this.persist();
    this.emit({ type: "board:updated", board, source, tool: "ungroup_items", summary: "Ungrouped items" });
    return board;
  }

  resolveComment(
    boardId: string | undefined,
    commentId: string,
    resolved: boolean,
    reply?: { author: string; text: string },
    source: "user" | "ai" = "ai",
  ): Board {
    const board = this.getBoard(boardId);
    let found = false;
    board.items = board.items.map((it) => {
      if (it.id !== commentId || it.type !== "comment") return it;
      found = true;
      const replies = reply
        ? [...it.replies, { id: makeId("rep"), author: reply.author, text: reply.text, createdAt: nowIso() }]
        : it.replies;
      return { ...it, resolved, replies };
    });
    if (!found) throw new Error(`Comment not found: ${commentId}`);
    board.updatedAt = nowIso();
    this.persist();
    this.emit({
      type: "board:updated",
      board,
      source,
      tool: "resolve_comment",
      summary: reply ? `Replied on comment ${commentId}` : `${resolved ? "Resolved" : "Reopened"} comment ${commentId}`,
    });
    return board;
  }

  focusViewport(boardId: string | undefined, itemIds?: string[], padding = 80): void {
    const board = this.getBoard(boardId);
    this.emit({
      type: "viewport:focus",
      boardId: board.id,
      itemIds,
      padding,
    });
  }

  drawDiagram(
    boardId: string | undefined,
    input: DrawDiagramInput,
    source: "user" | "ai" = "ai",
  ): {
    board: Board;
    frameId: string | null;
    nodeIds: Record<string, string>;
    edgeIds: string[];
    bounds: ReturnType<typeof computeBounds>;
  } {
    const board = this.getBoard(boardId);
    const layout = input.layout ?? "flowchart-lr";
    const gapX = input.gapX ?? 90;
    const gapY = input.gapY ?? 70;

    let originX = input.originX;
    let originY = input.originY;
    if (originX === undefined || originY === undefined) {
      if (board.items.length === 0) {
        originX = originX ?? 120;
        originY = originY ?? 120;
      } else {
        const existing = computeBounds(board.items);
        originX = originX ?? Math.round(existing.maxX + 140);
        originY = originY ?? Math.round(existing.minY);
      }
    }

    const keys = input.nodes.map((n, idx) => n.key || `node_${idx + 1}`);
    const keyToIdx = new Map(keys.map((k, i) => [k, i]));
    const edges = input.edges ?? [];

    const sizes = input.nodes.map((n) => {
      if (n.kind === "sticky") return { w: n.width ?? 210, h: n.height ?? 180 };
      if (n.kind === "text") return { w: n.width ?? 260, h: n.height ?? 56 };
      if (n.kind === "card") return { w: n.width ?? 260, h: n.height ?? 130 };
      return {
        w: n.width ?? (n.shapeKind === "diamond" ? 190 : 210),
        h: n.height ?? (n.shapeKind === "diamond" ? 120 : 96),
      };
    });

    const positions: Array<{ x: number; y: number }> = input.nodes.map((n) => ({
      x: n.x ?? 0,
      y: n.y ?? 0,
    }));

    const needsAutoLayout = input.nodes.some((n) => n.x === undefined || n.y === undefined);

    if (needsAutoLayout) {
      if (layout === "grid") {
        const cols = Math.max(1, Math.ceil(Math.sqrt(input.nodes.length)));
        const maxW = Math.max(...sizes.map((s) => s.w));
        const maxH = Math.max(...sizes.map((s) => s.h));
        input.nodes.forEach((n, idx) => {
          const r = Math.floor(idx / cols);
          const c = idx % cols;
          positions[idx] = {
            x: n.x ?? originX! + c * (maxW + gapX),
            y: n.y ?? originY! + r * (maxH + gapY),
          };
        });
      } else if (layout === "mindmap") {
        const rootIdx = 0;
        const rootW = sizes[rootIdx]?.w ?? 210;
        const rootH = sizes[rootIdx]?.h ?? 100;
        const centerX = originX! + 360;
        const centerY = originY! + Math.max(220, input.nodes.length * 42);
        positions[rootIdx] = {
          x: input.nodes[rootIdx].x ?? centerX - rootW / 2,
          y: input.nodes[rootIdx].y ?? centerY - rootH / 2,
        };
        const rest = input.nodes.length - 1;
        const radiusX = Math.max(320, rest * 34);
        const radiusY = Math.max(220, rest * 34);
        for (let i = 1; i < input.nodes.length; i++) {
          const angle = ((i - 1) / Math.max(1, rest)) * Math.PI * 2 - Math.PI / 2;
          positions[i] = {
            x: input.nodes[i].x ?? Math.round(centerX + Math.cos(angle) * radiusX - sizes[i].w / 2),
            y: input.nodes[i].y ?? Math.round(centerY + Math.sin(angle) * radiusY - sizes[i].h / 2),
          };
        }
      } else if (layout === "flowchart-lr" || layout === "flowchart-tb") {
        const nCount = input.nodes.length;
        const adj: number[][] = Array.from({ length: nCount }, () => []);
        const indeg = Array<number>(nCount).fill(0);
        for (const e of edges) {
          const u = keyToIdx.get(e.from);
          const v = keyToIdx.get(e.to);
          if (u !== undefined && v !== undefined && u !== v) {
            adj[u].push(v);
            indeg[v]++;
          }
        }

        const layer = Array<number>(nCount).fill(0);
        const queue: number[] = [];
        for (let i = 0; i < nCount; i++) {
          if (indeg[i] === 0) queue.push(i);
        }
        const visited = new Set<number>();
        while (queue.length > 0) {
          const u = queue.shift()!;
          visited.add(u);
          for (const v of adj[u]) {
            layer[v] = Math.max(layer[v], layer[u] + 1);
            indeg[v]--;
            if (indeg[v] <= 0 && !visited.has(v)) {
              queue.push(v);
            }
          }
        }
        for (let i = 0; i < nCount; i++) {
          if (!visited.has(i) && edges.length === 0) {
            layer[i] = i;
          }
        }

        const layers = new Map<number, number[]>();
        for (let i = 0; i < nCount; i++) {
          const l = layer[i];
          if (!layers.has(l)) layers.set(l, []);
          layers.get(l)!.push(i);
        }

        const sortedLayers = [...layers.keys()].sort((a, b) => a - b);
        const maxPerLayer = Math.max(...[...layers.values()].map((arr) => arr.length));
        const cellW = Math.max(...sizes.map((s) => s.w));
        const cellH = Math.max(...sizes.map((s) => s.h));

        for (const l of sortedLayers) {
          const indices = layers.get(l)!;
          const totalSpan =
            layout === "flowchart-lr"
              ? indices.length * cellH + (indices.length - 1) * gapY
              : indices.length * cellW + (indices.length - 1) * gapX;
          const maxSpan =
            layout === "flowchart-lr"
              ? maxPerLayer * cellH + (maxPerLayer - 1) * gapY
              : maxPerLayer * cellW + (maxPerLayer - 1) * gapX;
          const offset = Math.max(0, (maxSpan - totalSpan) / 2);

          indices.forEach((nodeIdx, posInLayer) => {
            const node = input.nodes[nodeIdx];
            if (layout === "flowchart-lr") {
              positions[nodeIdx] = {
                x: node.x ?? Math.round(originX! + l * (cellW + gapX)),
                y: node.y ?? Math.round(originY! + offset + posInLayer * (cellH + gapY)),
              };
            } else {
              positions[nodeIdx] = {
                x: node.x ?? Math.round(originX! + offset + posInLayer * (cellW + gapX)),
                y: node.y ?? Math.round(originY! + l * (cellH + gapY)),
              };
            }
          });
        }
      }
    }

    const frameId = input.frameTitle ? makeId("frm") : null;
    const createdNodes: Array<Partial<BoardItem> & { type: BoardItem["type"]; id: string; x: number; y: number; width: number; height: number }> = [];
    const nodeIds: Record<string, string> = {};

    input.nodes.forEach((n, idx) => {
      const key = keys[idx];
      const id = makeId((n.kind ?? "shape").slice(0, 3));
      nodeIds[key] = id;
      const pos = positions[idx];
      const size = sizes[idx];
      const kind = n.kind ?? "shape";

      if (kind === "sticky") {
        createdNodes.push({
          id,
          type: "sticky",
          x: pos.x,
          y: pos.y,
          width: size.w,
          height: size.h,
          text: normalizeText(n.subtitle ? `${n.text}\n${n.subtitle}` : n.text),
          color: n.fill ?? flowlab_PALETTE.stickyColors[idx % 7].fill,
          textColor: n.textColor ?? "#1c1c1e",
          fontSize: n.fontSize ?? 15,
          frameId,
          createdBy: source,
        });
      } else if (kind === "text") {
        createdNodes.push({
          id,
          type: "text",
          x: pos.x,
          y: pos.y,
          width: size.w,
          height: size.h,
          text: normalizeText(n.text),
          fontSize: n.fontSize ?? 20,
          fontWeight: "bold",
          color: n.textColor ?? flowlab_PALETTE.ink,
          align: "left",
          frameId,
          createdBy: source,
        });
      } else if (kind === "card") {
        createdNodes.push({
          id,
          type: "card",
          x: pos.x,
          y: pos.y,
          width: size.w,
          height: size.h,
          title: normalizeText(n.text),
          description: normalizeText(n.subtitle ?? ""),
          tag: n.tag ?? "AI",
          tagColor: n.fill ?? flowlab_PALETTE.blue,
          status: n.status ?? "in_progress",
          frameId,
          createdBy: source,
        });
      } else {
        createdNodes.push({
          id,
          type: "shape",
          shapeKind: n.shapeKind ?? "rounded",
          x: pos.x,
          y: pos.y,
          width: size.w,
          height: size.h,
          fill: n.fill ?? "#ffffff",
          stroke: n.stroke ?? flowlab_PALETTE.blue,
          strokeWidth: n.strokeWidth ?? 2,
          dashed: n.dashed ?? false,
          text: normalizeText(n.subtitle ? `${n.text}\n${n.subtitle}` : n.text),
          textColor: n.textColor ?? flowlab_PALETTE.ink,
          fontSize: n.fontSize ?? 14,
          textAlign: n.textAlign ?? "center",
          verticalAlign: n.verticalAlign ?? "middle",
          frameId,
          createdBy: source,
        });
      }
    });

    const createdEdges: Array<Partial<ConnectorItem> & { type: "connector"; id: string }> = [];
    for (const edge of edges) {
      const fromId = nodeIds[edge.from] ?? (board.items.some((i) => i.id === edge.from) ? edge.from : null);
      const toId = nodeIds[edge.to] ?? (board.items.some((i) => i.id === edge.to) ? edge.to : null);
      if (!fromId || !toId) continue;
      const fromNode = createdNodes.find((i) => i.id === fromId) ?? board.items.find((i) => i.id === fromId);
      const toNode = createdNodes.find((i) => i.id === toId) ?? board.items.find((i) => i.id === toId);
      createdEdges.push({
        id: makeId("con"),
        type: "connector",
        x: 0,
        y: 0,
        width: 0,
        height: 0,
        fromId,
        toId,
        fromAnchor: edge.fromAnchor ?? (layout === "flowchart-lr" ? "right" : layout === "flowchart-tb" ? "bottom" : "auto"),
        toAnchor: edge.toAnchor ?? (layout === "flowchart-lr" ? "left" : layout === "flowchart-tb" ? "top" : "auto"),
        startX: fromNode ? fromNode.x + fromNode.width / 2 : 0,
        startY: fromNode ? fromNode.y + fromNode.height / 2 : 0,
        endX: toNode ? toNode.x + toNode.width / 2 : 0,
        endY: toNode ? toNode.y + toNode.height / 2 : 0,
        routeStyle: edge.routeStyle ?? "curved",
        stroke: edge.stroke ?? "#334155",
        strokeWidth: edge.strokeWidth ?? 2,
        dashed: edge.dashed ?? false,
        startArrow: edge.startArrow ?? "none",
        endArrow: edge.endArrow ?? "arrow",
        label: edge.label,
        createdBy: source,
      });
    }

    const bounds = computeBounds(createdNodes as BoardItem[]);
    const toInsert: Array<Partial<BoardItem> & { type: BoardItem["type"] }> = [];

    if (frameId && input.frameTitle) {
      toInsert.push({
        id: frameId,
        type: "frame",
        title: input.frameTitle,
        x: Math.round(bounds.minX - 50),
        y: Math.round(bounds.minY - 70),
        width: Math.round(bounds.width + 100),
        height: Math.round(bounds.height + 120),
        fill: input.frameFill ?? "#ffffff",
        borderColor: "#d8dae2",
        zIndex: 0,
        createdBy: source,
      });
    }

    for (const n of createdNodes) toInsert.push(n);
    for (const e of createdEdges) toInsert.push(e);

    const label = input.frameTitle
      ? `Drew diagram "${input.frameTitle}" (${createdNodes.length} nodes, ${createdEdges.length} edges)`
      : `Drew diagram (${createdNodes.length} nodes, ${createdEdges.length} edges)`;
    const { board: updatedBoard } = this.addItems(board.id, toInsert, source, "draw_diagram", label);

    const allCreatedIds = [...(frameId ? [frameId] : []), ...createdNodes.map((n) => n.id)];
    this.focusViewport(board.id, allCreatedIds, 100);

    return {
      board: updatedBoard,
      frameId,
      nodeIds,
      edgeIds: createdEdges.map((e) => e.id),
      bounds,
    };
  }
}
