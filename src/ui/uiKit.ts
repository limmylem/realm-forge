import { BIOMES } from '../content/biomes';
import { HOUSES_ROOM, LUMBER_WOOD, QUARRY_STONE, farmYield, landRequirement, landSuitability, quarryDeposit, type BuildingKey } from '../content/buildings';
import { RESOURCE_INFO, RESOURCE_KEYS, type Cost, type Resources } from '../content/resources';
import { UNITS, type Troops } from '../content/units';
import { armySpeed } from '../core/realm/military';
import { pathCost } from '../core/realm/path';
import { settlementAt, type Army, type RealmState } from '../core/realm/state';
import type { World } from '../core/world/world';
import { showToast } from './toast';
import { button, cssColor, el } from './dom';

/** Whole numbers with thousands separators. */
export function fmt(n: number): string {
  return Math.floor(n + 1e-6).toLocaleString();
}

/** One decimal at most: "4.5", "12". */
export function fmt1(n: number): string {
  return (Math.round(n * 10) / 10).toLocaleString(undefined, { maximumFractionDigits: 1 });
}

/** A rough time span that changes rarely, so the panel does not flicker. */
export function timeLeft(hours: number): string {
  if (hours <= 3) return 'almost done';
  if (hours < 24) return `about ${Math.ceil(hours / 3) * 3} h`;
  const days = hours / 24;
  if (days < 10) {
    const d = Math.round(days * 2) / 2;
    return `about ${d} ${d === 1 ? 'day' : 'days'}`;
  }
  return `about ${Math.round(days)} days`;
}

/** Hours of travel left for an army on its current path. */
export function armyHoursLeft(realm: RealmState, world: World, army: Army): number {
  if (!army.path.length) return 0;
  return Math.max(0, pathCost(world, army.path) - army.progress) / armySpeed(realm, army);
}

/** A colored dot for a lord or resource. */
export function swatch(color: number, className = 'swatch'): HTMLElement {
  const s = el('span', className);
  s.style.background = cssColor(color);
  return s;
}

/** "30 gold · 20 wood", with what you cannot afford marked. */
export function costView(cost: Cost, have: Resources | null): HTMLElement {
  const out = el('span', 'cost');
  let first = true;
  for (const k of RESOURCE_KEYS) {
    const v = cost[k];
    if (!v) continue;
    if (!first) out.append(' · ');
    first = false;
    const short = have !== null && v > have[k] + 1e-9;
    const part = el('span', `cost-part${short ? ' is-short' : ''}`, swatch(RESOURCE_INFO[k].color, 'res-dot'), `${fmt(v)} ${RESOURCE_INFO[k].name.toLowerCase()}`);
    out.append(part);
  }
  if (first) out.append('free');
  return out;
}

export interface ActOptions {
  /** When set, the button looks unavailable and clicking it explains why. */
  blocked?: string | null | false;
  title?: string;
  kind?: 'primary' | 'quiet' | 'danger';
  small?: boolean;
}

/**
 * A button for the side panel. Every button has a key (data-k) so focus can
 * survive a redraw. Unavailable actions stay clickable and say why they are
 * unavailable, which also works on touch screens without tooltips.
 */
export function act(k: string, label: string, onClick: () => void, opts: ActOptions = {}): HTMLButtonElement {
  const classes = ['btn'];
  if (opts.small !== false) classes.push('btn-small');
  if (opts.kind) classes.push(`btn-${opts.kind}`);
  if (opts.blocked) classes.push('is-blocked');
  const b = button(
    label,
    () => {
      if (opts.blocked) showToast(opts.blocked, 'error');
      else onClick();
    },
    classes.join(' '),
    opts.blocked || opts.title,
  );
  b.dataset.k = k;
  if (opts.blocked) b.setAttribute('aria-disabled', 'true');
  return b;
}

export function section(title: string | Node, ...children: (Node | string | null | undefined | false)[]): HTMLElement {
  return el('section', 'ps', el('h3', 'ps-title', title), ...children);
}

export function facts(rows: [string, Node | string][]): HTMLElement {
  const dl = el('dl', 'facts');
  for (const [k, v] of rows) dl.append(el('dt', undefined, k), el('dd', undefined, v));
  return dl;
}

export function note(text: string, kind: 'muted' | 'warning' | 'good' = 'muted'): HTMLElement {
  return el('p', `note ${kind} small`, text);
}

