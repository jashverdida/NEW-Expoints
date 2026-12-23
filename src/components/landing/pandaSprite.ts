/**
 * The EXPoints panda as pixel art, built from simple shapes.
 *
 * Shapes are rasterised onto a small grid in paint order, then an outline and
 * two-tone shading are derived from the result. Building it this way (rather
 * than hand-typing a pixel map) keeps it editable: nudge an ellipse and the
 * outline and shading follow.
 *
 * Pure and deterministic — computed once at module load, identical on server
 * and client, so it never causes a hydration mismatch.
 */

export const GRID_W = 40;
export const GRID_H = 42;

export const PALETTE = {
  K: "#070b18", // outline
  B: "#1c2133", // black fur
  b: "#39425f", // black fur highlight
  W: "#f5f7fc", // white fur
  w: "#c7d1e6", // white fur shade
  e: "#ffffff", // eye white
  N: "#151021", // nose
  P: "#ff8fb3", // blush / paw pads
  H: "#38a0ff", // headset
  h: "#1d68cc", // headset shade
  m: "#8a93ad", // mic boom
  C: "#232c46", // controller
  c: "#3d4b74", // controller highlight
  L: "#7dd3fc", // controller light bar
  "1": "#22d3ee", // face buttons
  "2": "#f472b6",
  "3": "#facc15",
  "4": "#4ade80",
} as const;

export type PaletteKey = keyof typeof PALETTE;
type Cell = PaletteKey | null;

/** Where the eye whites sit — pupils, blinks and shades are drawn over these. */
export const EYES = [
  { x: 13, y: 14 },
  { x: 23, y: 14 },
] as const;
/** Eye whites are EYE_SIZE × EYE_SIZE pixels, top-left at EYES[i]. */
export const EYE_SIZE = 4;

