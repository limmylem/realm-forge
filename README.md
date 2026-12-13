# Realmforge

Realmforge (working title) is a single-player, browser-based real-time strategy game. You grow from one small holding into a realm by claiming, buying and conquering land on an open-world map. You build on that land and hire people to run it, against bot lords who play by the same rules.

It is an original game in the real-time conquest genre, with its own name, world and art.

## Status

**Phase 1 (first playable game) is done.** You can win or lose a full game against 3 bot lords. The full design and build plan is in [docs/ROADMAP.md](docs/ROADMAP.md).

How a game goes:

- **You start with one settlement.** It has some people, a farm, a barracks and 30 soldiers. Three rival lords start the same way elsewhere, and free villages that belong to nobody are scattered over the land.
- **Grow your settlements.** You have 4 resources: gold, food, wood and stone. There are 10 buildings. Farms, lumber camps, quarries and houses go on the land around a settlement. Markets, taverns, barracks, archery ranges, stables and palisades go in town. More people pay more tax and fill more jobs. As a settlement grows from hamlet to village, town and city, it claims more land and unlocks higher building levels.
- **Raise armies.** There are 3 unit types that counter each other in a circle: spears beat horses, horses beat archers, archers beat spears. Armies march across the map in real time. Battles are fought automatically, with an archer volley, melee rounds, walls, terrain and a chase.
- **Take land.** Capture free villages and rival settlements, or send settlers to found new ones. The lords keep the peace for the first 30 days, but free villages can be taken from the start.
- **Hire staff.** People looking for work gather at your taverns. Stewards, master builders, tax collectors and commanders each make a settlement or army better.
- **Win or lose.** You win by holding 60% of all settlements, or by being the last lord standing. You lose if your last settlement falls or a rival reaches 60% first. If nobody has won after 5 years (you can change this), the strongest lord wins.

Phase 0 is still underneath: seeded worlds in four sizes, a hex map with overlays and a minimap, a game clock with 4 speeds, an autosave, save slots, and save files.

The bots are three personalities: the Conqueror, the Builder and the Opportunist. They play by the same rules as you, through the same commands. A test plays full bot-only games and checks that each one ends.

## Running it

You need Node.js 20 or newer.

```bash
npm install
```

```bash
npm run dev
```

Then open the address it prints (usually http://localhost:5173).

Other commands:

| Command | What it does |
| --- | --- |
| `npm test` | Runs the tests (world generation, the economy, battles, conquest, bot-only games, determinism and saves) |
| `npm run typecheck` | Checks the TypeScript types |
| `npm run build` | Builds a static site into `dist/`, which can be hosted anywhere |
| `npm run preview` | Serves the built site locally |

## Controls

| Input | Action |
| --- | --- |
| Click | Select a settlement, army or tile. Click again to pick the next thing on the same tile |
| Right-click | Send the selected army there |
| M | Choose where the selected army goes |
| Esc | Cancel an order, close a menu, or clear the selection |
| Drag, or arrow keys / WASD | Move around the map |
| Mouse wheel, pinch, or + / - | Zoom |
| Space | Pause or resume time |
| 1, 2, 3, 4 | Speed 1x, 2x, 5x, 10x |
| R / C | Realms rankings / your court |
| O | Switch map overlay (terrain, realms, provinces, elevation, fertility) |
| F | Show the whole map |
| H | Help |

The panel on the left shows your realm, or whatever you have selected, with everything you can do there. A settlement has Town, Build and Army tabs. The chronicle on the right lists what happened; click an entry to see it on the map, or to read the battle report.

## Code layout

| Folder | Contents |
| --- | --- |
| `src/core` | The simulation: random numbers, hex math, world generation, clock, commands and saves. `src/core/realm` has lords, settlements, the economy, armies, battles and victory. `src/core/ai` has the bot lords. It is pure data with no drawing, and it never uses unseeded randomness or the wall clock, so a future server can run the exact same game. A test enforces this. |
| `src/content` | Game data tables: biomes, deposits, map sizes, resources, buildings, units, settlement sizes, professions and bot personalities |
| `src/render` | Drawing the map with PixiJS: camera, chunked hex layers, territory, buildings, settlements and armies |
| `src/ui` | The top bar, realm bar, side panel, chronicle, minimap and dialogs |
| `src/platform` | Browser storage (IndexedDB), save files, and claude.ai artifact support |
| `tests` | Vitest tests |

## What is planned

- An open world of hex tiles, generated from a seed, where every tile can be owned
- 25+ resources linked by production chains, and 80+ buildings
- A population with jobs and needs, plus 30+ hireable professions
- 12 unit types, sieges, supply lines and fog of war
- Bot lords with 8 personalities and 5 difficulty levels
- Diplomacy, alliances, trade and espionage
- Lord levels, skill trees, noble titles, equipment and a technology tree
- Timed seasons, a league ladder, a sandbox and 5 ways to win

## Build plan

| Phase | Focus |
| --- | --- |
| 0 | Foundations: hex map, camera, game clock, world generation, saves |
| 1 | First playable game against 3 bots |
| 2 | Land ownership and the full economy |
| 3 | People, hiring and professions |
| 4 | Military depth |
| 5 | Smart bots and diplomacy |
| 6 | Progression and content |
| 7 | Modes, balance and polish (version 1.0) |
| 8 | Online multiplayer (later) |

## Technology

TypeScript, Vite, PixiJS (WebGL) for the map, Vitest for tests, and IndexedDB for saves. It runs entirely in the browser with no server. Three bots think fast enough on the main thread; moving bot AI into a Web Worker is planned for Phase 5, when there are up to 30 of them.
