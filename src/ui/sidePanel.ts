import { BIOMES } from '../content/biomes';
import { BUILDING_KEYS, buildingCost, buildingInfo, landRequirement, type BuildingKey } from '../content/buildings';
import { DEPOSITS } from '../content/deposits';
import { PERSONALITIES } from '../content/lords';
import { PROFESSIONS, TRAITS, type ProfessionKey } from '../content/people';
import { RESOURCE_INFO, canAfford, missingFor, scaleCost } from '../content/resources';
import {
  FOUND_COST,
  FOUND_MAX_DISTANCE,
  FOUND_MIN_DISTANCE,
  FOUND_MIN_POP,
  MARKET_BUY_PRICE,
  MARKET_SELL_PRICE,
  SETTLEMENT_SIZES,
  SETTLERS,
  TRADE_LOT,
  sizeIndexForPop,
  storageCap,
} from '../content/settlements';
import { COMPANY, MIN_POP_LEFT, UNITS, UNIT_KEYS, troopCount, troopStrength, type Troops } from '../content/units';
import type { Game } from '../core/game';
import { buildProblem, type CommandResult, type RealmCommand } from '../core/realm/commands';
import { maxLevelFor, settlementEconomy } from '../core/realm/economy';
import { armySpeed, defenseStrength, foundProblem, hostile, inPeace, settlementDefense, wallLevel } from '../core/realm/military';
import { findPath, pathCost } from '../core/realm/path';
import { staffSkill } from '../core/realm/people';
import { bestTileFor } from '../core/realm/setup';
import {
  PLAYER_ID,
  armiesAt,
  armiesOf,
  armyById,
  settlementAt,
  settlementsOf,
  type Army,
  type BuildingSlot,
  type RealmState,
  type Settlement,
} from '../core/realm/state';
import { dominationTarget } from '../core/realm/victory';
import type { World } from '../core/world/world';
import { tileColor } from '../render/colors';
import { formatDate, tickToDate } from '../core/time';
import { el } from './dom';
import {
  act,
  armyHoursLeft,
  costView,
  facts,
  fmt,
  fmt1,
  landYield,
  note,
  numberInput,
  oddsText,
  placeName,
  section,
  stepper,
  swatch,
  timeLeft,
  troopTable,
} from './uiKit';

export type Selection =
  | { kind: 'none' }
  | { kind: 'tile'; tile: number }
  | { kind: 'settlement'; id: number }
  | { kind: 'army'; id: number };

export function selectionKey(sel: Selection): string {
  switch (sel.kind) {
    case 'none':
      return 'none';
    case 'tile':
      return `t${sel.tile}`;
    case 'settlement':
      return `s${sel.id}`;
    case 'army':
      return `a${sel.id}`;
  }
}

/** What the side panel needs from the app. */
export interface PanelHost {
  game(): Game;
  run(command: RealmCommand): CommandResult;
  select(sel: Selection, center?: boolean): void;
  startMove(army: number): void;
  startFound(settlement: number): void;
  startPlace(settlement: number, building: BuildingKey): void;
  openCourt(): void;
  /** Something changed because of the player: refresh the interface now. */
  changed(): void;
}

type SettlementTab = 'town' | 'build' | 'army';
const LAND_KEYS: readonly BuildingKey[] = ['farm', 'lumber', 'quarry', 'houses'];
const TOWN_KEYS: readonly BuildingKey[] = BUILDING_KEYS.filter((k) => buildingInfo(k).site === 'town');
const SETTLEMENT_STAFF: readonly ProfessionKey[] = ['steward', 'builder', 'collector'];

/**
 * The panel on the left: your realm at a glance, or whatever is selected
 * (a settlement, an army or a tile) with everything you can do with it.
 *
 * It is rebuilt from the game state a few times a second, but only swapped
 * into the page when what it shows actually changed, so buttons keep their
 * focus and tooltips while time passes.
 */
export class SidePanel {
  readonly root: HTMLElement;
  private readonly body: HTMLElement;
  private tab: SettlementTab = 'town';
  private companies = 1;
  private lots = 1;
  /** Soldiers chosen to march out, per settlement and unit. */
  private readonly formDraft = new Map<string, number>();
  /** Soldiers chosen to stay behind, per army and unit. */
  private readonly leaveDraft = new Map<string, number>();
  /** Route lengths between tiles; terrain never changes, so they can be kept. */
  private readonly routeCache = new Map<string, number>();
  private lastHtml = '';
  private lastKey = '';

  constructor(private readonly host: PanelHost) {
    this.body = el('div', 'side-body');
    this.root = el('aside', 'panel side-panel', this.body);
    this.root.setAttribute('aria-label', 'Details');
  }

  /** Shows a settlement's tab, e.g. Build after "Choose spot" is cancelled. */
  setTab(tab: SettlementTab): void {
    this.tab = tab;
  }

