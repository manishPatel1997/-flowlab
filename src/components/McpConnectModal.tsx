import { useEffect, useState } from "react";
import { Check, Copy, Play, Sparkles, Terminal, Wifi, X } from "lucide-react";
import type { McpActivityEntry } from "../../shared/types";

interface McpInfoPayload {
  httpUrl: string;
  activeBoardId: string;
  remote?: boolean;
  workspaceDir?: string;
  stdioCommand?: {
    command: string;
    args: string[];
    env: Record<string, string>;
  };
  recentActivity: McpActivityEntry[];
}

interface McpConnectModalProps {
  open: boolean;
  boardId: string;
  boardTitle: string;
  recentActivity: McpActivityEntry[];
  onClose: () => void;
}

export function McpConnectModal({
  open,
  boardId,
  boardTitle,
  recentActivity,
  onClose,
}: McpConnectModalProps) {
  const [info, setInfo] = useState<McpInfoPayload | null>(null);
  const [tab, setTab] = useState<"http" | "stdio" | "prompt">("http");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    fetch("/api/mcp-info")
      .then((r) => r.json())
      .then((d: McpInfoPayload) => setInfo(d))
      .catch(() => { });
  }, [open, boardId]);

  if (!open) return null;

  const httpUrl = info?.httpUrl || `${window.location.origin}/mcp`;

  const httpConfigJson = JSON.stringify(
    {
      mcpServers: {
        flowlab: {
          url: httpUrl,
        },
      },
    },
    null,
    2,
  );

  const stdioConfigJson = JSON.stringify(
    {
      mcpServers: {
        flowlab: info?.stdioCommand ?? {
          command: "npx",
          args: ["tsx", "server/mcp-stdio.ts"],
          env: { FLOWLAB_SERVER_URL: "http://127.0.0.1:3001" },
        },
      },
    },
    null,
    2,
  );

  const universalPrompt = `Connect to my Flowlab MCP server at ${httpUrl} (active board: "${boardTitle}", id: "${boardId}").
Inspect this codebase's files/architecture and use the draw_diagram tool (with layout="flowchart-lr" and a descriptive frameTitle) plus add_sticky_notes to visualize how this project works live on the board.`;

  const copyText = async (key: string, text: string) => {
    try {
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(text);
      } else {
        // Pages opened by IP address over http have no clipboard API.
        const area = document.createElement("textarea");
        area.value = text;
        document.body.appendChild(area);
        area.select();
        document.execCommand("copy");
        area.remove();
      }
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Ignore clipboard errors
    }
  };

  const runLiveMcpTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      // 1. Initialize Streamable HTTP MCP session
      const initRes = await fetch(`/mcp${new URL(httpUrl).search}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: {
            protocolVersion: "2025-03-26",
            capabilities: {},
            clientInfo: { name: "browser-mcp-tester", version: "1.0.0" },
          },
        }),
      });
      const sessionId = initRes.headers.get("mcp-session-id");
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      };
      if (sessionId) headers["Mcp-Session-Id"] = sessionId;

      await fetch(`/mcp${new URL(httpUrl).search}`, {
        method: "POST",
        headers,
        body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
      });

      // 2. Call draw_diagram tool via MCP!
      const callRes = await fetch(`/mcp${new URL(httpUrl).search}`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 2,
          method: "tools/call",
          params: {
            name: "draw_diagram",
            arguments: {
              boardId,
              frameTitle: "AI Live MCP Test Flow",
              layout: "flowchart-lr",
              nodes: [
                { key: "proj", kind: "shape", shapeKind: "rounded", text: "External Project", subtitle: "Any IDE / Agent", fill: "#eef2ff", stroke: "#3859ff" },
                { key: "mcp", kind: "shape", shapeKind: "diamond", text: "MCP /mcp", fill: "#ffdf6f", stroke: "#1c1c1e" },
                { key: "board", kind: "shape", shapeKind: "rounded", text: "Flowlab Canvas", subtitle: "Live WebSocket Draw", fill: "#dcfce7", stroke: "#15803d" },
              ],
              edges: [
                { from: "proj", to: "mcp", label: "draw_diagram" },
                { from: "mcp", to: "board", label: "Real-time Sync" },
              ],
            },
          },
        }),
      });
      if (!callRes.ok) throw new Error(`HTTP ${callRes.status}`);
      setTestResult("MCP test diagram drawn live onto the canvas!");
    } catch (err) {
      setTestResult(`Test failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setTesting(false);
    }
  };

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(28, 28, 30, 0.36)",
        backdropFilter: "blur(3px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 100,
        padding: 20,
      }}
      onClick={onClose}
    >
      <div
        className="flowlab-pill"
        style={{
          width: "min(760px, 100%)",
          maxHeight: "90vh",
          overflow: "hidden",
          display: "flex",
          flexDirection: "column",
          boxShadow: "var(--flowlab-shadow-lg)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          style={{
            padding: "18px 22px",
            borderBottom: "1px solid #eceef2",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div
              style={{
                width: 36,
                height: 36,
                borderRadius: 10,
                background: "#eef2ff",
                color: "#3859ff",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Sparkles size={18} />
            </div>
            <div>
              <div style={{ fontSize: 16, fontWeight: 700 }}>Connect Any AI via MCP</div>
              <div style={{ fontSize: 12, color: "#555a6a" }}>
                Use from any project in Antigravity, Cursor, Claude, Windsurf, VS Code, or Codex to draw live here.
              </div>
            </div>
          </div>
          <button className="flowlab-btn-icon" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="flowlab-scroll" style={{ padding: 22, overflowY: "auto", display: "flex", flexDirection: "column", gap: 16 }}>
          {/* Endpoint Quick Bar */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
              padding: "10px 14px",
              borderRadius: 10,
              background: "#f8f9fc",
              border: "1px solid #e0e2e8",
              flexWrap: "wrap",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <Wifi size={15} color="#16a34a" />
              <span style={{ fontSize: 12, fontWeight: 600, color: "#555a6a" }}>MCP Endpoint:</span>
              <code style={{ fontFamily: "JetBrains Mono, monospace", fontSize: 12, color: "#1c1c1e", fontWeight: 600 }}>
                {httpUrl}
              </code>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button className="flowlab-secondary-btn" onClick={() => copyText("url", httpUrl)}>
                {copiedKey === "url" ? <Check size={14} color="#16a34a" /> : <Copy size={14} />}
                {copiedKey === "url" ? "Copied URL" : "Copy URL"}
              </button>
              <button className="flowlab-primary-btn" onClick={runLiveMcpTest} disabled={testing}>
                <Play size={14} />
                {testing ? "Drawing..." : "Test AI Draw"}
              </button>
            </div>
          </div>

          {testResult && (
            <div
              style={{
                padding: "8px 12px",
                borderRadius: 8,
                background: testResult.startsWith("Test failed") ? "#fef2f2" : "#ecfdf3",
                color: testResult.startsWith("Test failed") ? "#b91c1c" : "#15803d",
                fontSize: 12,
                fontWeight: 600,
              }}
            >
              {testResult}
            </div>
          )}

          {/* Client Tabs */}
          <div style={{ display: "flex", gap: 6, borderBottom: "1px solid #eceef2", paddingBottom: 8 }}>
            <button
              className="flowlab-secondary-btn"
              style={{
                background: tab === "http" ? "#eef2ff" : "#fff",
                borderColor: tab === "http" ? "#3859ff" : "#e0e2e8",
                color: tab === "http" ? "#3859ff" : "#1c1c1e",
              }}
              onClick={() => setTab("http")}
            >
              <Wifi size={14} /> Streamable HTTP (Any AI)
            </button>
            {!info?.remote && (
              <button
                className="flowlab-secondary-btn"
                style={{
                  background: tab === "stdio" ? "#eef2ff" : "#fff",
                  borderColor: tab === "stdio" ? "#3859ff" : "#e0e2e8",
                  color: tab === "stdio" ? "#3859ff" : "#1c1c1e",
                }}
                onClick={() => setTab("stdio")}
              >
                <Terminal size={14} /> Stdio Bridge (Local CLI)
              </button>
            )}
            <button
              className="flowlab-secondary-btn"
              style={{
                background: tab === "prompt" ? "#eef2ff" : "#fff",
                borderColor: tab === "prompt" ? "#3859ff" : "#e0e2e8",
                color: tab === "prompt" ? "#3859ff" : "#1c1c1e",
              }}
              onClick={() => setTab("prompt")}
            >
              <Sparkles size={14} /> Prompt for Other Projects
            </button>
          </div>

          {tab === "http" && (
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                <span style={{ fontSize: 12, color: "#555a6a" }}>
                  Add this to your AI client&apos;s MCP config (Antigravity <code>mcp_config.json</code>, Cursor <code>.cursor/mcp.json</code>, VS Code, Windsurf, or Claude Code):
                </span>
                <button className="flowlab-secondary-btn" onClick={() => copyText("http", httpConfigJson)}>
                  {copiedKey === "http" ? <Check size={14} color="#16a34a" /> : <Copy size={14} />}
                  {copiedKey === "http" ? "Copied" : "Copy JSON"}
                </button>
              </div>
              <pre
                style={{
                  margin: 0,
                  padding: 14,
                  borderRadius: 10,
                  background: "#1c1c1e",
                  color: "#f8fafc",
                  fontSize: 12,
                  fontFamily: "JetBrains Mono, monospace",
                  overflowX: "auto",
                }}
              >
                {httpConfigJson}
              </pre>
            </div>
          )}

          {tab === "stdio" && (
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                <span style={{ fontSize: 12, color: "#555a6a" }}>
                  For stdio-only MCP clients (e.g. Claude Desktop). Automatically forwards live updates to this open browser window!
                </span>
                <button className="flowlab-secondary-btn" onClick={() => copyText("stdio", stdioConfigJson)}>
                  {copiedKey === "stdio" ? <Check size={14} color="#16a34a" /> : <Copy size={14} />}
                  {copiedKey === "stdio" ? "Copied" : "Copy JSON"}
                </button>
              </div>
              <pre
                style={{
                  margin: 0,
                  padding: 14,
                  borderRadius: 10,
                  background: "#1c1c1e",
                  color: "#f8fafc",
                  fontSize: 12,
                  fontFamily: "JetBrains Mono, monospace",
                  overflowX: "auto",
                }}
              >
                {stdioConfigJson}
              </pre>
            </div>
          )}

          {tab === "prompt" && (
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                <span style={{ fontSize: 12, color: "#555a6a" }}>
                  Paste this into any other workspace/project AI chat after connecting the MCP server:
                </span>
                <button className="flowlab-secondary-btn" onClick={() => copyText("prompt", universalPrompt)}>
                  {copiedKey === "prompt" ? <Check size={14} color="#16a34a" /> : <Copy size={14} />}
                  {copiedKey === "prompt" ? "Copied" : "Copy Prompt"}
                </button>
              </div>
              <pre
                style={{
                  margin: 0,
                  padding: 14,
                  borderRadius: 10,
                  background: "#f8f9fc",
                  border: "1px solid #d8dae2",
                  color: "#1c1c1e",
                  fontSize: 12.5,
                  fontFamily: "JetBrains Mono, monospace",
                  whiteSpace: "pre-wrap",
                }}
              >
                {universalPrompt}
              </pre>
            </div>
          )}

          {/* Available MCP Tools & Live Feed */}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <div style={{ padding: 12, borderRadius: 10, border: "1px solid #e0e2e8", background: "#fafafc" }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: "#555a6a", marginBottom: 8 }}>EXPOSED MCP TOOLS (19)</div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                {[
                  "draw_diagram",
                  "add_sticky_notes",
                  "add_shape",
                  "add_connector",
                  "add_frame",
                  "add_card",
                  "add_text",
                  "add_image",
                  "add_comment",
                  "resolve_comment",
                  "group_items",
                  "update_items",
                  "delete_items",
                  "list_boards",
                  "get_board",
                  "create_board",
                  "set_active_board",
                  "clear_board",
                  "focus_viewport",
                ].map((t) => (
                  <code
                    key={t}
                    style={{
                      fontSize: 11,
                      padding: "2px 6px",
                      borderRadius: 5,
                      background: "#eef2ff",
                      color: "#2a41b6",
                      fontFamily: "JetBrains Mono, monospace",
                    }}
                  >
                    {t}
                  </code>
                ))}
              </div>
            </div>

            <div style={{ padding: 12, borderRadius: 10, border: "1px solid #e0e2e8", background: "#fafafc" }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: "#555a6a", marginBottom: 8 }}>LIVE AI MCP ACTIVITY</div>
              <div className="flowlab-scroll" style={{ maxHeight: 110, overflowY: "auto", display: "flex", flexDirection: "column", gap: 5 }}>
                {recentActivity.length === 0 ? (
                  <div style={{ fontSize: 12, color: "#8b90a0" }}>Waiting for an AI tool call...</div>
                ) : (
                  recentActivity.slice(0, 8).map((act) => (
                    <div key={act.id} style={{ fontSize: 11.5, color: "#1c1c1e", display: "flex", gap: 6 }}>
                      <code style={{ color: "#3859ff", fontWeight: 600 }}>{act.tool}</code>
                      <span style={{ color: "#555a6a", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {act.summary}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
