/**
 * Phase 1 "simple hiring": four professions found at taverns. Phase 3 grows
 * this to 30+ professions with skills, loyalty and a royal council.
 */
export const PROFESSION_KEYS = ['steward', 'commander', 'builder', 'collector'] as const;
export type ProfessionKey = (typeof PROFESSION_KEYS)[number];

export interface ProfessionInfo {
  key: ProfessionKey;
  name: string;
  place: 'settlement' | 'army';
  /** What one point of skill does. */
  perSkill: string;
  summary: string;
}

export const PROFESSIONS: Record<ProfessionKey, ProfessionInfo> = {
  steward: { key: 'steward', name: 'Steward', place: 'settlement', perSkill: '+6% food, wood and stone', summary: 'Runs a settlement so its farms, camps and quarries produce more.' },
  commander: { key: 'commander', name: 'Commander', place: 'army', perSkill: '+6% attack and defense, +3% speed', summary: 'Leads an army in battle.' },
  builder: { key: 'builder', name: 'Master builder', place: 'settlement', perSkill: '+20% building speed', summary: 'Gets buildings in a settlement finished sooner.' },
  collector: { key: 'collector', name: 'Tax collector', place: 'settlement', perSkill: '+8% taxes', summary: 'Collects more tax from a settlement.' },
};

export const TRAIT_KEYS = ['diligent', 'lazy', 'greedy', 'frugal', 'brave', 'steady'] as const;
export type TraitKey = (typeof TRAIT_KEYS)[number];

export const TRAITS: Record<TraitKey, { name: string; effect: string }> = {
  diligent: { name: 'Diligent', effect: 'Works as if one skill higher.' },
  lazy: { name: 'Lazy', effect: 'Works as if one skill lower.' },
  greedy: { name: 'Greedy', effect: 'Wants 50% more wages.' },
  frugal: { name: 'Frugal', effect: 'Asks 30% less wages.' },
  brave: { name: 'Brave', effect: 'As a commander, the army holds its nerve longer.' },
  steady: { name: 'Steady', effect: 'No surprises.' },
};

export const GIVEN_NAMES = [
  'Aelis', 'Bran', 'Cerys', 'Dunstan', 'Edda', 'Faramund', 'Gisla', 'Hadwin', 'Ida', 'Jory', 'Kenna', 'Leofric',
  'Maud', 'Nyle', 'Odo', 'Petra', 'Quill', 'Rhoswen', 'Sewell', 'Tilda', 'Ulf', 'Vela', 'Wystan', 'Yrsa',
  'Alban', 'Brisa', 'Corwin', 'Daria', 'Eamon', 'Fenna', 'Godric', 'Hesper', 'Ivo', 'Lark', 'Merrin', 'Orla',
];

export const FAMILY_NAMES = [
  'Ashby', 'Bellweather', 'Cooper', 'Fletcher', 'Mason', 'Thatcher', 'Wright', 'Hale', 'Marsh', 'Reed', 'Stone',
  'Brook', 'Hart', 'Fenwick', 'Larkin', 'Holt', 'Penrose', 'Tanner', 'Weaver', 'Underhill', 'Coldwell', 'Ravel',
];

/** Weights for skill 1 to 5 of a tavern candidate. */
export const SKILL_WEIGHTS = [30, 30, 22, 12, 6];
/** Days between refreshes of the hiring pool. */
export const HIRING_REFRESH_DAYS = 7;
export const MAX_CANDIDATES = 6;

export function baseWage(skill: number, trait: TraitKey): number {
  const base = 0.8 + skill * 0.7;
  const mult = trait === 'greedy' ? 1.5 : trait === 'frugal' ? 0.7 : 1;
  return Math.round(base * mult * 10) / 10;
}

/** Gold paid once when hiring. */
export function hireFee(wage: number): number {
  return Math.round(wage * 12);
}

export function effectiveSkill(skill: number, trait: TraitKey): number {
  if (trait === 'diligent') return skill + 1;
  if (trait === 'lazy') return Math.max(0, skill - 1);
  return skill;
}
