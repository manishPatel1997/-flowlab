import type { IncomingMessage } from "node:http";
import os from "node:os";

const LOOPBACK_NAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);
const VITE_DEV_PORT = "5173";

/** Off unless started with --lan: lets other devices on the same network use the board. */
export const LAN_MODE = process.argv.includes("--lan");

/** This computer's own IPv4 addresses on its networks. */
export function lanAddresses(): string[] {
  return Object.values(os.networkInterfaces())
    .flatMap((list) => list ?? [])
    .filter((a) => a.family === "IPv4" && !a.internal && !a.address.startsWith("169.254."))
    .map((a) => a.address);
}

export function isFromThisComputer(req: IncomingMessage): boolean {
  const address = req.socket.remoteAddress ?? "";
  const plain = address.replace(/^::ffff:/, "");
  return plain === "::1" || plain.startsWith("127.") || lanAddresses().includes(plain);
}

function isOwnName(hostname: string): boolean {
  return LOOPBACK_NAMES.has(hostname) || (LAN_MODE && lanAddresses().includes(hostname));
}

// Extra origins for clients that send their own Origin header (comma separated).
const EXTRA_ORIGINS = new Set(
  (process.env.FLOWLAB_ALLOWED_ORIGINS || process.env.flowlab_ALLOWED_ORIGINS || "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean),
);

function parseUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

/**
 * Accepts only requests addressed to this machine (blocks DNS rebinding) and,
 * when a browser sends an Origin, only the whiteboard's own pages.
 */
export function isAllowedRequest(req: IncomingMessage, port: number): boolean {
  const host = parseUrl(`http://${req.headers.host ?? ""}`);
  if (!host || !isOwnName(host.hostname)) return false;

  const origin = req.headers.origin;
  if (!origin || EXTRA_ORIGINS.has(origin)) return true;

  const url = parseUrl(origin);
  if (!url || !isOwnName(url.hostname)) return false;
  const originPort = url.port || "80";
  return originPort === String(port) || originPort === VITE_DEV_PORT;
}
