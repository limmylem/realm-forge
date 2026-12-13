import { UNITS, UNIT_KEYS, type Troops } from '../../content/units';
import type { Rng } from '../rng';

/**
 * Automatic battles. A volley of arrows opens the fight, then the lines
 * meet for up to eight rounds. Each unit hits hardest against the unit it
 * counters. A side breaks when it has lost too much; the winner's horsemen
 * then chase the beaten side.
 */

export interface BattleSide {
  troops: Troops;
  /** Effective skill of the commander, 0 for none. */
  commander: number;
  brave: boolean;
  /** Extra toughness from terrain and walls, e.g. 0.5 for +50%. */
  defense: number;
  /** Fighting behind walls: holds out longer before breaking. */
  walls: boolean;
}

export interface BattleResult {
  attacker: Troops;
  defender: Troops;
  winner: 'attacker' | 'defender';
  rounds: number;
  notes: string[];
}

const MAX_ROUNDS = 8;
/** Scales damage so a battle between equals lasts several rounds. */
const PACE = 0.45;

function hpTotal(t: readonly number[]): number {
  let s = 0;
  for (let k = 0; k < 3; k++) s += t[k] * UNITS[k].hp;
  return s;
}

function count(t: readonly number[]): number {
  return t[0] + t[1] + t[2];
}

/** Casualties side `to` suffers from side `from` in one round. */
function losses(from: number[], fromSide: BattleSide, to: number[], toSide: BattleSide, volley: boolean, rng: Rng): number[] {
  const out = [0, 0, 0];
  const total = count(to);
  if (total <= 0) return out;
  const atkMult = 1 + 0.06 * fromSide.commander;
  const defMult = (1 + toSide.defense) * (1 + 0.06 * toSide.commander);
  const dmg = [0, 0, 0];
  for (let t = 0; t < 3; t++) {
    if (from[t] <= 0) continue;
    const u = UNITS[t];
    if (volley && !u.ranged) continue;
    const shooting = u.ranged && !volley ? 0.6 : 1;
    const power = from[t] * u.attack * shooting * atkMult * rng.range(0.85, 1.15);
    const counters = UNIT_KEYS.indexOf(u.strongAgainst);
    for (let v = 0; v < 3; v++) {
      if (to[v] <= 0) continue;
      dmg[v] += power * (to[v] / total) * (v === counters ? u.counterBonus : 1);
    }
  }
  for (let v = 0; v < 3; v++) {
    const u = UNITS[v];
    const tough = u.hp * (1 + u.defense * 0.15) * defMult;
    out[v] = Math.min(to[v], (dmg[v] * PACE) / tough);
  }
  return out;
}

export function fight(att: BattleSide, def: BattleSide, rng: Rng): BattleResult {
  const a = [...att.troops];
  const d = [...def.troops];
  const notes: string[] = [];
  const startA = hpTotal(a);
  const startD = hpTotal(d);
  const breakA = att.brave ? 0.3 : 0.4;
  const breakD = (def.walls ? 0.25 : 0.4) - (def.brave ? 0.1 : 0);
  let rounds = 0;
  let winner: 'attacker' | 'defender' | null = null;

  if (startD <= 0) return { attacker: [...att.troops], defender: [0, 0, 0], winner: 'attacker', rounds: 0, notes: ['The defenders had no soldiers.'] };
  if (startA <= 0) return { attacker: [0, 0, 0], defender: [...def.troops], winner: 'defender', rounds: 0, notes: [] };

  for (let round = 0; round <= MAX_ROUNDS; round++) {
    const volley = round === 0;
    const lossD = losses(a, att, d, def, volley, rng);
    const lossA = losses(d, def, a, att, volley, rng);
    for (let k = 0; k < 3; k++) {
      a[k] = Math.max(0, a[k] - lossA[k]);
      d[k] = Math.max(0, d[k] - lossD[k]);
    }
    if (!volley) rounds++;
    if (volley && (a[1] > 0 || d[1] > 0)) notes.push('Archers opened the battle with a volley.');
    const ra = hpTotal(a) / startA;
    const rd = hpTotal(d) / startD;
    const aBroken = ra < breakA || count(a) < 0.5;
    const dBroken = rd < breakD || count(d) < 0.5;
    if (aBroken || dBroken) {
      if (aBroken && dBroken) winner = ra >= rd ? 'attacker' : 'defender';
      else winner = aBroken ? 'defender' : 'attacker';
      break;
    }
  }
  if (!winner) {
    // Nobody broke: the defenders hold unless they suffered clearly worse.
    const ra = hpTotal(a) / startA;
    const rd = hpTotal(d) / startD;
    winner = rd < ra - 0.1 ? 'attacker' : 'defender';
    notes.push(winner === 'defender' ? 'The attack stalled and the attackers fell back.' : 'The defenders gave way after a long fight.');
  }

  // The beaten side flees; the winner's horsemen ride them down.
  const loser = winner === 'attacker' ? d : a;
  const victor = winner === 'attacker' ? a : d;
  const chase = Math.min(0.4, 0.1 + 0.3 * (victor[2] / (count(loser) + 1)));
  if (victor[2] > 0 && count(loser) > 0) notes.push('Horsemen chased down the fleeing soldiers.');
  for (let k = 0; k < 3; k++) loser[k] *= 1 - chase;

  return {
    attacker: a.map((x) => Math.round(x)) as Troops,
    defender: d.map((x) => Math.round(x)) as Troops,
    winner,
    rounds,
    notes,
  };
}
