import { PLAYER } from '../../content/lords';
import { troopCount } from '../../content/units';
import { DAYS_PER_YEAR } from '../time';
import { addEvent } from './events';
import type { RealmState } from './state';

/** Settlements a lord must hold to win by domination. */
export function dominationTarget(realm: RealmState): number {
  return Math.ceil(realm.settlements.length * realm.settings.victoryShare);
}

/**
 * Ends the game when you win or lose. You win by holding most of the
 * settlements or by outlasting every rival; you lose when your last
 * settlement falls or a rival dominates the land.
 */
export function checkVictory(realm: RealmState, tick: number): void {
  if (realm.status.phase !== 'playing') return;
  const player = realm.lords[PLAYER];
  const end = (phase: 'won' | 'lost', winner: number, reason: string) => {
    realm.status = { phase, winner, tick, reason };
    addEvent(realm, tick, 'end', reason, [PLAYER]);
  };
  if (!player.alive) {
    end('lost', -1, 'Your last settlement has fallen. Your realm is no more.');
    return;
  }
  const rivals = realm.lords.filter((l) => l.kind === 'bot' && l.alive);
  if (rivals.length === 0) {
    end('won', PLAYER, 'Every rival lord has been defeated. The land is yours.');
    return;
  }
  const need = dominationTarget(realm);
  const total = realm.settlements.length;
  const limit = realm.settings.dayLimit;
  if (limit > 0 && tick >= limit * 24) {
    const years = Math.max(1, Math.round(limit / DAYS_PER_YEAR));
    const passed = years === 1 ? 'A year has passed' : `${years} years have passed`;
    const best = realm.lords
      .filter((l) => l.kind !== 'neutral' && l.alive)
      .sort((a, b) => lordScore(realm, b.id) - lordScore(realm, a.id))[0];
    const held = realm.settlements.filter((s) => s.owner === best.id).length;
    if (best.id === PLAYER) end('won', PLAYER, `${passed} and nobody rules the whole land, but with ${held} settlements you are its greatest lord.`);
    else end('lost', best.id, `${passed}. ${best.name} is the greatest lord in the land, with ${held} settlements.`);
    return;
  }
  for (const lord of realm.lords) {
    if (lord.kind === 'neutral' || !lord.alive) continue;
    const held = realm.settlements.filter((s) => s.owner === lord.id).length;
    if (held >= need) {
      if (lord.id === PLAYER) end('won', PLAYER, `You hold ${held} of the ${total} settlements. The land is yours.`);
      else end('lost', lord.id, `${lord.name} holds ${held} of the ${total} settlements and rules the land.`);
      return;
    }
  }
}

/**
 * Score for the rankings table and the time limit: land counts most, then
 * people and soldiers. Gold counts a little, up to a point, so hoarding does
 * not win the game.
 */
export function lordScore(realm: RealmState, lordId: number): number {
  let score = 0;
  for (const s of realm.settlements) {
    if (s.owner !== lordId) continue;
    score += 100 + s.pop * 0.5 + troopCount(s.garrison) * 0.5;
  }
  for (const a of realm.armies) if (a.owner === lordId) score += troopCount(a.troops) * 0.5;
  score += Math.min(10_000, Math.max(0, realm.lords[lordId].res.gold)) / 50;
  return Math.round(score);
}
