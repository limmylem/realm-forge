import type { MapSizeKey } from '../content/mapSizes';
import type { Command } from './commands';
import { isSpeed, type ClockState } from './time';
import { generateWorld } from './world/generate';
import type { World } from './world/world';

/** Everything that makes up a running game. */
export interface GameState {
  world: World;
  clock: ClockState;
}

type Listener = () => void;

/**
 * The simulation core. It owns the state, applies commands and advances time
 * one tick at a time. It never draws anything and never reads the real clock.
 */
export class Game {
  readonly state: GameState;
  private readonly queue: Command[] = [];
  private readonly tickListeners = new Set<Listener>();
  private readonly dayListeners = new Set<Listener>();

  constructor(state: GameState) {
    this.state = state;
  }

  /** Starts a new game on a freshly generated world, paused at the first hour. */
  static create(seed: string, sizeKey: MapSizeKey): Game {
    return new Game({
      world: generateWorld(seed, sizeKey),
      clock: { tick: 0, speed: 1, paused: true },
    });
  }

  get world(): World {
    return this.state.world;
  }

  get clock(): ClockState {
    return this.state.clock;
  }

  /** Queues a command; it is applied on the next call to processCommands. */
  enqueue(command: Command): void {
    this.queue.push(command);
  }

  /** Applies all queued commands. Runs every frame, even while paused. */
  processCommands(): void {
    while (this.queue.length) this.apply(this.queue.shift()!);
  }

  /** Advances the game by one hour. */
  tick(): void {
    this.state.clock.tick++;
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

  private apply(command: Command): void {
    const clock = this.state.clock;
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
  }
}
