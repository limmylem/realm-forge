import { describe, expect, it } from 'vitest';
import { Rng, hashSeed } from '../src/core/rng';

describe('Rng', () => {
  it('gives the same sequence for the same seed', () => {
    const a = Rng.fromText('oak');
    const b = Rng.fromText('oak');
    for (let i = 0; i < 100; i++) expect(a.next()).toBe(b.next());
  });

  it('gives different sequences for different seeds', () => {
    expect(Rng.fromText('oak').next()).not.toBe(Rng.fromText('ash').next());
  });

  it('stays in range', () => {
    const r = new Rng(7);
    for (let i = 0; i < 1000; i++) {
      const v = r.next();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
      const n = r.int(3, 9);
      expect(n).toBeGreaterThanOrEqual(3);
      expect(n).toBeLessThan(9);
    }
  });

  it('forks independently of call order', () => {
    const a = Rng.fromText('x');
    const b = Rng.fromText('x');
    a.next();
    a.next();
    expect(a.fork('rivers').next()).toBe(b.fork('rivers').next());
    expect(a.fork('rivers').next()).not.toBe(a.fork('names').next());
  });

  it('can save and restore its state', () => {
    const r = new Rng(42);
    r.next();
    const saved = r.state;
    const expected = r.next();
    r.state = saved;
    expect(r.next()).toBe(expected);
  });

  it('hashes text to 32-bit numbers', () => {
    const h = hashSeed('hello');
    expect(Number.isInteger(h)).toBe(true);
    expect(h).toBeGreaterThanOrEqual(0);
    expect(h).toBeLessThan(2 ** 32);
  });
});
