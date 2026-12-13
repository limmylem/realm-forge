import { Container, Graphics, Text } from 'pixi.js';
import type { BuildingKey } from '../content/buildings';
import { sizeIndexForPop } from '../content/settlements';
import { troopCount } from '../content/units';
import { hexCenter, hexCorner } from '../core/hex';
import { armySpeed, wallLevel } from '../core/realm/military';
import { moveCost } from '../core/realm/path';
import type { Army, RealmState } from '../core/realm/state';
import type { World } from '../core/world/world';
import type { Camera, Rect } from './camera';
import { mix } from './colors';
import { HEX_SIZE, tileCenter } from './mapRenderer';

const CHUNK = 32;
/** Below this zoom, building icons are hidden. */
const BUILDING_MIN_ZOOM = 0.5;

interface RChunk {
  bounds: Rect;
  c0: number;
  c1: number;
  r0: number;
  r1: number;
  fill: Graphics;
  border: Graphics;
  buildings: Graphics;
}

const LABEL_STYLE = {
  fontFamily: 'Georgia, "Times New Roman", serif',
  fontSize: 13,
  fontWeight: '700' as const,
  fill: 0xfff6e0,
  stroke: { color: 0x22180f, width: 3.5, join: 'round' as const },
  letterSpacing: 0.3,
};

/**
 * Draws what the realms add to the map: who owns each tile, the buildings on
 * the land, settlements with their names, and armies on the move.
 */
export class RealmLayers {
  readonly fills = new Container();
  readonly borders = new Container();
  readonly buildings = new Container();
  readonly markers = new Graphics();
  readonly labels = new Container();
  readonly paths = new Graphics();
  readonly armies = new Graphics();
  readonly armyLabels = new Container();

  private readonly chunks: RChunk[] = [];
  private readonly chunksPerRow: number;
  private readonly fillCorners: number[] = [];
  private readonly settlementLabels = new Map<number, Text>();
  private readonly armyTexts: Text[] = [];
  private settlementVersion = -1;
  private markerScale = 0;
  private zoom = 1;
  private selectedSettlement = -1;

  constructor(
    private readonly world: World,
    private readonly realm: RealmState,
  ) {
    for (let k = 0; k < 6; k++) {
      const p = hexCorner(0, 0, HEX_SIZE + 0.6, k);
      this.fillCorners.push(p.x, p.y);
    }
    this.chunksPerRow = Math.ceil(world.width / CHUNK);
    for (let r0 = 0; r0 < world.height; r0 += CHUNK) {
      for (let c0 = 0; c0 < world.width; c0 += CHUNK) {
        const c1 = Math.min(world.width, c0 + CHUNK);
        const r1 = Math.min(world.height, r0 + CHUNK);
        const tl = hexCenter(c0, r0, HEX_SIZE);
        const br = hexCenter(c1 - 1, r1 - 1, HEX_SIZE);
        const chunk: RChunk = {
          bounds: { x: tl.x - HEX_SIZE * 2, y: tl.y - HEX_SIZE * 2, width: br.x - tl.x + HEX_SIZE * 4, height: br.y - tl.y + HEX_SIZE * 4 },
          c0,
          c1,
          r0,
          r1,
          fill: new Graphics(),
          border: new Graphics(),
          buildings: new Graphics(),
        };
        this.chunks.push(chunk);
        this.fills.addChild(chunk.fill);
        this.borders.addChild(chunk.border);
        this.buildings.addChild(chunk.buildings);
        this.drawChunk(chunk);
      }
    }
    this.fills.alpha = 0.3;
    realm.changedTiles.length = 0;
  }

  /** Stronger territory colors for the Realms overlay. */
  setStrongFill(strong: boolean): void {
    this.fills.alpha = strong ? 0.62 : 0.3;
  }

  setSelectedSettlement(id: number): void {
    if (id === this.selectedSettlement) return;
    this.selectedSettlement = id;
    this.markerScale = 0;
  }

  /** Redraws whatever changed in the simulation. Returns true if anything was redrawn. */
  sync(): boolean {
    let changed = false;
    const changedTiles = this.realm.changedTiles;
    if (changedTiles.length) {
      const dirty = new Set<number>();
      const { grid } = this.world;
      for (const t of changedTiles) {
        dirty.add(this.chunkOf(t));
        for (let d = 0; d < 6; d++) {
          const nb = grid.neighbors[t * 6 + d];
          if (nb >= 0) dirty.add(this.chunkOf(nb));
        }
      }
      changedTiles.length = 0;
      for (const c of dirty) this.drawChunk(this.chunks[c]);
      changed = true;
    }
    if (this.realm.settlementVersion !== this.settlementVersion) {
      this.settlementVersion = this.realm.settlementVersion;
      this.markerScale = 0;
      this.syncLabels();
      changed = true;
    }
    return changed;
  }

