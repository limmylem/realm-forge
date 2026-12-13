import { Container, Graphics, Text } from 'pixi.js';
import { BIOMES } from '../content/biomes';
import { DEPOSITS } from '../content/deposits';
import { SQRT3, hexCenter, hexCorner, pixelToOffset } from '../core/hex';
import type { RealmState } from '../core/realm/state';
import type { World } from '../core/world/world';
import type { Camera, Rect } from './camera';
import { tileColor, type Overlay } from './colors';
import { RealmLayers } from './realmLayers';

/** Hex size in world pixels (center to corner). */
export const HEX_SIZE = 16;
/** Tiles per chunk side. Chunks are drawn and hidden as a unit. */
const CHUNK = 32;

const RIVER_COLOR = 0x3c79a3;
const RIVER_WIDTHS = [0, 1.6, 2.8, 4.2];
/** Below this zoom, deposits are hidden to keep the map readable. */
const DEPOSIT_MIN_ZOOM = 0.55;
/** Below this zoom, rivers are drawn as crisp one-pixel lines. */
const RIVER_DETAIL_ZOOM = 0.45;

interface Chunk {
  bounds: Rect;
  terrain: Graphics;
  rivers: Graphics;
  /** Thin one-pixel rivers, used when zoomed far out so rivers stay visible. */
  riversFar: Graphics;
  borders: Graphics;
  deposits: Graphics;
  c0: number;
  c1: number;
  r0: number;
  r1: number;
}

/** World-pixel size of the whole map. */
export function worldPixelSize(world: World): { width: number; height: number } {
  return {
    width: HEX_SIZE * SQRT3 * (world.width + 0.5),
    height: HEX_SIZE * (1.5 * world.height + 0.5),
  };
}

/** Center of tile i in world pixels. */
export function tileCenter(world: World, i: number): { x: number; y: number } {
  return hexCenter(world.grid.col(i), world.grid.row(i), HEX_SIZE);
}

/** The tile at a world-pixel position, or -1 off the map. */
export function tileAt(world: World, x: number, y: number): number {
  const o = pixelToOffset(x, y, HEX_SIZE);
  return world.grid.inBounds(o.col, o.row) ? world.grid.index(o.col, o.row) : -1;
}

/**
 * Draws the world map with PixiJS (WebGL). The map is cut into chunks so only
 * the part on screen is drawn, and layers keep rivers and borders above land.
 */
export class MapRenderer {
  readonly root = new Container();
  private readonly world: World;
  private readonly terrainLayer = new Container();
  private readonly riverLayer = new Container();
  private readonly borderLayer = new Container();
  private readonly depositLayer = new Container();
  private readonly seatLayer = new Graphics();
  private readonly labelLayer = new Container();
  private readonly hover = new Graphics();
  private readonly selection = new Graphics();
  /** Route preview while choosing where an army goes. */
  readonly preview = new Graphics();
  /** Tiles highlighted while choosing a spot (for a building or a new settlement). */
  private readonly marks = new Graphics();
  readonly realm: RealmLayers;
  private readonly chunks: Chunk[] = [];
  private readonly labels: Text[] = [];
  private overlay: Overlay = 'terrain';
  /** Corner offsets of a hex, slightly enlarged so neighbors overlap and no seams show. */
  private readonly fillCorners: number[] = [];

  constructor(world: World, realm: RealmState, overlay: Overlay = 'terrain') {
    this.world = world;
    this.overlay = overlay;
    this.realm = new RealmLayers(world, realm);
    for (let k = 0; k < 6; k++) {
      const p = hexCorner(0, 0, HEX_SIZE + 0.6, k);
      this.fillCorners.push(p.x, p.y);
    }
    const r = this.realm;
    this.root.addChild(
      this.terrainLayer,
      this.riverLayer,
      r.fills,
      this.borderLayer,
      r.borders,
      this.depositLayer,
      r.buildings,
      this.seatLayer,
      r.paths,
      this.marks,
      this.preview,
      this.selection,
      this.hover,
      r.markers,
      r.armies,
      this.labelLayer,
      r.labels,
      r.armyLabels,
    );
    this.buildChunks();
    this.drawSeats();
    this.buildLabels();
    this.applyOverlayLayers();
  }

  /** Province names and seats belong to the Provinces overlay; realm colors are stronger in Realms. */
  private applyOverlayLayers(): void {
    const provinces = this.overlay === 'provinces';
    this.seatLayer.visible = provinces;
    this.labelLayer.visible = provinces;
    this.realm.labels.visible = !provinces;
    this.realm.fills.visible = !provinces && this.overlay !== 'elevation' && this.overlay !== 'fertility';
    this.realm.setStrongFill(this.overlay === 'realms');
    this.borderLayer.alpha = provinces ? 1 : 0.4;
  }

