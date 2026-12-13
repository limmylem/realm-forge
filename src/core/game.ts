import type { MapSizeKey } from '../content/mapSizes';
import type { Command } from './commands';
import { applyRealmCommand, isRealmCommand, type CommandResult } from './realm/commands';
import { createRealm, type NewGameOptions } from './realm/setup';
import { realmTick } from './realm/sim';
import type { RealmState } from './realm/state';
import { isSpeed, type ClockState } from './time';
import { generateWorld } from './world/generate';
import type { World } from './world/world';

/** Everything that makes up a running game. */
export interface GameState {
  world: World;
  clock: ClockState;
  realm: RealmState;
}

type Listener = () => void;
type RejectListener = (command: Command, reason: string) => void;

/**
 * The simulation core. It owns the state, applies commands and advances time
 * one tick at a time. It never draws anything and never reads the real clock.
 */
export class Game {
  readonly state: GameState;
  private readonly queue: Command[] = [];
  private readonly tickListeners = new Set<Listener>();
  private readonly dayListeners = new Set<Listener>();
  private readonly rejectListeners = new Set<RejectListener>();

  constructor(state: GameState) {
    this.state = state;
  }

  /** Starts a new game on a freshly generated world, paused at the first hour. */
  static create(seed: string, sizeKey: MapSizeKey, options: NewGameOptions = {}): Game {
    const world = generateWorld(seed, sizeKey);
    return new Game({
      world,
      clock: { tick: 0, speed: 1, paused: true },
      realm: createRealm(world, options),
    });
  }

  get world(): World {
    return this.state.world;
  }

  get clock(): ClockState {
    return this.state.clock;
  }

  get realm(): RealmState {
    return this.state.realm;
  }

  /** Queues a command; it is applied on the next call to processCommands. */
  enqueue(command: Command): void {
    this.queue.push(command);
  }

  /** Applies all queued commands. Runs every frame, even while paused. */
  processCommands(): void {
    while (this.queue.length) {
      const command = this.queue.shift()!;
      const result = this.apply(command);
      if (!result.ok) for (const l of this.rejectListeners) l(command, result.reason);
    }
  }

  /**
   * Applies a command at once, between ticks, and returns the result, so the
   * interface can follow up (for example select the army it just formed).
   * Refusals are also reported to the reject listeners.
   */
  run(command: Command): CommandResult {
    this.processCommands();
    const result = this.apply(command);
    if (!result.ok) for (const l of this.rejectListeners) l(command, result.reason);
    return result;
  }

  /** Advances the game by one hour. */
  tick(): void {
    this.state.clock.tick++;
    realmTick(this.state.realm, this.state.world, this.state.clock.tick);
    for (const l of this.tickListeners) l();
    if (this.state.clock.tick % 24 === 0) for (const l of this.dayListeners) l();
  }

  onTick(listener: Listener): () => void {
    this.tickListeners.add(listener);
    return () => this.tickListeners.delete(listener);
  }

  onNewDay(listener: Listener): () => void {
    this.dayListeners.add(listener);
    return () => this.dayListeners.delete(listener);
  }

  /** Called with the reason whenever a queued command is refused. */
  onReject(listener: RejectListener): () => void {
    this.rejectListeners.add(listener);
    return () => this.rejectListeners.delete(listener);
  }

  private apply(command: Command): CommandResult {
    const clock = this.state.clock;
    if (isRealmCommand(command)) return applyRealmCommand(this.state.realm, this.state.world, clock.tick, command);
    switch (command.type) {
      case 'setPaused':
        clock.paused = command.paused;
        break;
      case 'togglePause':
        clock.paused = !clock.paused;
        break;
      case 'setSpeed':
        if (isSpeed(command.speed)) clock.speed = command.speed;
        break;
    }
    return { ok: true };
  }
}