  update(camera: Camera): void {
    this.zoom = camera.zoom;
    const view = camera.visibleRect();
    const margin = HEX_SIZE * 2;
    const showBuildings = camera.zoom >= BUILDING_MIN_ZOOM;
    for (const c of this.chunks) {
      const b = c.bounds;
      const visible = b.x < view.x + view.width + margin && b.x + b.width > view.x - margin && b.y < view.y + view.height + margin && b.y + b.height > view.y - margin;
      c.fill.visible = visible;
      c.border.visible = visible;
      c.buildings.visible = visible && showBuildings;
    }
    const s = 1 / camera.zoom;
    for (const label of this.settlementLabels.values()) label.scale.set(s);
    for (const label of this.armyTexts) label.scale.set(s);
    const ms = this.screenScale();
    if (Math.abs(ms - this.markerScale) > 0.05) this.drawMarkers(ms);
  }

  /** Markers keep a readable size on screen when zoomed far out. */
  private screenScale(): number {
    return Math.min(4, Math.max(1, 0.75 / this.zoom));
  }

  private chunkOf(tile: number): number {
    const col = tile % this.world.width;
    const row = Math.floor(tile / this.world.width);
    return Math.floor(row / CHUNK) * this.chunksPerRow + Math.floor(col / CHUNK);
  }

  private lordOf(tile: number): number {
    const s = this.realm.tileOwner[tile];
    return s >= 0 ? this.realm.settlements[s].owner : -1;
  }

  private drawChunk(chunk: RChunk): void {
    const { fill, border, buildings } = chunk;
    fill.clear();
    border.clear();
    buildings.clear();
    const { grid } = this.world;
    const lords = this.realm.lords;
    const segments = new Map<number, number[]>();
    for (let row = chunk.r0; row < chunk.r1; row++) {
      for (let col = chunk.c0; col < chunk.c1; col++) {
        const i = row * this.world.width + col;
        const lord = this.lordOf(i);
        if (lord < 0) continue;
        const c = hexCenter(col, row, HEX_SIZE);
        const pts = new Array<number>(12);
        for (let k = 0; k < 12; k += 2) {
          pts[k] = c.x + this.fillCorners[k];
          pts[k + 1] = c.y + this.fillCorners[k + 1];
        }
        fill.poly(pts, true).fill(lords[lord].color);
        for (let d = 0; d < 6; d++) {
          const nb = grid.neighbors[i * 6 + d];
          if (nb >= 0 && this.lordOf(nb) === lord) continue;
          const a = hexCorner(c.x, c.y, HEX_SIZE - 1.6, d);
          const b = hexCorner(c.x, c.y, HEX_SIZE - 1.6, (d + 1) % 6);
          let list = segments.get(lord);
          if (!list) segments.set(lord, (list = []));
          list.push(a.x, a.y, b.x, b.y);
        }
        const built = this.realm.landBuildings.get(i);
        if (built) drawBuildingIcon(buildings, built.slot.type, c.x, c.y, built.slot.level, built.slot.work > 0);
      }
    }
    for (const [lord, list] of segments) {
      for (let k = 0; k < list.length; k += 4) border.moveTo(list[k], list[k + 1]).lineTo(list[k + 2], list[k + 3]);
      border.stroke({ color: mix(lords[lord].color, 0x000000, 0.15), width: 2.6, alpha: 0.95, cap: 'round' });
    }
  }

  private syncLabels(): void {
    for (const s of this.realm.settlements) {
      let label = this.settlementLabels.get(s.id);
      if (!label) {
        label = new Text({ text: s.name, style: LABEL_STYLE, resolution: 2 });
        label.anchor.set(0.5, 1);
        this.settlementLabels.set(s.id, label);
        this.labels.addChild(label);
      }
      const c = tileCenter(this.world, s.tile);
      label.position.set(c.x, c.y - 11);
      label.scale.set(1 / this.zoom);
    }
  }

