import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { randomUUID } from "node:crypto";
import cors from "cors";
import express, { type Request, type Response } from "express";
import { WebSocket, WebSocketServer } from "ws";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import type { CollaboratorPresence, Point } from "../shared/types.js";
import { BoardStore, resolveProjectRoot, type DrawDiagramInput } from "./store.js";
import { createflowlabMcpServer, type BoardOperations } from "./mcp.js";
import { isAllowedRequest } from "./security.js";
import { applyPatch, type BoardPatch } from "../shared/merge.js";

const PORT = Number(process.env.PORT || 3001);
const store = new BoardStore();

const ops: BoardOperations = {
  async listBoards() {
    return { activeBoardId: store.getActiveBoardId(), boards: store.listBoards() };
  },
  async getBoard(boardId?: string) {
    return store.getBoard(boardId);
  },
  async createBoard(input) {
    return store.createBoard(input);
  },
  async setActiveBoard(boardId: string) {
    return store.setActiveBoard(boardId);
  },
  async clearBoard(boardId?: string, frameId?: string) {
    return store.clearBoard(boardId, frameId, "ai");
  },
  async addItems(boardId, items, tool, summary) {
    return store.addItems(boardId, items, "ai", tool, summary);
  },
  async updateItems(boardId, patches, tool) {
    return store.updateItems(boardId, patches, "ai", tool);
  },
  async deleteItems(boardId, ids, tool) {
    return store.deleteItems(boardId, ids, "ai", tool);
  },
  async groupItems(boardId, ids) {
    return store.groupItems(boardId, ids, "ai");
  },
  async ungroupItems(boardId, ids) {
    return store.ungroupItems(boardId, ids, "ai");
  },
  async resolveComment(boardId, commentId, resolved, reply) {
    return store.resolveComment(boardId, commentId, resolved, reply, "ai");
  },
  async drawDiagram(boardId, input, _tool) {
    return store.drawDiagram(boardId, input, "ai");
  },
  async focusViewport(boardId, itemIds, padding) {
    store.focusViewport(boardId, itemIds, padding);
  },
  async recordActivity(tool, boardId, summary) {
    store.recordActivity(tool, boardId, summary);
  },
};

const app = express();
app.use((req, res, next) => {
  if (!isAllowedRequest(req, PORT)) {
    res.status(403).json({ error: "Forbidden: this whiteboard only accepts local requests" });
    return;
  }
  next();
});
app.use(
  cors({
    origin: true,
    exposedHeaders: ["Mcp-Session-Id"],
  }),
);
app.use(express.json({ limit: "20mb" }));

// Serve locally uploaded board images
// Uploads are user content: sandbox them so a script inside an SVG cannot run on this origin.
app.use(
  "/uploads",
  express.static(store.uploadsDir, {
    setHeaders: (res) => {
      res.setHeader("Content-Security-Policy", "default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox");
      res.setHeader("X-Content-Type-Options", "nosniff");
    },
  }),
);

// --- REST API for UI, Local Uploads & External Stdio Bridge ---

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    local: true,
    dataDir: store.dataDir,
    uploadsDir: store.uploadsDir,
    activeBoardId: store.getActiveBoardId(),
    boardCount: store.listBoards().length,
  });
});

