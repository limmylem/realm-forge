import { describe, expect, it } from 'vitest';
import { PERSONALITY_KEYS } from '../src/content/lords';
import { troopCount, type Troops } from '../src/content/units';
import { Game } from '../src/core/game';
import { fight, type BattleSide } from '../src/core/realm/battle';
import { applyRealmCommand, type RealmCommand } from '../src/core/realm/commands';
import { lordLedger, settlementEconomy } from '../src/core/realm/economy';
import { findPath } from '../src/core/realm/path';
import { bestTileFor } from '../src/core/realm/setup';
import { PLAYER_ID, settlementAt } from '../src/core/realm/state';
import { Rng } from '../src/core/rng';
import { deserializeGame, serializeGame } from '../src/core/save';

function newGame(seed = 'realm-test') {
  return Game.create(seed, 'small');
}

function run(game: Game, cmd: RealmCommand) {
  return applyRealmCommand(game.realm, game.world, game.clock.tick, cmd);
}

function ticks(game: Game, hours: number) {
  for (let i = 0; i < hours; i++) game.tick();
}

function capitalOf(game: Game, lord = PLAYER_ID) {
  return game.realm.settlements[game.realm.lords[lord].capital];
}

/** Lets a bot play your side, for headless games. */
function botPlayer(game: Game) {
  const p = game.realm.lords[PLAYER_ID];
  p.kind = 'bot';
  p.personality = PERSONALITY_KEYS[2];
  p.ai = { target: -1, lastFound: -999, founded: 0 };
}

describe('new game setup', () => {
  const game = newGame();
  const r = game.realm;

  it('creates you, three bot lords and free villages', () => {
    expect(r.lords.map((l) => l.kind)).toEqual(['neutral', 'player', 'bot', 'bot', 'bot']);
    expect(new Set(r.lords.slice(2).map((l) => l.personality)).size).toBe(3);
    expect(r.settlements.filter((s) => s.owner === 0).length).toBeGreaterThanOrEqual(5);
  });

  it('puts every capital on the same land mass, far apart', () => {
    const caps = r.lords.slice(1).map((l) => r.settlements[l.capital]);
    const masses = new Set(caps.map((s) => r.landmass[s.tile]));
    expect(masses.size).toBe(1);
    for (let a = 0; a < caps.length; a++) for (let b = a + 1; b < caps.length; b++) expect(game.world.grid.distance(caps[a].tile, caps[b].tile)).toBeGreaterThanOrEqual(8);
  });

  it('gives each tile at most one owner, matching the territory lists', () => {
    const seen = new Map<number, number>();
    for (const s of r.settlements) {
      for (const t of s.tiles) {
        expect(seen.has(t)).toBe(false);
        seen.set(t, s.id);
        expect(r.tileOwner[t]).toBe(s.id);
      }
      expect(s.tiles[0]).toBe(s.tile);
    }
    let owned = 0;
    for (const o of r.tileOwner) if (o >= 0) owned++;
    expect(owned).toBe(seen.size);
  });

  it('is the same every time for the same seed', () => {
    const again = newGame();
    expect(JSON.stringify(serializeGame(again.state).realm)).toBe(JSON.stringify(serializeGame(game.state).realm));
  });
});