  refresh(sel: Selection, force = false): void {
    const active = document.activeElement as HTMLElement | null;
    const inside = !!active && this.root.contains(active);
    // Never pull a number box away while someone is typing in it.
    if (!force && inside && active!.tagName === 'INPUT') return;
    const content = el('div');
    content.append(...this.build(sel));
    const html = content.innerHTML;
    const key = selectionKey(sel);
    if (html === this.lastHtml && key === this.lastKey) return;
    const focusKey = inside ? active!.dataset.k : undefined;
    const scroll = key === this.lastKey ? this.body.scrollTop : 0;
    this.body.replaceChildren(...Array.from(content.childNodes));
    this.lastHtml = html;
    this.lastKey = key;
    this.body.scrollTop = scroll;
    if (focusKey) this.body.querySelector<HTMLElement>(`[data-k="${CSS.escape(focusKey)}"]`)?.focus();
  }

  // ---------- shortcuts ----------

  private get g(): Game {
    return this.host.game();
  }
  private get realm(): RealmState {
    return this.g.realm;
  }
  private get world(): World {
    return this.g.world;
  }
  private get tick(): number {
    return this.g.clock.tick;
  }

  private run(command: RealmCommand): CommandResult {
    const r = this.host.run(command);
    this.host.changed();
    return r;
  }

  private header(title: Node | string, subtitle: string, color?: number): Node[] {
    const close = act('close', '×', () => this.host.select({ kind: 'none' }), { kind: 'quiet', title: 'Close (Esc)' });
    close.classList.add('panel-close');
    return [el('div', 'panel-head', el('h2', 'panel-title', color !== undefined ? swatch(color) : null, title), close), el('p', 'muted small subtitle', subtitle)];
  }

  private build(sel: Selection): Node[] {
    const realm = this.realm;
    switch (sel.kind) {
      case 'settlement': {
        const s = realm.settlements[sel.id];
        if (!s) return this.overview();
        return s.owner === PLAYER_ID ? this.ownSettlement(s) : this.foreignSettlement(s);
      }
      case 'army': {
        const a = armyById(realm, sel.id);
        if (!a) return this.overview();
        return a.owner === PLAYER_ID ? this.ownArmy(a) : this.foreignArmy(a);
      }
      case 'tile':
        return this.tileView(sel.tile);
      default:
        return this.overview();
    }
  }

  // ---------- your realm ----------

  private overview(): Node[] {
    const { realm, tick } = this;
    const lord = realm.lords[PLAYER_ID];
    const mine = settlementsOf(realm, PLAYER_ID);
    const armies = armiesOf(realm, PLAYER_ID);
    const out: Node[] = [el('h2', 'panel-title', swatch(lord.color), lord.name === 'You' ? 'Your realm' : `Realm of ${lord.name}`)];
    if (realm.status.phase === 'playing') {
      out.push(note(`To win, hold ${dominationTarget(realm)} of the ${realm.settlements.length} settlements (you hold ${mine.length}), or defeat every rival lord.`));
      const limit = realm.settings.dayLimit;
      if (limit > 0) {
        const end = tickToDate(limit * 24);
        out.push(note(`If nobody has won by ${formatDate(end)}, the strongest lord wins (see Realms).`));
      }
    } else {
      out.push(note(realm.status.reason, realm.status.phase === 'won' ? 'good' : 'warning'));
    }
    if (inPeace(realm, tick)) {
      const days = Math.ceil((realm.settings.peaceDays * 24 - tick) / 24);
      out.push(note(`The lords keep the peace for ${days} more ${days === 1 ? 'day' : 'days'}. Free villages (grey) can be taken at any time.`, 'good'));
    }
    const list = el('div', 'list');
    for (const s of mine) list.append(this.settlementRow(s));
    out.push(section(`Settlements (${mine.length})`, mine.length ? list : note('You have no settlements left.', 'warning')));
    if (armies.length) {
      const al = el('div', 'list');
      for (const a of armies) al.append(this.armyRow(a));
      out.push(section(`In the field (${armies.length})`, al));
    } else {
      out.push(section('In the field', note('No armies out. Recruit soldiers in a settlement, then march them out from its Army tab.')));
    }
    out.push(this.tradeSection());
    out.push(note('Click a settlement or army on the map to give orders. Right-click sends the selected army.'));
    return out;
  }

  private settlementRow(s: Settlement): HTMLElement {
    const size = SETTLEMENT_SIZES[sizeIndexForPop(s.pop)].name;
    const busy: string[] = [];
    if (s.buildings.some((b) => b.work > 0)) busy.push('building');
    if (s.training.length) busy.push('training');
    if (s.starving) busy.push('starving');
    const capital = this.realm.lords[s.owner].capital === s.id;
    const row = el(
      'button',
      'list-row',
      el('span', 'row-main', `${s.name}${capital ? ' ♛' : ''}`),
      el('span', 'row-detail', `${size} · ${fmt(s.pop)} people · ${fmt(troopCount(s.garrison))} soldiers${busy.length ? ` · ${busy.join(', ')}` : ''}`),
    );
    row.type = 'button';
    row.dataset.k = `row-s${s.id}`;
    row.addEventListener('click', () => this.host.select({ kind: 'settlement', id: s.id }, true));
    return row;
  }

  private armyRow(a: Army): HTMLElement {
    const label = a.settlers > 0 ? `Settlers (${a.settlers})` : `Army of ${fmt(troopCount(a.troops))}`;
    const row = el('button', 'list-row', el('span', 'row-main', label), el('span', 'row-detail', this.armyStatus(a)));
    row.type = 'button';
    row.dataset.k = `row-a${a.id}`;
    row.addEventListener('click', () => this.host.select({ kind: 'army', id: a.id }, true));
    return row;
  }

