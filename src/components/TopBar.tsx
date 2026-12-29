import { useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  Clock,
  Download,
  FileCode2,
  FileJson,
  Grid,
  HardDrive,
  Image as ImageIcon,
  Layers,
  Pause,
  Play,
  Plus,
  Presentation,
  RotateCcw,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import type {
  Board,
  BoardBackground,
  BoardSummary,
  CollaboratorPresence,
  TimerState,
} from "../../shared/types";

interface TopBarProps {
  board: Board;
  boards: BoardSummary[];
  wsConnected: boolean;
  saveStatus: "saved" | "saving" | "offline";
  lastSavedAt: string | null;
  dataDir: string;
  aiPulse: boolean;
  lastAiMessage: string | null;
  presence: CollaboratorPresence[];
  selfClientId: string | null;
  followingClientId: string | null;
  timer: TimerState;
  frameCount: number;
  onSaveNow: () => void;
  onRenameBoard: (title: string) => void;
  onSwitchBoard: (boardId: string) => void;
  onCreateBoard: (title: string) => void;
  onDeleteBoard: (boardId: string) => void;
  onChangeBackground: (bg: BoardBackground) => void;
  onExportPng: () => void;
  onExportScreens: () => void;
  onExportSvg: () => void;
  onExportJson: () => void;
  onImportJson: (file: File) => void;
  onToggleFollow: (clientId: string) => void;
  onChangeDisplayName: (name: string) => void;
  onControlTimer: (action: "start" | "pause" | "reset" | "set", durationSec?: number) => void;
  onStartPresent: () => void;
  onOpenMcpModal: () => void;
}

function formatTimer(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function TopBar({
  board,
  boards,
  wsConnected,
  saveStatus,
  lastSavedAt,
  dataDir,
  aiPulse,
  lastAiMessage,
  presence,
  selfClientId,
  followingClientId,
  timer,
  frameCount,
  onSaveNow,
  onRenameBoard,
  onSwitchBoard,
  onCreateBoard,
  onDeleteBoard,
  onChangeBackground,
  onExportPng,
  onExportScreens,
  onExportSvg,
  onExportJson,
  onImportJson,
  onToggleFollow,
  onChangeDisplayName,
  onControlTimer,
  onStartPresent,
  onOpenMcpModal,
}: TopBarProps) {
  const [editingTitle, setEditingTitle] = useState(false);
  const [draftTitle, setDraftTitle] = useState(board.title);
  const [boardsOpen, setBoardsOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [storageOpen, setStorageOpen] = useState(false);
  const [timerOpen, setTimerOpen] = useState(false);
  const [editingSelf, setEditingSelf] = useState(false);
  const [selfName, setSelfName] = useState("");
  const [newBoardName, setNewBoardName] = useState("");
  const [displaySec, setDisplaySec] = useState(timer.remainingSec);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const update = () => {
      if (timer.running && timer.startedAt !== null) {
        const elapsed = Math.floor((Date.now() - timer.startedAt) / 1000);
        setDisplaySec(Math.max(0, timer.remainingSec - elapsed));
      } else {
        setDisplaySec(timer.remainingSec);
      }
    };
    update();
    if (!timer.running) return;
    const id = window.setInterval(update, 500);
    return () => clearInterval(id);
  }, [timer]);

  const commitTitle = () => {
    setEditingTitle(false);
    const trimmed = draftTitle.trim();
    if (trimmed && trimmed !== board.title) {
      onRenameBoard(trimmed);
    } else {
      setDraftTitle(board.title);
    }
  };

  return (
    <div
      style={{
        position: "fixed",
        top: 14,
        left: 14,
        right: 14,
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        pointerEvents: "none",
        zIndex: 50,
      }}
    >
      {/* Top-Left Board Bar */}
      <div className="flowlab-pill" style={{ pointerEvents: "auto", display: "flex", alignItems: "center", gap: 6, padding: "6px 10px" }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            width: 30,
            height: 30,
            borderRadius: 8,
            background: "#fde050",
            color: "#1c1c1e",
            fontWeight: 800,
            fontSize: 15,
            letterSpacing: "-0.04em",
          }}
          title="Flowlab (Local)"
        >
          F
        </div>
        <span style={{ fontWeight: 700, fontSize: 14, color: "#1c1c1e", letterSpacing: "-0.02em", marginRight: 2 }}>
          Flowlab
        </span>

        <div style={{ width: 1, height: 22, background: "#e0e2e8", margin: "0 2px" }} />

        {editingTitle ? (
          <input
            autoFocus
            value={draftTitle}
            onChange={(e) => setDraftTitle(e.target.value)}
            onBlur={commitTitle}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitTitle();
              if (e.key === "Escape") {
                setDraftTitle(board.title);
                setEditingTitle(false);
              }
            }}
            style={{
              height: 30,
              padding: "0 8px",
              border: "1.5px solid #3859ff",
              borderRadius: 6,
              fontSize: 14,
              fontWeight: 600,
              outline: "none",
              minWidth: 180,
            }}
          />
        ) : (
          <button
            onClick={() => {
              setDraftTitle(board.title);
              setEditingTitle(true);
            }}
            title="Click to rename board"
            style={{
              border: "none",
              background: "transparent",
              fontSize: 14,
              fontWeight: 600,
              color: "#1c1c1e",
              padding: "4px 8px",
              borderRadius: 6,
              cursor: "pointer",
            }}
          >
            {board.title}
          </button>
        )}

        {/* Board Switcher */}
        <div style={{ position: "relative" }}>
          <button
            className="flowlab-btn-icon"
            style={{ width: 30, height: 30 }}
            onClick={() => {
              setBoardsOpen((v) => !v);
              setExportOpen(false);
              setTimerOpen(false);
            }}
            title="Switch or create boards"
          >
            <ChevronDown size={16} />
          </button>

          {boardsOpen && (
            <div
              className="flowlab-pill"
              style={{
                position: "absolute",
                top: 40,
                left: 0,
                width: 290,
                padding: 12,
                zIndex: 80,
                boxShadow: "var(--flowlab-shadow-lg)",
              }}
            >
              <div style={{ fontSize: 11, fontWeight: 700, color: "#555a6a", textTransform: "uppercase", marginBottom: 8 }}>
                Local Boards ({boards.length})
              </div>
              <div className="flowlab-scroll" style={{ maxHeight: 220, overflowY: "auto", display: "flex", flexDirection: "column", gap: 4 }}>
                {boards.map((b) => (
                  <div
                    key={b.id}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      padding: "6px 8px",
                      borderRadius: 8,
                      background: b.id === board.id ? "#eef2ff" : "transparent",
                    }}
                  >
                    <button
                      onClick={() => {
                        onSwitchBoard(b.id);
                        setBoardsOpen(false);
                      }}
                      style={{
                        flex: 1,
                        textAlign: "left",
                        border: "none",
                        background: "transparent",
                        cursor: "pointer",
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        padding: 0,
                        color: b.id === board.id ? "#3859ff" : "#1c1c1e",
                        fontWeight: b.id === board.id ? 600 : 500,
                        fontSize: 13,
                      }}
                    >
                      {b.id === board.id ? <Check size={14} /> : <Layers size={14} opacity={0.5} />}
                      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{b.title}</span>
                      <span style={{ fontSize: 11, color: "#8b90a0", marginLeft: "auto" }}>{b.itemCount}</span>
                    </button>
                    {boards.length > 1 && (
                      <button
                        className="flowlab-btn-icon"
                        style={{ width: 24, height: 24, marginLeft: 4 }}
                        onClick={() => onDeleteBoard(b.id)}
                        title="Delete board"
                      >
                        <Trash2 size={13} color="#dc2626" />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <div style={{ borderTop: "1px solid #eceef2", marginTop: 10, paddingTop: 10, display: "flex", gap: 6 }}>
                <input
                  value={newBoardName}
                  onChange={(e) => setNewBoardName(e.target.value)}
                  placeholder="New board title..."
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && newBoardName.trim()) {
                      onCreateBoard(newBoardName.trim());
                      setNewBoardName("");
                      setBoardsOpen(false);
                    }
                  }}
                  style={{
                    flex: 1,
                    height: 32,
                    padding: "0 10px",
                    borderRadius: 7,
                    border: "1px solid #d8dae2",
                    fontSize: 12,
                    outline: "none",
                  }}
                />
                <button
                  className="flowlab-primary-btn"
                  style={{ height: 32, padding: "0 10px" }}
                  onClick={() => {
                    onCreateBoard(newBoardName.trim() || `Board ${boards.length + 1}`);
                    setNewBoardName("");
                    setBoardsOpen(false);
                  }}
                >
                  <Plus size={14} />
                </button>
              </div>
            </div>
          )}
        </div>

        <div style={{ width: 1, height: 22, background: "#e0e2e8", margin: "0 2px" }} />

        <button
          className="flowlab-btn-icon"
          style={{ width: 30, height: 30 }}
          title={`Background: ${board.background} (click to cycle)`}
          onClick={() => {
            const order: BoardBackground[] = ["dots", "grid", "plain"];
            const next = order[(order.indexOf(board.background) + 1) % order.length];
            onChangeBackground(next);
          }}
        >
          <Grid size={16} />
        </button>

        {/* Export / Import Menu */}
        <div style={{ position: "relative" }}>
          <button
            className="flowlab-btn-icon"
            style={{ width: 30, height: 30 }}
            title="Export / Import board"
            onClick={() => {
              setExportOpen((v) => !v);
              setBoardsOpen(false);
              setTimerOpen(false);
            }}
          >
            <Download size={16} />
          </button>

          {exportOpen && (
            <div
              className="flowlab-pill"
              style={{
                position: "absolute",
                top: 40,
                left: 0,
                width: 215,
                padding: 8,
                display: "flex",
                flexDirection: "column",
                gap: 4,
                zIndex: 80,
                boxShadow: "var(--flowlab-shadow-lg)",
              }}
            >
              <button
                className="flowlab-secondary-btn"
                style={{ border: "none", justifyContent: "flex-start" }}
                onClick={() => {
                  onExportPng();
                  setExportOpen(false);
                }}
              >
                <ImageIcon size={15} /> Export as PNG (HD)
              </button>
              {frameCount > 0 && (
                <button
                  className="flowlab-secondary-btn"
                  style={{ border: "none", justifyContent: "flex-start" }}
                  onClick={() => {
                    onExportScreens();
                    setExportOpen(false);
                  }}
                >
                  <ImageIcon size={15} /> All screens PNG (ZIP)
                </button>
              )}
              <button
                className="flowlab-secondary-btn"
                style={{ border: "none", justifyContent: "flex-start" }}
                onClick={() => {
                  onExportSvg();
                  setExportOpen(false);
                }}
              >
                <FileCode2 size={15} /> Export as SVG
              </button>
              <button
                className="flowlab-secondary-btn"
                style={{ border: "none", justifyContent: "flex-start" }}
                onClick={() => {
                  onExportJson();
                  setExportOpen(false);
                }}
              >
                <FileJson size={15} /> Export Board JSON
              </button>
              <button
                className="flowlab-secondary-btn"
                style={{ border: "none", justifyContent: "flex-start" }}
                onClick={() => fileRef.current?.click()}
              >
                <Upload size={15} /> Import Board JSON
              </button>
              <input
                ref={fileRef}
                type="file"
                accept=".json"
                style={{ display: "none" }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) onImportJson(f);
                  e.target.value = "";
                  setExportOpen(false);
                }}
              />
            </div>
          )}
        </div>

        <div style={{ width: 1, height: 22, background: "#e0e2e8", margin: "0 2px" }} />

        {/* Local Disk Save Status */}
        <div style={{ position: "relative" }}>
          <button
            onClick={() => {
              setStorageOpen((v) => !v);
              setBoardsOpen(false);
              setExportOpen(false);
              setTimerOpen(false);
            }}
            title="Local disk persistence status (Ctrl+S to save)"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 5,
              height: 28,
              padding: "0 9px",
              borderRadius: 7,
              border: "none",
              cursor: "pointer",
              fontSize: 11.5,
              fontWeight: 600,
              background: saveStatus === "saved" ? "#ecfdf3" : saveStatus === "saving" ? "#fef3c7" : "#fef2f2",
              color: saveStatus === "saved" ? "#15803d" : saveStatus === "saving" ? "#b45309" : "#b91c1c",
            }}
          >
            <HardDrive size={13} />
            {saveStatus === "saved" ? "Saved locally" : saveStatus === "saving" ? "Saving..." : "Cached offline"}
          </button>

          {storageOpen && (
            <div
              className="flowlab-pill"
              style={{
                position: "absolute",
                top: 40,
                left: 0,
                width: 310,
                padding: 12,
                zIndex: 80,
                boxShadow: "var(--flowlab-shadow-lg)",
                fontSize: 12,
              }}
            >
              <div style={{ fontWeight: 700, marginBottom: 6 }}>Local Disk Persistence</div>
              <div style={{ color: "#555a6a", lineHeight: 1.45, marginBottom: 8 }}>
                Every edit, board, and uploaded image is saved directly to your local disk (survives server restarts).
              </div>
              <div style={{ padding: 8, borderRadius: 7, background: "#f8f9fc", border: "1px solid #e0e2e8", marginBottom: 8 }}>
                <div style={{ fontSize: 10.5, fontWeight: 700, color: "#555a6a", marginBottom: 3 }}>LOCAL DATA FOLDER</div>
                <code style={{ fontFamily: "JetBrains Mono, monospace", fontSize: 11, wordBreak: "break-all" }}>
                  {dataDir || "local ./data directory"}
                </code>
                {lastSavedAt && (
                  <div style={{ fontSize: 11, color: "#555a6a", marginTop: 4 }}>
                    Last saved: {new Date(lastSavedAt).toLocaleTimeString()}
                  </div>
                )}
              </div>
              <button
                className="flowlab-primary-btn"
                style={{ width: "100%", justifyContent: "center", height: 32 }}
                onClick={() => {
                  onSaveNow();
                  setStorageOpen(false);
                }}
              >
                Save Now (Ctrl+S)
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Top-Right Collaboration, Timer, Present & AI MCP Bar */}
      <div className="flowlab-pill" style={{ pointerEvents: "auto", display: "flex", alignItems: "center", gap: 8, padding: "6px 10px" }}>
        {lastAiMessage && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 6,
              padding: "4px 10px",
              borderRadius: 999,
              background: "#eef2ff",
              color: "#2a41b6",
              fontSize: 12,
              fontWeight: 500,
              maxWidth: 230,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            <Sparkles size={13} />
            <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{lastAiMessage}</span>
          </div>
        )}

        {/* Local Presence Avatars */}
        <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
          {presence.map((p) => {
            const isSelf = p.clientId === selfClientId;
            const isFollowing = p.clientId === followingClientId;
            const initials = p.name
              .split(/\s+/)
              .map((w) => w[0])
              .join("")
              .slice(0, 2)
              .toUpperCase();
            if (isSelf && editingSelf) {
              return (
                <input
                  key={p.clientId}
                  autoFocus
                  value={selfName}
                  onChange={(e) => setSelfName(e.target.value)}
                  onBlur={() => {
                    setEditingSelf(false);
                    if (selfName.trim()) onChangeDisplayName(selfName.trim());
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      setEditingSelf(false);
                      if (selfName.trim()) onChangeDisplayName(selfName.trim());
                    }
                  }}
                  style={{
                    width: 90,
                    height: 26,
                    fontSize: 11,
                    borderRadius: 999,
                    border: "1.5px solid #3859ff",
                    padding: "0 8px",
                    outline: "none",
                  }}
                />
              );
            }
            return (
              <button
                key={p.clientId}
                title={isSelf ? `${p.name} (click to rename)` : isFollowing ? `Following ${p.name} (click to stop)` : `Follow ${p.name}`}
                onClick={() => {
                  if (isSelf) {
                    setSelfName(p.name);
                    setEditingSelf(true);
                  } else {
                    onToggleFollow(p.clientId);
                  }
                }}
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: "50%",
                  border: isFollowing ? "2px solid #1c1c1e" : isSelf ? "2px solid #e0e2e8" : "2px solid #ffffff",
                  background: p.color,
                  color: "#ffffff",
                  fontSize: 11,
                  fontWeight: 700,
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  boxShadow: "0 1px 3px rgba(0,0,0,0.16)",
                }}
              >
                {initials}
              </button>
            );
          })}
        </div>

        {/* Local Timer */}
        <div style={{ position: "relative" }}>
          <button
            className="flowlab-secondary-btn"
            style={{
              height: 30,
              padding: "0 9px",
              fontSize: 12,
              background: timer.running ? "#fef3c7" : "#ffffff",
              borderColor: timer.running ? "#f59e0b" : "#e0e2e8",
            }}
            onClick={() => {
              setTimerOpen((v) => !v);
              setBoardsOpen(false);
              setExportOpen(false);
            }}
            title="Local facilitation timer"
          >
            <Clock size={14} />
            <span style={{ fontFamily: "JetBrains Mono, monospace", fontWeight: 600 }}>{formatTimer(displaySec)}</span>
          </button>

          {timerOpen && (
            <div
              className="flowlab-pill"
              style={{
                position: "absolute",
                top: 40,
                right: 0,
                width: 225,
                padding: 12,
                zIndex: 80,
                boxShadow: "var(--flowlab-shadow-lg)",
              }}
            >
              <div style={{ fontSize: 11, fontWeight: 700, color: "#555a6a", marginBottom: 8 }}>LOCAL TIMER</div>
              <div style={{ fontSize: 26, fontWeight: 700, fontFamily: "JetBrains Mono, monospace", textAlign: "center", marginBottom: 10 }}>
                {formatTimer(displaySec)}
              </div>
              <div style={{ display: "flex", gap: 6, justifyContent: "center", marginBottom: 10 }}>
                {!timer.running ? (
                  <button className="flowlab-primary-btn" style={{ height: 30 }} onClick={() => onControlTimer("start")}>
                    <Play size={13} /> Start
                  </button>
                ) : (
                  <button className="flowlab-secondary-btn" style={{ height: 30 }} onClick={() => onControlTimer("pause")}>
                    <Pause size={13} /> Pause
                  </button>
                )}
                <button className="flowlab-secondary-btn" style={{ height: 30 }} onClick={() => onControlTimer("reset")}>
                  <RotateCcw size={13} />
                </button>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 4 }}>
                {[60, 180, 300, 600].map((sec) => (
                  <button
                    key={sec}
                    onClick={() => onControlTimer("set", sec)}
                    style={{
                      padding: "5px 0",
                      borderRadius: 6,
                      border: "1px solid #d8dae2",
                      background: "#f8f9fc",
                      fontSize: 11,
                      fontWeight: 600,
                      cursor: "pointer",
                    }}
                  >
                    {sec / 60}m
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Present Frames */}
        <button
          className="flowlab-secondary-btn"
          style={{ height: 30, padding: "0 10px", fontSize: 12 }}
          disabled={frameCount === 0}
          onClick={onStartPresent}
          title={frameCount === 0 ? "Add a Frame (F) to present" : `Present ${frameCount} frame(s)`}
        >
          <Presentation size={14} />
          Present
        </button>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
            padding: "4px 8px",
            borderRadius: 999,
            background: wsConnected ? "#ecfdf3" : "#fef2f2",
            color: wsConnected ? "#15803d" : "#b91c1c",
            fontSize: 12,
            fontWeight: 600,
          }}
          title={wsConnected ? "Local WebSocket sync connected" : "Reconnecting..."}
        >
          <span
            style={{
              width: 7,
              height: 7,
              borderRadius: "50%",
              background: wsConnected ? "#16a34a" : "#dc2626",
            }}
          />
          Local Live
        </div>

        <button
          className={`flowlab-primary-btn ${aiPulse ? "ai-pulse" : ""}`}
          onClick={onOpenMcpModal}
          title="Connect any AI project via MCP and draw live on this board"
        >
          <Sparkles size={15} />
          AI / MCP Connect
        </button>
      </div>
    </div>
  );
}
