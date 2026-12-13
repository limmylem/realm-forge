# Realmforge game roadmap

Last updated: 13 December 2026

## Vision and design pillars

Realmforge is a single-player, browser-based real-time strategy game. You grow from one small holding into a realm by claiming, buying and conquering land on an open-world map, building on that land and hiring people to run it, against bot lords who play by the same rules.

It borrows the genre's best ideas: real-time armies on a shared map, conquering settlements, lord levels and skills, gear, alliances, timed seasons and leaderboards. It is an original game with its own name, world, factions and art. It uses nothing from Million Lords' name, characters, art or look.

### Where it goes deeper than the genre

| Area | Genre standard | Realmforge |
| --- | --- | --- |
| Resources | Gold and troops | 25+ resources linked by production chains |
| Upgrading a town | More levels give more soldiers | You choose what to build on each piece of land |
| Land | Only towns can be owned | Every tile is land you can claim, buy, sell, zone and develop |
| Troops | One generic troop | 12 unit types that counter each other and need equipment |
| People | None | A population with jobs and needs, plus 30+ hireable professions |
| Opponents | Real players | Bot lords with personalities, memories and goals |
| Paths to power | Military only | Military, economy, diplomacy, espionage and wonders |

### Scale at a glance

- 25+ resources and 80+ buildings in 12 categories
- 30+ professions to hire, each person with traits, skills and loyalty
- 12 unit types, sieges, supply lines and fog of war
- 8 bot personalities across 4 difficulty levels
- About 80 technologies across 4 eras
- 5 ways to win, plus an endless sandbox

### Design pillars

1. **Every acre matters.** Terrain, fertility and deposits decide what each tile is good for, so land is worth fighting over or paying for.
2. **People make the realm.** Buildings do nothing without workers, and named specialists turn a good holding into a great one.
3. **Many roads to power.** A merchant, a diplomat or a spymaster can win as surely as a warlord.
4. **Deep but readable.** The simulation is detailed, but you can pause, speed up time and hand routine work to staff. Every formula is in the in-game codex.
5. **Fair bots.** Bots see through fog of war and pay the same costs as you. Only the top difficulty gives them bonuses, and it says so.

## Technology and architecture

The game runs entirely in your web browser with no server. A simulation written in TypeScript runs the world, a WebGL renderer draws it, and saves stay in the browser.

```mermaid
flowchart TD
    You["You<br/>mouse and keyboard"] --> UI["UI layer<br/>panels, map, menus"]
    UI --> Q["Command queue<br/>all actions go here"]
    Bots["Bot lords<br/>AI in a Web Worker"] --> Q
    Q -- applied every tick --> Core
    subgraph Core["Simulation core: fixed ticks, seeded randomness, pure data"]
        Land
        Economy
        People
        Military
        Diplomacy
        Events
    end
    Core -- fog-filtered view --> Bots
    Core -- draws the world --> Render["Renderer<br/>WebGL hex map at 60 fps"]
    Core <-- saves and loads --> Save["Save system<br/>IndexedDB, autosave, export"]
    Content["Content tables<br/>buildings, units, jobs"] -- loads the rules --> Core
```

In Phase 8, the same core moves to a server, and commands travel over the network.

You and the bots send the same kind of commands to one simulation core. That keeps bots fair and lets the core move to a server later without a rewrite.

### Technology choices

| Part | Choice | Why |
| --- | --- | --- |
| Language | TypeScript | Catches mistakes early in a large codebase |
| Build tool | Vite | Fast development server, simple builds |
| Map drawing | PixiJS (WebGL) | Draws 100,000+ hex tiles smoothly |
| Panels | Preact or plain HTML and CSS | Light and fast |
| Bot AI | Web Worker | Bots think without freezing the map |
| Saves | IndexedDB, compressed JSON | Large saves, works offline, export and import |
| Tests | Vitest and headless simulations | Rule tests and bot-versus-bot balance runs |
| Hosting | Static site | No server needed to play |

### Simulation rules

- **Fixed ticks.** One tick is one game hour. At 1x speed a game day lasts about 10 real seconds, and this is tunable.
- **Different update rates.** Movement updates every tick; economy, population and bot strategy update once per game day.
- **Seeded randomness.** The same seed and the same commands always give the same game, which makes replays and bug reports possible.
- **Content as data.** Buildings, units, resources, professions, technologies and events live in data tables, so balancing means editing numbers, not code.

### Performance targets

- 60 frames per second on a mid-range laptop, on a Large map with 30 bots.
- Autosave in under 1 second, and loading a save in under 5 seconds.

## Open world and map

The world is one large continent of hex tiles, generated from a seed, so every game has a new map and a shared seed gives the same map. Each tile is roughly a square kilometre of land that someone can own.

### How the world is generated

1. A height map makes mountains, hills, plains and coastline.
2. Rivers run downhill from high ground to lakes and the sea.
3. Temperature and rainfall decide the biome of each tile.
4. Resource deposits are scattered by biome (iron in hills, fish on coasts, and so on).
5. Neutral settlements, ruins, bandit camps and other points of interest are placed.
6. The map is cut into 40 to 80 named provinces, each with a seat town.
7. Bot lords and the player get balanced starting spots.