  private armyStatus(a: Army): string {
    const { realm, world } = this;
    if (!a.path.length) return `Standing at ${placeName(realm, world, a.tile)}`;
    const dest = a.path[a.path.length - 1];
    const s = settlementAt(realm, dest);
    const verb = a.settlers > 0 ? 'Going to settle' : s && s.owner !== a.owner ? 'Marching on' : 'Marching to';
    return `${verb} ${placeName(realm, world, dest)}, ${timeLeft(armyHoursLeft(realm, world, a))}`;
  }

  private tradeSection(only?: Settlement): HTMLElement {
    const { realm } = this;
    const lord = realm.lords[PLAYER_ID];
    const mine = settlementsOf(realm, PLAYER_ID);
    const hasMarket = mine.some((s) => s.buildings.some((b) => b.type === 'market' && b.level > 0));
    if (!hasMarket) {
      if (only) return el('span');
      return section('Market', note('Build a market in one of your settlements to buy and sell food, wood and stone for gold.'));
    }
    const units = this.lots * TRADE_LOT;
    const buy = Math.round(units * MARKET_BUY_PRICE);
    const sell = Math.round(units * MARKET_SELL_PRICE);
    const cap = storageCap(mine.length);
    const rows = el('div', 'trade');
    for (const r of ['food', 'wood', 'stone'] as const) {
      const name = RESOURCE_INFO[r].name.toLowerCase();
      rows.append(
        el(
          'div',
          'trade-row',
          el('span', 'trade-name', swatch(RESOURCE_INFO[r].color, 'res-dot'), RESOURCE_INFO[r].name, el('span', 'muted', ` ${fmt(lord.res[r])}`)),
          act(`buy-${r}`, `Buy ${units}`, () => this.run({ type: 'trade', lord: PLAYER_ID, resource: r, lots: this.lots }), {
            title: `Buy ${units} ${name} for ${buy} gold`,
            blocked: lord.res.gold < buy ? `Buying ${units} ${name} costs ${buy} gold.` : lord.res[r] + units > cap ? `Your stores hold at most ${fmt(cap)} ${name}.` : null,
          }),
          act(`sell-${r}`, `Sell ${units}`, () => this.run({ type: 'trade', lord: PLAYER_ID, resource: r, lots: -this.lots }), {
            title: `Sell ${units} ${name} for ${sell} gold`,
            blocked: lord.res[r] < units ? `You do not have ${units} ${name} to sell.` : null,
          }),
        ),
      );
    }
    return section(
      'Market',
      el('div', 'row-line', stepper('lots', this.lots, 1, 20, (v) => {
        this.lots = v;
        this.host.changed();
      }, `× ${TRADE_LOT}`)),
      note(`Buy ${units} for ${buy} gold, or sell ${units} for ${sell} gold.`),
      rows,
    );
  }

  // ---------- your settlement ----------

  private ownSettlement(s: Settlement): Node[] {
    const size = sizeIndexForPop(s.pop);
    const capital = this.realm.lords[PLAYER_ID].capital === s.id;
    const out = this.header(`${s.name}${capital ? ' ♛' : ''}`, `${SETTLEMENT_SIZES[size].name} · ${fmt(s.pop)} people${capital ? ' · your capital' : ''}`, this.realm.lords[s.owner].color);
    const tabs = el('div', 'tabs');
    tabs.setAttribute('role', 'tablist');
    const names: [SettlementTab, string][] = [
      ['town', 'Town'],
      ['build', 'Build'],
      ['army', 'Army'],
    ];
    for (const [key, label] of names) {
      const b = act(`tab-${key}`, label, () => {
        this.tab = key;
        this.host.changed();
      }, { small: true });
      b.classList.add('tab');
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', String(this.tab === key));
      if (this.tab === key) b.classList.add('is-active');
      tabs.append(b);
    }
    out.push(tabs);
    if (this.tab === 'town') out.push(...this.townTab(s));
    else if (this.tab === 'build') out.push(...this.buildTab(s));
    else out.push(...this.armyTab(s));
    return out;
  }

