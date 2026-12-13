# Realmforge

Realmforge (working title) is a single-player, browser-based real-time strategy game. You grow from one small holding into a realm by claiming, buying and conquering land on an open-world map. You build on that land and hire people to run it, against bot lords who play by the same rules.

It is an original game in the real-time conquest genre, with its own name, world and art.

## Status

**Phase 0 (foundations) is playable.** You can generate a world, explore it and run the game clock. There are no lords, armies or buildings yet; those start in Phase 1. The full design and build plan is in [docs/ROADMAP.md](docs/ROADMAP.md).

What Phase 0 has:

- **Seeded world generation.** The same seed and size always make the same world. It includes continents, mountain ranges, rivers that flow downhill to the sea, lakes, 12 biomes, 13 kinds of resource deposit, and 20 to 80 named provinces.
- **Four map sizes,** from Small (120 x 84 tiles) to Huge (480 x 334 tiles, about 160,000 tiles).
- **A hex map** drawn with PixiJS (WebGL), with smooth pan and zoom, plus four overlays: terrain, provinces, elevation and fertility.
- **A minimap** with a legend. Click or drag it to move the view.
- **A tile panel** showing biome, province, climate, fertility, rivers, movement cost, defense, building slots and deposits.
- **A game clock** with pause and speeds of 1x, 2x, 5x and 10x. A game day is about 10 seconds at 1x. A year has four seasons of 30 days.
- **Saves.** There is an autosave every 3 minutes and when you leave the page, plus three save slots. You can export a save to a file and import it again.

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
| `npm test` | Runs the tests (world generation, determinism, hex math, the clock and saves) |
| `npm run typecheck` | Checks the TypeScript types |
| `npm run build` | Builds a static site into `dist/`, which can be hosted anywhere |
| `npm run preview` | Serves the built site locally |

## Controls

| Input | Action |
| --- | --- |
| Drag, or arrow keys / WASD | Move around the map |
| Mouse wheel, pinch, or + / - | Zoom |
| Click a tile | Pin its details in the panel |
| Space | Pause or resume time |
| 1, 2, 3, 4 | Speed 1x, 2x, 5x, 10x |
| O | Switch map overlay |
| F | Show the whole map |
| Esc | Clear the pinned tile or close a menu |
| H | Help |

## Code layout

| Folder | Contents |
| --- | --- |
| `src/core` | The simulation: random numbers, hex math, world generation, clock, commands, saves. It is pure data with no drawing, and it never uses unseeded randomness or the wall clock, so a future server or bot can run the exact same game. A test enforces this. |
| `src/content` | Game data: biomes, deposits and map sizes |
| `src/render` | Drawing the map with PixiJS: camera, chunked hex layers and colors |
| `src/ui` | The top bar, panels, minimap and dialogs |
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

TypeScript, Vite, PixiJS (WebGL) for the map, Vitest for tests, and IndexedDB for saves. It runs entirely in the browser with no server. A Web Worker for bot AI is planned for Phase 1.
