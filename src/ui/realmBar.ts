import { RESOURCE_INFO, RESOURCE_KEYS, type ResourceKey } from '../content/resources';
import { storageCap } from '../content/settlements';
import { troopCount } from '../content/units';
import type { World } from '../core/world/world';
import { lordLedger } from '../core/realm/economy';
import { PLAYER_ID, type RealmState } from '../core/realm/state';
import { dominationTarget } from '../core/realm/victory';
import { button, cssColor, el } from './dom';

function fmt(n: number): string {
  return Math.floor(n).toLocaleString();
}

function signed(n: number): string {
  const r = Math.round(n * 10) / 10;
  return `${r >= 0 ? '+' : '−'}${Math.abs(r).toLocaleString(undefined, { maximumFractionDigits: 1 })}`;
}

/** The strip under the top bar: your treasury, stores, people, soldiers and land. */
export class RealmBar {
  readonly root: HTMLElement;
  private readonly swatch = el('span', 'realm-swatch');
  private readonly name = el('span', 'realm-name');
  private readonly cells = new Map<ResourceKey, { value: HTMLElement; delta: HTMLElement; cell: HTMLElement }>();
  private readonly people = el('span', 'stat-value');
  private readonly soldiers = el('span', 'stat-value');
  private readonly land = el('span', 'stat-value');
  private readonly landCell: HTMLElement;
  private last = '';

  constructor(handlers: { onRealms(): void; onCourt(): void }) {
    const stats = el('div', 'realm-stats');
    for (const k of RESOURCE_KEYS) {
      const value = el('span', 'stat-value');
      const delta = el('span', 'stat-delta');
      const dot = el('span', 'res-dot');
      dot.style.background = cssColor(RESOURCE_INFO[k].color);
      const cell = el('div', 'stat', dot, el('span', 'stat-label res-label', RESOURCE_INFO[k].name), value, delta);
      cell.tabIndex = 0;
      this.cells.set(k, { value, delta, cell });
      stats.append(cell);
    }
    const peopleCell = el('div', 'stat', el('span', 'stat-label', 'People'), this.people);
    peopleCell.title = 'People living in your settlements. They work, pay taxes and become soldiers or settlers.';
    const soldiersCell = el('div', 'stat', el('span', 'stat-label', 'Soldiers'), this.soldiers);
    soldiersCell.title = 'Soldiers in garrisons and armies. Each eats food and costs gold every day.';
    this.landCell = el('div', 'stat', el('span', 'stat-label', 'Settlements'), this.land);
    stats.append(peopleCell, soldiersCell, this.landCell);
    this.root = el(
      'div',
      'realm-bar',
      el('div', 'realm-id', this.swatch, this.name),
      stats,
      el('div', 'realm-buttons', button('Realms', handlers.onRealms, 'btn', 'Rankings of all lords (R)'), button('Court', handlers.onCourt, 'btn', 'Hire and place staff (C)')),
    );
  }

  /** Cheap to call often: only touches the page when a number changed. */
  update(realm: RealmState, world: World): void {
    const lord = realm.lords[PLAYER_ID];
    const ledger = lordLedger(realm, world, PLAYER_ID);
    const mine = realm.settlements.filter((s) => s.owner === PLAYER_ID);
    let pop = 0;
    let soldiers = 0;
    for (const s of mine) {
      pop += s.pop;
      soldiers += troopCount(s.garrison);
    }
    for (const a of realm.armies) if (a.owner === PLAYER_ID) soldiers += troopCount(a.troops);
    const cap = storageCap(mine.length);
    const key = [
      lord.name,
      ...RESOURCE_KEYS.map((k) => `${Math.floor(lord.res[k])}:${(ledger.income[k] - ledger.spending[k]).toFixed(1)}`),
      Math.floor(pop),
      soldiers,
      mine.length,
      realm.settlements.length,
    ].join('|');
    if (key === this.last) return;
    this.last = key;
    this.swatch.style.background = cssColor(lord.color);
    this.name.textContent = lord.name === 'You' ? 'Your realm' : lord.name;
    for (const k of RESOURCE_KEYS) {
      const c = this.cells.get(k)!;
      const net = ledger.income[k] - ledger.spending[k];
      c.value.textContent = fmt(lord.res[k]);
      c.delta.textContent = signed(net);
      c.delta.className = `stat-delta ${net < -0.05 ? 'is-negative' : net > 0.05 ? 'is-positive' : ''}`;
      const full = k !== 'gold' && lord.res[k] >= cap - 1;
      c.cell.classList.toggle('is-full', full);
      c.cell.title =
        `${RESOURCE_INFO[k].name}: ${RESOURCE_INFO[k].hint}\n` +
        `Each day: ${fmt(ledger.income[k])} in, ${fmt(ledger.spending[k])} out.` +
        (k !== 'gold' ? `\nStorage holds ${fmt(cap)}${full ? ' and is full: the rest goes to waste.' : '.'}` : '');
    }
    this.people.textContent = fmt(pop);
    this.soldiers.textContent = fmt(soldiers);
    this.land.textContent = `${mine.length} of ${realm.settlements.length}`;
    this.landCell.title = `Hold ${dominationTarget(realm)} of the ${realm.settlements.length} settlements to win, or defeat every rival lord.`;
  }
}