  private drawMarkers(scale: number): void {
    this.markerScale = scale;
    const g = this.markers;
    g.clear();
    const lords = this.realm.lords;
    for (const s of this.realm.settlements) {
      const c = tileCenter(this.world, s.tile);
      const size = sizeIndexForPop(s.pop);
      const r = (7 + size * 1.8) * scale;
      const lord = lords[s.owner];
      if (s.id === this.selectedSettlement) g.circle(c.x, c.y, r + 5 * scale).stroke({ color: 0xffd34d, width: 2.5 * scale });
      if (wallLevel(s) > 0) g.circle(c.x, c.y, r + 2.2 * scale).fill(0x5b3d22).stroke({ color: 0x22180f, width: 1 * scale });
      g.circle(c.x, c.y, r).fill(lord.color).stroke({ color: 0x1a120c, width: 1.6 * scale });
      // A small keep in the middle.
      const k = r * 0.42;
      g.rect(c.x - k, c.y - k * 0.6, k * 2, k * 1.6).fill(0xf6ecd4);
      g.rect(c.x - k, c.y - k * 1.1, k * 0.6, k * 0.6).fill(0xf6ecd4);
      g.rect(c.x + k * 0.4, c.y - k * 1.1, k * 0.6, k * 0.6).fill(0xf6ecd4);
      if (lord.capital === s.id) {
        g.poly([c.x, c.y - r - 6 * scale, c.x + 3.5 * scale, c.y - r - 1.5 * scale, c.x - 3.5 * scale, c.y - r - 1.5 * scale]).fill(0xf2c14e).stroke({ color: 0x22180f, width: 1 * scale });
      }
    }
    for (const s of this.realm.settlements) {
      const label = this.settlementLabels.get(s.id);
      if (label) label.position.y = tileCenter(this.world, s.tile).y - (13 + sizeIndexForPop(s.pop) * 1.8) * scale - 4;
    }
  }

  /** Where an army is drawn, between its tile and the next one. */
  armyPosition(army: Army, subTick: number): { x: number; y: number } {
    const here = tileCenter(this.world, army.tile);
    if (!army.path.length) return here;
    const next = tileCenter(this.world, army.path[0]);
    const cost = moveCost(this.world, army.path[0]);
    const t = Math.min(1, Math.max(0, (army.progress + armySpeed(this.realm, army) * subTick) / cost));
    return { x: here.x + (next.x - here.x) * t, y: here.y + (next.y - here.y) * t };
  }

  /** Redraws all armies; cheap enough to run every frame while time passes. */
  drawArmies(subTick: number, selectedArmy: number): void {
    const g = this.armies;
    const paths = this.paths;
    g.clear();
    paths.clear();
    const scale = this.screenScale();
    const lords = this.realm.lords;
    const stacked = new Map<number, number>();
    let used = 0;
    for (const army of this.realm.armies) {
      const pos = this.armyPosition(army, subTick);
      const nth = stacked.get(army.tile) ?? 0;
      stacked.set(army.tile, nth + 1);
      const x = pos.x + nth * 7 * scale;
      const y = pos.y + 6 * scale + nth * 3 * scale;
      const color = lords[army.owner].color;
      if (army.id === selectedArmy && army.path.length) this.drawRoute(paths, { x, y }, army.path, 0xfff4d6, scale);
      if (army.id === selectedArmy) g.circle(x, y, 10 * scale).stroke({ color: 0xffd34d, width: 2.5 * scale });
      if (army.settlers > 0) {
        // A settler cart.
        g.roundRect(x - 6 * scale, y - 4 * scale, 12 * scale, 7 * scale, 2 * scale).fill(0xc9a36a).stroke({ color: 0x22180f, width: 1.2 * scale });
        g.circle(x - 3.5 * scale, y + 3.5 * scale, 2 * scale).fill(0x3b2a1a);
        g.circle(x + 3.5 * scale, y + 3.5 * scale, 2 * scale).fill(0x3b2a1a);
        g.rect(x - 2 * scale, y - 8 * scale, 4 * scale, 4 * scale).fill(color);
        continue;
      }
      // A banner on a pole.
      g.rect(x - 0.8 * scale, y - 11 * scale, 1.6 * scale, 15 * scale).fill(0x3b2a1a);
      g.poly([x + 0.8 * scale, y - 11 * scale, x + 10 * scale, y - 8.5 * scale, x + 0.8 * scale, y - 5 * scale]).fill(color).stroke({ color: 0x1a120c, width: 1 * scale });
      g.circle(x, y + 2 * scale, 5.5 * scale).fill(color).stroke({ color: 0x1a120c, width: 1.4 * scale });
      const count = troopCount(army.troops);
      let text = this.armyTexts[used];
      if (!text) {
        text = new Text({ text: '', style: { ...LABEL_STYLE, fontSize: 11, fontFamily: 'system-ui, sans-serif' }, resolution: 2 });
        text.anchor.set(0.5, 0);
        this.armyTexts.push(text);
        this.armyLabels.addChild(text);
      }
      text.visible = true;
      text.text = String(count);
      text.position.set(x, y + 8 * scale);
      text.scale.set(1 / this.zoom);
      used++;
    }
    for (let k = used; k < this.armyTexts.length; k++) this.armyTexts[k].visible = false;
  }