### Biomes

| Biome | Good for | Movement | Defense |
| --- | --- | --- | --- |
| Grassland | Farms, pasture, horses | Fast | Low |
| River valley | Best farming, mills, river trade | Fast, rivers need a bridge or ford | Low, high at crossings |
| Forest | Timber, hunting, herbs | Slow | High for archers |
| Hills | Stone, iron, copper, vineyards | Slow | High |
| Mountains | Gold, gems, coal, natural fortresses | Very slow, passes only | Very high |
| Marsh | Clay, reeds, peat; disease risk | Very slow | Medium |
| Desert | Salt, glass sand, caravan routes | Slow, needs water | Low |
| Tundra | Furs, timber, hardy livestock | Slow, worse in winter | Medium |
| Coast | Fish, salt, ports, shipbuilding | Normal | Low, unless walled |

### What each tile holds

- Terrain, elevation and biome
- Fertility (0 to 100) and any resource deposit with its richness
- Owner, and whether it is wild, claimed or developed
- Zoning (farmland, pasture, forest, mining, residential, military)
- Building slots (1 to 6, set by terrain) and what is built in them
- Roads, bridges, rivers and supply range
- Unrest, occupation and the last time you saw it

### Settlements

Settlements grow by population, not just by upgrades: hamlet, then village, town, city and great city. Each size unlocks more building types and a bigger area of control. Your first settlement is your capital, and moving the capital is possible but costly.

### Points of interest

- Neutral free cities that trade, hire out mercenaries and can be bought or conquered
- Ruins and lost relics to explore for loot and permanent bonuses
- Bandit camps and raider hideouts that threaten nearby land
- Ancient shrines that give a buff to whoever holds them and to their allies
- Rich deposits (a gold vein, a great forest) worth a war
- Wonder sites where only one realm can build each wonder

### Fog of war

Tiles are unexplored (black), explored (terrain known, last-seen information) or visible (live). Vision comes from your land, armies, scouts, watchtowers and merchants on trade routes. Bots live under the same fog.

### Time, seasons and weather

The game runs in real time with pause and speed controls from 1x to 10x. A game year has four seasons. Spring is for planting, autumn for harvest, and winter slows armies and raises attrition. Weather events such as drought, storms and floods hit regions of the map.

### Map sizes

| Size | Tiles | Provinces | Bot lords |
| --- | --- | --- | --- |
| Small | About 10,000 | 20 | 4 to 8 |
| Medium | About 40,000 | 40 | 8 to 16 |
| Large | About 90,000 | 60 | 16 to 30 |
| Huge | About 160,000 | 80 | 30 to 40 |

## Land ownership

Land is owned tile by tile, and there are seven ways to get it. Administration capacity limits how much you can hold well, so growing too fast causes unrest instead of an unstoppable snowball.

### Ways to get land

| Method | How it works | What it costs |
| --- | --- | --- |
| Claim wilderness | Send a surveyor to an unowned tile next to your land, then settlers to work it | Gold, time, a surveyor |
| Buy | Buy tiles from neutral towns, bot lords or the land market | Price set by fertility, deposits, buildings, scarcity and relations |
| Conquer | Take a settlement with an army; the tiles it controls change hands | Troops, supplies, war with the owner |
| Treaty | Demand land in a peace deal or trade for it in diplomacy | Influence, or concessions elsewhere |
| Vassals | A bot lord swears loyalty; their land counts toward your realm | Protection; they may rebel if you are weak |
| Marriage and dowry | A marriage alliance can bring land as a dowry (later phase) | A family member and alliance obligations |
| Revolt | Incite rebels in enemy land, then take in the breakaway region | Spies, gold, risk of discovery |

### Land states

1. **Wild.** Nobody owns it. Anyone next to it can claim it.
2. **Claimed.** You own it, but it yields little until it is worked.
3. **Developed.** Cleared, zoned and built on. This is where most income comes from.
4. **Occupied.** An enemy army holds it. Production stops, and after enough days control can flip.

### Zoning

Each tile gets one zone, which decides what can be built on it: farmland, pasture, forest, mining, residential, industry or military. Re-zoning takes time and may mean demolishing buildings.

### Administration capacity

- Every owned tile and settlement uses administration points.
- Capacity comes from your title, governors, stewards, courthouses and technology.
- Over the cap, corruption rises, taxes leak and unrest grows in distant provinces.
- Unrest left too long becomes a revolt that can break a province away.

### Land value and the land market

- Every tile has a value shown on a land-value overlay.
- Neutral towns and bots list tiles for sale; prices shift with supply and demand.
- You can sell tiles for quick gold, rent them to bot merchants, or swap them in treaties.
- Holding a whole province grants its title and a province-wide bonus.

### Borders and contested land

- Borders are drawn live from ownership.
- Enemy armies on your tiles stop production there and can pillage.
- Forts and watchtowers project control over nearby tiles and slow enemy occupation.

## Economy and resources

The economy is a web of 25+ goods that move through production chains, sit in storage in each settlement, and travel between settlements by cart, barge or ship. Gold pays for almost everything, but gold alone cannot raise an army without weapons, horses and food.

### Resources