  private townTab(s: Settlement): Node[] {
    const { realm, world } = this;
    const e = settlementEconomy(realm, world, s);
    const next = SETTLEMENT_SIZES[e.size + 1];
    let growth: string;
    if (s.starving) growth = 'Starving: people are leaving';
    else if (e.growth > 0.05) growth = `+${fmt1(e.growth)} people a day`;
    else if (e.growth < -0.05) growth = `${fmt1(e.growth)} a day: too little room`;
    else growth = 'No room to grow: build houses';
    const made = (['food', 'wood', 'stone', 'gold'] as const)
      .filter((k) => e.produced[k] > 0.05)
      .map((k) => `${fmt1(e.produced[k])} ${RESOURCE_INFO[k].name.toLowerCase()}`)
      .join(' · ');
    const defense = [`${fmt(troopCount(s.garrison))} soldiers`];
    if (wallLevel(s)) defense.push(`palisade level ${wallLevel(s)}`);
    const terrain = BIOMES[world.biome[s.tile]].defense;
    if (terrain) defense.push(`+${terrain}% from the land`);
    const out: Node[] = [
      facts([
        ['People', `${fmt(s.pop)} of ${fmt(e.housing)} room`],
        ['Growth', growth],
        ['Size', next ? `${SETTLEMENT_SIZES[e.size].name}; becomes a ${next.name.toLowerCase()} at ${next.minPop} people` : 'City, the largest size'],
        ['Work', e.jobs > 0 ? `${fmt(e.workforce)} workers for ${fmt(e.jobs)} jobs (${Math.round(e.staffing * 100)}%)` : `${fmt(e.workforce)} workers, no jobs yet`],
        ['Makes a day', made || 'nothing yet'],
        ['Costs a day', `${fmt1(e.eats)} food eaten · ${fmt1(e.upkeep)} gold upkeep`],
        ['Defense', defense.join(' · ')],
      ]),
    ];
    if (e.staffing < 0.8) out.push(note(`Short of workers: every building here works at ${Math.round(e.staffing * 100)}%. Houses let more people live here.`, 'warning'));
    if (s.starving) out.push(note('Your realm is out of food. Build farms or buy food at a market.', 'warning'));

    const list = el('div', 'list');
    const built = [...s.buildings].sort((a, b) => Number(buildingInfo(a.type).site === 'land') - Number(buildingInfo(b.type).site === 'land'));
    for (const b of built) list.append(this.buildingRow(s, b));
    out.push(section(`Buildings (${s.buildings.length})`, s.buildings.length ? list : note('Nothing built yet. See the Build tab.')));

    const staff = el('div', 'list');
    for (const prof of SETTLEMENT_STAFF) {
      const p = realm.people.find((q) => q.hired && q.owner === PLAYER_ID && q.profession === prof && q.post?.kind === 'settlement' && q.post.id === s.id);
      staff.append(
        el(
          'div',
          'staff-row',
          el('span', 'row-main', PROFESSIONS[prof].name),
          el('span', 'row-detail', p ? `${p.name} · skill ${p.skill} · ${TRAITS[p.trait].name.toLowerCase()}` : 'nobody'),
        ),
      );
    }
    out.push(section('Staff', staff, el('div', 'row-line', act('court', 'Court…', () => this.host.openCourt(), { title: 'Hire staff and choose where they work (C)' }))));
    if (s.buildings.some((b) => b.type === 'market' && b.level > 0)) out.push(this.tradeSection(s));
    return out;
  }

  private buildingRow(s: Settlement, b: BuildingSlot): HTMLElement {
    const { realm, world } = this;
    const lord = realm.lords[PLAYER_ID];
    const info = buildingInfo(b.type);
    const name = el('span', 'row-main', `${info.name}${b.level ? ` · level ${b.level}` : ''}`);
    const where = info.site === 'land' ? BIOMES[world.biome[b.tile]].name.toLowerCase() : 'in town';
    const row = el('div', 'building-row');
    const head = el('div', 'row-line', name, el('span', 'row-detail', where));
    if (info.site === 'land') {
      const show = act(`show-${b.tile}`, 'Show', () => this.host.select({ kind: 'tile', tile: b.tile }, true), { kind: 'quiet', title: 'Show this tile' });
      head.append(show);
    }
    row.append(head);
    if (b.work > 0) {
      const crews = SETTLEMENT_SIZES[sizeIndexForPop(s.pop)].crews;
      const order = s.buildings.filter((x) => x.work > 0).indexOf(b);
      const rate = 1 + 0.2 * staffSkill(realm, 'settlement', s.id, 'builder');
      row.append(note(order >= crews ? 'Waiting for builders' : `${b.level === 0 ? 'Being built' : `Upgrading to level ${b.level + 1}`}, ${timeLeft(b.work / rate)}`, 'good'));
    } else if (b.level >= 3) {
      row.append(note('Highest level'));
    } else {
      const max = maxLevelFor(sizeIndexForPop(s.pop));
      const cost = buildingCost(b.type, b.level + 1);
      const blocked =
        b.level >= max
          ? `${s.name} must grow into a ${SETTLEMENT_SIZES[b.level].name.toLowerCase()} before this can reach level ${b.level + 1}.`
          : !canAfford(lord.res, cost)
            ? `To upgrade you need ${missingFor(lord.res, cost)}.`
            : null;
      row.append(
        el(
          'div',
          'row-line',
          costView(cost, lord.res),
          act(`up-${b.type}-${b.tile}`, `Level ${b.level + 1}`, () => this.run({ type: 'upgrade', lord: PLAYER_ID, settlement: s.id, building: b.type, tile: b.tile }), {
            blocked,
            title: `Upgrade: ${info.perLevel} per level`,
          }),
        ),
      );
    }
    return row;
  }