function build(): Cell[][] {
  const g: Cell[][] = Array.from({ length: GRID_H }, () => Array<Cell>(GRID_W).fill(null));
  const set = (x: number, y: number, c: Cell) => {
    if (x >= 0 && y >= 0 && x < GRID_W && y < GRID_H) g[y][x] = c;
  };

  // Pixel centres are tested, so shapes read as smooth rather than blocky.
  const ellipse = (cx: number, cy: number, rx: number, ry: number, c: PaletteKey, rot = 0) => {
    const cos = Math.cos(rot);
    const sin = Math.sin(rot);
    for (let y = 0; y < GRID_H; y++) {
      for (let x = 0; x < GRID_W; x++) {
        const dx = x + 0.5 - cx;
        const dy = y + 0.5 - cy;
        const u = dx * cos + dy * sin;
        const v = -dx * sin + dy * cos;
        if ((u * u) / (rx * rx) + (v * v) / (ry * ry) <= 1) set(x, y, c);
      }
    }
  };
  const rect = (x0: number, y0: number, w: number, h: number, c: PaletteKey) => {
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) set(x, y, c);
  };
  const px = (pts: [number, number][], c: PaletteKey) => pts.forEach(([x, y]) => set(x, y, c));

  // ── body, back to front ──
  ellipse(14, 38.6, 3.4, 2.4, "B"); // feet
  ellipse(26, 38.6, 3.4, 2.4, "B");
  ellipse(20, 31.5, 11.5, 8, "B"); // body
  ellipse(20, 32.5, 6.8, 5.8, "W"); // belly
  px([[13, 39], [14, 39], [26, 39], [27, 39]], "P"); // paw pads

  // ── head ──
  ellipse(10.8, 7.6, 3.7, 3.7, "B"); // ears
  ellipse(29.2, 7.6, 3.7, 3.7, "B");
  ellipse(20, 15.6, 11.6, 9.6, "W");

  // Eye patches lean outward at the bottom — the classic panda teardrop.
  ellipse(15.2, 16.1, 3.5, 4.5, "B", 0.5);
  ellipse(24.8, 16.1, 3.5, 4.5, "B", -0.5);
  for (const { x, y } of EYES) rect(x, y, EYE_SIZE, EYE_SIZE, "e");

  ellipse(20, 19.6, 1.9, 1.15, "N"); // nose
  px([[19, 21], [21, 21], [20, 21]], "K"); // mouth: a small smile
  px([[18, 21]], "w");
  px([[22, 21]], "w");
  px([[12, 19], [13, 19], [27, 19], [28, 19]], "P"); // blush

  // ── gamer headset ──
  for (let y = 0; y < 10; y++) {
    for (let x = 0; x < GRID_W; x++) {
      const dx = x + 0.5 - 20;
      const dy = y + 0.5 - 15.4;
      const r = (dx * dx) / (12.9 * 12.9) + (dy * dy) / (11.4 * 11.4);
      if (r <= 1 && r >= 0.8) set(x, y, "H");
    }
  }
  rect(6, 12, 3, 6, "H"); // ear cups
  rect(31, 12, 3, 6, "H");
  rect(6, 12, 1, 6, "h");
  rect(33, 12, 1, 6, "h");
  px([[9, 18], [10, 19], [11, 20], [12, 21]], "m"); // mic boom
  px([[13, 21]], "H");

  // ── arms and the controller ──
  ellipse(11.8, 29.2, 3.6, 3.1, "B");
  ellipse(28.2, 29.2, 3.6, 3.1, "B");
  rect(15, 29, 11, 1, "c"); // top highlight
  rect(14, 30, 13, 2, "C");
  rect(14, 32, 4, 1, "C"); // grips
  rect(23, 32, 4, 1, "C");
  rect(14, 33, 3, 1, "C");
  rect(24, 33, 3, 1, "C");
  px([[16, 30], [15, 31], [16, 31], [17, 31], [16, 32]], "c"); // d-pad
  px([[24, 30]], "1"); // face buttons
  px([[23, 31]], "2");
  px([[25, 31]], "3");
  px([[24, 32]], "4");
  px([[20, 30], [21, 30]], "L"); // light bar
  px([[13, 30], [13, 31], [27, 30], [27, 31]], "B"); // paws on the grips

  return g;
}

/** Outline + shading derived from the painted grid. */
function finish(g: Cell[][]): Cell[][] {
  const at = (x: number, y: number): Cell =>
    x >= 0 && y >= 0 && x < GRID_W && y < GRID_H ? g[y][x] : null;
  const out = g.map((row) => row.slice());

  for (let y = 0; y < GRID_H; y++) {
    for (let x = 0; x < GRID_W; x++) {
      const c = g[y][x];
      if (c === null) {
        // 4-neighbour outline around every filled pixel.
        if (at(x - 1, y) || at(x + 1, y) || at(x, y - 1) || at(x, y + 1)) out[y][x] = "K";
      } else if (c === "W" && (at(x + 1, y + 1) === null || at(x, y + 1) === "B")) {
        out[y][x] = "w"; // white fur shaded toward the lower edge
      } else if (c === "B" && (at(x - 1, y - 1) === null || at(x, y - 1) === null)) {
        out[y][x] = "b"; // black fur catches light on the upper edge
      }
    }
  }
  return out;
}

export interface Run {
  x: number;
  y: number;
  w: number;
  c: PaletteKey;
}

/** Horizontal runs of one colour — ~4× fewer SVG nodes than one rect per pixel. */
function toRuns(g: Cell[][]): Run[] {
  const runs: Run[] = [];
  for (let y = 0; y < GRID_H; y++) {
    let x = 0;
    while (x < GRID_W) {
      const c = g[y][x];
      if (!c) {
        x++;
        continue;
      }
      let w = 1;
      while (x + w < GRID_W && g[y][x + w] === c) w++;
      runs.push({ x, y, w, c });
      x += w;
    }
  }
  return runs;
}

export const PANDA_RUNS: Run[] = toRuns(finish(build()));