| Tier | Resources |
| --- | --- |
| Raw, from land | Grain, vegetables, fruit, grapes, livestock, fish, game, logs, stone, clay, iron ore, copper ore, coal, gold ore, salt, wool, flax, hides, horses, herbs, gems |
| Processed | Flour, bread, meat, planks, bricks, iron bars, steel, tools, cloth, clothing, leather, ale, wine, pottery, paper, books, medicine, jewelry |
| Military goods | Spears, swords, bows, crossbows, armor, shields, saddles, siege parts |
| Currencies and points | Gold coin, influence (diplomacy), knowledge (research), faith, renown (prestige), administration |
| Realm meters | Food supply, happiness, health, order (unrest), corruption |

### Production chains

| Chain | Steps | Used for |
| --- | --- | --- |
| Bread | Grain → Mill → Flour → Bakery → Bread | Feeding towns and armies |
| Meat | Livestock → Butcher → Meat; Salt → Smokehouse → preserved food | Food that lasts through winter and on campaign |
| Iron | Iron ore + coal → Smelter → Iron bars → Blacksmith → Tools | Faster building and better farms |
| Weapons | Iron bars → Weaponsmith → Swords and spears; Logs → Bowyer → Bows | Recruiting units |
| Armor | Iron bars → Armorer → Armor; Hides → Tanner → Leather | Heavy infantry and knights |
| Cavalry | Pasture → Horses; Leather → Saddler → Saddles | Cavalry units |
| Building materials | Logs → Sawmill → Planks; Clay → Kiln → Bricks; Quarry → Stone | Construction and walls |
| Cloth | Wool or flax → Weaver → Cloth → Tailor → Clothing | Population needs, happiness |
| Drink | Barley → Brewery → Ale; Grapes → Winery → Wine | Happiness, trade |
| Learning | Logs → Paper mill → Paper → Scriptorium → Books | Research speed, schools |
| Luxury | Gold ore → Mint → Coins; Gems + gold → Jeweler → Jewelry | Money, noble happiness, gifts |

### Storage and logistics

- Each settlement keeps its own stockpile. Granaries and warehouses set the limit.
- Food spoils over time unless salted or smoked.
- Goods move between your settlements by cart along roads. Transfers take travel time, and enemies can raid caravans.
- A simplified "realm stockpile" setting is available for players who want less logistics.

### Gold

| Income | Spending |
| --- | --- |
| Land and head taxes | Wages for hired staff and soldiers |
| Trade, tolls and tariffs | Building construction and upkeep |
| Selling goods and land | Buying goods and land |
| Mines and the mint | Loans and interest |
| Tribute from vassals | Gifts and bribes |
| Loot and ransom | Mercenaries |

### Markets and prices

- Every market has its own prices based on local supply and demand.
- Bot merchants buy cheap and sell dear between towns, which smooths prices over time.
- Banks offer loans. Missing payments hurts your reputation and can lead to bankruptcy and unrest.
- Tax rate is set per settlement. Higher taxes mean more gold and less happiness.

## Buildings catalog

There are 80+ buildings in 12 categories. Each one sits in a building slot on a tile, needs workers to produce, and has up to 5 levels. A building with no workers produces nothing.

| Category | Buildings | What they do |
| --- | --- | --- |
| Seat and civic | Keep, town hall, cottages, townhouses, manor, well, tavern | Set the settlement level, house people, recruit from the tavern pool |
| Food | Farm, orchard, vineyard, pasture, pig farm, fishing hut, hunter's lodge, apiary, mill, bakery, butcher, smokehouse, brewery, winery, granary | Grow, process and store food and drink |
| Raw materials | Lumber camp, forester, quarry, clay pit, iron, copper, coal, gold, salt and gem mines, sheep farm, flax field, herb garden | Turn land into raw resources |
| Industry | Sawmill, kiln, smelter, blacksmith, weaponsmith, armorer, bowyer, tanner, saddler, weaver, tailor, carpenter, potter, jeweler, paper mill, mint | Turn raw resources into goods |
| Commerce | Marketplace, trading post, warehouse, bank, merchant guild, caravanserai, toll gate, harbor | Trade, storage, loans and tariffs |
| Military | Barracks, archery range, stables, training grounds, armory, siege workshop, military academy, mercenary camp, shipyard | Recruit, train and equip units |
| Defense | Palisade, stone wall, fortress wall, gatehouse, moat, watchtower, beacon tower, frontier fort, castle | Defense bonus, vision and control over nearby tiles |
| Faith and culture | Shrine, chapel, temple, cathedral, monastery, theater, arena, statue, gardens | Faith, happiness and renown |
| Knowledge | School, library, scriptorium, university, observatory, alchemist's lab | Research points and skilled workers |
| Health | Herbalist, bathhouse, physician's house, hospital | Health, plague resistance and population growth |
| Law and admin | Courthouse, governor's manor, guard post, prison, records hall, tax office | Administration capacity, order, less corruption |
| Infrastructure | Dirt, cobbled and paved roads, bridge, ford, dock, canal, irrigation, aqueduct | Faster movement and trade, better farms, bigger towns |
| Wonders | Great library, grand bazaar, colossal lighthouse, eternal citadel, sky cathedral, royal academy | One per world; a large realm-wide bonus and victory points |

