import { BIOMES } from '../content/biomes';
import { DEPOSITS } from '../content/deposits';
import type { World } from '../core/world/world';
import type { Camera } from '../render/camera';
import { ELEVATION_RAMP, FERTILITY_RAMP, mix, tileColor, type Overlay } from '../render/colors';
import { worldPixelSize } from '../render/mapRenderer';
import { cssColor, el } from './dom';

const WIDTH = 236;

/** A small map of the whole world with the current view marked, plus a legend for the overlay. */
export class Minimap {
  readonly root: HTMLElement;
  private readonly map: HTMLCanvasElement;
  private readonly frame: HTMLCanvasElement;
  private readonly legend: HTMLElement;
  private world: World | null = null;
  private worldSize = { width: 1, height: 1 };
  private dragging = false;
  /** Owner color of a tile, or -1; set when a game with realms is running. */
  private ownerColor: ((i: number) => number) | null = null;
  private legendExtra: (() => HTMLElement | null) | null = null;

  constructor(private readonly onJump: (x: number, y: number) => void) {
    this.map = el('canvas', 'minimap-map');
    this.frame = el('canvas', 'minimap-frame');
    this.frame.setAttribute('aria-label', 'Minimap: click to move the view');
    this.frame.setAttribute('role', 'img');
    this.legend = el('div', 'legend');
    this.root = el('aside', 'panel minimap-panel', el('div', 'minimap-stack', this.map, this.frame), this.legend);

    const jump = (e: PointerEvent) => {
      const r = this.frame.getBoundingClientRect();
      const x = ((e.clientX - r.left) / r.width) * this.worldSize.width;
      const y = ((e.clientY - r.top) / r.height) * this.worldSize.height;
      this.onJump(x, y);
    };
    this.frame.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.frame.setPointerCapture(e.pointerId);
      jump(e);
    });
    this.frame.addEventListener('pointermove', (e) => {
      if (this.dragging) jump(e);
    });
    const stop = () => (this.dragging = false);
    this.frame.addEventListener('pointerup', stop);
    this.frame.addEventListener('pointercancel', stop);
  }

  setWorld(world: World, overlay: Overlay): void {
    this.world = world;
    this.worldSize = worldPixelSize(world);
    const height = Math.round((WIDTH * this.worldSize.height) / this.worldSize.width);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    for (const c of [this.map, this.frame]) {
      c.width = Math.round(WIDTH * dpr);
      c.height = Math.round(height * dpr);
      c.style.width = `${WIDTH}px`;
      c.style.height = `${height}px`;
    }
    this.redraw(overlay);
  }

  /** Tints owned land with its lord's color. */
  setOwners(ownerColor: (i: number) => number, legendExtra: () => HTMLElement | null): void {
    this.ownerColor = ownerColor;
    this.legendExtra = legendExtra;
  }

  /** Redraws the small map, for example after the overlay changes. */
  redraw(overlay: Overlay): void {
    const world = this.world;
    if (!world) return;
    // Each tile covers two pixels across so odd rows can shift by half a tile.
    const w = world.width * 2 + 1;
    const h = world.height;
    const img = new ImageData(w, h);
    const px = img.data;
    for (let i = 0; i < world.grid.count; i++) {
      const row = world.grid.row(i);
      const col = world.grid.col(i);
      let c = tileColor(world, i, overlay);
      if (this.ownerColor && overlay !== 'provinces') {
        const o = this.ownerColor(i);
        if (o >= 0) c = mix(c, o, overlay === 'realms' ? 0.75 : 0.5);
      }
      for (let k = 0; k < 2; k++) {
        const o = (row * w + col * 2 + (row & 1) + k) * 4;
        px[o] = (c >> 16) & 255;
        px[o + 1] = (c >> 8) & 255;
        px[o + 2] = c & 255;
        px[o + 3] = 255;
      }
    }
    const tmp = document.createElement('canvas');
    tmp.width = w;
    tmp.height = h;
    tmp.getContext('2d')!.putImageData(img, 0, 0);
    const ctx = this.map.getContext('2d')!;
    ctx.imageSmoothingEnabled = true;
    ctx.clearRect(0, 0, this.map.width, this.map.height);
    ctx.drawImage(tmp, 0, 0, this.map.width, this.map.height);
    this.renderLegend(world, overlay);
  }

  /** Draws the rectangle that shows what the main view is looking at. */
  drawViewport(camera: Camera): void {
    const ctx = this.frame.getContext('2d')!;
    const sx = this.frame.width / this.worldSize.width;
    const sy = this.frame.height / this.worldSize.height;
    const v = camera.visibleRect();
    ctx.clearRect(0, 0, this.frame.width, this.frame.height);
    ctx.strokeStyle = '#fff4d6';
    ctx.lineWidth = Math.max(1.5, this.frame.width / WIDTH * 1.5);
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 3;
    ctx.strokeRect(v.x * sx, v.y * sy, v.width * sx, v.height * sy);
  }

  private renderLegend(world: World, overlay: Overlay): void {
    this.legend.replaceChildren();
    const item = (color: number | string, label: string, shape = 'swatch') => {
      const s = el('span', shape);
      s.style.background = typeof color === 'number' ? cssColor(color) : color;
      return el('span', 'legend-item', s, label);
    };
    const gradient = (stops: readonly number[], low: string, high: string) => {
      const bar = el('div', 'legend-gradient');
      bar.style.background = `linear-gradient(to right, ${stops.map(cssColor).join(', ')})`;
      return el('div', 'legend-scale', bar, el('div', 'legend-ends', el('span', undefined, low), el('span', undefined, high)));
    };
    const extra = this.legendExtra?.();
    if (extra && (overlay === 'realms' || overlay === 'terrain')) this.legend.append(extra);
    if (overlay === 'realms') {
      // The realm list is the legend.
    } else if (overlay === 'terrain') {
      const grid = el('div', 'legend-grid');
      for (const b of BIOMES) if (!b.water || b.id === 1) grid.append(item(b.color, b.water ? 'Water' : b.name));
      grid.append(item('#3c79a3', 'River', 'line'));
      this.legend.append(grid);
    } else if (overlay === 'elevation') {
      this.legend.append(gradient(ELEVATION_RAMP, 'Sea level', 'Peaks'));
    } else if (overlay === 'fertility') {
      this.legend.append(gradient(FERTILITY_RAMP, 'Barren', 'Very fertile'));
    } else {
      this.legend.append(
        el('p', 'muted small', `${world.provinces.length} provinces. Each color is one province; the square marks its seat.`),
      );
    }
    if (overlay === 'realms') return;
    const deposits = el('details', 'legend-deposits');
    const list = el('div', 'legend-grid');
    for (const d of DEPOSITS) if (d.id) list.append(item(d.color, d.name, 'dot'));
    deposits.append(el('summary', undefined, 'Deposits (dots, zoom in)'), list);
    this.legend.append(deposits);
  }
}