/** A number input with a remembered value. */
export function numberInput(k: string, value: number, max: number, onChange: (v: number) => void, label: string): HTMLInputElement {
  const input = el('input', 'num-input');
  input.type = 'number';
  input.min = '0';
  input.max = String(max);
  input.step = '1';
  input.value = String(value);
  input.dataset.k = k;
  input.setAttribute('aria-label', label);
  const read = () => {
    const v = Math.max(0, Math.min(max, Math.floor(Number(input.value) || 0)));
    onChange(v);
  };
  input.addEventListener('input', read);
  input.addEventListener('change', () => {
    read();
    input.value = String(Math.max(0, Math.min(max, Math.floor(Number(input.value) || 0))));
  });
  return input;
}

/** [-] n [+] for small counts such as companies or trade lots. */
export function stepper(k: string, value: number, min: number, max: number, onChange: (v: number) => void, unit: string): HTMLElement {
  const minus = act(`${k}-`, '−', () => onChange(Math.max(min, value - 1)), { title: 'Fewer', blocked: value <= min ? `${min} is the least.` : null });
  const plus = act(`${k}+`, '+', () => onChange(Math.min(max, value + 1)), { title: 'More', blocked: value >= max ? `${max} is the most at a time.` : null });
  return el('span', 'stepper', minus, el('span', 'stepper-value', `${value} ${unit}`), plus);
}

/** A short description of a place: the settlement there, or the nearest one, or the land. */
export function placeName(realm: RealmState, world: World, tile: number): string {
  const here = settlementAt(realm, tile);
  if (here) return here.name;
  let best = -1;
  let bestD = 4;
  for (const s of realm.settlements) {
    const d = world.grid.distance(s.tile, tile);
    if (d < bestD) {
      bestD = d;
      best = s.id;
    }
  }
  const land = BIOMES[world.biome[tile]].name.toLowerCase();
  return best >= 0 ? `${land} near ${realm.settlements[best].name}` : `open ${land}`;
}

/** What one level of a land building would make on a tile, or why it cannot go there. */
export function landYield(world: World, key: BuildingKey, tile: number): { ok: boolean; text: string; value: number } {
  const biome = world.biome[tile];
  const dep = world.deposit[tile];
  const suit = landSuitability(key, biome, dep);
  if (suit <= 0) return { ok: false, text: `Not here. ${landRequirement(key)}`, value: 0 };
  switch (key) {
    case 'farm': {
      const v = farmYield(world.fertility[tile], dep);
      return { ok: true, text: `about ${fmt1(v)} food a day (fertility ${world.fertility[tile]})`, value: v };
    }
    case 'lumber': {
      const v = LUMBER_WOOD * suit;
      return { ok: true, text: `about ${fmt1(v)} wood a day`, value: v };
    }
    case 'quarry': {
      const d = quarryDeposit(dep, world.richness[tile]);
      const v = QUARRY_STONE * suit * d.stone;
      return { ok: true, text: `about ${fmt1(v)} stone${d.gold ? ` and ${fmt1(d.gold)} gold` : ''} a day`, value: v + d.gold };
    }
    case 'houses':
      return { ok: true, text: `room for ${HOUSES_ROOM} more people`, value: HOUSES_ROOM };
    default:
      return { ok: false, text: '', value: 0 };
  }
}

/** Table rows of soldiers by type. */
export function troopTable(troops: Troops, extra?: Troops, extraLabel?: string): HTMLElement {
  const t = el('table', 'troops');
  const head = el('tr', undefined, el('th', undefined, ''), el('th', undefined, 'Soldiers'));
  if (extra) head.append(el('th', undefined, extraLabel ?? ''));
  t.append(head);
  for (let k = 0; k < 3; k++) {
    if (troops[k] === 0 && (!extra || extra[k] === 0)) continue;
    const row = el('tr', undefined, el('td', undefined, UNITS[k].name), el('td', 'num', fmt(troops[k])));
    if (extra) row.append(el('td', 'num', fmt(extra[k])));
    t.append(row);
  }
  if (t.rows.length === 1) return el('p', 'muted small', 'No soldiers.');
  return t;
}

/** How a fight would likely go, from rough strengths. */
export function oddsText(attack: number, defense: number): { text: string; kind: 'good' | 'warning' | 'muted' } {
  if (defense <= 0) return { text: 'Undefended: it falls to any army.', kind: 'good' };
  const r = attack / defense;
  if (r >= 1.6) return { text: 'Your side is far stronger.', kind: 'good' };
  if (r >= 1.15) return { text: 'Your side looks stronger.', kind: 'good' };
  if (r >= 0.9) return { text: 'A close fight. Unit counters may decide it.', kind: 'muted' };
  if (r >= 0.6) return { text: 'Your side looks weaker.', kind: 'warning' };
  return { text: 'Your side is far weaker.', kind: 'warning' };
}
