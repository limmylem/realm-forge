import type { World } from '../world/world';
import { thinkBot } from '../ai/bot';
import { dailyEconomy, hourlyWork } from './economy';
import { addEvent } from './events';
import { moveArmies } from './military';
import { isHiringDay, refreshCandidates } from './people';
import type { RealmState } from './state';
import { checkVictory } from './victory';

/** Hour of the day (in ticks after the daily update) when a bot lord makes its plans. */
export function botHour(lordId: number): number {
  return (lordId * 5 + 3) % 24;
}

/** Advances the realms by one hour. Called after the clock moves on. */
export function realmTick(realm: RealmState, world: World, tick: number): void {
  hourlyWork(realm, tick);
  moveArmies(realm, world, tick);

  if (tick % 24 === 0) {
    const day = tick / 24;
    dailyEconomy(realm, world, tick);
    for (const lord of realm.lords) {
      if (lord.kind !== 'neutral' && lord.alive && isHiringDay(day, lord.id)) refreshCandidates(realm, lord.id);
    }
    if (realm.settings.peaceDays > 0 && day === realm.settings.peaceDays) {
      addEvent(realm, tick, 'peace', 'The peace between the lords is over. From now on any lord may attack another.', realm.lords.map((l) => l.id));
    }
    checkVictory(realm, tick);
  }

  for (const lord of realm.lords) {
    if (lord.kind === 'bot' && lord.alive && tick % 24 === botHour(lord.id)) thinkBot(realm, world, tick, lord);
  }
}
