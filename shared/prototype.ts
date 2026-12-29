// Play mode: follow the board's arrows from a clicked element to the next screen (frame).
import type { BoardItem, ConnectorItem, FrameItem, Point } from "./types.js";

/** Small circles only bend an arrow chain; the arrow continues past them. */
const WAYPOINT_SIZE = 16;

export interface Destination {
  frameId: string;
  label: string;
}

export interface Hotspot {
  item: BoardItem;
  destinations: Destination[];
}

function contains(item: BoardItem, p: Point) {
  return p.x >= item.x && p.x <= item.x + item.width && p.y >= item.y && p.y <= item.y + item.height;
}

/** Every element of the given screen (and the screen itself) that leads to another screen. */
export function frameHotspots(items: BoardItem[], frame: FrameItem): Hotspot[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  const frames = items.filter((i): i is FrameItem => i.type === "frame");

  const frameOf = (item: BoardItem): FrameItem | undefined => {
    if (item.type === "frame") return item;
    const own = item.frameId ? byId.get(item.frameId) : undefined;
    if (own?.type === "frame") return own;
    const center = { x: item.x + item.width / 2, y: item.y + item.height / 2 };
    return frames.find((f) => contains(f, center));
  };

  const outgoing = new Map<string, { to: string; label?: string }[]>();
  for (const c of items.filter((i): i is ConnectorItem => i.type === "connector")) {
    if (!c.fromId || !c.toId) continue;
    // An arrow head only at the start means it points the other way.
    const reversed = c.startArrow !== "none" && c.endArrow === "none";
    const [from, to] = reversed ? [c.toId, c.fromId] : [c.fromId, c.toId];
    const list = outgoing.get(from);
    if (list) list.push({ to, label: c.label });
    else outgoing.set(from, [{ to, label: c.label }]);
  }

  const destinationsOf = (startId: string): Destination[] => {
    const found = new Map<string, string>();
    const seen = new Set([startId]);
    const walk = (id: string, label: string) => {
      for (const next of outgoing.get(id) ?? []) {
        if (seen.has(next.to)) continue;
        seen.add(next.to);
        const target = byId.get(next.to);
        if (!target) continue;
        const text = next.label || label;
        if (target.type === "shape" && target.width <= WAYPOINT_SIZE && target.height <= WAYPOINT_SIZE) {
          walk(target.id, text);
          continue;
        }
        const screen = frameOf(target);
        if (screen && screen.id !== frame.id && !found.has(screen.id)) found.set(screen.id, text);
      }
    };
    walk(startId, "");
    return [...found].map(([frameId, label]) => ({ frameId, label }));
  };

  return items
    .filter((i) => i.type !== "connector" && (i.id === frame.id || (i.type !== "frame" && frameOf(i)?.id === frame.id)))
    .map((item) => ({ item, destinations: destinationsOf(item.id) }))
    .filter((h) => h.destinations.length > 0);
}

/** The smallest hotspot under the point, so a button wins over the panel or screen behind it. */
export function hotspotAt(hotspots: Hotspot[], p: Point): Hotspot | undefined {
  return hotspots
    .filter((h) => contains(h.item, p))
    .sort((a, b) => a.item.width * a.item.height - b.item.width * b.item.height)[0];
}