  private buildTab(s: Settlement): Node[] {
    const { realm, world } = this;
    const lord = realm.lords[PLAYER_ID];
    const size = sizeIndexForPop(s.pop);
    const used = s.buildings.filter((b) => buildingInfo(b.type).site === 'town').length;
    const slots = SETTLEMENT_SIZES[size].townSlots;
    const out: Node[] = [];

    const town = el('div', 'list');
    for (const key of TOWN_KEYS) {
      if (s.buildings.some((b) => b.type === key)) continue;
      const info = buildingInfo(key);
      const cost = buildingCost(key, 1);
      const problem = buildProblem(realm, world, s, key, s.tile);
      town.append(
        el(
          'div',
          'building-row',
          el('div', 'row-line', el('span', 'row-main', info.name), act(`b-${key}`, 'Build', () => this.run({ type: 'build', lord: PLAYER_ID, settlement: s.id, building: key, tile: s.tile }), {
            blocked: problem ?? (!canAfford(lord.res, cost) ? `To build it you need ${missingFor(lord.res, cost)}.` : null),
            title: `${info.summary} Each level: ${info.perLevel}.`,
          })),
          el('p', 'muted small', info.summary),
          costView(cost, lord.res),
        ),
      );
    }
    out.push(section(`In town · ${used} of ${slots} slots used`, town.childElementCount ? town : note('Every town building is already here.')));

    const free = s.tiles.filter((t) => t !== s.tile && !realm.landBuildings.has(t)).length;
    const land = el('div', 'list');
    for (const key of LAND_KEYS) {
      const info = buildingInfo(key);
      const cost = buildingCost(key, 1);
      const best = bestTileFor(realm, world, s, key);
      const text = best >= 0 ? `Best spot: ${landYield(world, key, best).text}.` : `No free tile here fits. ${landRequirement(key)}`;
      land.append(
        el(
          'div',
          'building-row',
          el('div', 'row-line', el('span', 'row-main', info.name), act(`p-${key}`, 'Choose spot', () => this.host.startPlace(s.id, key), {
            blocked: best < 0 ? text : !canAfford(lord.res, cost) ? `To build it you need ${missingFor(lord.res, cost)}.` : null,
            title: `${info.summary} Then click a tile of ${s.name}'s land.`,
          })),
          el('p', 'muted small', `${info.summary} ${text}`),
          costView(cost, lord.res),
        ),
      );
    }
    out.push(section(`On the land · ${free} free ${free === 1 ? 'tile' : 'tiles'}`, land));

    const blocked =
      s.pop < FOUND_MIN_POP
        ? `${s.name} needs ${FOUND_MIN_POP} people before it can send ${SETTLERS} settlers.`
        : !canAfford(lord.res, FOUND_COST)
          ? `Settlers need ${missingFor(lord.res, FOUND_COST)}.`
          : null;
    out.push(
      section(
        'New settlement',
        el('p', 'muted small', `Send ${SETTLERS} people to found a settlement at least ${FOUND_MIN_DISTANCE} tiles from any other and at most ${FOUND_MAX_DISTANCE} from ${s.name}.`),
        el('div', 'row-line', costView(FOUND_COST, lord.res), act('found', 'Choose a place', () => this.host.startFound(s.id), { blocked, kind: 'primary' })),
      ),
    );
    return out;
  }

  private armyTab(s: Settlement): Node[] {
    const { realm, world } = this;
    const lord = realm.lords[PLAYER_ID];
    const out: Node[] = [];
    out.push(section('Garrison', troopTable(s.garrison), note(`Defense strength about ${fmt(defenseStrength(realm, world, s))}, with walls and land counted.`)));

    const companies = this.companies;
    const people = companies * COMPANY;
    const units = el('div', 'list');
    for (let k = 0; k < 3; k++) {
      const u = UNITS[k];
      const cost = scaleCost(u.cost, companies);
      const has = s.buildings.some((b) => b.type === u.building && b.level > 0);
      const blocked = !has
        ? `${u.name} train at a ${buildingInfo(u.building).name.toLowerCase()}, and ${s.name} has none ready. Build one in the Build tab.`
        : s.training.length >= 5
          ? 'The training queue is full.'
          : s.pop - people < MIN_POP_LEFT
            ? `${s.name} cannot spare ${people} people: it keeps at least ${MIN_POP_LEFT}.`
            : !canAfford(lord.res, cost)
              ? `To recruit them you need ${missingFor(lord.res, cost)}.`
              : null;
      const counters = UNITS[UNIT_KEYS.indexOf(u.strongAgainst)].plural;
      units.append(
        el(
          'div',
          'building-row',
          el('div', 'row-line', el('span', 'row-main', u.name), act(`r-${k}`, `Recruit ${people}`, () => this.run({ type: 'recruit', lord: PLAYER_ID, settlement: s.id, unit: u.key, companies }), { blocked, title: u.description })),
          el('p', 'muted small', `Attack ${u.attack} · defense ${u.defense} · strong against ${counters} · ${timeLeft(u.trainHours * companies).replace('about ', '')} to train`),
          costView(cost, lord.res),
        ),
      );
    }
    out.push(
      section(
        'Recruit',
        el('div', 'row-line', stepper('co', companies, 1, 5, (v) => {
          this.companies = v;
          this.host.changed();
        }, companies === 1 ? 'company' : 'companies')),
        note(`A company is ${COMPANY} soldiers, taken from the people of ${s.name}.`),
        units,
      ),
    );

    if (s.training.length) {
      const list = el('div', 'list');
      s.training.forEach((o, idx) => {
        const u = UNITS[o.unit];
        const building = s.buildings.find((b) => b.type === u.building && b.level > 0);
        const rate = building ? 1 + 0.25 * (building.level - 1) : 1;
        list.append(el('div', 'staff-row', el('span', 'row-main', `${o.companies * COMPANY} ${u.plural}`), el('span', 'row-detail', idx === 0 ? timeLeft(o.hours / rate) : 'waiting')));
      });
      out.push(section('Training', list));
    }

    if (troopCount(s.garrison) > 0) {
      const troops: Troops = [0, 0, 0];
      const inputs = el('div', 'form-grid');
      for (let k = 0; k < 3; k++) {
        if (s.garrison[k] <= 0) continue;
        const key = `${s.id}:${k}`;
        const v = Math.min(s.garrison[k], this.formDraft.get(key) ?? s.garrison[k]);
        troops[k] = v;
        inputs.append(
          el('label', 'form-label', UNITS[k].name, el('span', 'muted', ` (${s.garrison[k]})`)),
          numberInput(`f${k}`, v, s.garrison[k], (x) => this.formDraft.set(key, x), `${UNITS[k].name} to march out`),
        );
      }
      const march = () => {
        const chosen: Troops = [0, 0, 0];
        for (let k = 0; k < 3; k++) chosen[k] = Math.min(s.garrison[k], this.formDraft.get(`${s.id}:${k}`) ?? s.garrison[k]);
        const r = this.run({ type: 'formArmy', lord: PLAYER_ID, settlement: s.id, troops: chosen });
        if (r.ok && r.id !== undefined) {
          for (let k = 0; k < 3; k++) this.formDraft.delete(`${s.id}:${k}`);
          this.host.select({ kind: 'army', id: r.id });
          this.host.startMove(r.id);
        }
      };
      out.push(
        section(
          'March out',
          note('Choose who leaves the garrison, then click where the army should go.'),
          inputs,
          el(
            'div',
            'row-line',
            act('form-all', 'All', () => {
              for (let k = 0; k < 3; k++) this.formDraft.set(`${s.id}:${k}`, s.garrison[k]);
              this.host.changed();
            }, { kind: 'quiet' }),
            act('form', 'March out', march, { kind: 'primary', blocked: troopCount(troops) === 0 ? 'Choose some soldiers to march out.' : null, title: 'Form an army and choose where it goes' }),
          ),
        ),
      );
    }

    const here = armiesAt(realm, s.tile).filter((a) => a.owner === PLAYER_ID);
    if (here.length) {
      const list = el('div', 'list');
      for (const a of here) list.append(this.armyRow(a));
      out.push(section('Armies here', list));
    }
    return out;
  }

