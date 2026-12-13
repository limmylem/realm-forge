# Realmforge

Realmforge (working title) is a single-player, browser-based real-time strategy game. You grow from one small holding into a realm by claiming, buying and conquering land on an open-world map. You build on that land and hire people to run it, against bot lords who play by the same rules.

It is an original game in the real-time conquest genre, with its own name, world and art.

## Status

Planning. No game code yet. The full design and build plan is in [docs/ROADMAP.md](docs/ROADMAP.md).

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

## Planned technology

TypeScript, Vite, PixiJS (WebGL) for the map, a Web Worker for bot AI, and IndexedDB for saves. It runs entirely in the browser with no server.