describe('economy and building', () => {
  it('builds a farm, pays for it, and finishes it after the work is done', () => {
    const game = newGame();
    const cap = capitalOf(game);
    const lord = game.realm.lords[PLAYER_ID];
    const tile = bestTileFor(game.realm, game.world, cap, 'farm');
    expect(tile).toBeGreaterThanOrEqual(0);
    const gold = lord.res.gold;
    expect(run(game, { type: 'build', lord: PLAYER_ID, settlement: cap.id, building: 'farm', tile })).toEqual({ ok: true });
    expect(lord.res.gold).toBe(gold - 30);
    const slot = cap.buildings.find((b) => b.tile === tile)!;
    expect(slot.level).toBe(0);
    ticks(game, 40);
    expect(slot.level).toBe(1);
  });

  it('refuses buildings in the wrong place, with a reason', () => {
    const game = newGame();
    const cap = capitalOf(game);
    const other = game.realm.settlements.find((s) => s.owner === 0)!;
    const res = run(game, { type: 'build', lord: PLAYER_ID, settlement: cap.id, building: 'farm', tile: other.tiles[1] });
    expect(res.ok).toBe(false);
    const twice = run(game, { type: 'build', lord: PLAYER_ID, settlement: cap.id, building: 'barracks', tile: cap.tile });
    expect(twice).toMatchObject({ ok: false });
    if (!twice.ok) expect(twice.reason).toMatch(/already has/);
  });

  it('feeds people from farms and grows the settlement when there is room', () => {
    const game = newGame();
    const cap = capitalOf(game);
    const before = cap.pop;
    const ledger = lordLedger(game.realm, game.world, PLAYER_ID);
    expect(ledger.income.food).toBeGreaterThan(ledger.spending.food);
    ticks(game, 24 * 3);
    expect(cap.pop).toBeGreaterThan(before);
    expect(settlementEconomy(game.realm, game.world, cap).housing).toBe(50);
  });

  it('trains recruits from the population', () => {
    const game = newGame();
    const cap = capitalOf(game);
    const pop = cap.pop;
    const spears = cap.garrison[0];
    expect(run(game, { type: 'recruit', lord: PLAYER_ID, settlement: cap.id, unit: 'spear', companies: 1 }).ok).toBe(true);
    expect(cap.pop).toBe(pop - 10);
    ticks(game, 25);
    expect(cap.garrison[0]).toBe(spears + 10);
    const noRange = run(game, { type: 'recruit', lord: PLAYER_ID, settlement: cap.id, unit: 'archer', companies: 1 });
    expect(noRange.ok).toBe(false);
  });
});

describe('battles', () => {
  const side = (troops: Troops, extra: Partial<BattleSide> = {}): BattleSide => ({ troops, commander: 0, brave: false, defense: 0, walls: false, ...extra });

  it('follows the counter circle', () => {
    const rng = new Rng(7);
    expect(fight(side([0, 0, 40]), side([0, 50, 0]), rng).winner).toBe('attacker'); // horsemen ride down archers
    expect(fight(side([0, 0, 40]), side([60, 0, 0]), rng).winner).toBe('defender'); // spears stop horsemen
    expect(fight(side([0, 60, 0]), side([60, 0, 0]), rng).winner).toBe('attacker'); // archers shoot spearmen
  });

  it('gives walls and terrain to the defender', () => {
    let openWins = 0;
    let walledWins = 0;
    for (let s = 0; s < 40; s++) {
      if (fight(side([50, 0, 0]), side([45, 0, 0]), new Rng(s)).winner === 'attacker') openWins++;
      if (fight(side([50, 0, 0]), side([45, 0, 0], { defense: 0.6, walls: true }), new Rng(s)).winner === 'attacker') walledWins++;
    }
    expect(walledWins).toBeLessThan(openWins);
  });
});

describe('armies and conquest', () => {
  it('marches an army to a free village and takes it with its land', () => {
    const game = newGame();
    const r = game.realm;
    const cap = capitalOf(game);
    const target = r.settlements
      .filter((s) => s.owner === 0 && findPath(game.world, cap.tile, s.tile))
      .sort((a, b) => game.world.grid.distance(a.tile, cap.tile) - game.world.grid.distance(b.tile, cap.tile))[0];
    cap.garrison = [200, 100, 50];
    const formed = run(game, { type: 'formArmy', lord: PLAYER_ID, settlement: cap.id, troops: [180, 90, 50] });
    expect(formed.ok).toBe(true);
    const armyId = formed.ok ? formed.id! : -1;
    expect(run(game, { type: 'moveArmy', lord: PLAYER_ID, army: armyId, target: target.tile }).ok).toBe(true);
    for (let h = 0; h < 24 * 60 && target.owner !== PLAYER_ID; h++) game.tick();
    expect(target.owner).toBe(PLAYER_ID);
    expect(r.reports.some((rep) => rep.settlement === target.id && rep.captured)).toBe(true);
    for (const t of target.tiles) expect(r.settlements[r.tileOwner[t]].owner).toBe(PLAYER_ID);
    expect(r.events.some((e) => e.kind === 'capture')).toBe(true);
  });

  it('keeps the peace between lords at first', () => {
    const game = newGame();
    const cap = capitalOf(game);
    const botCap = capitalOf(game, 2);
    const formed = run(game, { type: 'formArmy', lord: PLAYER_ID, settlement: cap.id, troops: [10, 0, 0] });
    const id = formed.ok ? formed.id! : -1;
    const res = run(game, { type: 'moveArmy', lord: PLAYER_ID, army: id, target: botCap.tile });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toMatch(/peace/i);
  });

  it('sends settlers who found a new settlement', () => {
    const game = newGame();
    const r = game.realm;
    const cap = capitalOf(game);
    cap.pop = 60;
    // Find a free tile 5 to 8 steps away.
    let target = -1;
    for (let t = 0; t < game.world.grid.count && target < 0; t++) {
      const d = game.world.grid.distance(t, cap.tile);
      if (d >= 5 && d <= 8 && r.tileOwner[t] < 0 && r.landmass[t] === r.landmass[cap.tile] && game.world.biome[t] !== 7) {
        const res = run(game, { type: 'found', lord: PLAYER_ID, settlement: cap.id, target: t });
        if (res.ok) target = t;
      }
    }
    expect(target).toBeGreaterThanOrEqual(0);
    const count = r.settlements.length;
    for (let h = 0; h < 24 * 30 && r.settlements.length === count; h++) game.tick();
    expect(r.settlements.length).toBe(count + 1);
    const fresh = settlementAt(r, target)!;
    expect(fresh.owner).toBe(PLAYER_ID);
    expect(fresh.tiles.length).toBeGreaterThan(5);
  });
});

