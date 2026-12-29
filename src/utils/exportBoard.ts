import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { computeBounds, resolveConnectorEndpoints } from "../../shared/geometry";
import type { Board, BoardItem, FrameItem, ShapeItem } from "../../shared/types";
import { buildConnectorPath, ShapeSvg } from "../components/ShapeSvg";
import { makeZip, type ZipFile } from "./zip";

export function exportBoardAsJson(board: Board): void {
  const blob = new Blob([JSON.stringify(board, null, 2)], { type: "application/json" });
  downloadBlob(blob, `${safeFilename(board.title)}.flowlab.json`);
}

function safeFilename(title: string): string {
  return title.replace(/[^a-z0-9-_]+/gi, "-").toLowerCase() || "board";
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export async function uploadLocalImageFile(file: File): Promise<{ url: string; width: number; height: number }> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Failed to read image file"));
    reader.readAsDataURL(file);
  });

  const dims = await new Promise<{ width: number; height: number }>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxW = 420;
      const scale = img.naturalWidth > maxW ? maxW / img.naturalWidth : 1;
      resolve({
        width: Math.max(80, Math.round(img.naturalWidth * scale)),
        height: Math.max(60, Math.round(img.naturalHeight * scale)),
      });
    };
    img.onerror = () => resolve({ width: 320, height: 220 });
    img.src = dataUrl;
  });

  const res = await fetch("/api/uploads", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ filename: file.name || "pasted-image.png", dataUrl }),
  });
  if (!res.ok) {
    throw new Error("Local image upload failed");
  }
  const uploaded = (await res.json()) as { url: string };
  return { url: uploaded.url, ...dims };
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const measure = document.createElement("canvas").getContext("2d")!;

function wrapLines(text: string, maxWidth: number, font: string): string[] {
  measure.font = font;
  const lines: string[] = [];
  for (const para of text.replace(/\\n/g, "\n").split("\n")) {
    let current = "";
    for (const word of para.split(" ")) {
      const test = current ? `${current} ${word}` : word;
      if (current && measure.measureText(test).width > maxWidth) {
        lines.push(current);
        current = word;
      } else {
        current = test;
      }
    }
    lines.push(current);
  }
  return lines;
}

interface TextBox {
  x: number;
  y: number;
  width: number;
  height: number;
  size: number;
  color: string;
  weight?: number;
  align?: "left" | "center" | "right";
  top?: boolean;
  lineHeight?: number;
}

/** Wrapped, aligned text inside a box, matching how the canvas lays it out. */
function textBlock(text: string, box: TextBox): string {
  if (!text) return "";
  const { x, y, width, height, size, color, weight = 500, align = "left", top = true, lineHeight = 1.3 } = box;
  const lines = wrapLines(text, width, `${weight} ${size}px Inter, sans-serif`);
  const step = size * lineHeight;
  const startY = top ? y : y + (height - lines.length * step) / 2;
  const anchor = align === "center" ? "middle" : align === "right" ? "end" : "start";
  const tx = align === "center" ? x + width / 2 : align === "right" ? x + width : x;
  const spans = lines
    .map((line, i) => `<tspan x="${tx}" y="${startY + step * i + step / 2}">${escapeXml(line)}</tspan>`)
    .join("");
  return `<text xml:space="preserve" text-anchor="${anchor}" dominant-baseline="central" font-family="Inter, sans-serif" font-size="${size}" font-weight="${weight}" fill="${escapeXml(color)}">${spans}</text>`;
}

/** The same shape drawing the canvas uses, as SVG markup. */
function shapeMarkup(item: ShapeItem): string {
  const host = document.createElement("div");
  const root = createRoot(host);
  flushSync(() => root.render(createElement(ShapeSvg, { item })));
  const markup = new XMLSerializer().serializeToString(host.firstElementChild!);
  root.unmount();
  return markup;
}

async function toDataUrl(src: string): Promise<string> {
  if (src.startsWith("data:")) return src;
  try {
    const blob = await (await fetch(src)).blob();
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.readAsDataURL(blob);
    });
  } catch {
    return src;
  }
}

