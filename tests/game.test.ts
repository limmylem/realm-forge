import { describe, expect, it } from 'vitest';
import { Game } from '../src/core/game';
import { formatDate, formatHour, tickToDate } from '../src/core/time';

describe('game clock', () => {
  it('starts on year 1, spring, day 1 at 08:00', () => {
    const d = tickToDate(0);
    expect(formatDate(d)).toBe('Year 1, Spring, day 1');
    expect(formatHour(d)).toBe('08:00');
  });

  it('rolls over days, seasons and years', () => {
    expect(tickToDate(16).day).toBe(2);
    expect(tickToDate(16).hour).toBe(0);
    expect(tickToDate(30 * 24).seasonName).toBe('Summer');
    expect(tickToDate(120 * 24).year).toBe(2);
    expect(tickToDate(120 * 24).seasonName).toBe('Spring');
  });
});

describe('Game commands', () => {
  const game = Game.create('cmd-test', 'small');

  it('starts paused at 1x', () => {
    expect(game.clock.paused).toBe(true);
    expect(game.clock.speed).toBe(1);
  });

  it('applies commands only when processed', () => {
    game.enqueue({ type: 'togglePause' });
    expect(game.clock.paused).toBe(true);
    game.processCommands();
    expect(game.clock.paused).toBe(false);
  });

  it('changes speed and ignores invalid speeds', () => {
    game.enqueue({ type: 'setSpeed', speed: 5 });
    game.processCommands();
    expect(game.clock.speed).toBe(5);
    game.enqueue({ type: 'setSpeed', speed: 3 as never });
    game.processCommands();
    expect(game.clock.speed).toBe(5);
  });

  it('advances time and announces new days', () => {
    let days = 0;
    const stop = game.onNewDay(() => days++);
    const start = game.clock.tick;
    for (let i = 0; i < 48; i++) game.tick();
    expect(game.clock.tick).toBe(start + 48);
    expect(days).toBe(2);
    stop();
  });
});
