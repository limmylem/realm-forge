import { tickToDate } from '../core/time';
import { PLAYER_ID, type EventKind, type GameEvent, type RealmState } from '../core/realm/state';
import { button, el } from './dom';

/** Events everyone hears about, whoever they concern. */
const PUBLIC: readonly EventKind[] = ['fell', 'peace', 'end'];

const ICONS: Record<EventKind, string> = {
  battle: '⚔',
  capture: '⚑',
  lost: '✖',
  found: '⌂',
  built: '▲',
  trained: '♞',
  grew: '✚',
  hired: '☺',
  warning: '!',
  fell: '☠',
  peace: '☮',
  end: '★',
  info: 'i',
};

export interface EventLogHandlers {
  onJump(tile: number): void;
  onReport(id: number): void;
}

/** The chronicle in the top right: what happened to you, newest first. Click an entry to see it. */
export class EventLog {
  readonly root: HTMLElement;
  private readonly list: HTMLElement;
  private readonly toggle: HTMLButtonElement;
  private readonly filterBtn: HTMLButtonElement;
  private lastId = -1;
  private lastCount = -1;
  private collapsed = false;
  private all = false;
  private seen = -1;

  constructor(private readonly handlers: EventLogHandlers) {
    this.list = el('ol', 'log-list');
    this.toggle = button('Hide', () => this.setCollapsed(!this.collapsed), 'btn btn-small btn-quiet', 'Show or hide the chronicle');
    this.filterBtn = button('Mine', () => {
      this.all = !this.all;
      this.filterBtn.textContent = this.all ? 'All' : 'Mine';
      this.filterBtn.title = this.all ? 'Showing what every lord did' : 'Showing what concerns you';
      this.lastId = -2;
    }, 'btn btn-small btn-quiet', 'Showing what concerns you');
    this.root = el('aside', 'panel event-log', el('div', 'log-head', el('h3', 'ps-title', 'Chronicle'), this.filterBtn, this.toggle), this.list);
    this.root.setAttribute('aria-label', 'Chronicle of events');
    if (window.innerWidth < 820) this.setCollapsed(true);
  }

  /** Forget what was shown, for a new or loaded game. */
  reset(realm: RealmState): void {
    this.lastId = -1;
    this.lastCount = -1;
    this.seen = realm.nextId.event - 1;
  }

  setCollapsed(collapsed: boolean): void {
    this.collapsed = collapsed;
    this.root.classList.toggle('is-collapsed', collapsed);
    this.toggle.textContent = collapsed ? 'Show' : 'Hide';
  }

  /** Returns the events that arrived since the last call, for toasts. */
  update(realm: RealmState): GameEvent[] {
    const newest = realm.nextId.event - 1;
    const fresh = realm.events.filter((e) => e.id > this.seen && this.relevant(e));
    this.seen = Math.max(this.seen, newest);
    if (newest === this.lastId && realm.events.length === this.lastCount) return fresh;
    this.lastId = newest;
    this.lastCount = realm.events.length;
    this.list.replaceChildren();
    const shown = realm.events.filter((e) => this.relevant(e)).slice(-40).reverse();
    for (const e of shown) this.list.append(this.item(realm, e, fresh.includes(e)));
    if (!shown.length) this.list.append(el('li', 'log-empty muted small', 'Nothing has happened yet.'));
    return fresh;
  }

  private relevant(e: GameEvent): boolean {
    return this.all || e.lords.includes(PLAYER_ID) || PUBLIC.includes(e.kind);
  }

  private item(realm: RealmState, e: GameEvent, fresh: boolean): HTMLElement {
    const d = tickToDate(e.tick);
    const mine = e.lords.includes(PLAYER_ID);
    const bad = mine && (e.kind === 'lost' || e.kind === 'warning' || (e.kind === 'capture' && e.lords[1] === PLAYER_ID) || (e.kind === 'fell' && e.lords[0] === PLAYER_ID));
    const good = mine && ((e.kind === 'capture' && e.lords[0] === PLAYER_ID) || e.kind === 'found' || e.kind === 'grew');
    const li = el('li', `log-item kind-${e.kind}${bad ? ' is-bad' : ''}${good ? ' is-good' : ''}${fresh ? ' is-fresh' : ''}`);
    const body = el('span', 'log-text', e.text);
    const when = el('span', 'log-when', `Day ${d.totalDays + 1}`);
    const icon = el('span', 'log-icon', ICONS[e.kind]);
    icon.setAttribute('aria-hidden', 'true');
    if (e.tile >= 0 || e.report >= 0) {
      const b = el('button', 'log-button', icon, el('span', 'log-main', when, body));
      b.type = 'button';
      b.title = e.report >= 0 && realm.reports.some((r) => r.id === e.report) ? 'Show the battle report' : 'Show on the map';
      b.addEventListener('click', () => {
        if (e.tile >= 0) this.handlers.onJump(e.tile);
        if (e.report >= 0) this.handlers.onReport(e.report);
      });
      li.append(b);
    } else {
      li.append(el('div', 'log-button is-static', icon, el('span', 'log-main', when, body)));
    }
    return li;
  }
}