  // ---------- your army ----------

  private ownArmy(a: Army): Node[] {
    const { realm } = this;
    if (a.settlers > 0) {
      return [
        ...this.header('Settlers', `${a.settlers} people with carts and tools`, realm.lords[a.owner].color),
        note(this.armyStatus(a), 'good'),
        note('When they arrive they found a new settlement, if the place is still free.'),
      ];
    }
    const commander = realm.people.find((p) => p.hired && p.post?.kind === 'army' && p.post.id === a.id);
    const skill = staffSkill(realm, 'army', a.id, 'commander');
    const out = [...this.header(`Army of ${fmt(troopCount(a.troops))}`, this.armyStatus(a), realm.lords[a.owner].color)];
    out.push(troopTable(a.troops));
    out.push(
      facts([
        ['Strength', `about ${fmt(troopStrength(a.troops) * (1 + 0.06 * skill))}`],
        ['Speed', `about ${fmt1(armySpeed(realm, a) * 24)} open tiles a day`],
        ['Commander', commander ? `${commander.name} · skill ${commander.skill}` : 'none (hire one at court)'],
      ]),
    );
    const actions = el(
      'div',
      'row-line wrap',
      act('move', 'Move…', () => this.host.startMove(a.id), { kind: 'primary', title: 'Choose where to go (M), or right-click the map' }),
    );
    if (a.path.length) actions.append(act('stop', 'Stop', () => this.run({ type: 'stopArmy', lord: PLAYER_ID, army: a.id }), { title: 'Halt on the next tile' }));
    const s = settlementAt(realm, a.tile);
    const inOwn = s && s.owner === PLAYER_ID && !a.path.length;
    if (inOwn) {
      actions.append(
        act('station', `Join ${s!.name}'s garrison`, () => {
          const r = this.run({ type: 'stationArmy', lord: PLAYER_ID, army: a.id });
          if (r.ok) this.host.select({ kind: 'settlement', id: s!.id });
        }, { title: 'The soldiers stay to defend the settlement' }),
      );
    }
    out.push(actions);
    if (!a.path.length && !s) out.push(note('Soldiers in the field still eat. Station them in a settlement, or send them to fight.'));

    if (inOwn) {
      const inputs = el('div', 'form-grid');
      const leave: Troops = [0, 0, 0];
      for (let k = 0; k < 3; k++) {
        if (a.troops[k] <= 0) continue;
        const key = `${a.id}:${k}`;
        const v = Math.min(a.troops[k], this.leaveDraft.get(key) ?? 0);
        leave[k] = v;
        inputs.append(el('label', 'form-label', UNITS[k].name), numberInput(`l${k}`, v, a.troops[k], (x) => this.leaveDraft.set(key, x), `${UNITS[k].name} to leave behind`));
      }
      out.push(
        section(
          'Leave some behind',
          inputs,
          el('div', 'row-line', act('leave', 'Leave them', () => {
            const t: Troops = [0, 0, 0];
            for (let k = 0; k < 3; k++) t[k] = Math.min(a.troops[k], this.leaveDraft.get(`${a.id}:${k}`) ?? 0);
            const r = this.run({ type: 'dropTroops', lord: PLAYER_ID, army: a.id, troops: t });
            if (r.ok) for (let k = 0; k < 3; k++) this.leaveDraft.delete(`${a.id}:${k}`);
          }, { blocked: troopCount(leave) === 0 ? 'Choose some soldiers to leave in the garrison.' : null })),
        ),
      );
    }

    const others = armiesAt(realm, a.tile).filter((b) => b !== a && b.owner === PLAYER_ID && b.settlers === 0);
    if (others.length) {
      const list = el('div', 'list');
      for (const b of others) {
        list.append(
          el('div', 'staff-row', el('span', 'row-main', `Army of ${fmt(troopCount(b.troops))}`), act(`join-${b.id}`, 'Join it', () => {
            const r = this.run({ type: 'mergeArmies', lord: PLAYER_ID, army: a.id, into: b.id });
            if (r.ok) this.host.select({ kind: 'army', id: b.id });
          })),
        );
      }
      out.push(section('Other armies here', list));
    }
    return out;
  }

