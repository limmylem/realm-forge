import { describe, expect, it } from 'vitest';
import { HexGrid, axialToOffset, hexCenter, hexDistance, offsetToAxial, pixelToOffset } from '../src/core/hex';

describe('hex math', () => {
  it('converts offset and axial coordinates both ways', () => {
    for (let row = 0; row < 12; row++) {
      for (let col = 0; col < 12; col++) {
        const a = offsetToAxial(col, row);
        expect(axialToOffset(a.q, a.r)).toEqual({ col, row });
      }
    }
  });

  it('finds the tile under each tile center and near its corners', () => {
    const size = 16;
    for (let row = 0; row < 10; row++) {
      for (let col = 0; col < 10; col++) {
        const c = hexCenter(col, row, size);
        expect(pixelToOffset(c.x, c.y, size)).toEqual({ col, row });
        expect(pixelToOffset(c.x + size * 0.7, c.y, size)).toEqual({ col, row });
        expect(pixelToOffset(c.x, c.y - size * 0.8, size)).toEqual({ col, row });
      }
    }
  });

  it('has neighbors that are one step away and point back', () => {
    const grid = new HexGrid(20, 15);
    for (let i = 0; i < grid.count; i++) {
      for (let d = 0; d < 6; d++) {
        const nb = grid.neighbors[i * 6 + d];
        if (nb < 0) continue;
        expect(grid.distance(i, nb)).toBe(1);
        expect(grid.neighbors[nb * 6 + ((d + 3) % 6)]).toBe(i);
      }
    }
  });

  it('places neighbors next to each other on screen', () => {
    const grid = new HexGrid(10, 10);
    const i = grid.index(4, 5);
    const c = hexCenter(4, 5, 10);
    for (let d = 0; d < 6; d++) {
      const nb = grid.neighbors[i * 6 + d];
      const n = hexCenter(grid.col(nb), grid.row(nb), 10);
      expect(Math.hypot(n.x - c.x, n.y - c.y)).toBeCloseTo(10 * Math.sqrt(3), 5);
    }
  });

  it('measures distance in steps', () => {
    expect(hexDistance({ col: 0, row: 0 }, { col: 3, row: 0 })).toBe(3);
    expect(hexDistance({ col: 2, row: 2 }, { col: 2, row: 2 })).toBe(0);
    expect(hexDistance({ col: 0, row: 0 }, { col: 0, row: 4 })).toBe(4);
  });
});