### How buildings work

- **Slots.** A tile has 1 to 6 slots set by terrain; settlements have extra slots in the town center.
- **Requirements.** Many buildings need a zone, terrain, a deposit, a settlement size or a technology.
- **Construction.** Costs gold and materials, needs builders, and takes time. A master builder speeds it up.
- **Staffing.** Output scales with workers, up to a maximum per level. Hired specialists add bonuses.
- **Neighbors.** Buildings next to related ones get bonuses (a mill beside farms, a smithy beside a mine).
- **Upkeep.** Each building costs gold every day, and more at higher levels.
- **Damage.** Sieges, raids, fire and earthquakes damage buildings; repairs take materials.
- **Demolish.** Tearing a building down refunds part of its materials.

## People: hiring and professions

People work at two levels. The population fills ordinary jobs automatically. On top of that, you hire named specialists who each have skills, traits, a wage and a loyalty score, and you place them on land, in buildings, in armies or on your council.

### The population

- **Classes.** Peasants, laborers, artisans, merchants, clergy, nobles and soldiers.
- **Needs.** Food, housing, clothing, safety, faith and entertainment. Higher classes want luxuries too.
- **Growth.** Population grows with spare food, housing and happiness, and shrinks with famine, plague and war.
- **Migration.** People move toward happier, richer settlements, including from rival realms.
- **Jobs.** Workers fill buildings by a priority list you can change. Recruiting soldiers takes workers away from jobs.

### Professions to hire

| Group | Profession | What they do | Where you place them |
| --- | --- | --- | --- |
| Running land | Steward | Runs a settlement and can build to a plan you choose | Settlement |
| Running land | Governor | Manages a province, adds administration capacity | Province |
| Running land | Treasurer | Raises tax income, cuts corruption | Council |
| Running land | Judge | Lowers unrest and crime | Courthouse |
| Running land | Tax collector | Collects more from a region, may anger people | Province |
| Building and land | Surveyor | Claims wild land, finds hidden deposits | Land |
| Building and land | Master builder | Faster construction, unlocks advanced buildings | Settlement |
| Building and land | Engineer | Roads, bridges, canals, siege works | Settlement or army |
| Building and land | Farm overseer | More food from farms and pastures nearby | Farm tile |
| Building and land | Mine foreman | More ore, fewer accidents | Mine |
| Building and land | Forester | Timber without stripping the forest | Forest tile |
| Trade and money | Merchant | Runs caravans and trade deals | Market or caravan |
| Trade and money | Guildmaster | Boosts every workshop in a town | Guild hall |
| Trade and money | Banker | Cheaper loans, interest income | Bank |
| Trade and money | Smuggler | Black-market trade, dodges embargoes | Port or market |
| Military | General | Leads an army; tactics, morale and speed bonuses | Army |
| Military | Captain | Commands one regiment | Regiment |
| Military | Quartermaster | Supply, less attrition | Army |
| Military | Drillmaster | Faster training, more veterancy | Training grounds |
| Military | Castellan | Stronger garrison and walls | Castle or fort |
| Military | Recruiter | Faster, cheaper recruitment | Barracks |
| Military | Admiral | Leads fleets (naval phase) | Fleet |
| Intelligence | Scout | Vision, maps and enemy army reports | Army or land |
| Intelligence | Spymaster | Runs your spy network, catches enemy spies | Council |
| Intelligence | Spy | Sabotage, theft of technology, inciting revolt | Enemy settlement |
| Diplomacy | Chancellor | Better relations and treaty terms | Council |
| Diplomacy | Envoy | Carries offers to one lord, improves relations | Bot lord's court |
| Knowledge and faith | Scholar | Research points | Library or university |
| Knowledge and faith | Teacher | Turns peasants into skilled workers over time | School |
| Knowledge and faith | Physician | Health, plague control | Hospital |
| Knowledge and faith | Priest | Faith, happiness, calm in unrest | Temple |
| Knowledge and faith | Bard | Happiness and renown | Tavern or theater |
| Adventure | Explorer | Explores ruins and the unknown, finds relics | Expedition |
| Adventure | Alchemist | Medicine, special items | Alchemist's lab |
| Adventure | Mercenary captain | Brings a ready-made company for hire | Army |

### How hiring works

- **Where to find people.** Taverns, guild halls, the royal court and universities each refresh a pool of candidates every few days.
- **Quality.** Candidates are common, skilled, expert, master or legendary. Better ones cost more and appear less often.
- **Skills.** Each person has 1 to 3 skills rated 1 to 10, and gains experience on the job.
- **Traits.** For example honest, greedy, brave, cautious, ambitious, lazy, genius or drunkard. Traits change results and events.
- **Loyalty.** Wages, your renown, success and their traits set loyalty. Low loyalty means embezzling, quitting or defecting to a rival.
- **Life.** People age, retire and die. Masters can train apprentices to replace them.
- **Poaching.** You can lure staff from bot lords with higher wages, and they can do the same to you.

### The royal council

Seven council seats (treasurer, chancellor, marshal, spymaster, steward of the realm, high priest, court scholar) give realm-wide bonuses. Council members want influence and can scheme against each other.

### Automation