  get currentOverlay(): Overlay {
    return this.overlay;
  }

  setOverlay(overlay: Overlay): void {
    if (overlay === this.overlay) return;
    this.overlay = overlay;
    for (const chunk of this.chunks) this.drawTerrain(chunk);
    this.applyOverlayLayers();
  }

  /** Shows the outline of the tile under the cursor (-1 hides it); red when an order there would fail. */
  setHover(i: number, style: 'normal' | 'good' | 'bad' = 'normal'): void {
    this.drawOutline(this.hover, i, style === 'good' ? 0x8cf07a : style === 'bad' ? 0xff6b5a : 0xfff4d6, 2.5);
  }

  /** Outlines a set of tiles, with one of them picked out as the best choice. */
  markTiles(tiles: readonly number[], best = -1): void {
    const g = this.marks;
    g.clear();
    for (const t of tiles) {
      const c = tileCenter(this.world, t);
      const pts: number[] = [];
      for (let k = 0; k < 6; k++) {
        const p = hexCorner(c.x, c.y, HEX_SIZE - 2.5, k);
        pts.push(p.x, p.y);
      }
      g.poly(pts, true).fill({ color: t === best ? 0xffd34d : 0x8cf07a, alpha: t === best ? 0.35 : 0.18 }).stroke({ color: t === best ? 0xffd34d : 0x8cf07a, width: 1.6, alpha: 0.85 });
    }
  }

  /** Shows the outline of the selected tile (-1 hides it). */
  setSelected(i: number): void {
    this.drawOutline(this.selection, i, 0xffd34d, 3.5);
  }

  /** Call when the camera moves: hides chunks that are off screen and sizes labels. */
  update(camera: Camera): void {
    camera.apply(this.root);
    const view = camera.visibleRect();
    const margin = HEX_SIZE * 2;
    const showDeposits = camera.zoom >= DEPOSIT_MIN_ZOOM;
    const detailedRivers = camera.zoom >= RIVER_DETAIL_ZOOM;
    for (const c of this.chunks) {
      const b = c.bounds;
      const visible =
        b.x < view.x + view.width + margin &&
        b.x + b.width > view.x - margin &&
        b.y < view.y + view.height + margin &&
        b.y + b.height > view.y - margin;
      c.terrain.visible = visible;
      c.rivers.visible = visible && detailedRivers;
      c.riversFar.visible = visible && !detailedRivers;
      c.borders.visible = visible;
      c.deposits.visible = visible && showDeposits;
    }
    const labelScale = 1 / camera.zoom;
    for (const label of this.labels) label.scale.set(labelScale);
    this.realm.update(camera);
  }

  destroy(): void {
    this.root.destroy({ children: true });
  }

  // ---------- building ----------

  private buildChunks(): void {
    const { width, height } = this.world;
    for (let r0 = 0; r0 < height; r0 += CHUNK) {
      for (let c0 = 0; c0 < width; c0 += CHUNK) {
        const c1 = Math.min(width, c0 + CHUNK);
        const r1 = Math.min(height, r0 + CHUNK);
        const topLeft = hexCenter(c0, r0, HEX_SIZE);
        const bottomRight = hexCenter(c1 - 1, r1 - 1, HEX_SIZE);
        const chunk: Chunk = {
          bounds: {
            x: topLeft.x - HEX_SIZE * 2,
            y: topLeft.y - HEX_SIZE * 2,
            width: bottomRight.x - topLeft.x + HEX_SIZE * 4,
            height: bottomRight.y - topLeft.y + HEX_SIZE * 4,
          },
          terrain: new Graphics(),
          rivers: new Graphics(),
          riversFar: new Graphics(),
          borders: new Graphics(),
          deposits: new Graphics(),
          c0,
          c1,
          r0,
          r1,
        };
        this.drawTerrain(chunk);
        this.drawRivers(chunk);
        this.drawBorders(chunk);
        this.drawDeposits(chunk);
        this.terrainLayer.addChild(chunk.terrain);
        this.riverLayer.addChild(chunk.rivers, chunk.riversFar);
        this.borderLayer.addChild(chunk.borders);
        this.depositLayer.addChild(chunk.deposits);
        this.chunks.push(chunk);
      }
    }
  }

  private forEachTile(chunk: Chunk, fn: (i: number, x: number, y: number) => void): void {
    const w = this.world.width;
    for (let row = chunk.r0; row < chunk.r1; row++) {
      for (let col = chunk.c0; col < chunk.c1; col++) {
        const c = hexCenter(col, row, HEX_SIZE);
        fn(row * w + col, c.x, c.y);
      }
    }
  }