/** With `crop`, only that rectangle is drawn, without a margin. */
async function buildSvg(board: Board, crop?: { x: number; y: number; width: number; height: number }): Promise<{ svg: string; width: number; height: number }> {
  const bounds = crop ? { minX: crop.x, minY: crop.y, width: crop.width, height: crop.height } : computeBounds(board.items);
  const pad = crop ? 0 : 64;
  const width = crop ? Math.ceil(crop.width) : Math.max(800, Math.ceil(bounds.width + pad * 2));
  const height = crop ? Math.ceil(crop.height) : Math.max(600, Math.ceil(bounds.height + pad * 2));

  const sorted = [...board.items].sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0));
  const itemMap = new Map<string, BoardItem>(board.items.map((i) => [i.id, i]));
  const markers = new Map<string, string>();
  const marker = (head: string, color: string): string => {
    if (head !== "arrow" && head !== "dot") return "";
    const id = `${head}-${color.replace(/[^a-z0-9]/gi, "")}`;
    const shape =
      head === "arrow"
        ? `<path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="${escapeXml(color)}" />`
        : `<circle cx="5" cy="5" r="3.5" fill="${escapeXml(color)}" />`;
    markers.set(
      id,
      `<marker id="${id}" viewBox="0 0 10 10" refX="${head === "arrow" ? 8.5 : 5}" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">${shape}</marker>`,
    );
    return id;
  };
  const parts: string[] = [];

  for (const item of sorted) {
    const { x, y, width: w, height: h } = item;
    const rot = item.rotation ? ` transform="rotate(${item.rotation} ${x + w / 2} ${y + h / 2})"` : "";
    parts.push(`<g${rot}>`);
    if (item.type === "frame") {
      parts.push(
        `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" fill="${escapeXml(item.fill || "#ffffff")}" stroke="${escapeXml(item.borderColor || "#d8dae2")}" stroke-width="2" />`,
        `<text x="${x + 8}" y="${y - 8}" font-family="Inter, sans-serif" font-size="13" font-weight="700" fill="#555a6a">${escapeXml(item.title)}</text>`,
      );
    } else if (item.type === "sticky") {
      parts.push(
        `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="2" fill="${escapeXml(item.color)}" />`,
        textBlock(item.text, { x: x + 16, y: y + 16, width: w - 32, height: h - 32, size: item.fontSize || 15, color: item.textColor || "#1c1c1e", align: "center", top: false, lineHeight: 1.38 }),
      );
    } else if (item.type === "shape") {
      const padX = h <= 36 ? 6 : 12;
      const padY = h <= 36 ? 1 : 8;
      parts.push(
        `<g transform="translate(${x}, ${y})">${shapeMarkup(item)}</g>`,
        textBlock(item.text ?? "", { x: x + padX, y: y + padY, width: w - padX * 2, height: h - padY * 2, size: item.fontSize || 14, color: item.textColor || "#1c1c1e", align: item.textAlign ?? "center", top: item.verticalAlign === "top", lineHeight: 1.32 }),
      );
    } else if (item.type === "text") {
      parts.push(
        textBlock(item.text, { x: x + 4, y: y + 4, width: w - 8, height: h - 8, size: item.fontSize || 20, color: item.color || "#1c1c1e", weight: item.fontWeight === "bold" ? 700 : item.fontWeight === "semibold" ? 600 : 400, align: item.align || "left", lineHeight: 1.28 }),
      );
    } else if (item.type === "card") {
      parts.push(
        `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" fill="#ffffff" stroke="#e0e2e8" stroke-width="1.5" />`,
        `<rect x="${x}" y="${y + 12}" width="4" height="${Math.max(0, h - 24)}" rx="2" fill="${escapeXml(item.tagColor || "#3859ff")}" />`,
        textBlock(item.title, { x: x + 14, y: y + 14, width: w - 28, height: 20, size: 14, color: "#1c1c1e", weight: 700 }),
        textBlock(item.description, { x: x + 14, y: y + 40, width: w - 28, height: h - 48, size: 12, color: "#555a6a", weight: 400, lineHeight: 1.4 }),
      );
    } else if (item.type === "image" && item.src) {
      const href = await toDataUrl(item.src);
      parts.push(`<image x="${x}" y="${y}" width="${w}" height="${h}" href="${escapeXml(href)}" preserveAspectRatio="none" />`);
    } else if (item.type === "pen" && item.points.length > 1) {
      const d = item.points.map((p, idx) => `${idx === 0 ? "M" : "L"} ${p.x} ${p.y}`).join(" ");
      parts.push(
        `<path d="${d}" fill="none" stroke="${escapeXml(item.stroke)}" stroke-width="${item.strokeWidth}" stroke-linecap="round" stroke-linejoin="round" opacity="${item.isHighlighter ? 0.36 : 1}" />`,
      );
    } else if (item.type === "connector") {
      const { start, end, startSide, endSide } = resolveConnectorEndpoints(item, itemMap);
      const { d, mid } = buildConnectorPath(start, end, item.routeStyle, startSide, endSide);
      const color = item.stroke || "#1c1c1e";
      const from = marker(item.startArrow, color);
      const to = marker(item.endArrow, color);
      parts.push(
        `<path d="${d}" fill="none" stroke="${escapeXml(color)}" stroke-width="${item.strokeWidth || 2}" ${item.dashed ? 'stroke-dasharray="7 5"' : ""}${from ? ` marker-start="url(#${from})"` : ""}${to ? ` marker-end="url(#${to})"` : ""} />`,
      );
      if (item.label) {
        parts.push(
          `<text x="${mid.x}" y="${mid.y}" text-anchor="middle" dominant-baseline="central" font-family="Inter, sans-serif" font-size="11.5" font-weight="600" fill="#1c1c1e" stroke="#ffffff" stroke-width="4" paint-order="stroke">${escapeXml(item.label)}</text>`,
        );
      }
    }
    parts.push("</g>");
  }

  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `<defs>${[...markers.values()].join("")}</defs>`,
    `<rect width="${width}" height="${height}" fill="${escapeXml(board.backgroundColor || "#f4f5f7")}" />`,
    `<g transform="translate(${pad - bounds.minX}, ${pad - bounds.minY})">`,
    ...parts,
    "</g></svg>",
  ].join("\n");
  return { svg, width, height };
}