Staff take over routine work so the game stays playable at large sizes. A steward can auto-build to a plan (farming, mining, military or trade focus), a governor can keep order, and a quartermaster can keep armies supplied. You can override them at any time.

## Military: units, armies, combat and sieges

Armies are made of 12 unit types that counter each other. Each needs people, equipment, food and wages, so army size depends on your economy. Armies move in real time across the map, and battles are fought out automatically with a full report.

### Unit types

| Unit | Role | Needs | Strong against | Weak against |
| --- | --- | --- | --- | --- |
| Levy | Cheap emergency troops | Peasants only | Nothing in particular | Everything |
| Spearmen | Hold the line against horses | Spears, shields | Cavalry | Archers, swordsmen |
| Swordsmen | Main infantry | Swords, armor | Spearmen, levies | Knights, crossbows |
| Archers | Ranged fire | Bows | Infantry in the open | Light cavalry |
| Crossbowmen | Armor-piercing fire, slow | Crossbows, armor | Knights, swordsmen | Light cavalry, archers |
| Light cavalry | Scouting, raiding, chasing | Horses | Archers, siege, caravans | Spearmen |
| Knights | Shock charge | Horses, armor, saddles | Infantry, archers | Spearmen, crossbows |
| Horse archers | Hit and run | Horses, bows | Slow infantry | Light cavalry, crossbows |
| Engineers | Build forts, bridges and siege works, dig tunnels | Tools | Walls (with siege) | Any fighting unit |
| Rams and siege towers | Break gates, cross walls | Planks, engineers | Gates, walls | Anything in the field |
| Catapults and trebuchets | Smash walls from range | Planks, stone, engineers | Walls, towers | Cavalry |
| Ships | Transport, blockade, sea battles (later phase) | Shipyard, planks, cloth | Coastal raids | Storms, larger fleets |

Mercenary companies can be hired at free cities: they are ready at once but expensive, and they may leave if unpaid.

### Recruiting

- Recruiting takes population out of the workforce, so a huge army weakens your economy.
- Each unit needs its equipment in stock, gold, and training time at the right building.
- Units gain veterancy from battles and drills: recruit, trained, veteran, elite.

### Armies and movement

- An army is a group of regiments led by a general. Bigger armies move slower.
- Stances: aggressive, defensive, raid, escort and hold.
- Movement follows terrain costs. Roads speed it up; rivers need a bridge or ford.
- Armies eat every day. Outside your supply range, or in winter, they suffer attrition.
- You can set rally points and recall troops to one place.

### How a battle is fought

1. Scouting sets how much each side knows about the other.
2. Ranged volleys open the battle.
3. Cavalry charges and the lines close.
4. Several rounds of melee are fought.
5. A side whose morale breaks retreats; enemy cavalry chases and kills.
6. Survivors, prisoners, loot and experience are counted, and a battle report is shown.

Results depend on unit counters, numbers, equipment, veterancy, terrain, river crossings, walls, weather, fatigue, morale and the general's skills. More than one army can join a battle to flank.

### Sieges

- Walls and gates have hit points. Siege engines and tunnels break them.
- A siege takes days. The defenders eat their stores and can starve.
- The attacker can storm the walls (fast and costly) or wait (slow and cheap).
- Defenders can sally out, and allies can come to break the siege.
- Taking a settlement gives you its tiles. Sacking it gives loot but ruins buildings and happiness.

### Other military actions

- **Raiding.** Burn crops, steal goods and stop production on enemy land.
- **Garrisons.** Units stationed in settlements and forts defend them.
- **Prisoners.** Ransom captured generals, exchange them, or recruit them.
- **Scouting.** Scouts report army size and makeup. Accuracy depends on their skill, and enemies can feed false reports.

## Ruler progression

You play as a lord who earns experience from everything a ruler does, not only fighting. You spend skill points in four trees, climb noble titles, equip gear and research technology across four eras.

### Level and experience

Experience comes from battles, finishing buildings, trade deals, treaties, quests, exploration and events. Each level gives one skill point and a small reward. Since peaceful play also levels you up, builders and traders are not left behind.

### Skill trees

| Tree | Example skills |
| --- | --- |
| Warlord | Attack, defense, army speed, morale, siege speed, smaller losses when retreating |
| Steward | Farm and mine output, tax income, construction speed, administration capacity |
| Diplomat | Relations, treaty terms, trade prices, alliance size, vassal loyalty |
| Spymaster | Vision range, spy success, counter-espionage, false army reports |

Each tree has about 15 skills with prerequisites and a capstone. Resetting your skills costs gold and renown.

### Noble titles

Knight, baron, viscount, count, duke, king, emperor. Each title needs land, renown and sometimes a deed (a won war, a wonder). Titles unlock building tiers, more council seats, more staff, higher administration capacity and new diplomatic actions.

### Equipment

- Your lord and your generals each have 8 slots: weapon, armor, helmet, shield, ring, amulet, banner, mount.
- Rarities: common, uncommon, rare, epic, legendary. Better gear has more bonuses and gem sockets.
- Gear comes from crafting at forges and jewelers, ruins, quests, battle loot and markets.
- Matching gear forms sets with bonus effects (for example a builder's set, a raider's set).

### Technology