  private drawTerrain(chunk: Chunk): void {
    const g = chunk.terrain;
    g.clear();
    const corners = this.fillCorners;
    this.forEachTile(chunk, (i, x, y) => {
      // A fresh array per hex: PixiJS keeps a reference to the points it is given.
      const pts = new Array<number>(12);
      for (let k = 0; k < 12; k += 2) {
        pts[k] = x + corners[k];
        pts[k + 1] = y + corners[k + 1];
      }
      g.poly(pts, true).fill(tileColor(this.world, i, this.overlay));
    });
  }

  private drawRivers(chunk: Chunk): void {
    const { river, downstream, biome } = this.world;
    const far = chunk.riversFar;
    let anyFar = false;
    for (let size = 1; size <= 3; size++) {
      const g = chunk.rivers;
      let any = false;
      this.forEachTile(chunk, (i, x, y) => {
        if (river[i] !== size) return;
        const ds = downstream[i];
        if (ds < 0) return;
        const to = tileCenter(this.world, ds);
        const end = BIOMES[biome[ds]].water ? { x: (x + to.x) / 2, y: (y + to.y) / 2 } : to;
        g.moveTo(x, y).lineTo(end.x, end.y);
        far.moveTo(x, y).lineTo(end.x, end.y);
        any = anyFar = true;
      });
      if (any) g.stroke({ width: RIVER_WIDTHS[size], color: RIVER_COLOR, cap: 'round', join: 'round' });
    }
    if (anyFar) far.stroke({ width: 1, color: 0x2f6f9c, pixelLine: true });
  }

  private drawBorders(chunk: Chunk): void {
    const g = chunk.borders;
    const { grid, biome, province } = this.world;
    const coast: number[] = [];
    const borders: number[] = [];
    this.forEachTile(chunk, (i, x, y) => {
      const water = BIOMES[biome[i]].water;
      for (let d = 0; d < 6; d++) {
        const nb = grid.neighbors[i * 6 + d];
        if (nb < 0) continue;
        const nbWater = BIOMES[biome[nb]].water;
        // Draw each shared edge once, from the land side (or the lower index between two land tiles).
        let list: number[] | null = null;
        if (!water && nbWater) list = coast;
        else if (!water && !nbWater && nb > i && province[nb] !== province[i]) list = borders;
        if (!list) continue;
        const a = hexCorner(x, y, HEX_SIZE, d);
        const b = hexCorner(x, y, HEX_SIZE, (d + 1) % 6);
        list.push(a.x, a.y, b.x, b.y);
      }
    });
    const strokeSegments = (list: number[], color: number, alpha: number) => {
      if (!list.length) return;
      for (let k = 0; k < list.length; k += 4) g.moveTo(list[k], list[k + 1]).lineTo(list[k + 2], list[k + 3]);
      g.stroke({ color, alpha, width: 1, pixelLine: true });
    };
    strokeSegments(coast, 0x1d2f3d, 0.55);
    strokeSegments(borders, 0x5a1a10, 0.75);
  }

  private drawDeposits(chunk: Chunk): void {
    const g = chunk.deposits;
    const { deposit, richness } = this.world;
    this.forEachTile(chunk, (i, x, y) => {
      const d = deposit[i];
      if (!d) return;
      const info = DEPOSITS[d];
      const r = 2.6 + richness[i] * 0.9;
      g.circle(x + HEX_SIZE * 0.38, y - HEX_SIZE * 0.32, r)
        .fill(info.color)
        .stroke({ color: 0x1a120c, width: 1, alpha: 0.85 });
    });
  }

  private drawSeats(): void {
    const g = this.seatLayer;
    for (const p of this.world.provinces) {
      const c = tileCenter(this.world, p.seat);
      g.rect(c.x - 4.5, c.y - 4.5, 9, 9).fill(0x2b2118).stroke({ color: 0xf2e6c9, width: 1.5 });
    }
  }

  private buildLabels(): void {
    for (const p of this.world.provinces) {
      const c = tileCenter(this.world, p.seat);
      const label = new Text({
        text: p.name,
        style: {
          fontFamily: 'Georgia, "Times New Roman", serif',
          fontSize: 14,
          fontWeight: '600',
          fill: 0xf7edd6,
          stroke: { color: 0x2b2118, width: 3.5, join: 'round' },
          letterSpacing: 0.5,
        },
        resolution: 2,
      });
      label.anchor.set(0.5, 1.35);
      label.position.set(c.x, c.y);
      this.labels.push(label);
      this.labelLayer.addChild(label);
    }
  }

  private drawOutline(g: Graphics, i: number, color: number, width: number): void {
    g.clear();
    if (i < 0) return;
    const c = tileCenter(this.world, i);
    const pts: number[] = [];
    for (let k = 0; k < 6; k++) {
      const p = hexCorner(c.x, c.y, HEX_SIZE - width / 2, k);
      pts.push(p.x, p.y);
    }
    g.poly(pts, true).stroke({ color, width, join: 'round' });
  }
}
