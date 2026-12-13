/** Lords: you, the bot lords, and the free villages that belong to nobody. */

export const NEUTRAL = 0;
export const PLAYER = 1;

export const PERSONALITY_KEYS = ['conqueror', 'builder', 'opportunist'] as const;
export type PersonalityKey = (typeof PERSONALITY_KEYS)[number];

export interface PersonalityInfo {
  name: string;
  summary: string;
  /** Share of population kept under arms. */
  armyShare: number;
  /** How much stronger than a target an army must be before it attacks. */
  attackRatio: number;
  /** Most settlements it wants to found by itself. */
  foundLimit: number;
  /** Order in which it adds town buildings. */
  townPlan: readonly string[];
  /** Unit mix it recruits: spearmen, archers, horsemen. */
  mix: readonly [number, number, number];
}

export const PERSONALITIES: Record<PersonalityKey, PersonalityInfo> = {
  conqueror: {
    name: 'Conqueror',
    summary: 'Keeps a big army and takes land by force.',
    armyShare: 0.42,
    attackRatio: 1.25,
    foundLimit: 2,
    townPlan: ['barracks', 'range', 'palisade', 'stables', 'market', 'tavern'],
    mix: [0.4, 0.3, 0.3],
  },
  builder: {
    name: 'Builder',
    summary: 'Grows towns and founds new ones; fights when it is clearly stronger.',
    armyShare: 0.26,
    attackRatio: 1.8,
    foundLimit: 5,
    townPlan: ['market', 'barracks', 'palisade', 'tavern', 'range', 'stables'],
    mix: [0.5, 0.35, 0.15],
  },
  opportunist: {
    name: 'Opportunist',
    summary: 'Balanced. Strikes whoever looks weakest.',
    armyShare: 0.34,
    attackRatio: 1.45,
    foundLimit: 3,
    townPlan: ['barracks', 'market', 'range', 'tavern', 'palisade', 'stables'],
    mix: [0.35, 0.35, 0.3],
  },
};

export const NEUTRAL_COLOR = 0x8b8478;
export const PLAYER_COLOR = 0x2f6fbd;
export const BOT_COLORS = [0xb8352a, 0x7e48aa, 0xd88a1a, 0x2f8f74, 0xc2417f, 0x5a6b1e];

export const LORD_NAMES = [
  'Aldric', 'Berengar', 'Cyneth', 'Dagrun', 'Edric', 'Freydis', 'Gwendal', 'Hrolf', 'Isolde', 'Jorund',
  'Kenric', 'Liora', 'Merek', 'Niamh', 'Osric', 'Rowena', 'Sigrid', 'Tamsin', 'Ulric', 'Wynna',
];

export const EPITHETS = ['the Bold', 'the Wise', 'Ironhand', 'the Fair', 'the Grim', 'Oakheart', 'the Red', 'the Patient', 'Longstride', 'the Stern'];

/** Default settings for a new game. */
export const DEFAULT_PEACE_DAYS = 30;
export const VICTORY_SHARE = 0.6;
/** Years after which the strongest lord wins if nobody has won before; 0 means no limit. */
export const DEFAULT_YEARS = 5;
export const BOT_COUNT = 3;