About 80 technologies in 6 branches (agriculture, industry, military, civics, commerce, faith and learning) across 4 eras: founding, feudal, castle and golden age. Research points come from scholars, libraries and universities. Some technologies can be stolen by spies or traded with allies.

### Dynasty (later phase)

Optional: your lord ages, marries and has heirs. On death the heir inherits, keeping part of your skills and renown. Marriages bind alliances and can bring land.

### Progress across games

Achievements and a lifetime renown score carry over between games. They unlock cosmetic banners and optional starting perks, which can be turned off for a pure start.

## Bot lords

Four to forty bot lords share the world with you. Each has a personality, goals and a memory, and they play by the same rules as you. Difficulty changes how well they think, not what they are allowed to do, except at the top level, which is labeled as cheating.

### How a bot thinks

1. **Strategy, once per game day.** It scores goals such as expand, grow the economy, go to war, make allies or defend, and picks the best for its personality and situation.
2. **Economy.** It follows build plans for its personality and fixes shortages it detects (no food, no weapons, no space).
3. **Military.** It picks targets by value, risk and distance, sends scouts first, gathers armies and attacks or defends.
4. **Diplomacy.** It judges every offer by relations, power, trust and its own needs.
5. **Hiring.** It hires and places staff like a player would.

Bots send commands through the same command queue as the player, so they cannot do anything you cannot do.

### Personalities

| Personality | Plays like | Toward you |
| --- | --- | --- |
| Conqueror | Big armies, constant war, takes land by force | Dangerous neighbor, respects strength |
| Merchant prince | Trade, markets, buys land instead of fighting | Wants trade deals, hates embargoes |
| Builder | Develops land, wonders, big cities | Peaceful unless pushed, a strong late game |
| Turtle | Walls, forts, garrisons | Hard to crack, rarely attacks |
| Opportunist | Attacks whoever is weak or already at war | Breaks deals when you look weak |
| Zealot | Faith, temples, holy wars | Friendly if you share a faith |
| Diplomat | Alliances, vassals, councils | Builds coalitions, including against you |
| Bandit king | Raids, theft, mercenaries | Raids your caravans and farmland |

### Difficulty levels

| Level | What changes |
| --- | --- |
| Squire | Slow to react, makes mistakes, does not coordinate |
| Knight | Sensible plans, reacts in reasonable time |
| Lord | Plans ahead, scouts well, allies attack together |
| Warlord | Tight economy, sharp timing, exploits your weak spots |
| Tyrant (cheating) | Warlord, plus extra resources; labeled in the game setup |

### Memory and relations

- Every bot keeps a relation score with every lord from −100 to +100.
- They remember attacks, broken treaties, gifts and help in war, and the memories fade over time.
- A reputation for breaking deals makes every bot trust you less.
- If one lord grows too strong, bots may form a coalition against them, which is the main defense against runaway snowballing.

### Other computer-run forces

- Bandits and raiders spawn in wild land and attack weak spots.
- Rebels rise in unhappy provinces.
- Neutral free cities trade, defend themselves and sell land and mercenaries.
- A late-game invasion crisis (see Events) tests every realm at once.

### Under the hood

- Bot AI runs in a background thread (Web Worker), so the map stays smooth.
- Bot updates are spread across ticks so 40 bots do not all think at once.
- A developer view shows what each bot is planning and why, for balancing.
- Bots get generated names, banners, short histories and their own voice in diplomacy messages.

## Diplomacy, trade and alliances

Diplomacy runs on relations, trust and influence points. You can befriend, trade with, bind, threaten or betray any bot lord, and alliances give the clan-style teamwork of the genre without needing real players.

### Diplomatic actions

| Action | Effect |
| --- | --- |
| Send an envoy or gift | Raises relations over time |
| Trade agreement | Lower tariffs, caravans can enter their markets |
| Non-aggression pact | Neither side attacks for a set time; breaking it ruins your reputation |
| Military access | Your armies can cross their land |
| Alliance | Shared vision, called to help in defensive wars, shared shrine buffs |
| Vassalage | They pay tribute and follow you to war; you must protect them |
| Marriage | Strong, lasting bond; can bring a dowry (later phase) |
| Demand tribute | Gold or goods every month, or war |
| Declare war | Needs a reason (a claim, an insult, faith) or costs reputation |
| Peace treaty | Terms can include gold, land, vassalage, prisoners and pacts |
| Embargo | Cuts their trade with you and your allies |

### Alliances

- Up to 8 lords per alliance, with a leader and shared goals.
- Members see what each other sees and get alerts when an ally is attacked.
- Alliances compete to hold ancient shrines, which give buffs to every member.
- An alliance ranking shows combined land, wealth and victory points.
- You can found an alliance, join a bot alliance, or be expelled from one.

### Trade

- Set up trade routes between your settlements and foreign markets.
- Caravans travel by road and ships by sea. Both can be raided or escorted.
- Tariffs and tolls earn gold from traffic through your land.
- A smuggler opens black-market trade that dodges embargoes, at a risk.

### Espionage

