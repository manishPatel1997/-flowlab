import type { AnchorSide, ConnectorItem, Point, ShapeItem } from "../../shared/types";

export function ShapeSvg({ item }: { item: ShapeItem }) {
  const w = Math.max(10, item.width);
  const h = Math.max(10, item.height);
  const sw = item.strokeWidth || 2;
  const pad = sw / 2 + 1;
  const iw = Math.max(2, w - pad * 2);
  const ih = Math.max(2, h - pad * 2);
  const dash = item.dashed ? "5 4" : undefined;

  let body: React.ReactNode;
  switch (item.shapeKind) {
    case "circle":
      body = (
        <ellipse
          cx={w / 2}
          cy={h / 2}
          rx={iw / 2}
          ry={ih / 2}
          fill={item.fill}
          stroke={item.stroke}
          strokeWidth={sw}
          strokeDasharray={dash}
        />
      );
      break;
    case "diamond":
      body = (
        <polygon
          points={`${w / 2},${pad} ${w - pad},${h / 2} ${w / 2},${h - pad} ${pad},${h / 2}`}
          fill={item.fill}
          stroke={item.stroke}
          strokeWidth={sw}
          strokeDasharray={dash}
          strokeLinejoin="round"
        />
      );
      break;
    case "triangle":
      body = (
        <polygon
          points={`${w / 2},${pad} ${w - pad},${h - pad} ${pad},${h - pad}`}
          fill={item.fill}
          stroke={item.stroke}
          strokeWidth={sw}
          strokeDasharray={dash}
          strokeLinejoin="round"
        />
      );
      break;
    case "parallelogram": {
      const skew = Math.min(28, iw * 0.2);
      body = (
        <polygon
          points={`${pad + skew},${pad} ${w - pad},${pad} ${w - pad - skew},${h - pad} ${pad},${h - pad}`}
          fill={item.fill}
          stroke={item.stroke}
          strokeWidth={sw}
          strokeDasharray={dash}
          strokeLinejoin="round"
        />
      );
      break;
    }
    case "cylinder": {
      const ry = Math.min(18, ih * 0.22);
      const topY = pad + ry;
      const botY = h - pad - ry;
      body = (
        <g>
          <path
            d={`M ${pad},${topY} L ${pad},${botY} A ${iw / 2} ${ry} 0 0 0 ${w - pad} ${botY} L ${w - pad},${topY} Z`}
            fill={item.fill}
            stroke={item.stroke}
            strokeWidth={sw}
            strokeDasharray={dash}
          />
          <ellipse
            cx={w / 2}
            cy={topY}
            rx={iw / 2}
            ry={ry}
            fill={item.fill}
            stroke={item.stroke}
            strokeWidth={sw}
            strokeDasharray={dash}
          />
        </g>
      );
      break;
    }
    case "pill":
      body = (
        <rect
          x={pad}
          y={pad}
          width={iw}
          height={ih}
          rx={Math.min(iw, ih) / 2}
          ry={Math.min(iw, ih) / 2}
          fill={item.fill}
          stroke={item.stroke}
          strokeWidth={sw}
          strokeDasharray={dash}
        />
      );
      break;
    case "rounded": {
      const r = Math.min(10, Math.min(iw, ih) * 0.25);
      body = (
        <rect
          x={pad}
          y={pad}
          width={iw}
          height={ih}
          rx={r}
          ry={r}
          fill={item.fill}
          stroke={item.stroke}
          strokeWidth={sw}
          strokeDasharray={dash}
        />
      );
      break;
    }
    case "rectangle":
    default:
      body = (
        <rect
          x={pad}
          y={pad}
          width={iw}
          height={ih}
          rx={3}
          ry={3}
          fill={item.fill}
          stroke={item.stroke}
          strokeWidth={sw}
          strokeDasharray={dash}
        />
      );
      break;
  }

  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ display: "block", overflow: "visible" }}>
      {body}
    </svg>
  );
}

function sideDir(side: AnchorSide, dx: number, dy: number): Point {
  switch (side) {
    case "top":
      return { x: 0, y: -1 };
    case "bottom":
      return { x: 0, y: 1 };
    case "left":
      return { x: -1, y: 0 };
    case "right":
      return { x: 1, y: 0 };
    default:
      return Math.abs(dx) >= Math.abs(dy)
        ? { x: dx >= 0 ? 1 : -1, y: 0 }
        : { x: 0, y: dy >= 0 ? 1 : -1 };
  }
}

export function buildConnectorPath(
  start: Point,
  end: Point,
  routeStyle: ConnectorItem["routeStyle"],
  startSide: AnchorSide,
  endSide: AnchorSide,
): { d: string; mid: Point } {
  const dx = end.x - start.x;
  const dy = end.y - start.y;

  if (routeStyle === "straight") {
    return {
      d: `M ${start.x} ${start.y} L ${end.x} ${end.y}`,
      mid: { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 },
    };
  }

  if (routeStyle === "elbow") {
    const sDir = sideDir(startSide, dx, dy);
    const eDir = sideDir(endSide, -dx, -dy);
    // One end sideways, the other up or down: a single corner.
    if ((sDir.x === 0) !== (eDir.x === 0)) {
      const corner = sDir.x !== 0 ? { x: end.x, y: start.y } : { x: start.x, y: end.y };
      return { d: `M ${start.x} ${start.y} L ${corner.x} ${corner.y} L ${end.x} ${end.y}`, mid: corner };
    }
    if (sDir.x !== 0) {
      // Both ends on the same side: go around outside instead of through the boxes.
      const mx = sDir.x !== eDir.x ? (start.x + end.x) / 2 : sDir.x > 0 ? Math.max(start.x, end.x) + 30 : Math.min(start.x, end.x) - 30;
      return {
        d: `M ${start.x} ${start.y} L ${mx} ${start.y} L ${mx} ${end.y} L ${end.x} ${end.y}`,
        mid: { x: mx, y: (start.y + end.y) / 2 },
      };
    }
    const my = sDir.y !== eDir.y ? (start.y + end.y) / 2 : sDir.y > 0 ? Math.max(start.y, end.y) + 30 : Math.min(start.y, end.y) - 30;
    return {
      d: `M ${start.x} ${start.y} L ${start.x} ${my} L ${end.x} ${my} L ${end.x} ${end.y}`,
      mid: { x: (start.x + end.x) / 2, y: my },
    };
  }

  const dist = Math.hypot(dx, dy);
  const tension = Math.max(40, Math.min(180, dist * 0.42));
  const sDir = sideDir(startSide, dx, dy);
  const eDir = sideDir(endSide, -dx, -dy);
  const c1x = start.x + sDir.x * tension;
  const c1y = start.y + sDir.y * tension;
  const c2x = end.x + eDir.x * tension;
  const c2y = end.y + eDir.y * tension;

  // Approximate cubic Bezier midpoint at t = 0.5
  const mid = {
    x: 0.125 * start.x + 0.375 * c1x + 0.375 * c2x + 0.125 * end.x,
    y: 0.125 * start.y + 0.375 * c1y + 0.375 * c2y + 0.125 * end.y,
  };
  return {
    d: `M ${start.x} ${start.y} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${end.x} ${end.y}`,
    mid,
  };
}
