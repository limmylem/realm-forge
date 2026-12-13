import type { EventKind, GameEvent, RealmState } from './state';

const MAX_EVENTS = 120;

/** Records something that happened, for the event log. */
export function addEvent(realm: RealmState, tick: number, kind: EventKind, text: string, lords: number[], tile = -1, report = -1): GameEvent {
  const e: GameEvent = { id: realm.nextId.event++, tick, kind, text, tile, lords, report };
  realm.events.push(e);
  if (realm.events.length > MAX_EVENTS) realm.events.splice(0, realm.events.length - MAX_EVENTS);
  return e;
}

/** Name of a lord for event text: "You" for the player. */
export function lordLabel(realm: RealmState, id: number): string {
  const l = realm.lords[id];
  if (!l) return 'Someone';
  if (l.kind === 'player') return 'You';
  if (l.kind === 'neutral') return 'Free folk';
  return l.name;
}
