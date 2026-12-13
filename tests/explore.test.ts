import { it } from 'vitest';

// Balance tool, skipped by default. Runs bot-only games and prints how each realm grows:
//   EXPLORE=1 SEEDS=a,b,c STOP=1 npx vitest run tests/explore.test.ts --silent=false
import { Game } from '../src/core/game';
import { PERSONALITY_KEYS } from '../src/content/lords';
import { troopCount } from '../src/content/units';
import { formatDate, tickToDate } from '../src/core/time';

function botPlayer(game: Game) {
  const p = game.realm.lords[1];
  p.kind = 'bot';
  p.personality = PERSONALITY_KEYS[1];
  p.ai = { target: -1, lastFound: -999, founded: 0 };
}

it.skipIf(!process.env.EXPLORE)('explore balance with bot-only games', () => {
  for (const seed of (process.env.SEEDS ?? 'alpha,beta,gamma').split(',')) {
    const size = (process.env.SIZE ?? 'small') as 'small';
    const game = Game.create(seed, size);
    botPlayer(game);
    const r = game.realm;
    const t0 = Date.now();
    const maxDays = Number(process.env.DAYS ?? 1200);
    let lastPrint = 0;
    for (let t = 0; t < maxDays * 24; t++) {
      game.tick();
      // Ignore the end of the game so we can see who would win.
      if (r.status.phase !== 'playing' && r.status.tick === game.clock.tick) {
        console.log(`[${seed}] END ${formatDate(tickToDate(game.clock.tick))}: ${r.status.reason}`);
        r.status.phase = 'playing';
        r.status.reason = '';
        if (process.env.STOP) break;
      }
      const day = Math.floor(game.clock.tick / 24);
      if (game.clock.tick % 24 === 0 && day - lastPrint >= Number(process.env.EVERY ?? 60)) {
        lastPrint = day;
        const line = r.lords.filter((l) => l.kind !== 'neutral').map((l) => {
          const ss = r.settlements.filter((s) => s.owner === l.id);
          const pop = Math.round(ss.reduce((n, s) => n + s.pop, 0));
          const sold = ss.reduce((n, s) => n + troopCount(s.garrison), 0) + r.armies.filter((a) => a.owner === l.id).reduce((n, a) => n + troopCount(a.troops), 0);
          return `${l.personality?.slice(0, 4)}:${ss.length}s/${pop}p/${sold}m/${Math.round(l.res.gold)}g/${Math.round(l.res.food)}f/${Math.round(l.res.wood)}w`;
        }).join('  ');
        console.log(`[${seed}] d${day} neutral:${r.settlements.filter((s) => s.owner === 0).length}/${r.settlements.length}  ${line}`);
      }
    }
    const battles = r.reports.length;
    console.log(`[${seed}] ran in ${Date.now() - t0} ms; reports kept ${battles}; events ${r.events.length}`);
  }
}, 600_000);