| Mission | Effect |
| --- | --- |
| Gather intelligence | Reveals armies, stockpiles and plans |
| Sabotage | Damages a building or burns a granary |
| Steal technology | Copies a technology you lack |
| Incite revolt | Raises unrest in an enemy province |
| Bribe | Turns an enemy staff member into your informant |
| Counter-espionage | Finds and catches enemy spies |

Spies who are caught damage relations and can start wars.

## Events, quests and PvE

The world pushes back even when no lord attacks you. Random events ask you to decide, quests give goals and rewards, and bandits, ruins and a late-game invasion provide fights that are not against other lords.

### Random events

| Kind | Examples |
| --- | --- |
| Disasters | Plague, famine, drought, flood, fire, earthquake, harsh winter |
| Good fortune | Bumper harvest, gold strike, wandering scholar, migrant wave |
| People | Peasant revolt, noble plot, a staff member's scandal, a duel challenge |
| Omens and culture | Comet, festival, pilgrimage, new heresy |
| World | Trade boom, war between two bots, a free city for sale |

Many events are decision cards with two to four choices, each with clear costs and outcomes, for example "open the granaries" or "let the village fend for itself."

### Quests

- **Tutorial campaign.** A short story that teaches the systems one at a time.
- **Settlement requests.** Build a well, clear the bandits, bring cloth.
- **Bot lord requests.** Help in a war, deliver goods, find a lost heir.
- **Guild contracts.** Deliver 500 planks by autumn for a premium price.
- **Realm goals.** Long goals such as "hold three provinces" for renown and titles.

### Threats from the world

- Bandit camps that grow if left alone and raid nearby farms.
- Raiders from the wild edges of the map.
- **The invasion.** A late-game crisis where a great horde arrives from the map's edge and attacks everyone, forcing even rivals to cooperate.
- An optional fantasy setting adds monster lairs and beasts.

### Exploration and expeditions

- Explore ruins with an explorer and escort to find gold, gear and relics.
- Relics give permanent realm bonuses and can be stolen.
- Expeditions send a hero and a small party on a timed journey with a few choices along the way; the result depends on their skills and the risks you accept.

### Seasonal festivals

Harvest, midwinter and spring festivals bring special events, goods and decorations for a few game weeks.

## Game modes, seasons and victory

There are four modes and five ways to win. Every game ends with a ranking by victory points, so even a game you do not win outright has a score to beat.

### Modes

| Mode | What it is |
| --- | --- |
| Season | A timed game (for example 2 to 6 real hours, or a set number of game years) ranked by victory points, like the genre's seasons but against bots |
| League ladder | Seasons played in order from Bronze up to Legend; each league adds harder bots and new map features |
| Sandbox | No time limit; play as long as you like |
| Scenarios | Hand-made maps with a story and goals, including the tutorial |

### Ways to win

| Victory | How |
| --- | --- |
| Domination | Hold a set share of all land (for example 60%) |
| Economic | Reach a set level of wealth, or control most world trade |
| Diplomatic | Be elected emperor by a council of lords |
| Wonders | Build three wonders and hold them |
| Score | Have the most victory points when the season ends |

### Victory points

Victory points come from land held, population, wealth, battles won, wonders, titles, quests and renown. Unlike the genre's hidden formula, the full scoring is shown in the in-game codex.

### Losing and comebacks

You lose when you have no settlements left. A one-time exile option lets you restart from a single hamlet with your lord, skills and some loyal staff, so a bad war is not the end.

### Game setup options

Map size and seed, number and personalities of bots, difficulty, starting resources, game speed, season length, which victory types count, the fantasy setting on or off, and a peaceful start period before bots may attack.

## UI and UX

The screen is a zoomable map with a resource bar on top and panels that slide in. Every number has a tooltip that explains where it comes from.

### Map view

- Three zoom levels: the whole world, a province, and a single settlement with its tiles and building slots.
- Overlays: ownership, terrain, fertility, deposits, land value, trade routes, supply range, unrest, relations.
- Minimap, drag to pan, scroll to zoom, click to select, right-click to move armies, drag-select several armies.

### Panels

| Panel | Shows |
| --- | --- |
| Top bar | Gold, key resources, date and season, speed controls, alerts |
| Settlement | Buildings, slots, workers, stockpile, taxes, happiness |
| Tile | Terrain, deposits, zoning, buildings, owner, value; buy, claim or sell buttons |
| Realm ledger | Income and spending over time, production and consumption charts |
| People | Roster of hired staff with skills, traits, loyalty and where they work; hiring pools |
| Armies | Every army, its makeup, supplies, general and orders |
| Diplomacy | Every lord, relations, treaties, offers and the alliance screen |
| Research | The technology tree across four eras |
| Lord | Level, skill trees, titles, equipment |
| Journal | Quests, event history, battle reports |
| Codex | Every rule and formula in the game, searchable |

### Controls and help

- Pause at any time and give orders while paused.
- Keyboard shortcuts for every panel and speed setting.
- A step-by-step tutorial and context tips the first time you open each panel.
- Alerts for attacks, shortages, unrest, finished buildings and bot offers, with a click to jump there.

### Look and sound

- Original art: a 2D hex map in a painted-parchment style, simple readable icons, generated banners for each lord.
- Ambient music that shifts between peace and war, plus sound effects for building, battle and alerts.
- Accessibility: color-blind palettes, UI scaling, and nothing that requires fast reflexes.

