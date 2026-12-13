import { describe, expect, it } from 'vitest';
import { Game } from '../src/core/game';
import { deserializeGame, fromPortable, serializeGame, toPortable } from '../src/core/save';

describe('saves', () => {
  const game = Game.create('save-test', 'small');
  for (let i = 0; i < 30; i++) game.tick();
  game.enqueue({ type: 'setSpeed', speed: 10 });
  game.processCommands();

  it('round-trips through the browser format', () => {
    const data = serializeGame(game.state, { x: 10, y: 20, zoom: 0.5, overlay: 'terrain' });
    const loaded = deserializeGame(data);
    expect(loaded.world.biome).toEqual(game.world.biome);
    expect(loaded.world.provinces).toEqual(game.world.provinces);
    expect(loaded.clock.tick).toBe(30);
    expect(loaded.clock.speed).toBe(10);
    expect(loaded.clock.paused).toBe(true);
  });

  it('round-trips through the portable file format', () => {
    const json = JSON.stringify(toPortable(serializeGame(game.state)));
    const loaded = deserializeGame(fromPortable(JSON.parse(json)));
    expect(loaded.world.elevation).toEqual(game.world.elevation);
    expect(loaded.world.downstream).toEqual(game.world.downstream);
    expect(loaded.world.province).toEqual(game.world.province);
  });

  it('does not share memory with the running game', () => {
    const data = serializeGame(game.state);
    data.world.biome[0] = 99;
    expect(game.world.biome[0]).not.toBe(99);
  });

  it('rejects damaged saves with a readable message', () => {
    const data = serializeGame(game.state);
    data.world.biome = data.world.biome.slice(0, 10);
    expect(() => deserializeGame(data)).toThrow(/damaged/);
    expect(() => fromPortable({ hello: 1 })).toThrow(/not a Realmforge save/);
    expect(() => deserializeGame({ ...serializeGame(game.state), saveVersion: 99 })).toThrow(/format 99/);
  });
});
