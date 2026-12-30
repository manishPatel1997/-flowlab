import type { AnchorSide, BoardItem, ConnectorItem, FrameItem, Point } from "./types.js";

export function getItemCenter(item: BoardItem): Point {
  if (item.type === "connector") {
    return {
      x: (item.startX + item.endX) / 2,
      y: (item.startY + item.endY) / 2,
    };
  }
  return {
    x: item.x + item.width / 2,
    y: item.y + item.height / 2,
  };
}

export function getAnchorPoint(item: BoardItem, side: AnchorSide): Point {
  if (item.type === "connector") {
    return getItemCenter(item);
  }
  const cx = item.x + item.width / 2;
  const cy = item.y + item.height / 2;
  switch (side) {
    case "top":
      return { x: cx, y: item.y };
    case "right":
      return { x: item.x + item.width, y: cy };
    case "bottom":
      return { x: cx, y: item.y + item.height };
    case "left":
      return { x: item.x, y: cy };
    case "center":
    case "auto":
    default:
      return { x: cx, y: cy };
  }
}

export function chooseAutoAnchor(from: BoardItem, toPoint: Point): Exclude<AnchorSide, "auto" | "center"> {
  const c = getItemCenter(from);
  const dx = toPoint.x - c.x;
  const dy = toPoint.y - c.y;
  const w = Math.max(from.width || 1, 1);
  const h = Math.max(from.height || 1, 1);
  if (Math.abs(dx / w) >= Math.abs(dy / h)) {
    return dx >= 0 ? "right" : "left";
  }
  return dy >= 0 ? "bottom" : "top";
}

/** The side of `from` that faces `to`, judged by the gap between the two boxes. */
function facingSide(from: BoardItem, to: BoardItem): Exclude<AnchorSide, "auto" | "center"> {
  const gapX = Math.max(to.x - (from.x + from.width), from.x - (to.x + to.width));
  const gapY = Math.max(to.y - (from.y + from.height), from.y - (to.y + to.height));
  const a = getItemCenter(from);
  const b = getItemCenter(to);
  if (gapX >= gapY) return b.x >= a.x ? "right" : "left";
  return b.y >= a.y ? "bottom" : "top";
}

export function resolveConnectorEndpoints(
  connector: ConnectorItem,
  itemMap: Map<string, BoardItem>,
): { start: Point; end: Point; startSide: AnchorSide; endSide: AnchorSide } {
  const fromItem = connector.fromId ? itemMap.get(connector.fromId) : undefined;
  const toItem = connector.toId ? itemMap.get(connector.toId) : undefined;

  let start: Point = { x: connector.startX, y: connector.startY };
  let end: Point = { x: connector.endX, y: connector.endY };
  let startSide: AnchorSide = connector.fromAnchor;
  let endSide: AnchorSide = connector.toAnchor;

  const targetRef = toItem ? getItemCenter(toItem) : end;
  const sourceRef = fromItem ? getItemCenter(fromItem) : start;

  // Straight arrows keep the centre-line rule, so boards drawn that way look as before.
  const facing = connector.routeStyle !== "straight" && fromItem && toItem;

  if (fromItem) {
    startSide = connector.fromAnchor === "auto" ? (facing ? facingSide(fromItem, toItem) : chooseAutoAnchor(fromItem, targetRef)) : connector.fromAnchor;
    start = getAnchorPoint(fromItem, startSide);
  }
  if (toItem) {
    endSide = connector.toAnchor === "auto" ? (facing ? facingSide(toItem, fromItem) : chooseAutoAnchor(toItem, sourceRef)) : connector.toAnchor;
    end = getAnchorPoint(toItem, endSide);
  }

  return { start, end, startSide, endSide };
}

export function computeBounds(items: BoardItem[]): { minX: number; minY: number; maxX: number; maxY: number; width: number; height: number } {
  if (items.length === 0) {
    return { minX: 0, minY: 0, maxX: 1200, maxY: 800, width: 1200, height: 800 };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const itemMap = new Map(items.map((it) => [it.id, it]));

  for (const item of items) {
    if (item.type === "connector") {
      const { start, end } = resolveConnectorEndpoints(item, itemMap);
      minX = Math.min(minX, start.x, end.x);
      minY = Math.min(minY, start.y, end.y);
      maxX = Math.max(maxX, start.x, end.x);
      maxY = Math.max(maxY, start.y, end.y);
    } else {
      minX = Math.min(minX, item.x);
      minY = Math.min(minY, item.y);
      maxX = Math.max(maxX, item.x + item.width);
      maxY = Math.max(maxY, item.y + item.height);
    }
  }

  return {
    minX,
    minY,
    maxX,
    maxY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
  };
}

export function isInsideFrame(item: BoardItem, frame: FrameItem): boolean {
  if (item.id === frame.id || item.type === "frame") return false;
  if (item.frameId === frame.id) return true;
  if (item.type === "connector") {
    // Arrows have no box of their own: they belong to the frame when both ends are inside it.
    return [
      { x: item.startX, y: item.startY },
      { x: item.endX, y: item.endY },
    ].every((p) => p.x >= frame.x && p.x <= frame.x + frame.width && p.y >= frame.y && p.y <= frame.y + frame.height);
  }
  const cx = item.x + item.width / 2;
  const cy = item.y + item.height / 2;
  return cx >= frame.x && cx <= frame.x + frame.width && cy >= frame.y && cy <= frame.y + frame.height;
}
