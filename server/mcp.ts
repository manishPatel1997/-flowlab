import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  type AnchorSide,
  type ArrowHead,
  type Board,
  type BoardBackground,
  type BoardItem,
  type BoardSummary,
  type CardItem,
  type RouteStyle,
  type ShapeKind,
} from "../shared/types.js";
import { computeBounds } from "../shared/geometry.js";
import type { DrawDiagramInput } from "./store.js";

export interface BoardOperations {
  listBoards(): Promise<{ activeBoardId: string; boards: BoardSummary[] }>;
  getBoard(boardId?: string): Promise<Board>;
  createBoard(input: { title: string; background?: BoardBackground; setActive?: boolean }): Promise<Board>;
  setActiveBoard(boardId: string): Promise<Board>;
  clearBoard(boardId?: string, frameId?: string): Promise<Board>;
  addItems(
    boardId: string | undefined,
    items: Array<Partial<BoardItem> & { type: BoardItem["type"] }>,
    tool: string,
    summary?: string,
  ): Promise<{ board: Board; added: BoardItem[] }>;
  updateItems(
    boardId: string | undefined,
    patches: Array<{ id: string } & Record<string, unknown>>,
    tool: string,
  ): Promise<{ board: Board; updatedIds: string[] }>;
  deleteItems(
    boardId: string | undefined,
    ids: string[],
    tool: string,
  ): Promise<{ board: Board; deletedCount: number }>;
  groupItems(boardId: string | undefined, ids: string[]): Promise<{ board: Board; groupId: string }>;
  ungroupItems(boardId: string | undefined, ids: string[]): Promise<Board>;
  resolveComment(
    boardId: string | undefined,
    commentId: string,
    resolved: boolean,
    reply?: { author: string; text: string },
  ): Promise<Board>;
  drawDiagram(
    boardId: string | undefined,
    input: DrawDiagramInput,
    tool: string,
  ): Promise<{
    board: Board;
    frameId: string | null;
    nodeIds: Record<string, string>;
    edgeIds: string[];
    bounds: ReturnType<typeof computeBounds>;
  }>;
  focusViewport(boardId: string | undefined, itemIds?: string[], padding?: number): Promise<void>;
  recordActivity(tool: string, boardId: string, summary: string): Promise<void>;
}

const ShapeKindSchema = z.enum([
  "rectangle",
  "rounded",
  "circle",
  "diamond",
  "triangle",
  "pill",
  "parallelogram",
  "cylinder",
]);

const AnchorSchema = z.enum(["top", "right", "bottom", "left", "center", "auto"]);
const RouteStyleSchema = z.enum(["curved", "elbow", "straight"]);
const ArrowHeadSchema = z.enum(["none", "arrow", "dot"]);

function okJson(data: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
  };
}

function errText(err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  return {
    content: [{ type: "text" as const, text: `Error: ${message}` }],
    isError: true,
  };
}

