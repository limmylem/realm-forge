import { BIOMES } from '../content/biomes';
import { DEPOSITS } from '../content/deposits';
import type { World } from '../core/world/world';
import { tileColor } from '../render/colors';
import { cssColor, el } from './dom';

const RIVER_NAMES = ['', 'Stream', 'River', 'Great river'];
const RICHNESS = ['', 'small', 'good', 'rich'];

function describeRain(m: number): string {
  if (m < 0.25) return 'Very dry';
  if (m < 0.42) return 'Dry';
  if (m < 0.6) return 'Moderate';
  if (m < 0.78) return 'Wet';
  return 'Very wet';
}

/** Information about the tile under the cursor or the selected tile. */
export class TilePanel {
  readonly root: HTMLElement;
  private readonly body: HTMLElement;
  private shown = -2;
  private pinned = false;

  constructor() {
    this.body = el('div', 'tile-body');
    this.root = el('aside', 'panel tile-panel', this.body);
    this.root.setAttribute('aria-live', 'polite');
    this.render(null, -1, false);
  }

  show(world: World, i: number, pinned: boolean): void {
    if (i === this.shown && pinned === this.pinned) return;
    this.render(world, i, pinned);
  }

  private render(world: World | null, i: number, pinned: boolean): void {
    this.shown = i;
    this.pinned = pinned;
    this.body.replaceChildren();
    if (!world || i < 0) {
      this.body.append(
        el('h2', 'panel-title', 'Explore the world'),
        el('p', 'muted', 'Point at a tile to see what the land is like. Click to keep it shown here.'),
      );
      return;
    }
    const b = BIOMES[world.biome[i]];
    const col = world.grid.col(i);
    const row = world.grid.row(i);
    const rows: [string, string][] = [];
    const prov = world.province[i];
    if (prov >= 0) rows.push(['Province', world.provinces[prov].name + (world.provinces[prov].seat === i ? ' (seat)' : '')]);
    const e = world.elevation[i];
    if (b.water) {
      const depth = Math.round(((world.seaLevel - e) / Math.max(0.001, world.seaLevel)) * 900);
      rows.push(['Depth', `about ${Math.max(5, depth)} m`]);
    } else {
      const height = Math.round(((e - world.seaLevel) / (1 - world.seaLevel)) * 3200);
      rows.push(['Height', `${height} m above sea level`]);
      rows.push(['Climate', `${Math.round(-12 + world.temperature[i] * 44)}°C average · ${describeRain(world.moisture[i])}`]);
      rows.push(['Fertility', `${world.fertility[i]} / 100`]);
      if (world.river[i]) rows.push(['Water', RIVER_NAMES[world.river[i]]]);
      rows.push(['Movement', `${b.moveCost}x cost`]);
      rows.push(['Defense', b.defense ? `+${b.defense}%` : 'None']);
      rows.push(['Building slots', String(b.buildingSlots)]);
    }
    const dep = world.deposit[i];
    if (dep) rows.push(['Deposit', `${DEPOSITS[dep].name} (${RICHNESS[world.richness[i]]})`]);

    const swatch = el('span', 'swatch');
    swatch.style.background = cssColor(tileColor(world, i, 'terrain'));
    const table = el('dl', 'facts');
    for (const [k, v] of rows) table.append(el('dt', undefined, k), el('dd', undefined, v));
    this.body.append(
      el('h2', 'panel-title', swatch, b.name),
      el('p', 'muted small', `Tile ${col}, ${row}${pinned ? ' · pinned (Esc to clear)' : ''}`),
      table,
      el('p', 'good-for', el('strong', undefined, 'Good for: '), b.goodFor),
    );
  }
}