describe('saving a game in progress', () => {
  it('continues exactly as if it had never been saved', () => {
    const a = newGame('save-mid');
    botPlayer(a);
    ticks(a, 24 * 45);
    const b = new Game(deserializeGame(serializeGame(a.state)));
    ticks(a, 24 * 30);
    ticks(b, 24 * 30);
    expect(b.clock.tick).toBe(a.clock.tick);
    expect(JSON.stringify(serializeGame(b.state).realm)).toBe(JSON.stringify(serializeGame(a.state).realm));
  });

  it('refuses saves from before lords existed', () => {
    const data = serializeGame(newGame().state);
    expect(() => deserializeGame({ ...data, saveVersion: 1 })).toThrow(/earlier version/);
  });
});

describe('a full game between bots', () => {
  // The Phase 1 gate: a game can be won or lost. Here a bot plays your side.
  for (const seed of ['gate-a', 'gate-b', 'gate-c']) {
    it(`ends with a winner (${seed})`, () => {
      const game = newGame(seed);
      botPlayer(game);
      const r = game.realm;
      for (let h = 0; h < 24 * 120 * 5 && r.status.phase === 'playing'; h++) game.tick();
      expect(r.status.phase).not.toBe('playing');
      expect(r.reports.length).toBeGreaterThan(3);
      const soldiers = r.armies.reduce((n, a) => n + troopCount(a.troops), 0);
      expect(soldiers).toBeGreaterThanOrEqual(0);
    });
  }
});

describe('fair starts', () => {
  it('gives every lord a capital that feeds itself, on several worlds', () => {
    for (const seed of ['iron-vale-850', 'misty-harbor-482', 'fair-start-1', 'fair-start-2']) {
      const game = Game.create(seed, 'small');
      const { realm, world } = game;
      for (const lord of realm.lords) {
        if (lord.kind === 'neutral') continue;
        const s = realm.settlements[lord.capital];
        const e = settlementEconomy(realm, world, s);
        expect(e.produced.food - e.eats, `${seed}: ${lord.name}`).toBeGreaterThan(2);
      }
    }
  });
});

describe('limits', () => {
  it('caps the number of houses by settlement size', () => {
    const game = Game.create('house-cap', 'small');
    const { realm, world } = game;
    const s = realm.settlements[realm.lords[PLAYER_ID].capital];
    realm.lords[PLAYER_ID].res = { gold: 5000, food: 500, wood: 5000, stone: 5000 };
    let built = s.buildings.filter((b) => b.type === 'houses').length;
    let refused = '';
    for (let k = 0; k < 6; k++) {
      const tile = bestTileFor(realm, world, s, 'houses');
      const r = applyRealmCommand(realm, world, 0, { type: 'build', lord: PLAYER_ID, settlement: s.id, building: 'houses', tile });
      if (r.ok) built++;
      else refused = r.reason;
    }
    expect(built).toBe(2);
    expect(refused).toMatch(/room for 2 houses/);
  });

  it('ends the game at the time limit with the strongest lord winning', () => {
    const game = Game.create('time-limit', 'small', { years: 1, peaceDays: 400 });
    const realm = game.realm;
    expect(realm.settings.dayLimit).toBe(120);
    // A long peace keeps everyone alive; the player does nothing, so a bot should lead.
    while (realm.status.phase === 'playing' && game.clock.tick < 121 * 24) game.tick();
    expect(realm.status.phase).not.toBe('playing');
    expect(realm.status.tick).toBe(120 * 24);
    expect(realm.status.reason).toMatch(/A year has passed/);
  });
});