  // ---------- other lords ----------

  private ownerLine(owner: number): string {
    const lord = this.realm.lords[owner];
    if (lord.kind === 'neutral') return 'Free village';
    const p = lord.personality ? PERSONALITIES[lord.personality] : null;
    return `${lord.name}${p ? ` · ${p.name.toLowerCase()}` : ''}${lord.alive ? '' : ' · fallen'}`;
  }

  /** Hours an army needs to reach a tile, or -1 if it cannot get there. */
  private travelHours(a: Army, to: number): number {
    const { realm, world } = this;
    if (realm.landmass[a.tile] !== realm.landmass[to]) return -1;
    const key = `${a.tile}>${to}`;
    let cost = this.routeCache.get(key);
    if (cost === undefined) {
      const path = findPath(world, a.tile, to);
      cost = path ? pathCost(world, path) : -1;
      if (this.routeCache.size > 400) this.routeCache.clear();
      this.routeCache.set(key, cost);
    }
    return cost < 0 ? -1 : Math.max(0, cost - a.progress) / armySpeed(realm, a);
  }

  private foreignSettlement(s: Settlement): Node[] {
    const { realm, world, tick } = this;
    const size = sizeIndexForPop(s.pop);
    const lord = realm.lords[s.owner];
    const out = this.header(s.name, `${SETTLEMENT_SIZES[size].name} · ${this.ownerLine(s.owner)}`, lord.color);
    const stationed: Troops = [s.garrison[0], s.garrison[1], s.garrison[2]];
    for (const a of armiesAt(realm, s.tile)) if (a.owner === s.owner) for (let k = 0; k < 3; k++) stationed[k] += a.troops[k];
    const def = defenseStrength(realm, world, s);
    out.push(
      facts([
        ['People', `about ${fmt(Math.round(s.pop / 5) * 5)}`],
        ['Walls', wallLevel(s) ? `Palisade level ${wallLevel(s)}` : 'None'],
        ['Defense bonus', `+${Math.round(settlementDefense(world, s) * 100)}% (land and walls)`],
        ['Strength', `about ${fmt(def)}`],
      ]),
    );
    out.push(section('Defenders', troopTable(stationed)));
    const atWar = hostile(realm, PLAYER_ID, s.owner, tick);
    if (!atWar) {
      out.push(note(`The peace holds until day ${realm.settings.peaceDays + 1}. You cannot attack ${s.name} before then.`, 'warning'));
    } else if (lord.kind === 'neutral') {
      out.push(note('Free villages belong to no lord. Take it to add its land and people to your realm.'));
    }
    const mine = armiesOf(realm, PLAYER_ID).filter((a) => a.settlers === 0);
    const list = el('div', 'list');
    for (const a of mine) {
      const commander = staffSkill(realm, 'army', a.id, 'commander');
      const strength = troopStrength(a.troops) * (1 + 0.06 * commander);
      const hours = a.tile === s.tile ? 0 : this.travelHours(a, s.tile);
      const odds = oddsText(strength, def);
      list.append(
        el(
          'div',
          'building-row',
          el(
            'div',
            'row-line',
            el('span', 'row-main', `Army of ${fmt(troopCount(a.troops))}`),
            el('span', 'row-detail', hours < 0 ? 'no land route' : `${timeLeft(hours)} away`),
            act(`atk-${a.id}`, 'Attack', () => {
              const r = this.run({ type: 'moveArmy', lord: PLAYER_ID, army: a.id, target: s.tile });
              if (r.ok) this.host.select({ kind: 'army', id: a.id });
            }, {
              kind: 'primary',
              blocked: !atWar ? `The peace holds until day ${realm.settings.peaceDays + 1}.` : hours < 0 ? 'That army has no land route there.' : null,
            }),
          ),
          el('p', `small ${odds.kind}`, `Strength ${fmt(strength)} against ${fmt(def)}. ${odds.text}`),
        ),
      );
    }
    out.push(section('Attack', mine.length ? list : note('You have no army in the field. March one out from the Army tab of your settlement.')));
    return out;
  }