export function createflowlabMcpServer(ops: BoardOperations): McpServer {
  const server = new McpServer({
    name: "flowlab-mcp",
    version: "1.1.0",
  });

  server.registerTool(
    "list_boards",
    {
      title: "List Whiteboard Boards",
      description:
        "List all available local Flowlab boards with their IDs, titles, item counts, and which board is currently active in the UI.",
      inputSchema: z.object({}),
    },
    async () => {
      try {
        return okJson(await ops.listBoards());
      } catch (err) {
        return errText(err);
      }
    },
  );

  server.registerTool(
    "get_board",
    {
      title: "Get Board State",
      description:
        "Inspect all items (frames, sticky notes, shapes, connectors, text, cards, images, comments) and bounding box of a board. Omit boardId to read the currently active board.",
      inputSchema: z.object({
        boardId: z.string().optional().describe("Board ID; omit to read the active board"),
        includePenPoints: z.boolean().optional().describe("Include raw freehand pen coordinate arrays (default false)"),
      }),
    },
    async ({ boardId, includePenPoints }) => {
      try {
        const board = await ops.getBoard(boardId);
        const items = includePenPoints
          ? board.items
          : board.items.map((item) =>
            item.type === "pen" ? { ...item, points: undefined, pointCount: item.points.length } : item,
          );
        return okJson({
          id: board.id,
          title: board.title,
          background: board.background,
          updatedAt: board.updatedAt,
          bounds: computeBounds(board.items),
          itemCount: board.items.length,
          items,
        });
      } catch (err) {
        return errText(err);
      }
    },
  );

  server.registerTool(
    "create_board",
    {
      title: "Create Board",
      description: "Create a new blank local whiteboard and optionally make it the active board shown in the browser UI.",
      inputSchema: z.object({
        title: z.string().min(1).describe("Board title, e.g. 'Auth Service Architecture'"),
        background: z.enum(["dots", "grid", "plain"]).optional().describe("Canvas grid style"),
        setActive: z.boolean().optional().describe("Switch live UI to this new board (default true)"),
      }),
    },
    async ({ title, background, setActive }) => {
      try {
        const board = await ops.createBoard({ title, background, setActive });
        await ops.recordActivity("create_board", board.id, `Created board "${board.title}"`);
        return okJson({ id: board.id, title: board.title, background: board.background });
      } catch (err) {
        return errText(err);
      }
    },
  );

  server.registerTool(
    "set_active_board",
    {
      title: "Set Active Board",
      description: "Switch the active board displayed in connected local browser UI tabs.",
      inputSchema: z.object({ boardId: z.string().min(1) }),
    },
    async ({ boardId }) => {
      try {
        const board = await ops.setActiveBoard(boardId);
        await ops.recordActivity("set_active_board", board.id, `Switched active board to "${board.title}"`);
        return okJson({ activeBoardId: board.id, title: board.title });
      } catch (err) {
        return errText(err);
      }
    },
  );

  server.registerTool(
    "draw_diagram",
    {
      title: "Draw Complete Diagram",
      description:
        "Draw a full architecture diagram, flowchart, mind map, or system overview in one call with automatic layout ('flowchart-lr', 'flowchart-tb', 'grid', 'mindmap') or manual coordinates, optional Frame, and smart edges.",
      inputSchema: z.object({
        boardId: z.string().optional(),
        frameTitle: z.string().optional(),
        frameFill: z.string().optional(),
        layout: z.enum(["flowchart-lr", "flowchart-tb", "grid", "mindmap", "manual"]).optional(),
        originX: z.number().optional(),
        originY: z.number().optional(),
        gapX: z.number().optional(),
        gapY: z.number().optional(),
        nodes: z
          .array(
            z.object({
              key: z.string().optional(),
              kind: z.enum(["shape", "sticky", "text", "card"]).optional(),
              shapeKind: ShapeKindSchema.optional(),
              text: z.string(),
              subtitle: z.string().optional(),
              x: z.number().optional(),
              y: z.number().optional(),
              width: z.number().optional(),
              height: z.number().optional(),
              fill: z.string().optional(),
              stroke: z.string().optional(),
              strokeWidth: z.number().optional(),
              dashed: z.boolean().optional(),
              textColor: z.string().optional(),
              fontSize: z.number().optional(),
              textAlign: z.enum(["left", "center", "right"]).optional(),
              verticalAlign: z.enum(["top", "middle"]).optional(),
              tag: z.string().optional(),
              status: z.enum(["todo", "in_progress", "done", "note"]).optional(),
            }),
          )
          .min(1),
        edges: z
          .array(
            z.object({
              from: z.string(),
              to: z.string(),
              label: z.string().optional(),
              routeStyle: RouteStyleSchema.optional(),
              stroke: z.string().optional(),
              strokeWidth: z.number().optional(),
              dashed: z.boolean().optional(),
              startArrow: ArrowHeadSchema.optional(),
              endArrow: ArrowHeadSchema.optional(),
              fromAnchor: AnchorSchema.optional(),
              toAnchor: AnchorSchema.optional(),
            }),
          )
          .optional(),
      }),
    },
    async ({ boardId, ...diagram }) => {
      try {
        const result = await ops.drawDiagram(boardId, diagram, "draw_diagram");
        await ops.recordActivity(
          "draw_diagram",
          result.board.id,
          `Drew ${Object.keys(result.nodeIds).length} nodes & ${result.edgeIds.length} edges${result.frameId ? ` in "${diagram.frameTitle}"` : ""}`,
        );
        return okJson({
          boardId: result.board.id,
          frameId: result.frameId,
          nodeIds: result.nodeIds,
          edgeIds: result.edgeIds,
          bounds: result.bounds,
        });
      } catch (err) {
        return errText(err);
      }
    },
  );

  server.registerTool(
    "add_sticky_notes",
    {
      title: "Add Sticky Notes",
      description: "Add one or more sticky notes (auto-arranged in a grid when x/y are omitted).",
      inputSchema: z.object({
        boardId: z.string().optional(),
        columns: z.number().int().min(1).max(10).optional(),
        notes: z
          .array(
            z.object({
              text: z.string(),
              x: z.number().optional(),
              y: z.number().optional(),
              width: z.number().optional(),
              height: z.number().optional(),
              color: z.string().optional(),
              textColor: z.string().optional(),
              fontSize: z.number().optional(),
              author: z.string().optional(),
              rotation: z.number().optional(),
              frameId: z.string().optional(),
            }),
          )
          .min(1),
      }),
    },
    async ({ boardId, columns = 3, notes }) => {
      try {
        const board = await ops.getBoard(boardId);
        const existingBounds = computeBounds(board.items);
        const baseX = board.items.length === 0 ? 120 : Math.round(existingBounds.maxX + 120);
        const baseY = board.items.length === 0 ? 120 : Math.round(existingBounds.minY);
        const palette = ["#ffdf6f", "#85b6ff", "#7ed996", "#ffa557", "#eda2f3", "#72dfd5"];

        const toAdd = notes.map((n, idx) => {
          const col = idx % columns;
          const row = Math.floor(idx / columns);
          const w = n.width ?? 210;
          const h = n.height ?? 190;
          return {
            type: "sticky" as const,
            text: n.text,
            x: n.x ?? baseX + col * (w + 28),
            y: n.y ?? baseY + row * (h + 28),
            width: w,
            height: h,
            color: n.color ?? palette[idx % palette.length],
            textColor: n.textColor ?? "#1c1c1e",
            fontSize: n.fontSize ?? 15,
            author: n.author ?? "AI",
            rotation: n.rotation ?? 0,
            frameId: n.frameId ?? null,
          };
        });

        const res = await ops.addItems(board.id, toAdd, "add_sticky_notes", `Added ${toAdd.length} sticky note(s)`);
        await ops.recordActivity("add_sticky_notes", res.board.id, `Added ${res.added.length} sticky note(s)`);
        await ops.focusViewport(res.board.id, res.added.map((a) => a.id), 80);
        return okJson({ boardId: res.board.id, createdIds: res.added.map((a) => a.id) });
      } catch (err) {
        return errText(err);
      }
    },
  );

  server.registerTool(
    "add_shape",
    {
      title: "Add Shape",
      description: "Add a diagram shape to the board.",
      inputSchema: z.object({
        boardId: z.string().optional(),
        shapeKind: ShapeKindSchema.default("rounded"),
        x: z.number(),
        y: z.number(),
        width: z.number().optional(),
        height: z.number().optional(),
        rotation: z.number().optional(),
        text: z.string().optional(),
        fill: z.string().optional(),
        stroke: z.string().optional(),
        strokeWidth: z.number().optional(),
        dashed: z.boolean().optional(),
        textColor: z.string().optional(),
        fontSize: z.number().optional(),
        textAlign: z.enum(["left", "center", "right"]).optional(),
        verticalAlign: z.enum(["top", "middle"]).optional(),
        frameId: z.string().optional(),
      }),
    },
    async ({ boardId, shapeKind, ...rest }) => {
      try {
        const res = await ops.addItems(
          boardId,
          [{ type: "shape", shapeKind: shapeKind as ShapeKind, ...rest }],
          "add_shape",
          `Added ${shapeKind} shape`,
        );
        await ops.recordActivity("add_shape", res.board.id, `Added ${shapeKind}: "${rest.text ?? ""}"`);
        return okJson({ boardId: res.board.id, item: res.added[0] });
      } catch (err) {
        return errText(err);
      }
    },
  );

  server.registerTool(
    "add_text",
    {
      title: "Add Text",
      description: "Add a text heading or label anywhere on the board.",
      inputSchema: z.object({
        boardId: z.string().optional(),
        text: z.string(),
        x: z.number(),
        y: z.number(),
        width: z.number().optional(),
        height: z.number().optional(),
        rotation: z.number().optional(),
        fontSize: z.number().optional(),
        fontWeight: z.enum(["normal", "semibold", "bold"]).optional(),
        color: z.string().optional(),
        align: z.enum(["left", "center", "right"]).optional(),
        frameId: z.string().optional(),
      }),
    },
    async ({ boardId, ...rest }) => {
      try {
        const res = await ops.addItems(boardId, [{ type: "text", ...rest }], "add_text", `Added text "${rest.text.slice(0, 32)}"`);
        await ops.recordActivity("add_text", res.board.id, `Added text "${rest.text.slice(0, 32)}"`);
        return okJson({ boardId: res.board.id, item: res.added[0] });
      } catch (err) {
        return errText(err);
      }
    },
  );

  server.registerTool(
    "add_frame",
    {
      title: "Add Frame",
      description: "Add a named container / presentation slide frame.",
      inputSchema: z.object({
        boardId: z.string().optional(),
        title: z.string(),
        x: z.number(),
        y: z.number(),
        width: z.number().optional(),
        height: z.number().optional(),
        fill: z.string().optional(),
        borderColor: z.string().optional(),
      }),
    },
    async ({ boardId, ...rest }) => {
      try {
        const res = await ops.addItems(boardId, [{ type: "frame", ...rest }], "add_frame", `Added frame "${rest.title}"`);
        await ops.recordActivity("add_frame", res.board.id, `Added frame "${rest.title}"`);
        return okJson({ boardId: res.board.id, item: res.added[0] });
      } catch (err) {
        return errText(err);
      }
    },
  );

  server.registerTool(
    "add_card",
    {
      title: "Add Card",
      description: "Add a structured task/feature card with title, description, tag badge, and status.",
      inputSchema: z.object({
        boardId: z.string().optional(),
        title: z.string(),
        description: z.string().optional(),
        tag: z.string().optional(),
        tagColor: z.string().optional(),
        status: z.enum(["todo", "in_progress", "done", "note"]).optional(),
        x: z.number(),
        y: z.number(),
        width: z.number().optional(),
        height: z.number().optional(),
        frameId: z.string().optional(),
      }),
    },
    async ({ boardId, status, ...rest }) => {
      try {
        const res = await ops.addItems(
          boardId,
          [{ type: "card", status: status as CardItem["status"], ...rest }],
          "add_card",
          `Added card "${rest.title}"`,
        );
        await ops.recordActivity("add_card", res.board.id, `Added card "${rest.title}"`);
        return okJson({ boardId: res.board.id, item: res.added[0] });
      } catch (err) {
        return errText(err);
      }
    },
  );

  server.registerTool(
    "add_image",
    {
      title: "Add Image",
      description: "Place a local /uploads/... image or inline data:image/* URI onto the board.",
      inputSchema: z.object({
        boardId: z.string().optional(),
        src: z.string().min(1).describe("Local /uploads/... path or data:image/... URI"),
        alt: z.string().optional(),
        x: z.number(),
        y: z.number(),
        width: z.number().optional(),
        height: z.number().optional(),
        rotation: z.number().optional(),
        frameId: z.string().optional(),
      }),
    },
    async ({ boardId, ...rest }) => {
      try {
        const res = await ops.addItems(boardId, [{ type: "image", ...rest }], "add_image", `Added image "${rest.alt ?? "image"}"`);
        await ops.recordActivity("add_image", res.board.id, `Added image "${rest.alt ?? "image"}"`);
        return okJson({ boardId: res.board.id, item: res.added[0] });
      } catch (err) {
        return errText(err);
      }
    },
  );

  server.registerTool(
    "add_comment",
    {
      title: "Add Pinned Comment",
      description: "Drop a pinned review comment thread at (x, y) on the board (great for AI architecture reviews).",
      inputSchema: z.object({
        boardId: z.string().optional(),
        text: z.string().min(1),
        x: z.number(),
        y: z.number(),
        author: z.string().optional(),
        color: z.string().optional(),
        frameId: z.string().optional(),
      }),
    },
    async ({ boardId, ...rest }) => {
      try {
        const res = await ops.addItems(boardId, [{ type: "comment", ...rest }], "add_comment", `Commented: "${rest.text.slice(0, 36)}"`);
        await ops.recordActivity("add_comment", res.board.id, `Added comment pin`);
        return okJson({ boardId: res.board.id, item: res.added[0] });
      } catch (err) {
        return errText(err);
      }
    },
  );

  server.registerTool(
    "resolve_comment",
    {
      title: "Reply / Resolve Comment",
      description: "Reply to an existing pinned comment thread and/or mark it resolved/reopened.",
      inputSchema: z.object({
        boardId: z.string().optional(),
        commentId: z.string().min(1),
        resolved: z.boolean().default(true),
        replyText: z.string().optional(),
        author: z.string().optional(),
      }),
    },
    async ({ boardId, commentId, resolved, replyText, author }) => {
      try {
        const reply = replyText ? { author: author || "AI Reviewer", text: replyText } : undefined;
        const board = await ops.resolveComment(boardId, commentId, resolved, reply);
        await ops.recordActivity("resolve_comment", board.id, `${resolved ? "Resolved" : "Updated"} comment ${commentId}`);
        return okJson({ boardId: board.id, commentId, resolved });
      } catch (err) {
        return errText(err);
      }
    },
  );

  server.registerTool(
    "add_connector",
    {
      title: "Add Connector",
      description: "Connect two board items by ID (smart anchors follow items when moved) or draw between coordinates.",
      inputSchema: z.object({
        boardId: z.string().optional(),
        fromId: z.string().optional(),
        toId: z.string().optional(),
        fromAnchor: AnchorSchema.optional(),
        toAnchor: AnchorSchema.optional(),
        startX: z.number().optional(),
        startY: z.number().optional(),
        endX: z.number().optional(),
        endY: z.number().optional(),
        routeStyle: RouteStyleSchema.optional(),
        stroke: z.string().optional(),
        strokeWidth: z.number().optional(),
        dashed: z.boolean().optional(),
        startArrow: ArrowHeadSchema.optional(),
        endArrow: ArrowHeadSchema.optional(),
        label: z.string().optional(),
        frameId: z.string().optional().describe("Frame the arrow belongs to, so it moves with it"),
      }),
    },
    async ({ boardId, fromAnchor, toAnchor, routeStyle, startArrow, endArrow, ...rest }) => {
      try {
        const res = await ops.addItems(
          boardId,
          [
            {
              type: "connector",
              fromAnchor: (fromAnchor ?? "auto") as AnchorSide,
              toAnchor: (toAnchor ?? "auto") as AnchorSide,
              routeStyle: (routeStyle ?? "curved") as RouteStyle,
              startArrow: (startArrow ?? "none") as ArrowHead,
              endArrow: (endArrow ?? "arrow") as ArrowHead,
              ...rest,
            },
          ],
          "add_connector",
          `Added connector${rest.label ? ` "${rest.label}"` : ""}`,
        );
        await ops.recordActivity("add_connector", res.board.id, `Connected ${rest.fromId ?? "point"} -> ${rest.toId ?? "point"}`);
        return okJson({ boardId: res.board.id, item: res.added[0] });
      } catch (err) {
        return errText(err);
      }
    },
  );

  server.registerTool(
    "group_items",
    {
      title: "Group / Ungroup Items",
      description: "Group multiple item IDs together or ungroup them.",
      inputSchema: z.object({
        boardId: z.string().optional(),
        ids: z.array(z.string().min(1)).min(1),
        ungroup: z.boolean().optional(),
      }),
    },
    async ({ boardId, ids, ungroup }) => {
      try {
        if (ungroup) {
          const board = await ops.ungroupItems(boardId, ids);
          await ops.recordActivity("group_items", board.id, `Ungrouped ${ids.length} item(s)`);
          return okJson({ boardId: board.id, ungrouped: true });
        }
        const res = await ops.groupItems(boardId, ids);
        await ops.recordActivity("group_items", res.board.id, `Grouped ${ids.length} item(s)`);
        return okJson({ boardId: res.board.id, groupId: res.groupId });
      } catch (err) {
        return errText(err);
      }
    },
  );

  server.registerTool(
    "update_items",
    {
      title: "Update Board Items",
      description: "Update text, coordinates, size, rotation, groupId, votes, colors, or labels of existing items.",
      inputSchema: z.object({
        boardId: z.string().optional(),
        updates: z
          .array(
            z
              .object({
                id: z.string().min(1),
                x: z.number().optional(),
                y: z.number().optional(),
                width: z.number().optional(),
                height: z.number().optional(),
                rotation: z.number().optional(),
                groupId: z.string().nullable().optional(),
                votes: z.number().optional(),
                text: z.string().optional(),
                title: z.string().optional(),
                description: z.string().optional(),
                color: z.string().optional(),
                fill: z.string().optional(),
                stroke: z.string().optional(),
                textColor: z.string().optional(),
                label: z.string().optional(),
                frameId: z.string().nullable().optional(),
              })
              .passthrough(),
          )
          .min(1),
      }),
    },
    async ({ boardId, updates }) => {
      try {
        const res = await ops.updateItems(boardId, updates, "update_items");
        await ops.recordActivity("update_items", res.board.id, `Updated ${res.updatedIds.length} item(s)`);
        return okJson({ boardId: res.board.id, updatedIds: res.updatedIds });
      } catch (err) {
        return errText(err);
      }
    },
  );

  server.registerTool(
    "delete_items",
    {
      title: "Delete Board Items",
      description: "Delete items (and any connectors attached to them) by ID.",
      inputSchema: z.object({
        boardId: z.string().optional(),
        ids: z.array(z.string().min(1)).min(1),
      }),
    },
    async ({ boardId, ids }) => {
      try {
        const res = await ops.deleteItems(boardId, ids, "delete_items");
        await ops.recordActivity("delete_items", res.board.id, `Deleted ${res.deletedCount} item(s)`);
        return okJson({ boardId: res.board.id, deletedCount: res.deletedCount });
      } catch (err) {
        return errText(err);
      }
    },
  );

  server.registerTool(
    "clear_board",
    {
      title: "Clear Board or Frame",
      description: "Remove all items on a board, or only items belonging to a specific frameId.",
      inputSchema: z.object({
        boardId: z.string().optional(),
        frameId: z.string().optional(),
      }),
    },
    async ({ boardId, frameId }) => {
      try {
        const board = await ops.clearBoard(boardId, frameId);
        await ops.recordActivity("clear_board", board.id, frameId ? `Cleared frame ${frameId}` : `Cleared board "${board.title}"`);
        return okJson({ boardId: board.id, remainingItems: board.items.length });
      } catch (err) {
        return errText(err);
      }
    },
  );

  server.registerTool(
    "focus_viewport",
    {
      title: "Focus Browser Viewport",
      description: "Pan and zoom connected browser windows to show the whole board or specific item IDs.",
      inputSchema: z.object({
        boardId: z.string().optional(),
        itemIds: z.array(z.string()).optional(),
        padding: z.number().optional(),
      }),
    },
    async ({ boardId, itemIds, padding }) => {
      try {
        await ops.focusViewport(boardId, itemIds, padding);
        return okJson({ focused: true, itemIds: itemIds ?? "all" });
      } catch (err) {
        return errText(err);
      }
    },
  );

  server.registerResource(
    "boards-list",
    "flowlab://boards",
    {
      title: "All Boards",
      description: "List of all local boards in Flowlab",
      mimeType: "application/json",
    },
    async (uri) => ({
      contents: [{ uri: uri.href, mimeType: "application/json", text: JSON.stringify(await ops.listBoards(), null, 2) }],
    }),
  );

  server.registerResource(
    "active-board",
    "flowlab://active-board",
    {
      title: "Active Board State",
      description: "Full JSON items of the currently active whiteboard",
      mimeType: "application/json",
    },
    async (uri) => ({
      contents: [{ uri: uri.href, mimeType: "application/json", text: JSON.stringify(await ops.getBoard(undefined), null, 2) }],
    }),
  );

  server.registerPrompt(
    "visualize-project",
    {
      title: "Visualize Codebase on Flowlab",
      description: "Prompt template guiding an AI coding agent to map its current project onto this Flowlab canvas.",
      argsSchema: { projectName: z.string().describe("Name of the codebase or feature to diagram") },
    },
    ({ projectName }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: `Inspect "${projectName}" and visualize it on the connected local Flowlab MCP.\n1. Call list_boards or create_board for "${projectName}".\n2. Call draw_diagram with layout="flowchart-lr", a descriptive frameTitle, distinct colors per layer, and labeled edges.\n3. Add sticky notes summarizing risks or TODOs using add_sticky_notes, and pin review comments via add_comment.`,
          },
        },
      ],
    }),
  );

  return server;
}
