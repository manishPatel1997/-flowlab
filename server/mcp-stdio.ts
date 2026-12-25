import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import type { Board, BoardItem, BoardSummary } from "../shared/types.js";
import { computeBounds } from "../shared/geometry.js";
import { createflowlabMcpServer, type BoardOperations } from "./mcp.js";
import { BoardStore, type DrawDiagramInput } from "./store.js";

const SERVER_URL = (process.env.FLOWLAB_SERVER_URL || process.env.flowlab_SERVER_URL || "http://127.0.0.1:3001").replace(/\/$/, "");

async function serverIsUp(): Promise<boolean> {
  try {
    const res = await fetch(`${SERVER_URL}/api/health`, { signal: AbortSignal.timeout(1200) });
    return res.ok;
  } catch {
    return false;
  }
}

async function apiJson<T>(urlPath: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${SERVER_URL}${urlPath}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `HTTP ${res.status}`);
  }
  return data as T;
}

function createHybridOps(): BoardOperations {
  let fallbackStore: BoardStore | null = null;
  const getLocal = () => {
    if (!fallbackStore) fallbackStore = new BoardStore();
    return fallbackStore;
  };

  return {
    async listBoards() {
      if (await serverIsUp()) {
        return apiJson<{ activeBoardId: string; boards: BoardSummary[] }>("/api/boards");
      }
      const s = getLocal();
      return { activeBoardId: s.getActiveBoardId(), boards: s.listBoards() };
    },
    async getBoard(boardId) {
      if (await serverIsUp()) {
        return apiJson<Board>(`/api/boards/${encodeURIComponent(boardId || "active")}`);
      }
      return getLocal().getBoard(boardId);
    },
    async createBoard(input) {
      if (await serverIsUp()) {
        return apiJson<Board>("/api/boards", { method: "POST", body: JSON.stringify(input) });
      }
      return getLocal().createBoard(input);
    },
    async setActiveBoard(boardId) {
      if (await serverIsUp()) {
        return apiJson<Board>(`/api/boards/${encodeURIComponent(boardId)}/activate`, { method: "POST" });
      }
      return getLocal().setActiveBoard(boardId);
    },
    async clearBoard(boardId, frameId) {
      if (await serverIsUp()) {
        return apiJson<Board>(`/api/boards/${encodeURIComponent(boardId || "active")}/clear`, {
          method: "POST",
          body: JSON.stringify({ frameId, source: "ai" }),
        });
      }
      return getLocal().clearBoard(boardId, frameId, "ai");
    },
    async addItems(boardId, items, tool, summary) {
      if (await serverIsUp()) {
        return apiJson<{ board: Board; added: BoardItem[] }>(
          `/api/boards/${encodeURIComponent(boardId || "active")}/items`,
          {
            method: "POST",
            body: JSON.stringify({ items, source: "ai", tool, summary }),
          },
        );
      }
      return getLocal().addItems(boardId, items, "ai", tool, summary);
    },
    async updateItems(boardId, patches, tool) {
      if (await serverIsUp()) {
        return apiJson<{ board: Board; updatedIds: string[] }>(
          `/api/boards/${encodeURIComponent(boardId || "active")}/items`,
          {
            method: "PATCH",
            body: JSON.stringify({ patches, source: "ai", tool }),
          },
        );
      }
      return getLocal().updateItems(boardId, patches, "ai", tool);
    },
    async deleteItems(boardId, ids, tool) {
      if (await serverIsUp()) {
        return apiJson<{ board: Board; deletedCount: number }>(
          `/api/boards/${encodeURIComponent(boardId || "active")}/items`,
          {
            method: "DELETE",
            body: JSON.stringify({ ids, source: "ai", tool }),
          },
        );
      }
      return getLocal().deleteItems(boardId, ids, "ai", tool);
    },
    async groupItems(boardId, ids) {
      if (await serverIsUp()) {
        return apiJson<{ board: Board; groupId: string }>(
          `/api/boards/${encodeURIComponent(boardId || "active")}/group`,
          {
            method: "POST",
            body: JSON.stringify({ ids }),
          },
        );
      }
      return getLocal().groupItems(boardId, ids, "ai");
    },
    async ungroupItems(boardId, ids) {
      if (await serverIsUp()) {
        return apiJson<Board>(`/api/boards/${encodeURIComponent(boardId || "active")}/group`, {
          method: "POST",
          body: JSON.stringify({ ids, ungroup: true }),
        });
      }
      return getLocal().ungroupItems(boardId, ids, "ai");
    },
    async resolveComment(boardId, commentId, resolved, reply) {
      if (await serverIsUp()) {
        return apiJson<Board>(
          `/api/boards/${encodeURIComponent(boardId || "active")}/comments/${encodeURIComponent(commentId)}`,
          {
            method: "POST",
            body: JSON.stringify({ resolved, reply }),
          },
        );
      }
      return getLocal().resolveComment(boardId, commentId, resolved, reply, "ai");
    },
    async drawDiagram(boardId, input: DrawDiagramInput, _tool) {
      if (await serverIsUp()) {
        return apiJson<{
          board: Board;
          frameId: string | null;
          nodeIds: Record<string, string>;
          edgeIds: string[];
          bounds: ReturnType<typeof computeBounds>;
        }>(`/api/boards/${encodeURIComponent(boardId || "active")}/diagram`, {
          method: "POST",
          body: JSON.stringify(input),
        });
      }
      return getLocal().drawDiagram(boardId, input, "ai");
    },
    async focusViewport(boardId, itemIds, padding) {
      if (await serverIsUp()) {
        await apiJson(`/api/boards/${encodeURIComponent(boardId || "active")}/focus`, {
          method: "POST",
          body: JSON.stringify({ itemIds, padding }),
        });
        return;
      }
      getLocal().focusViewport(boardId, itemIds, padding);
    },
    async recordActivity(tool, boardId, summary) {
      if (await serverIsUp()) {
        await apiJson("/api/mcp-activity", {
          method: "POST",
          body: JSON.stringify({ tool, boardId, summary }),
        });
        return;
      }
      getLocal().recordActivity(tool, boardId, summary);
    },
  };
}

async function main() {
  const server = createflowlabMcpServer(createHybridOps());
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(`Flowlab stdio MCP server connected (live target: ${SERVER_URL})`);
}

main().catch((err) => {
  console.error("Failed to start stdio MCP server:", err);
  process.exit(1);
});