  private foreignArmy(a: Army): Node[] {
    const { realm } = this;
    const lord = realm.lords[a.owner];
    if (a.settlers > 0) {
      return [...this.header('Settlers', `${a.settlers} people · ${this.ownerLine(a.owner)}`, lord.color), note(this.armyStatus(a)), note('Any soldiers at war with them can scatter settlers on the road.')];
    }
    const out = this.header(`Army of ${fmt(troopCount(a.troops))}`, this.ownerLine(a.owner), lord.color);
    out.push(note(this.armyStatus(a)));
    out.push(troopTable(a.troops));
    const skill = staffSkill(realm, 'army', a.id, 'commander');
    out.push(facts([['Strength', `about ${fmt(troopStrength(a.troops) * (1 + 0.06 * skill))}`]]));
    if (!hostile(realm, PLAYER_ID, a.owner, this.tick)) out.push(note(`The peace holds until day ${realm.settings.peaceDays + 1}.`, 'good'));
    else out.push(note('To fight it, select one of your armies and right-click this army’s tile.'));
    return out;
  }

  // ---------- a tile ----------

  private tileView(t: number): Node[] {
    const { realm, world } = this;
    const lordRes = realm.lords[PLAYER_ID].res;
    const b = BIOMES[world.biome[t]];
    const out = this.header(b.name, placeName(realm, world, t), tileColor(world, t, 'terrain'));
    const rows: [string, string][] = [];
    const prov = world.province[t];
    if (prov >= 0) rows.push(['Province', world.provinces[prov].name]);
    if (!b.water) {
      rows.push(['Fertility', `${world.fertility[t]} / 100`]);
      if (world.river[t]) rows.push(['Water', ['', 'Stream', 'River', 'Great river'][world.river[t]]]);
      rows.push(['Movement', `${b.moveCost}x cost`]);
      if (b.defense) rows.push(['Defense', `+${b.defense}%`]);
    }
    const dep = world.deposit[t];
    if (dep) rows.push(['Deposit', `${DEPOSITS[dep].name} (${['', 'small', 'good', 'rich'][world.richness[t]]})`]);
    const ownerId = realm.tileOwner[t];
    const s = ownerId >= 0 ? realm.settlements[ownerId] : null;
    if (s) rows.push(['Land of', `${s.name} (${s.owner === PLAYER_ID ? 'yours' : this.ownerLine(s.owner)})`]);
    const built = realm.landBuildings.get(t);
    if (built) rows.push(['Built', `${buildingInfo(built.slot.type).name}${built.slot.level ? `, level ${built.slot.level}` : ', being built'}`]);
    out.push(facts(rows));
    if (b.water) {
      out.push(note('Armies cannot cross water yet. Ships come in a later phase.'));
      return out;
    }

    if (s && s.owner === PLAYER_ID && t !== s.tile) {
      if (built) {
        out.push(section('Building', this.buildingRow(s, built.slot)));
      } else {
        const list = el('div', 'list');
        for (const key of LAND_KEYS) {
          const info = buildingInfo(key);
          const cost = buildingCost(key, 1);
          const y = landYield(world, key, t);
          const problem = buildProblem(realm, world, s, key, t);
          list.append(
            el(
              'div',
              'building-row',
              el('div', 'row-line', el('span', 'row-main', info.name), act(`bt-${key}`, 'Build here', () => this.run({ type: 'build', lord: PLAYER_ID, settlement: s.id, building: key, tile: t }), {
                blocked: problem ?? (!canAfford(lordRes, cost) ? `To build it you need ${missingFor(lordRes, cost)}.` : null),
              })),
              el('p', `small ${y.ok ? 'muted' : 'warning'}`, y.text),
              costView(cost, lordRes),
            ),
          );
        }
        out.push(section(`Build on this tile`, list));
      }
    } else if (!s || s.owner !== PLAYER_ID) {
      const problem = foundProblem(realm, world, PLAYER_ID, t);
      const sources = settlementsOf(realm, PLAYER_ID)
        .filter((x) => world.grid.distance(x.tile, t) <= FOUND_MAX_DISTANCE)
        .sort((x, y) => Number(y.pop >= FOUND_MIN_POP) - Number(x.pop >= FOUND_MIN_POP) || world.grid.distance(x.tile, t) - world.grid.distance(y.tile, t));
      const src = sources[0];
      const blocked =
        problem ??
        (!src
          ? `None of your settlements is within ${FOUND_MAX_DISTANCE} tiles.`
          : src.pop < FOUND_MIN_POP
            ? `${src.name} needs ${FOUND_MIN_POP} people before it can send settlers.`
            : !canAfford(lordRes, FOUND_COST)
              ? `Settlers need ${missingFor(lordRes, FOUND_COST)}.`
              : null);
      out.push(
        section(
          'Settle here',
          el('p', 'muted small', src ? `Send ${SETTLERS} settlers from ${src.name}.` : `Settlers travel at most ${FOUND_MAX_DISTANCE} tiles.`),
          el('div', 'row-line', costView(FOUND_COST, lordRes), act('found-here', 'Send settlers', () => {
            const r = this.run({ type: 'found', lord: PLAYER_ID, settlement: src!.id, target: t });
            if (r.ok && r.id !== undefined) this.host.select({ kind: 'army', id: r.id });
          }, { blocked, kind: 'primary' })),
        ),
      );
    }
    return out;
  }
}
