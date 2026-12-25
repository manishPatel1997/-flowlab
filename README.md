# Flowlab — 100% Local Whiteboard + Universal MCP Server

A 100% local, offline-ready infinite collaborative whiteboard built with React, TypeScript, Express, WebSockets, and a built-in **Model Context Protocol (MCP) server** (`Streamable HTTP` + `Stdio`).

Connect **any local AI coding agent** (Antigravity, Cursor, Claude Code, Claude Desktop, Windsurf, VS Code, Codex, etc.) from **any other local project** and ask it to draw diagrams, sticky notes, flowcharts, mind maps, review comments, and frames live onto your board.

## Quick Start (100% Local)

```bash
npm install
npm run build
npm start
```
(Or `npm run dev` for Vite hot-reload during development.)

- **Web Whiteboard UI:** `http://localhost:3001`
- **Local Streamable HTTP MCP Endpoint:** `http://localhost:3001/mcp`
- **Local Disk Persistence:** `data/boards.json` & `data/uploads/` (zero cloud services)
- **Local-only access:** the server listens on `127.0.0.1` / `::1` and rejects requests from other websites. If an AI client sends its own `Origin` header, list it in `FLOWLAB_ALLOWED_ORIGINS`.

## Connect Any AI Project via MCP

Click **AI / MCP Connect** in the top-right bar of the app to copy ready-to-paste configs for your AI client, test live MCP drawing in 1 click, and view real-time AI tool activity.

### Option 1: Streamable HTTP (Recommended — Works Across Any Project)

```json
{
  "mcpServers": {
    "flowlab": {
      "url": "http://localhost:3001/mcp"
    }
  }
}
```

### Option 2: Stdio Bridge (Local CLI / Claude Desktop)

```json
{
  "mcpServers": {
    "flowlab": {
      "command": "node",
      "args": ["<path-to-flowlab>/dist-server/server/mcp-stdio.js"],
      "env": {
        "FLOWLAB_SERVER_URL": "http://127.0.0.1:3001"
      }
    }
  }
}
```

## Available MCP Tools (19)

- `list_boards`, `get_board`, `create_board`, `set_active_board`, `clear_board`
- `draw_diagram` (auto-layout `flowchart-lr`, `flowchart-tb`, `grid`, `mindmap`, or `manual` with frame + nodes + edges)
- `add_sticky_notes` (auto-grid batch sticky notes)
- `add_shape`, `add_text`, `add_frame`, `add_card`, `add_image`, `add_connector`
- `add_comment`, `resolve_comment` (pinned review threads)
- `group_items`, `update_items`, `delete_items`, `focus_viewport`

## Local Whiteboard Features

- Infinite pan/zoom canvas with Dot Grid, Line Grid, and Plain backgrounds
- Sticky notes (with voting), 8 diagram shapes, smart port-snapping connectors, Cards, Frames, Text, Pen & Highlighter
- Local Image upload (`I`), drag-and-drop image files, and clipboard image paste (`Ctrl+V` saved locally in `data/uploads/`)
- Pinned comment threads (`K`) with replies & resolve toggle
- Item rotation handle, Group/Ungroup (`Ctrl+G` / `Ctrl+Shift+G`), Copy/Cut/Paste (`Ctrl+C`/`X`/`V`), Duplicate (`Ctrl+D`), Undo/Redo
- Local multi-tab live collaborator cursors, Follow-User mode, shared local Timer, and Frame Slide Presentation mode
- Interactive Minimap, Frames & Layers outline, PNG / SVG / JSON export & import