app.post("/api/uploads", (req, res) => {
  try {
    const { filename, dataUrl } = (req.body ?? {}) as { filename?: string; dataUrl?: string };
    if (!dataUrl || typeof dataUrl !== "string") {
      res.status(400).json({ error: "Missing dataUrl" });
      return;
    }
    const match = dataUrl.match(/^data:(image\/(?:png|jpeg|jpg|gif|webp|svg\+xml));base64,(.+)$/i);
    if (!match) {
      res.status(400).json({ error: "Only base64 PNG/JPEG/GIF/WebP/SVG images are supported" });
      return;
    }
    const mime = match[1].toLowerCase();
    const ext =
      mime === "image/jpeg" || mime === "image/jpg"
        ? ".jpg"
        : mime === "image/svg+xml"
          ? ".svg"
          : mime === "image/webp"
            ? ".webp"
            : mime === "image/gif"
              ? ".gif"
              : ".png";
    const safeStem = (filename || "image")
      .replace(/\.[^.]+$/, "")
      .replace(/[^a-zA-Z0-9_-]+/g, "-")
      .slice(0, 40) || "image";
    const storedName = `${Date.now()}-${randomUUID().slice(0, 6)}-${safeStem}${ext}`;
    const outPath = path.join(store.uploadsDir, storedName);
    fs.writeFileSync(outPath, Buffer.from(match[2], "base64"));
    res.status(201).json({ url: `/uploads/${storedName}`, filename: storedName });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.get("/api/mcp-info", (req, res) => {
  const host = req.headers.host || `localhost:${PORT}`;
  const protocol = req.protocol || "http";
  const httpUrl = `${protocol}://${host}/mcp`;
  const workspaceDir = resolveProjectRoot();
  const stdioDist = path.join(workspaceDir, "dist-server", "server", "mcp-stdio.js");
  const hasDist = fs.existsSync(stdioDist);

  res.json({
    httpUrl,
    activeBoardId: store.getActiveBoardId(),
    workspaceDir,
    stdioCommand: hasDist
      ? { command: "node", args: [stdioDist], env: { FLOWLAB_SERVER_URL: `http://127.0.0.1:${PORT}` } }
      : {
        command: process.platform === "win32" ? "npx.cmd" : "npx",
        args: ["tsx", path.join(workspaceDir, "server", "mcp-stdio.ts")],
        env: { FLOWLAB_SERVER_URL: `http://127.0.0.1:${PORT}` },
      },
    recentActivity: store.getRecentActivity(),
  });
});

app.get("/api/boards", (_req, res) => {
  res.json({ activeBoardId: store.getActiveBoardId(), boards: store.listBoards() });
});

app.post("/api/boards", (req, res) => {
  try {
    const board = store.createBoard(req.body ?? { title: "Untitled Board" });
    res.status(201).json(board);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.get("/api/boards/:id", (req, res) => {
  try {
    const id = req.params.id === "active" ? undefined : req.params.id;
    res.json(store.getBoard(id));
  } catch (err) {
    res.status(404).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post("/api/boards/:id/activate", (req, res) => {
  try {
    res.json(store.setActiveBoard(req.params.id));
  } catch (err) {
    res.status(404).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.patch("/api/boards/:id", (req, res) => {
  try {
    res.json(store.updateBoardMeta(req.params.id, req.body ?? {}, "user"));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.patch("/api/boards/:id/items", (req, res) => {
  try {
    const targetId = req.params.id === "active" ? undefined : req.params.id;
    if (Array.isArray(req.body?.patches)) {
      res.json(
        store.updateItems(
          targetId,
          req.body.patches,
          (req.body?.source as "user" | "ai") ?? "ai",
          (req.body?.tool as string) ?? "update_items",
        ),
      );
      return;
    }
    const patch = req.body?.patch as Partial<BoardPatch> | undefined;
    if (!patch || !Array.isArray(patch.add) || !Array.isArray(patch.set) || !Array.isArray(patch.remove)) {
      res.status(400).json({ error: "Missing patch" });
      return;
    }
    const current = store.getBoard(targetId);
    const board = store.replaceItems(current.id, applyPatch(current.items, patch as BoardPatch), "user");
    res.json({ ok: true, savedAt: board.updatedAt, dataDir: store.dataDir });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(msg.toLowerCase().includes("not found") ? 404 : 400).json({ error: msg });
  }
});

app.post("/api/boards/:id/items", (req, res) => {
  try {
    const source = (req.body?.source as "user" | "ai") ?? "ai";
    const tool = (req.body?.tool as string) ?? "api";
    const summary = req.body?.summary as string | undefined;
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    res.status(201).json(store.addItems(req.params.id === "active" ? undefined : req.params.id, items, source, tool, summary));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.delete("/api/boards/:id/items", (req, res) => {
  try {
    const ids = Array.isArray(req.body?.ids) ? (req.body.ids as string[]) : [];
    res.json(
      store.deleteItems(
        req.params.id === "active" ? undefined : req.params.id,
        ids,
        (req.body?.source as "user" | "ai") ?? "ai",
        (req.body?.tool as string) ?? "delete_items",
      ),
    );
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post("/api/boards/:id/group", (req, res) => {
  try {
    const ids = Array.isArray(req.body?.ids) ? (req.body.ids as string[]) : [];
    if (req.body?.ungroup) {
      res.json(store.ungroupItems(req.params.id === "active" ? undefined : req.params.id, ids, "ai"));
      return;
    }
    res.json(store.groupItems(req.params.id === "active" ? undefined : req.params.id, ids, "ai"));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post("/api/boards/:id/comments/:commentId", (req, res) => {
  try {
    const { resolved, reply } = req.body ?? {};
    res.json(
      store.resolveComment(
        req.params.id === "active" ? undefined : req.params.id,
        req.params.commentId,
        Boolean(resolved),
        reply,
        "ai",
      ),
    );
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post("/api/boards/:id/clear", (req, res) => {
  try {
    res.json(
      store.clearBoard(
        req.params.id === "active" ? undefined : req.params.id,
        req.body?.frameId,
        (req.body?.source as "user" | "ai") ?? "ai",
      ),
    );
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post("/api/boards/:id/diagram", (req, res) => {
  try {
    const input = req.body as DrawDiagramInput;
    res.status(201).json(store.drawDiagram(req.params.id === "active" ? undefined : req.params.id, input, "ai"));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post("/api/boards/:id/focus", (req, res) => {
  try {
    store.focusViewport(
      req.params.id === "active" ? undefined : req.params.id,
      req.body?.itemIds,
      req.body?.padding,
    );
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post("/api/mcp-activity", (req, res) => {
  const { tool, boardId, summary } = req.body ?? {};
  const entry = store.recordActivity(String(tool || "mcp"), String(boardId || store.getActiveBoardId()), String(summary || ""));
  res.json(entry);
});

app.delete("/api/boards/:id", (req, res) => {
  try {
    res.json(store.deleteBoard(req.params.id));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// --- Streamable HTTP MCP Endpoint (/mcp) ---
const mcpSessions = new Map<string, { transport: StreamableHTTPServerTransport; closeServer: () => Promise<void> }>();

app.post("/mcp", async (req: Request, res: Response) => {
  try {
    const sessionIdHeader = req.headers["mcp-session-id"];
    const sessionId = Array.isArray(sessionIdHeader) ? sessionIdHeader[0] : sessionIdHeader;

    if (sessionId && mcpSessions.has(sessionId)) {
      await mcpSessions.get(sessionId)!.transport.handleRequest(req, res, req.body);
      return;
    }

    if (!sessionId && isInitializeRequest(req.body)) {
      const server = createflowlabMcpServer(ops);
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: () => randomUUID(),
        onsessioninitialized: (sid) => {
          mcpSessions.set(sid, {
            transport,
            closeServer: () => server.close(),
          });
        },
      });
      transport.onclose = () => {
        if (transport.sessionId) {
          mcpSessions.delete(transport.sessionId);
        }
      };
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
      return;
    }

    if (sessionId && !mcpSessions.has(sessionId)) {
      res.status(404).json({
        jsonrpc: "2.0",
        error: { code: -32001, message: "MCP session not found" },
        id: null,
      });
      return;
    }

    const server = createflowlabMcpServer(ops);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on("close", () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    console.error("[MCP POST /mcp] error:", err);
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: "2.0",
        error: { code: -32603, message: "Internal MCP error" },
        id: null,
      });
    }
  }
});

app.get("/mcp", async (req: Request, res: Response) => {
  const sessionIdHeader = req.headers["mcp-session-id"];
  const sessionId = Array.isArray(sessionIdHeader) ? sessionIdHeader[0] : sessionIdHeader;
  if (!sessionId || !mcpSessions.has(sessionId)) {
    res.status(400).json({ error: "Invalid or missing Mcp-Session-Id header" });
    return;
  }
  await mcpSessions.get(sessionId)!.transport.handleRequest(req, res);
});

app.delete("/mcp", async (req: Request, res: Response) => {
  const sessionIdHeader = req.headers["mcp-session-id"];
  const sessionId = Array.isArray(sessionIdHeader) ? sessionIdHeader[0] : sessionIdHeader;
  if (!sessionId || !mcpSessions.has(sessionId)) {
    res.status(404).json({ error: "Session not found" });
    return;
  }
  const session = mcpSessions.get(sessionId)!;
  await session.transport.handleRequest(req, res);
  await session.closeServer();
  mcpSessions.delete(sessionId);
});

// Serve built frontend in production if dist/ exists
const distDir = path.resolve(resolveProjectRoot(), "dist");
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get("*", (req, res, next) => {
    if (req.path.startsWith("/api") || req.path.startsWith("/mcp") || req.path.startsWith("/ws") || req.path.startsWith("/uploads")) {
      next();
      return;
    }
    res.sendFile(path.join(distDir, "index.html"));
  });
}

// --- HTTP + WebSocket Live Sync & Local Presence Server ---
const server = http.createServer(app);
// Second listener so "localhost" also works where it resolves to IPv6 first.
const serverV6 = http.createServer(app);
const wss = new WebSocketServer({
  noServer: true,
  path: "/ws",
  verifyClient: ({ req }: { req: http.IncomingMessage }) => isAllowedRequest(req, PORT),
});
for (const s of [server, serverV6]) {
  s.on("upgrade", (req, socket, head) => {
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
  });
}
const PRESENCE_COLORS = ["#3859ff", "#16a34a", "#d97706", "#9333ea", "#db2777", "#0f766e"];
const presenceMap = new Map<WebSocket, CollaboratorPresence>();
let clientCounter = 1;

function broadcast(payload: unknown): void {
  const json = JSON.stringify(payload);
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(json);
    }
  }
}

function broadcastPresence(): void {
  broadcast({
    type: "presence:list",
    presence: [...presenceMap.values()],
  });
}

store.subscribe((event) => {
  if (event.type === "board:updated" && event.board) {
    broadcast({
      type: "board:updated",
      board: event.board,
      source: event.source ?? "user",
      tool: event.tool,
      summary: event.summary,
      senderClientId: event.senderClientId,
    });
  } else if (event.type === "boards:list") {
    broadcast({
      type: "boards:list",
      boards: store.listBoards(),
      activeBoardId: store.getActiveBoardId(),
    });
  } else if (event.type === "viewport:focus") {
    broadcast({
      type: "viewport:focus",
      boardId: event.boardId,
      itemIds: event.itemIds,
      padding: event.padding,
    });
  } else if (event.type === "mcp:activity" && event.entry) {
    broadcast({
      type: "mcp:activity",
      entry: event.entry,
    });
  } else if (event.type === "timer:updated" && event.timer) {
    broadcast({
      type: "timer:updated",
      timer: event.timer,
    });
  }
});

wss.on("connection", (ws) => {
  const activeBoardId = store.getActiveBoardId();
  const idx = clientCounter++;
  const clientPresence: CollaboratorPresence = {
    clientId: `cli_${randomUUID().slice(0, 6)}`,
    name: idx === 1 ? "Local User 1" : `Local Tab ${idx}`,
    color: PRESENCE_COLORS[(idx - 1) % PRESENCE_COLORS.length],
    boardId: activeBoardId,
  };
  presenceMap.set(ws, clientPresence);

  ws.send(
    JSON.stringify({
      type: "init",
      clientId: clientPresence.clientId,
      boards: store.listBoards(),
      activeBoardId,
      board: store.getBoard(activeBoardId),
      recentActivity: store.getRecentActivity(),
      presence: [...presenceMap.values()],
      timer: store.getTimerState(),
      dataDir: store.dataDir,
    }),
  );
  broadcastPresence();

  ws.on("message", (raw) => {
    try {
      const msg = JSON.parse(String(raw)) as {
        type: string;
        boardId?: string;
        name?: string;
        cursor?: Point;
        viewport?: { x: number; y: number; zoom: number };
        action?: "start" | "pause" | "reset" | "set";
        durationSec?: number;
      };
      if (msg.type === "presence:update") {
        const cur = presenceMap.get(ws);
        if (cur) {
          if (msg.name !== undefined) cur.name = msg.name.trim().slice(0, 24) || cur.name;
          if (msg.boardId !== undefined) cur.boardId = msg.boardId;
          if (msg.cursor !== undefined) cur.cursor = msg.cursor;
          if (msg.viewport !== undefined) cur.viewport = msg.viewport;
          broadcastPresence();
        }
      } else if (msg.type === "timer:control" && msg.action) {
        store.controlTimer(msg.action, msg.durationSec);
      }
    } catch {
      // Ignore malformed client messages
    }
  });

  ws.on("close", () => {
    presenceMap.delete(ws);
    broadcastPresence();
  });
});

serverV6.on("error", (err) => console.warn(`IPv6 loopback not available: ${err.message}`));
serverV6.listen(PORT, "::1");

// Loopback only: other devices on the network cannot reach the whiteboard.
server.listen(PORT, "127.0.0.1", () => {
  console.log(`Flowlab Server (100% Local) listening on http://localhost:${PORT}`);
  console.log(`Local persistent storage: ${store.dataDir}`);
  console.log(`MCP Streamable HTTP endpoint ready at http://localhost:${PORT}/mcp`);
});

const shutdown = () => {
  try {
    store.flushSync();
  } finally {
    process.exit(0);
  }
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
