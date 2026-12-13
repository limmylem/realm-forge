/**
 * Game time. One tick is one game hour. At 1x speed a game day lasts about
 * 10 real seconds (roadmap: "Simulation rules").
 */

export const HOURS_PER_DAY = 24;
export const DAYS_PER_SEASON = 30;
export const SEASONS = ['Spring', 'Summer', 'Autumn', 'Winter'] as const;
export const DAYS_PER_YEAR = DAYS_PER_SEASON * SEASONS.length;
/** The game starts at this hour on day 1. */
export const START_HOUR = 8;

/** Ticks per real second at 1x speed: 24 game hours in 10 seconds. */
export const TICKS_PER_SECOND_AT_1X = HOURS_PER_DAY / 10;

/** Speed multipliers offered to the player (roadmap: 1x to 10x). */
export const SPEEDS = [1, 2, 5, 10] as const;
export type Speed = (typeof SPEEDS)[number];

export function isSpeed(value: unknown): value is Speed {
  return SPEEDS.includes(value as Speed);
}

export type SeasonName = (typeof SEASONS)[number];

export interface GameDate {
  /** Starts at 1. */
  year: number;
  /** 0 Spring, 1 Summer, 2 Autumn, 3 Winter. */
  season: number;
  seasonName: SeasonName;
  /** Day within the season, 1 to 30. */
  day: number;
  /** Hour of the day, 0 to 23. */
  hour: number;
  /** Days since the game began, starting at 0. */
  totalDays: number;
}

export function tickToDate(tick: number): GameDate {
  const hours = tick + START_HOUR;
  const totalDays = Math.floor(hours / HOURS_PER_DAY);
  const hour = hours % HOURS_PER_DAY;
  const year = Math.floor(totalDays / DAYS_PER_YEAR) + 1;
  const dayOfYear = totalDays % DAYS_PER_YEAR;
  const season = Math.floor(dayOfYear / DAYS_PER_SEASON);
  return {
    year,
    season,
    seasonName: SEASONS[season],
    day: (dayOfYear % DAYS_PER_SEASON) + 1,
    hour,
    totalDays,
  };
}

/** For example "Year 1, Spring, day 3". */
export function formatDate(d: GameDate): string {
  return `Year ${d.year}, ${d.seasonName}, day ${d.day}`;
}

/** For example "08:00". */
export function formatHour(d: GameDate): string {
  return `${String(d.hour).padStart(2, '0')}:00`;
}

export interface ClockState {
  /** Game hours since the start. */
  tick: number;
  speed: Speed;
  paused: boolean;
}
