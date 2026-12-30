// One server, separate boards: this computer uses the main data folder, and every
// other device (network mode) gets its own folder under data/users, chosen by a cookie.
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import { BoardStore } from "./store.js";
import { isFromThisComputer } from "./security.js";

const COOKIE = "flowlab_user";
const MAX_USERS = 50;

export class Spaces {
  private guests = new Map<string, BoardStore>();

  constructor(
    readonly owner: BoardStore,
    private onCreate: (store: BoardStore) => void,
  ) {
    onCreate(owner);
  }

  private cookieId(req: IncomingMessage): string | null {
    // Only this exact shape is accepted, because the id becomes a folder name.
    const match = (req.headers.cookie ?? "").match(new RegExp(`(?:^|;\\s*)${COOKIE}=([a-f0-9]{32})(?:;|$)`));
    return match ? match[1] : null;
  }

  /** Gives a new device its id. */
  remember(req: IncomingMessage, res: ServerResponse): void {
    if (isFromThisComputer(req) || this.cookieId(req)) return;
    res.setHeader("Set-Cookie", `${COOKIE}=${randomBytes(16).toString("hex")}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Strict`);
  }

  /** The boards this request may see, or null when a new device has no id yet. */
  storeFor(req: IncomingMessage): BoardStore | null {
    if (isFromThisComputer(req)) return this.owner;
    const id = this.cookieId(req);
    return id ? this.guest(id) : null;
  }

  private folder(id: string): string {
    return path.join(this.owner.dataDir, "users", id);
  }

  private guest(id: string): BoardStore | null {
    let store = this.guests.get(id);
    if (!store) {
      if (this.guests.size >= MAX_USERS) return null;
      store = new BoardStore(this.folder(id));
      this.guests.set(id, store);
      this.onCreate(store);
    }
    return store;
  }

  /**
   * AI tools send no cookie, so another device's link carries its id (?user=...).
   * Only a workspace that already exists is opened; an id works like its password.
   */
  storeForMcp(req: IncomingMessage): BoardStore | null {
    if (isFromThisComputer(req)) return this.owner;
    const id = new URL(req.url ?? "/", "http://x").searchParams.get("user") ?? "";
    if (!/^[a-f0-9]{32}$/.test(id) || !fs.existsSync(this.folder(id))) return null;
    return this.guest(id);
  }

  /** The id another device puts in its AI link. */
  linkId(req: IncomingMessage): string | null {
    return isFromThisComputer(req) ? null : this.cookieId(req);
  }

  flushSync(): void {
    for (const store of [this.owner, ...this.guests.values()]) store.flushSync();
  }
}