export async function exportBoardAsSvg(board: Board): Promise<void> {
  const { svg } = await buildSvg(board);
  downloadBlob(new Blob([svg], { type: "image/svg+xml" }), `${safeFilename(board.title)}.svg`);
}

/** Sharpest scale a browser canvas can still hold for an image of this size. */
function pngScale(width: number, height: number): number {
  return Math.min(3, 16000 / Math.max(width, height), Math.sqrt(120e6 / (width * height)));
}

async function renderPng({ svg, width, height }: { svg: string; width: number; height: number }, scale: number): Promise<Blob> {
  // The SVG is drawn at the target size, so text and lines stay sharp.
  const sized = svg.replace(`width="${width}" height="${height}"`, `width="${Math.round(width * scale)}" height="${Math.round(height * scale)}"`);
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(sized)}`;
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  canvas.width = canvas.height = 0;
  if (!blob) throw new Error("The image is too large for this browser");
  return blob;
}

/** One screen: the frame and what lies on it. */
function buildScreenSvg(board: Board, frame: FrameItem) {
  const items = board.items.filter((i) => {
    if (i.id === frame.id) return true;
    if (i.type === "frame" || i.type === "connector") return false;
    if (i.frameId) return i.frameId === frame.id;
    const cx = i.x + i.width / 2;
    const cy = i.y + i.height / 2;
    return cx >= frame.x && cx <= frame.x + frame.width && cy >= frame.y && cy <= frame.y + frame.height;
  });
  const ids = new Set(items.map((i) => i.id));
  const arrows = board.items.filter((i) => i.type === "connector" && ids.has(i.fromId ?? "") && ids.has(i.toId ?? ""));
  return buildSvg({ ...board, items: [...items, ...arrows] }, frame);
}

/** The selected screen if there is one, else the whole board. */
export async function exportBoardAsPng(board: Board, selectedIds: string[] = []): Promise<void> {
  const selected = board.items.find((i) => selectedIds.includes(i.id));
  const frameId = selected?.type === "frame" ? selected.id : selected?.frameId;
  const frame = board.items.find((i): i is FrameItem => i.type === "frame" && i.id === frameId);
  const picture = frame ? await buildScreenSvg(board, frame) : await buildSvg(board);
  const blob = await renderPng(picture, pngScale(picture.width, picture.height));
  downloadBlob(blob, `${safeFilename(frame ? frame.title : board.title)}.png`);
}

/** Every screen as its own HD PNG, together in one ZIP. */
export async function exportScreensAsZip(board: Board, onProgress: (done: number, total: number) => void): Promise<void> {
  const frames = board.items
    .filter((i): i is FrameItem => i.type === "frame")
    .sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }));
  const files: ZipFile[] = [];
  for (const frame of frames) {
    onProgress(files.length + 1, frames.length);
    const picture = await buildScreenSvg(board, frame);
    const blob = await renderPng(picture, Math.min(2, pngScale(picture.width, picture.height)));
    const number = String(files.length + 1).padStart(3, "0");
    files.push({ name: `${number}-${safeFilename(frame.title)}.png`, data: new Uint8Array(await blob.arrayBuffer()) });
  }
  downloadBlob(makeZip(files), `${safeFilename(board.title)}-screens.zip`);
}
