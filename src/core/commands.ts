import type { RealmCommand } from './realm/commands';
import type { Speed } from './time';

/**
 * Every change to the game goes through a command, from the player or from
 * bots. Commands are plain data so they can be saved, replayed and, in a
 * later phase, sent over the network.
 */
export type Command =
  | { type: 'setPaused'; paused: boolean }
  | { type: 'togglePause' }
  | { type: 'setSpeed'; speed: Speed }
  | RealmCommand;
