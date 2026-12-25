import type { BoardItem } from "./types.js";

/**
 * What one edit changed. Sending this instead of the whole board keeps the
 * changes other people or the AI made in the meantime.
 */
export interface BoardPatch {
  add: BoardItem[];
  set: Array<{ id: string; fields: Record<string, unknown>; unset: string[] }>;
  remove: string[];
}

export function diffItems(from: BoardItem[], to: BoardItem[]): BoardPatch {
  const before = new Map(from.map((i) => [i.id, i]));
  const afterIds = new Set(to.map((i) => i.id));
  const patch: BoardPatch = { add: [], set: [], remove: from.filter((i) => !afterIds.has(i.id)).map((i) => i.id) };

  for (const item of to) {
    const old = before.get(item.id);
    if (!old) {
      patch.add.push(item);
      continue;
    }
    if (old === item) continue;
    const a = old as unknown as Record<string, unknown>;
    const b = item as unknown as Record<string, unknown>;
    const fields: Record<string, unknown> = {};
    for (const key of Object.keys(b)) {
      if (b[key] !== undefined && JSON.stringify(a[key]) !== JSON.stringify(b[key])) fields[key] = b[key];
    }
    const unset = Object.keys(a).filter((key) => a[key] !== undefined && b[key] === undefined);
    if (Object.keys(fields).length > 0 || unset.length > 0) patch.set.push({ id: item.id, fields, unset });
  }
  return patch;
}

export function isEmptyPatch(patch: BoardPatch): boolean {
  return patch.add.length === 0 && patch.set.length === 0 && patch.remove.length === 0;
}

/** Applying the same patch twice gives the same result, so a retry is safe. */
export function applyPatch(items: BoardItem[], patch: BoardPatch): BoardItem[] {
  const removed = new Set(patch.remove);
  const changes = new Map(patch.set.map((c) => [c.id, c]));
  const added = new Map(patch.add.map((i) => [i.id, i]));

  const result: BoardItem[] = [];
  for (const item of items) {
    if (removed.has(item.id)) continue;
    // An arrow must not stay attached to something that is gone.
    if (item.type === "connector" && (removed.has(item.fromId ?? "") || removed.has(item.toId ?? ""))) continue;

    let next = added.get(item.id) ?? item;
    added.delete(item.id);
    const change = changes.get(item.id);
    if (change) {
      const merged = { ...next, ...change.fields } as unknown as Record<string, unknown>;
      for (const key of change.unset) delete merged[key];
      next = merged as unknown as BoardItem;
    }
    result.push(next);
  }
  // Items changed here but deleted elsewhere stay deleted; only new ones are appended.
  return [...result, ...added.values()];
}
