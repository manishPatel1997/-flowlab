export type BoardBackground = "dots" | "grid" | "plain";

export type AnchorSide = "top" | "right" | "bottom" | "left" | "center" | "auto";

export type ShapeKind =
  | "rectangle"
  | "rounded"
  | "circle"
  | "diamond"
  | "triangle"
  | "pill"
  | "parallelogram"
  | "cylinder";

export type RouteStyle = "curved" | "elbow" | "straight";
export type ArrowHead = "none" | "arrow" | "dot";

export interface Point {
  x: number;
  y: number;
}

export interface BaseItem {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  zIndex: number;
  rotation?: number;
  groupId?: string | null;
  locked?: boolean;
  frameId?: string | null;
  createdBy?: "user" | "ai" | string;
}

export interface StickyItem extends BaseItem {
  type: "sticky";
  text: string;
  color: string;
  textColor: string;
  fontSize: number;
  author?: string;
  votes?: number;
}

export interface ShapeItem extends BaseItem {
  type: "shape";
  shapeKind: ShapeKind;
  fill: string;
  stroke: string;
  strokeWidth: number;
  dashed?: boolean;
  text: string;
  textColor: string;
  fontSize: number;
  textAlign?: "left" | "center" | "right";
  verticalAlign?: "top" | "middle";
}

export interface TextItem extends BaseItem {
  type: "text";
  text: string;
  fontSize: number;
  fontWeight: "normal" | "semibold" | "bold";
  color: string;
  align: "left" | "center" | "right";
}

export interface FrameItem extends BaseItem {
  type: "frame";
  title: string;
  fill: string;
  borderColor: string;
}

export interface CardItem extends BaseItem {
  type: "card";
  title: string;
  description: string;
  tag: string;
  tagColor: string;
  status: "todo" | "in_progress" | "done" | "note";
  votes?: number;
}

export interface ImageItem extends BaseItem {
  type: "image";
  src: string;
  alt?: string;
}

export interface CommentReply {
  id: string;
  author: string;
  text: string;
  createdAt: string;
}

export interface CommentItem extends BaseItem {
  type: "comment";
  author: string;
  text: string;
  resolved: boolean;
  color: string;
  replies: CommentReply[];
  createdAt: string;
}

export interface PenItem extends BaseItem {
  type: "pen";
  points: Point[];
  stroke: string;
  strokeWidth: number;
  isHighlighter?: boolean;
}

export interface ConnectorItem extends BaseItem {
  type: "connector";
  fromId?: string | null;
  toId?: string | null;
  fromAnchor: AnchorSide;
  toAnchor: AnchorSide;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  routeStyle: RouteStyle;
  stroke: string;
  strokeWidth: number;
  dashed?: boolean;
  startArrow: ArrowHead;
  endArrow: ArrowHead;
  label?: string;
}

export type BoardItem =
  | StickyItem
  | ShapeItem
  | TextItem
  | FrameItem
  | CardItem
  | ImageItem
  | CommentItem
  | PenItem
  | ConnectorItem;

export interface Board {
  id: string;
  title: string;
  background: BoardBackground;
  backgroundColor: string;
  items: BoardItem[];
  createdAt: string;
  updatedAt: string;
}

export interface BoardSummary {
  id: string;
  title: string;
  itemCount: number;
  background: BoardBackground;
  updatedAt: string;
}

export interface McpActivityEntry {
  id: string;
  timestamp: string;
  tool: string;
  boardId: string;
  summary: string;
}

export interface CollaboratorPresence {
  clientId: string;
  name: string;
  color: string;
  boardId: string;
  cursor?: Point;
  viewport?: { x: number; y: number; zoom: number };
}

export interface TimerState {
  running: boolean;
  durationSec: number;
  remainingSec: number;
  startedAt: number | null;
}

export type WsServerMessage =
  | {
    type: "init";
    clientId: string;
    boards: BoardSummary[];
    activeBoardId: string;
    board: Board;
    recentActivity: McpActivityEntry[];
    presence: CollaboratorPresence[];
    timer: TimerState;
    dataDir?: string;
  }
  | { type: "board:updated"; board: Board; source: "user" | "ai"; tool?: string; summary?: string; senderClientId?: string }
  | { type: "board:saved"; boardId: string; savedAt: string }
  | { type: "boards:list"; boards: BoardSummary[]; activeBoardId: string }
  | { type: "viewport:focus"; boardId: string; itemIds?: string[]; padding?: number }
  | { type: "mcp:activity"; entry: McpActivityEntry }
  | { type: "presence:list"; presence: CollaboratorPresence[] }
  | { type: "timer:updated"; timer: TimerState };

export const flowlab_PALETTE = {
  ink: "#1c1c1e",
  mutedInk: "#555a6a",
  blue: "#3859ff",
  blueHover: "#314cd9",
  blueActive: "#2a41b6",
  blueSoft: "#7a90fe",
  yellow: "#fde050",
  canvasBg: "#f4f5f7",
  stickyColors: [
    { name: "flowlab Yellow", fill: "#ffdf6f", text: "#1c1c1e" },
    { name: "Warm Orange", fill: "#ffa557", text: "#1c1c1e" },
    { name: "Mint Green", fill: "#7ed996", text: "#1c1c1e" },
    { name: "Lime", fill: "#c0eb80", text: "#1c1c1e" },
    { name: "Teal", fill: "#72dfd5", text: "#1c1c1e" },
    { name: "Ice Blue", fill: "#80d6f3", text: "#1c1c1e" },
    { name: "Sky Blue", fill: "#85b6ff", text: "#1c1c1e" },
    { name: "Lavender", fill: "#eda2f3", text: "#1c1c1e" },
    { name: "Violet", fill: "#8e83ff", text: "#ffffff" },
    { name: "Coral", fill: "#ff8080", text: "#1c1c1e" },
    { name: "Rose", fill: "#eb8792", text: "#1c1c1e" },
    { name: "Dark Ink", fill: "#1c1c1e", text: "#ffffff" },
  ],
  shapeFills: [
    "#ffffff",
    "#f1f2f5",
    "#dbeafe",
    "#85b6ff",
    "#72dfd5",
    "#c0eb80",
    "#ffdf6f",
    "#ffa557",
    "#eda2f3",
    "#ff8080",
    "#3859ff",
    "#1c1c1e",
  ],
  strokeColors: [
    "#1c1c1e",
    "#555a6a",
    "#3859ff",
    "#1c8f00",
    "#d8182c",
    "#8e83ff",
    "#ffa557",
    "#0f766e",
  ],
} as const;
