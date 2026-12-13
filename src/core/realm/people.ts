import { buildingInfo } from '../../content/buildings';
import {
  FAMILY_NAMES,
  GIVEN_NAMES,
  HIRING_REFRESH_DAYS,
  MAX_CANDIDATES,
  PROFESSION_KEYS,
  SKILL_WEIGHTS,
  TRAIT_KEYS,
  baseWage,
  effectiveSkill,
  type ProfessionKey,
} from '../../content/people';
import type { Person, RealmState } from './state';

/** Effective skill of the staff member in a profession at a settlement or army, 0 if none. */
export function staffSkill(realm: RealmState, kind: 'settlement' | 'army', id: number, profession: ProfessionKey): number {
  for (const p of realm.people) {
    if (p.hired && p.profession === profession && p.post && p.post.kind === kind && p.post.id === id) {
      return effectiveSkill(p.skill, p.trait);
    }
  }
  return 0;
}

export function commanderOf(realm: RealmState, armyId: number): Person | undefined {
  return realm.people.find((p) => p.hired && p.post?.kind === 'army' && p.post.id === armyId);
}

/** Total tavern levels a lord owns; this sets how many candidates appear. */
export function tavernLevels(realm: RealmState, lord: number): { total: number; best: number } {
  let total = 0;
  let best = 0;
  for (const s of realm.settlements) {
    if (s.owner !== lord) continue;
    for (const b of s.buildings) {
      if (b.type === 'tavern' && b.level > 0) {
        total += b.level;
        best = Math.max(best, b.level);
      }
    }
  }
  return { total, best };
}

/** Replaces a lord's unhired candidates with a fresh group from the taverns. */
export function refreshCandidates(realm: RealmState, lord: number): void {
  realm.people = realm.people.filter((p) => p.hired || p.owner !== lord);
  const { total, best } = tavernLevels(realm, lord);
  const count = Math.min(MAX_CANDIDATES, total * 2);
  const rng = realm.rng;
  const weights = SKILL_WEIGHTS.map((w, k) => (k >= 2 ? w * (1 + 0.4 * Math.max(0, best - 1)) : w));
  for (let k = 0; k < count; k++) {
    const profession = PROFESSION_KEYS[k < PROFESSION_KEYS.length ? (k + rng.int(0, PROFESSION_KEYS.length)) % PROFESSION_KEYS.length : rng.int(0, PROFESSION_KEYS.length)];
    const skill = rng.weightedIndex(weights) + 1;
    const trait = TRAIT_KEYS[rng.int(0, TRAIT_KEYS.length)];
    realm.people.push({
      id: realm.nextId.person++,
      name: `${rng.pick(GIVEN_NAMES)} ${rng.pick(FAMILY_NAMES)}`,
      profession,
      skill,
      trait,
      wage: baseWage(skill, trait),
      owner: lord,
      hired: false,
      post: null,
    });
  }
}

/** True on the days a lord's hiring pool refreshes. */
export function isHiringDay(day: number, lord: number): boolean {
  return day % HIRING_REFRESH_DAYS === lord % HIRING_REFRESH_DAYS;
}

/** Removes staff posts that point at something the lord no longer has. */
export function unpostStaff(realm: RealmState, kind: 'settlement' | 'army', id: number): void {
  for (const p of realm.people) if (p.post && p.post.kind === kind && p.post.id === id) p.post = null;
}

export function buildingLabel(type: Parameters<typeof buildingInfo>[0]): string {
  return buildingInfo(type).name;
}
