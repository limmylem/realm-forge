/**
 * Hex grid math. Tiles are pointy-topped hexes stored in "odd-r" offset
 * rows: odd rows are shifted half a tile to the right. Axial coordinates
 * (q, r) are used for distances and neighbors. Screen y grows downward.
 */

export const SQRT3 = Math.sqrt(3);

export interface Axial {
  q: number;
  r: number;
}

export interface Offset {
  col: number;
  row: number;
}

export interface Point {
  x: number;
  y: number;
}

/** Neighbor directions in axial coordinates, in edge order: E, SE, SW, W, NW, NE. */
export const AXIAL_DIRECTIONS: readonly (readonly [number, number])[] = [
  [1, 0],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [0, -1],
  [1, -1],
];

export function offsetToAxial(col: number, row: number): Axial {
  return { q: col - (row - (row & 1)) / 2, r: row };
}

export function axialToOffset(q: number, r: number): Offset {
  return { col: q + (r - (r & 1)) / 2, row: r };
}

/** Distance in steps between two tiles. */
export function hexDistance(a: Offset, b: Offset): number {
  const aa = offsetToAxial(a.col, a.row);
  const bb = offsetToAxial(b.col, b.row);
  const dq = aa.q - bb.q;
  const dr = aa.r - bb.r;
  return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
}

/** Center of a tile in world pixels, for hexes of the given size (center to corner). */
export function hexCenter(col: number, row: number, size: number): Point {
  return {
    x: size * SQRT3 * (col + 0.5 * (row & 1)) + (size * SQRT3) / 2,
    y: size * 1.5 * row + size,
  };
}

/** Corner k (0 to 5) of a hex; edge d runs from corner d to corner d + 1. */
export function hexCorner(cx: number, cy: number, size: number, k: number): Point {
  const angle = (Math.PI / 180) * (60 * k - 30);
  return { x: cx + size * Math.cos(angle), y: cy + size * Math.sin(angle) };
}

/** The tile under a world-pixel position (may be outside the map). */
export function pixelToOffset(x: number, y: number, size: number): Offset {
  const px = x - (size * SQRT3) / 2;
  const py = y - size;
  const fq = ((SQRT3 / 3) * px - (1 / 3) * py) / size;
  const fr = ((2 / 3) * py) / size;
  const fs = -fq - fr;
  let q = Math.round(fq);
  let r = Math.round(fr);
  const s = Math.round(fs);
  const dq = Math.abs(q - fq);
  const dr = Math.abs(r - fr);
  const ds = Math.abs(s - fs);
  if (dq > dr && dq > ds) q = -r - s;
  else if (dr > ds) r = -q - s;
  // "+ 0" turns a negative zero from Math.round into a plain zero.
  return axialToOffset(q + 0, r + 0);
}

/** A rectangular map of hex tiles with a precomputed neighbor table. */
export class HexGrid {
  readonly width: number;
  readonly height: number;
  readonly count: number;
  /** neighbors[i * 6 + d] is the tile in direction d, or -1 off the map. */
  readonly neighbors: Int32Array;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.count = width * height;
    this.neighbors = new Int32Array(this.count * 6);
    for (let row = 0; row < height; row++) {
      for (let col = 0; col < width; col++) {
        const i = row * width + col;
        const a = offsetToAxial(col, row);
        for (let d = 0; d < 6; d++) {
          const dir = AXIAL_DIRECTIONS[d];
          const o = axialToOffset(a.q + dir[0], a.r + dir[1]);
          this.neighbors[i * 6 + d] = this.inBounds(o.col, o.row) ? o.row * width + o.col : -1;
        }
      }
    }
  }

  inBounds(col: number, row: number): boolean {
    return col >= 0 && row >= 0 && col < this.width && row < this.height;
  }

  index(col: number, row: number): number {
    return row * this.width + col;
  }

  col(i: number): number {
    return i % this.width;
  }

  row(i: number): number {
    return Math.floor(i / this.width);
  }

  /** Distance in steps between two tile indexes. */
  distance(a: number, b: number): number {
    return hexDistance(
      { col: this.col(a), row: this.row(a) },
      { col: this.col(b), row: this.row(b) },
    );
  }

  /** True when a tile touches the edge of the map. */
  onEdge(i: number): boolean {
    const c = this.col(i);
    const r = this.row(i);
    return c === 0 || r === 0 || c === this.width - 1 || r === this.height - 1;
  }
}