  /** Shows where an army would go (hover preview), or clears it with null. */
  drawPreview(g: Graphics, from: number, path: number[] | null, ok: boolean): void {
    g.clear();
    if (!path || !path.length) return;
    this.drawRoute(g, tileCenter(this.world, from), path, ok ? 0xfff4d6 : 0xff6b5a, this.screenScale(), true);
  }

  private drawRoute(g: Graphics, start: { x: number; y: number }, path: number[], color: number, scale: number, preview = false): void {
    g.moveTo(start.x, start.y);
    for (const t of path) {
      const c = tileCenter(this.world, t);
      g.lineTo(c.x, c.y);
    }
    g.stroke({ color: 0x1a120c, width: 4.5 * scale, alpha: preview ? 0.35 : 0.5, cap: 'round', join: 'round' });
    g.moveTo(start.x, start.y);
    for (const t of path) {
      const c = tileCenter(this.world, t);
      g.lineTo(c.x, c.y);
    }
    g.stroke({ color, width: 2 * scale, alpha: preview ? 0.8 : 0.9, cap: 'round', join: 'round' });
    const end = tileCenter(this.world, path[path.length - 1]);
    g.circle(end.x, end.y, 4 * scale).fill(color).stroke({ color: 0x1a120c, width: 1.2 * scale });
  }
}

/** Small icons for land buildings. Faded while being built; dots show the level. */
function drawBuildingIcon(g: Graphics, type: BuildingKey, x: number, y: number, level: number, building: boolean): void {
  const alpha = level === 0 ? 0.5 : 1;
  const ink = { color: 0x22180f, width: 1, alpha };
  const cy = y - 1;
  switch (type) {
    case 'farm':
      g.rect(x - 6, cy - 4.5, 12, 9).fill({ color: 0xe0bc4e, alpha }).stroke(ink);
      g.moveTo(x - 6, cy - 1.5).lineTo(x + 6, cy - 1.5).moveTo(x - 6, cy + 1.5).lineTo(x + 6, cy + 1.5).stroke({ color: 0x8a6a1f, width: 1, alpha });
      break;
    case 'lumber':
      g.poly([x, cy - 7, x + 5.5, cy + 3, x - 5.5, cy + 3]).fill({ color: 0x2f5e2a, alpha }).stroke(ink);
      g.rect(x - 1.2, cy + 3, 2.4, 3.5).fill({ color: 0x5b3d22, alpha });
      break;
    case 'quarry':
      g.poly([x - 6, cy + 4, x - 4, cy - 3, x + 1, cy - 5, x + 6, cy - 1, x + 5, cy + 4]).fill({ color: 0xb4ada3, alpha }).stroke(ink);
      g.moveTo(x - 2, cy - 2).lineTo(x + 1, cy + 3).stroke({ color: 0x6d675f, width: 1, alpha });
      break;
    case 'houses':
      g.rect(x - 5, cy - 1, 10, 6).fill({ color: 0xf2e3c2, alpha }).stroke(ink);
      g.poly([x - 6.5, cy - 1, x, cy - 6.5, x + 6.5, cy - 1]).fill({ color: 0xa8432f, alpha }).stroke(ink);
      break;
    default:
      return;
  }
  for (let k = 0; k < level; k++) g.circle(x - (level - 1) * 2.2 + k * 4.4, y + 8, 1.5).fill(0xfff4d6).stroke({ color: 0x22180f, width: 0.8 });
  if (building) g.circle(x + 7, cy - 6, 2.4).fill(0xffd34d).stroke({ color: 0x22180f, width: 0.8 });
}
