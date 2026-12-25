import type { IncomingMessage } from "node:http";

const LOOPBACK_NAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);
const VITE_DEV_PORT = "5173";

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
  if (!host || !LOOPBACK_NAMES.has(host.hostname)) return false;

  const origin = req.headers.origin;
  if (!origin || EXTRA_ORIGINS.has(origin)) return true;

  const url = parseUrl(origin);
  if (!url || !LOOPBACK_NAMES.has(url.hostname)) return false;
  const originPort = url.port || "80";
  return originPort === String(port) || originPort === VITE_DEV_PORT;
}