## Phased build plan

The game is built in nine phases. Phase 1 is a small but complete game, and every later phase adds one layer of depth on top of a game that always works.

| Phase | What gets built | Gate (must pass before the next phase) |
| --- | --- | --- |
| **0 · Foundations** | Project setup, hex map drawing, camera pan and zoom, game clock with pause and speed controls. Seeded world generation with terrain, rivers and biomes; save and load in the browser. | A generated world you can explore, pause, save and reload |
| **1 · First playable game** | Settlements, 4 resources (gold, food, wood, stone), 10 buildings, 3 unit types, simple hiring. Armies move in real time, automatic battles, conquest, 3 basic bot lords. | You can win or lose a full game against 3 bots |
| **2 · Land and economy** | Tile ownership: claim, buy, sell and conquer; zoning; administration capacity; land market. 25+ resources, production chains, 80+ buildings, markets, storage and caravans. | A realm can grow rich through land and trade alone, without fighting |
| **3 · People** | Population classes, needs, happiness and migration; jobs filled from the population. Hiring pools, 30+ professions, skills, traits, loyalty, wages and the royal council. | Hired staff clearly change how well a settlement performs |
| **4 · Military depth** | 12 unit types with counters, equipment needs, generals, morale and veterancy. Fog of war, scouting, supply and attrition, sieges, forts, raiding and prisoners. | Army makeup and terrain decide battles, not just troop numbers |
| **5 · Smart bots and diplomacy** | 8 bot personalities, 5 difficulty levels, goal-based AI running in a Web Worker. Relations, treaties, alliances, vassals, trade routes, espionage and coalitions. | 30 bots run smoothly and each personality feels different |
| **6 · Progression and content** | Lord levels, 4 skill trees, noble titles, equipment and crafting, tech tree across 4 eras. Random events, quests, expeditions, ruins, bandits and the late-game invasion. | Three playthroughs on new seeds each feel different |
| **7 · Modes, balance and polish** | 5 victory types, timed seasons, the league ladder, scenarios, tutorial and in-game codex. Bot-versus-bot balance runs, art and sound pass, settings and accessibility. | Version 1.0, a complete single-player game |
| **8 · Online multiplayer (later)** | Move the simulation core to a server; accounts, shared worlds and real-time sync. Bots fill empty seats, so real players and bots share the same world. | Decided after version 1.0 |

Each phase ends at a gate: a test the game must pass before the next phase starts.

### Working rules

- Every phase ends with a build you can play.
- New content (buildings, units, professions) is added through data tables, so it can grow without new code.
- Balance is checked by running bot-versus-bot games at high speed.
- Phase 0 was built with the suggested defaults for the open questions below (historical setting, 2D hex map, real time with pause, 2 to 4 hour seasons, hybrid control, the name Realmforge). Any of them can still change.
- Phase 1 is built and passes its gate. In 12 bot-only test games on new worlds, every game ended in a win or a loss, most within 2 to 3 game years. Two rules were added to make sure games end: a time limit (5 years by default, after which the strongest lord wins), and a cap on houses per settlement that grows with its size. Starting places are chosen so that every lord can feed their capital. Bot AI still runs on the main thread; the Web Worker comes with the larger bot counts of Phase 5.

## Later: online multiplayer

Multiplayer is not in version 1.0, but the game is built so it can be added without a rewrite. Because every action is a command and the simulation never depends on the screen, the same core can later run on a server.

### Rules to follow from day one

- No game logic in the UI; the UI only sends commands and draws state.
- All randomness comes from a seeded generator.
- Time is counted in ticks, never read from the computer clock.
- Every player and bot action is a small command that can be saved and sent over a network.
- Bots use the same commands as players, so they can fill empty seats in online worlds.

### What multiplayer would need

| Piece | Purpose |
| --- | --- |
| Game server (Node.js) | Runs the simulation; the only source of truth, which also stops cheating |
| Real-time connection (WebSockets) | Sends commands to the server and world updates to players |
| Database | Stores accounts, worlds and saves |
| Accounts and login | Identity, friends, reports |
| World and season manager | Starts worlds, ends seasons, keeps leaderboards |
| Offline protection | Shields or watch hours while a player sleeps, as the genre does |
| Chat and moderation | Alliance chat, reporting, filters |

A business model, if any, should be decided before multiplayer. Cosmetic-only purchases avoid the pay-to-win complaints that follow the genre.

## Open questions

These choices shape the first build. Each has a suggested default if you have no preference.

- [ ] Setting: historical medieval, or medieval fantasy with monsters? Default: historical, with fantasy as an option later.
- [ ] Map look: 2D hex map or 3D? Default: 2D hex, which is faster to build and runs well in any browser.
- [ ] Game length: how long should one season take in real time? Default: 2 to 4 hours, with sandbox for longer play.
- [ ] Time: real time with pause, or always real time? Default: real time with pause and speed controls.
- [ ] Detail: manage every building yourself, or rely on hired staff? Default: both, with automation you can switch on per settlement.
- [ ] Name: keep Realmforge as the working title or choose another?
- [x] Where it lives: a single web page, or a project folder with code on GitHub? Answer: GitHub, in this repository.
