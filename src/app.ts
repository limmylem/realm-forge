import { Application } from 'pixi.js';
import { BIOMES } from './content/biomes';
import { buildingInfo, type BuildingKey } from './content/buildings';
import { BOT_COUNT, DEFAULT_PEACE_DAYS, DEFAULT_YEARS } from './content/lords';
import { MAP_SIZES, type MapSizeKey } from './content/mapSizes';
import { FOUND_MAX_DISTANCE, SETTLER_SPEED } from './content/settlements';
import { troopCount, troopStrength } from './content/units';
import { Game } from './core/game';
import type { RealmCommand } from './core/realm/commands';
import { buildProblem } from './core/realm/commands';
import { armySpeed, defenseStrength, foundProblem, hostile } from './core/realm/military';
import { findPath, pathCost } from './core/realm/path';
import { staffSkill } from './core/realm/people';
import type { NewGameOptions } from './core/realm/setup';
import { bestTileFor } from './core/realm/setup';
import { PLAYER_ID, armiesAt, armyById, settlementAt, type Army } from './core/realm/state';
import { deserializeGame, serializeGame, type SaveData, type ViewState } from './core/save';
import { DAYS_PER_YEAR, TICKS_PER_SECOND_AT_1X, formatDate, tickToDate, SPEEDS } from './core/time';
import { claudeDownloads } from './platform/claudeHost';
import { exportSaveFile, importSaveFile } from './platform/files';
import { openSaveStore, slotName, type SaveStore, type SlotId } from './platform/storage';
import { Camera } from './render/camera';
import { OVERLAYS, isOverlay, type Overlay } from './render/colors';
import { MapRenderer, tileAt, tileCenter, worldPixelSize } from './render/mapRenderer';
import { CursorHint } from './ui/cursorHint';
import { closeDialog, dialogOpen, randomSeed, showHelpDialog, showSaveLoadDialog } from './ui/dialogs';
import { button, el } from './ui/dom';
import { EventLog } from './ui/eventLog';
import { showCourtDialog, showGameOverDialog, showNewGameDialog, showRealmsDialog, showReportDialog } from './ui/gameDialogs';
import { Minimap } from './ui/minimap';
import { RealmBar } from './ui/realmBar';
import { SidePanel, selectionKey, type Selection } from './ui/sidePanel';
import { showToast } from './ui/toast';
import { TopBar } from './ui/topBar';
import { landYield, oddsText, swatch, timeLeft } from './ui/uiKit';

/** Real milliseconds between autosaves while the game is running. */
const AUTOSAVE_MS = 3 * 60 * 1000;
/** Never run more than this many ticks in one frame, so a slow frame cannot freeze the page. */
const MAX_TICKS_PER_FRAME = 8;
const PAN_SPEED = 900; // screen pixels per second for keyboard panning
const DRAG_THRESHOLD = 5;
/** How often the panels are refreshed from the simulation. */
const UI_MS = 250;
/** The minimap is redrawn at most this often when territory changes. */
const MINIMAP_MS = 1000;

/** What a click on the map does right now. */
type Mode =
  | { kind: 'none' }
  | { kind: 'move'; army: number }
  | { kind: 'found'; settlement: number }
  | { kind: 'place'; settlement: number; building: BuildingKey };

/** Runs the game in the page: owns the simulation, the map view, input and the interface. */
export class App {
  private readonly pixi = new Application();
  private readonly camera = new Camera();
  private store!: SaveStore;
  private game!: Game;
  private renderer: MapRenderer | null = null;
  private overlay: Overlay = 'terrain';
  private hoverTile = -1;
  private sel: Selection = { kind: 'none' };
  private mode: Mode = { kind: 'none' };
  private accumulator = 0;
  private cameraDirty = true;
  /** The map is only redrawn when something on it changed. */
  private renderDirty = true;
  private armiesDirty = true;
  private minimapDirty = false;
  private lastMinimap = 0;
  private lastUi = 0;
  private uiDirty = true;
  private ticksSinceAutosave = 0;
  private lastAutosave = 0;
  private readonly keys = new Set<string>();
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private pointer = { x: 0, y: 0, over: false };
  private dragDistance = 0;
  private busy = false;
  private gameOverShown = false;
  private readonly warned = new Set<number>();
  private newGameDefaults = { playerName: 'You', peaceDays: DEFAULT_PEACE_DAYS, bots: BOT_COUNT, years: DEFAULT_YEARS };

  private readonly topBar: TopBar;
  private readonly realmBar: RealmBar;
  private readonly sidePanel: SidePanel;
  private readonly eventLog: EventLog;
  private readonly minimap: Minimap;
  private readonly hint = new CursorHint();
  private readonly modeText = el('span', 'mode-text');
  private readonly modeBanner: HTMLElement;
  private readonly pausedBadge = el('div', 'paused-badge', 'Paused');
  private readonly loading = el('div', 'loading', el('div', 'loading-text', 'Shaping the world…'));

  constructor(
    private readonly mapRoot: HTMLElement,
    private readonly uiRoot: HTMLElement,
  ) {
    this.topBar = new TopBar({
      onTogglePause: () => this.game.enqueue({ type: 'togglePause' }),
      onSpeed: (speed) => {
        this.game.enqueue({ type: 'setSpeed', speed });
        this.game.enqueue({ type: 'setPaused', paused: false });
      },
      onOverlay: (o) => this.setOverlay(o),
      onNewGame: () => this.openNewGame(),
      onSaveLoad: () => void this.openSaveLoad(),
      onHelp: () => showHelpDialog(),
    });
    this.realmBar = new RealmBar({ onRealms: () => this.openRealms(), onCourt: () => this.openCourt() });
    this.sidePanel = new SidePanel({
      game: () => this.game,
      run: (c) => this.game.run(c),
      select: (s, center) => this.select(s, center),
      startMove: (id) => this.startMove(id),
      startFound: (id) => this.startFound(id),
      startPlace: (id, key) => this.startPlace(id, key),
      openCourt: () => this.openCourt(),
      changed: () => this.refreshUi(true),
    });
    this.eventLog = new EventLog({
      onJump: (tile) => this.jumpTo(tile),
      onReport: (id) => showReportDialog(this.game.realm, this.game.world, id, (tile) => this.jumpTo(tile)),
    });
    this.minimap = new Minimap((x, y) => this.camera.centerOn(x, y));
    this.modeBanner = el('div', 'mode-banner', this.modeText, button('Cancel', () => this.endMode(), 'btn btn-small', 'Cancel (Esc)'));
  }

  async start(): Promise<void> {
    const hud = el('div', 'hud-top', this.topBar.root, this.realmBar.root);
    // Panels sit just below the header, whose height changes when it wraps on narrow screens.
    new ResizeObserver(() => document.documentElement.style.setProperty('--hud-h', `${hud.offsetHeight}px`)).observe(hud);
    this.uiRoot.append(
      hud,
      this.sidePanel.root,
      this.eventLog.root,
      this.minimap.root,
      this.pausedBadge,
      this.modeBanner,
      this.hint.root,
      this.loading,
    );
    await this.pixi.init({
      resizeTo: this.mapRoot,
      background: 0x14273a,
      antialias: true,
      autoDensity: true,
      resolution: Math.min(2, window.devicePixelRatio || 1),
    });
    this.mapRoot.append(this.pixi.canvas);
    // Draw on demand instead of every frame: a still map costs nothing.
    this.pixi.ticker.remove(this.pixi.render, this.pixi);
    this.camera.setViewSize(this.pixi.screen.width, this.pixi.screen.height);
    this.camera.onChange(() => (this.cameraDirty = true));
    void claudeDownloads(); // inside claude.ai, ask early so Export is ready when needed
    this.store = await openSaveStore();

    const auto = await this.store.read('autosave').catch(() => null);
    let loaded = false;
    if (auto) {
      try {
        await this.loadData(auto, 'Welcome back. Your last game was restored.');
        loaded = true;
      } catch (err) {
        console.warn('Could not restore the autosave', err);
        showToast(`Your last game could not be restored: ${(err as Error).message}`, 'error');
      }
    }
    if (!loaded) {
      await this.newGame(randomSeed(), 'small', {}, false);
      showHelpDialog();
    }

    this.bindInput();
    this.pixi.ticker.add(() => this.frame(this.pixi.ticker.deltaMS));
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') void this.autosave();
    });
  }

  // ---------- game lifecycle ----------

  private async withLoading<T>(text: string, work: () => T): Promise<T> {
    this.busy = true;
    (this.loading.firstChild as HTMLElement).textContent = text;
    this.loading.classList.add('is-visible');
    // Let the page paint the loading message before the heavy work starts.
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 30)));
    try {
      return work();
    } finally {
      this.loading.classList.remove('is-visible');
      this.busy = false;
    }
  }

  private async newGame(seed: string, size: MapSizeKey, options: NewGameOptions, announce = true): Promise<void> {
    const game = await this.withLoading(`Shaping the world "${seed}"…`, () => {
      const g = Game.create(seed, size, options);
      this.setGame(g);
      return g;
    });
    this.ticksSinceAutosave = 1;
    await this.autosave();
    if (announce) {
      const capital = game.realm.settlements[game.realm.lords[PLAYER_ID].capital];
      showToast(`A new ${MAP_SIZES[size].name.toLowerCase()} world. You rule ${capital.name}. Press Space to start time.`);
    }
  }

  private openNewGame(): void {
    const realm = this.game.realm;
    showNewGameDialog(
      {
        size: this.game.world.sizeKey,
        playerName: realm.lords[PLAYER_ID].name,
        peaceDays: realm.settings.peaceDays,
        bots: realm.lords.filter((l) => l.kind === 'bot').length || this.newGameDefaults.bots,
        years: Math.round(realm.settings.dayLimit / DAYS_PER_YEAR),
      },
      (choice) => {
        this.newGameDefaults = choice.options;
        void this.newGame(choice.seed, choice.size, choice.options);
      },
    );
  }

  private setGame(game: Game, view?: ViewState): void {
    this.game = game;
    game.onReject((_c, reason) => showToast(reason, 'error'));
    if (view && isOverlay(view.overlay)) this.overlay = view.overlay;
    this.renderer?.destroy();
    this.renderer = new MapRenderer(game.world, game.realm, this.overlay);
    this.pixi.stage.addChild(this.renderer.root);
    const size = worldPixelSize(game.world);
    this.camera.setWorldSize(size.width, size.height);
    if (view) {
      this.camera.zoom = view.zoom;
      this.camera.centerOn(view.x, view.y);
    } else {
      const capital = game.realm.settlements[game.realm.lords[PLAYER_ID].capital];
      this.camera.setZoom(1.1);
      if (capital) {
        const c = tileCenter(game.world, capital.tile);
        this.camera.centerOn(c.x, c.y);
      }
    }
    const realm = game.realm;
    this.sel = { kind: 'none' };
    this.mode = { kind: 'none' };
    this.endMode();
    this.hoverTile = -1;
    this.accumulator = 0;
    this.gameOverShown = realm.status.phase !== 'playing';
    this.warned.clear();
    this.topBar.setWorld(game.world.seed, game.world.sizeKey);
    this.topBar.setOverlay(this.overlay);
    this.minimap.setOwners(
      (i) => {
        const s = realm.tileOwner[i];
        return s >= 0 ? realm.lords[realm.settlements[s].owner].color : -1;
      },
      () => {
        const box = el('div', 'legend-lords');
        for (const l of realm.lords) {
          if (l.kind !== 'neutral' && !l.alive) continue;
          box.append(el('span', 'legend-item', swatch(l.color), l.kind === 'neutral' ? 'Free villages' : l.kind === 'player' ? 'You' : l.name));
        }
        return box;
      },
    );
    this.minimap.setWorld(game.world, this.overlay);
    this.eventLog.reset(realm);
    this.cameraDirty = true;
    this.renderDirty = true;
    this.armiesDirty = true;
    this.refreshUi(true);
  }

  private setOverlay(overlay: Overlay): void {
    this.overlay = overlay;
    this.renderer?.setOverlay(overlay);
    this.renderDirty = true;
    this.topBar.setOverlay(overlay);
    if (this.game) this.minimap.redraw(overlay);
  }

  private view(): ViewState {
    return { x: this.camera.x, y: this.camera.y, zoom: this.camera.zoom, overlay: this.overlay };
  }

  // ---------- saving ----------

  private async saveTo(slot: SlotId, quiet = false): Promise<void> {
    const w = this.game.world;
    const data = serializeGame(this.game.state, this.view());
    await this.store.write(
      {
        slot,
        seed: w.seed,
        sizeName: MAP_SIZES[w.sizeKey].name,
        dateText: formatDate(tickToDate(this.game.clock.tick)),
        savedAt: Date.now(),
      },
      data,
    );
    if (!quiet) showToast(`Saved to ${slotName(slot)}.`);
  }

  private async autosave(): Promise<void> {
    if (!this.game || this.busy || this.ticksSinceAutosave === 0) return;
    try {
      await this.saveTo('autosave', true);
      this.ticksSinceAutosave = 0;
      this.lastAutosave = performance.now();
    } catch (err) {
      console.warn('Autosave failed', err);
    }
  }

  private async loadData(data: SaveData, message: string): Promise<void> {
    await this.withLoading('Loading your realm…', () => {
      const state = deserializeGame(data);
      this.setGame(new Game(state), data.view);
    });
    // The loaded game becomes the one restored next time the page opens.
    this.ticksSinceAutosave = 1;
    await this.autosave();
    showToast(message);
  }

  private async openSaveLoad(): Promise<void> {
    await showSaveLoadDialog(this.store, {
      save: async (slot) => {
        try {
          await this.saveTo(slot);
        } catch (err) {
          showToast(`Could not save: ${(err as Error).message}`, 'error');
        }
      },
      load: async (slot) => {
        try {
          const data = await this.store.read(slot);
          if (!data) throw new Error('That slot is empty.');
          await this.loadData(data, `Loaded ${slotName(slot)}.`);
        } catch (err) {
          showToast(`Could not load: ${(err as Error).message}`, 'error');
        }
      },
      remove: async (slot) => {
        await this.store.remove(slot);
        showToast(`Deleted ${slotName(slot)}.`);
      },
      exportFile: async () => {
        try {
          const day = tickToDate(this.game.clock.tick);
          const base = `realmforge-${this.game.world.seed.replace(/[^\w-]+/g, '-')}-y${day.year}d${day.totalDays + 1}`;
          const result = await exportSaveFile(serializeGame(this.game.state, this.view()), base);
          if (result === 'saved') showToast('Save file downloaded.');
          else if (result === 'declined') showToast('Export cancelled.');
          else if (result === 'busy') showToast('A save prompt is already open.');
          else showToast('Saving files is not available in this view. Your saves stay in the slots.', 'error');
        } catch (err) {
          showToast(`Could not export: ${(err as Error).message}`, 'error');
        }
      },
      importFile: async (file) => {
        try {
          await this.loadData(await importSaveFile(file), `Loaded ${file.name}.`);
        } catch (err) {
          showToast(`Could not import: ${(err as Error).message}`, 'error');
        }
      },
    });
  }

  private openRealms(): void {
    showRealmsDialog(this.game.realm);
  }

  private openCourt(): void {
    showCourtDialog({
      realm: () => this.game.realm,
      tick: () => this.game.clock.tick,
      run: (c) => {
        const r = this.game.run(c);
        this.refreshUi(true);
        return r;
      },
    });
  }

  // ---------- the frame loop ----------

  private frame(deltaMs: number): void {
    if (!this.game || !this.renderer) return;
    const game = this.game;
    const renderer = this.renderer;
    game.processCommands();
    this.syncViewSize();

    const msPerTick = 1000 / (TICKS_PER_SECOND_AT_1X * game.clock.speed);
    let ran = 0;
    if (!game.clock.paused && !this.busy) {
      this.accumulator += Math.min(deltaMs, 250);
      while (this.accumulator >= msPerTick && ran < MAX_TICKS_PER_FRAME) {
        game.tick();
        this.accumulator -= msPerTick;
        ran++;
      }
      if (ran === MAX_TICKS_PER_FRAME) this.accumulator = 0;
      this.ticksSinceAutosave += ran;
      if (performance.now() - this.lastAutosave > AUTOSAVE_MS) void this.autosave();
    }
    if (ran) {
      this.uiDirty = true;
      // The world moved on: a preview route may start somewhere else now.
      if (this.mode.kind !== 'none') this.updateModeHover();
    }
    if (renderer.realm.sync()) {
      this.renderDirty = true;
      this.minimapDirty = true;
    }

    this.keyboardPan(deltaMs);
    if (this.cameraDirty) {
      this.cameraDirty = false;
      renderer.update(this.camera);
      this.minimap.drawViewport(this.camera);
      this.renderDirty = true;
      this.armiesDirty = true;
    }
    const moving = !game.clock.paused && game.realm.armies.some((a) => a.path.length > 0);
    if (this.armiesDirty || moving || ran) {
      this.armiesDirty = false;
      const subTick = game.clock.paused ? 0 : Math.min(1, this.accumulator / msPerTick);
      renderer.realm.drawArmies(subTick, this.sel.kind === 'army' ? this.sel.id : -1);
      this.renderDirty = true;
    }
    if (this.renderDirty) {
      this.renderDirty = false;
      this.pixi.render();
    }
    this.topBar.setClock(game.clock);
    this.pausedBadge.classList.toggle('is-visible', game.clock.paused);

    const now = performance.now();
    // Refresh soon after the world changes, and at least once a second regardless.
    if ((this.uiDirty && now - this.lastUi > UI_MS) || now - this.lastUi > 1000) this.refreshUi();
    if (this.minimapDirty && now - this.lastMinimap > MINIMAP_MS) {
      this.minimapDirty = false;
      this.lastMinimap = now;
      this.minimap.redraw(this.overlay);
    }
  }

  /** Brings the panels up to date with the simulation. */
  private refreshUi(force = false): void {
    if (!this.game) return;
    const realm = this.game.realm;
    this.lastUi = performance.now();
    this.uiDirty = false;
    this.validateSelection();
    this.realmBar.update(realm, this.game.world);
    this.sidePanel.refresh(this.sel, force);
    const fresh = this.eventLog.update(realm);
    let toasts = 0;
    for (const e of fresh) {
      if (toasts >= 3) break;
      const mine = e.lords.includes(PLAYER_ID);
      if (e.kind === 'capture' || e.kind === 'fell' || e.kind === 'peace' || (mine && (e.kind === 'lost' || e.kind === 'battle' || e.kind === 'grew' || e.kind === 'found'))) {
        const bad = (e.kind === 'capture' && e.lords[1] === PLAYER_ID) || e.kind === 'lost' || (e.kind === 'fell' && e.lords[0] === PLAYER_ID);
        showToast(e.text, bad ? 'error' : 'info');
        toasts++;
      }
    }
    this.watchThreats();
    if (realm.status.phase !== 'playing' && !this.gameOverShown) {
      this.gameOverShown = true;
      this.game.enqueue({ type: 'setPaused', paused: true });
      this.endMode();
      showGameOverDialog(realm, this.game.clock.tick, { onNewGame: () => this.openNewGame() });
    }
    if (force) {
      this.armiesDirty = true;
      this.renderDirty = true;
    }
  }

  /** Warns once about each hostile army that marches on one of your settlements. */
  private watchThreats(): void {
    const { realm } = this.game;
    const tick = this.game.clock.tick;
    for (const a of realm.armies) {
      if (a.owner === PLAYER_ID || a.settlers > 0 || !a.path.length || this.warned.has(a.id)) continue;
      const dest = settlementAt(realm, a.path[a.path.length - 1]);
      if (!dest || dest.owner !== PLAYER_ID || !hostile(realm, a.owner, PLAYER_ID, tick)) continue;
      this.warned.add(a.id);
      const who = realm.lords[a.owner].kind === 'neutral' ? 'Free folk' : realm.lords[a.owner].name;
      showToast(`${who} marches on ${dest.name} with ${troopCount(a.troops)} soldiers.`, 'error');
    }
    if (this.warned.size > 50) for (const id of this.warned) if (!armyById(realm, id)) this.warned.delete(id);
  }

  /** Drops a selection or order whose subject is gone. */
  private validateSelection(): void {
    const realm = this.game.realm;
    if (this.sel.kind === 'army' && !armyById(realm, this.sel.id)) this.select({ kind: 'none' });
    const m = this.mode;
    if (m.kind === 'move') {
      const a = armyById(realm, m.army);
      if (!a || a.owner !== PLAYER_ID) this.endMode();
    } else if (m.kind === 'found' || m.kind === 'place') {
      if (realm.settlements[m.settlement]?.owner !== PLAYER_ID) this.endMode();
    }
  }

  /** Keeps the camera in step with the canvas size after the window is resized. */
  private syncViewSize(): void {
    const { width, height } = this.pixi.screen;
    if (width !== this.camera.viewWidth || height !== this.camera.viewHeight) {
      this.camera.setViewSize(width, height);
      this.renderDirty = true;
    }
  }

  private keyboardPan(deltaMs: number): void {
    let dx = 0;
    let dy = 0;
    if (this.keys.has('ArrowLeft') || this.keys.has('a')) dx += 1;
    if (this.keys.has('ArrowRight') || this.keys.has('d')) dx -= 1;
    if (this.keys.has('ArrowUp') || this.keys.has('w')) dy += 1;
    if (this.keys.has('ArrowDown') || this.keys.has('s')) dy -= 1;
    if (dx || dy) {
      const step = (PAN_SPEED * Math.min(deltaMs, 100)) / 1000;
      this.camera.pan(dx * step, dy * step);
    }
  }

  // ---------- selection and orders ----------

  select(sel: Selection, center = false): void {
    const changed = selectionKey(sel) !== selectionKey(this.sel);
    this.sel = sel;
    if (changed && this.mode.kind !== 'none') this.endMode();
    this.renderer?.setSelected(sel.kind === 'tile' ? sel.tile : -1);
    this.renderer?.realm.setSelectedSettlement(sel.kind === 'settlement' ? sel.id : -1);
    this.cameraDirty = true;
    this.armiesDirty = true;
    if (center) {
      const tile = this.selectionTile(sel);
      if (tile >= 0) this.jumpTo(tile, false);
    }
    this.sidePanel.refresh(sel, true);
  }

  private selectionTile(sel: Selection): number {
    const realm = this.game.realm;
    if (sel.kind === 'tile') return sel.tile;
    if (sel.kind === 'settlement') return realm.settlements[sel.id]?.tile ?? -1;
    if (sel.kind === 'army') return armyById(realm, sel.id)?.tile ?? -1;
    return -1;
  }

  /** Where a tile's center is on the screen, in CSS pixels of the map. */
  screenOf(tile: number): { x: number; y: number } {
    const c = tileCenter(this.game.world, tile);
    return {
      x: (c.x - this.camera.x) * this.camera.zoom + this.camera.viewWidth / 2,
      y: (c.y - this.camera.y) * this.camera.zoom + this.camera.viewHeight / 2,
    };
  }

  /** Centers the view on a tile, zooming in if the map is far away. */
  private jumpTo(tile: number, selectIt = true): void {
    if (tile < 0) return;
    const c = tileCenter(this.game.world, tile);
    if (this.camera.zoom < 0.55) this.camera.setZoom(0.9);
    this.camera.centerOn(c.x, c.y);
    if (selectIt) {
      const s = settlementAt(this.game.realm, tile);
      this.select(s ? { kind: 'settlement', id: s.id } : { kind: 'tile', tile });
    }
  }

  private startMove(armyId: number): void {
    const a = armyById(this.game.realm, armyId);
    if (!a || a.owner !== PLAYER_ID || a.settlers > 0) return;
    this.mode = { kind: 'move', army: armyId };
    this.showModeBanner('Click where the army should go. You can also right-click.');
    this.updateModeHover();
  }

  private startFound(settlementId: number): void {
    const { realm, world } = this.game;
    const s = realm.settlements[settlementId];
    if (!s || s.owner !== PLAYER_ID) return;
    this.mode = { kind: 'found', settlement: settlementId };
    const ok: number[] = [];
    const land = realm.landmass[s.tile];
    for (let t = 0; t < world.grid.count; t++) {
      if (realm.landmass[t] !== land || world.grid.distance(s.tile, t) > FOUND_MAX_DISTANCE) continue;
      if (!foundProblem(realm, world, PLAYER_ID, t)) ok.push(t);
    }
    this.renderer?.markTiles(ok);
    this.showModeBanner(ok.length ? `Click a green tile to send settlers from ${s.name}.` : `There is no free spot within ${FOUND_MAX_DISTANCE} tiles of ${s.name}.`);
    this.updateModeHover();
  }

  private startPlace(settlementId: number, key: BuildingKey): void {
    const { realm, world } = this.game;
    const s = realm.settlements[settlementId];
    if (!s || s.owner !== PLAYER_ID) return;
    const ok = s.tiles.filter((t) => buildProblem(realm, world, s, key, t) === null);
    if (!ok.length) {
      showToast(`No free tile of ${s.name}'s land suits a ${buildingInfo(key).name.toLowerCase()}.`, 'error');
      return;
    }
    this.mode = { kind: 'place', settlement: settlementId, building: key };
    this.renderer?.markTiles(ok, bestTileFor(realm, world, s, key));
    this.showModeBanner(`Click a green tile to build a ${buildingInfo(key).name.toLowerCase()}. The gold one is the best spot.`);
    this.updateModeHover();
  }

  private showModeBanner(text: string): void {
    this.modeText.textContent = text;
    this.modeBanner.classList.add('is-visible');
    this.renderDirty = true;
  }

  private endMode(): void {
    this.mode = { kind: 'none' };
    this.modeBanner.classList.remove('is-visible');
    if (this.renderer) {
      this.renderer.markTiles([]);
      this.renderer.realm.drawPreview(this.renderer.preview, -1, null, true);
      this.renderer.setHover(this.hoverTile);
    }
    this.hint.hide();
    this.renderDirty = true;
  }

  /** Route for an army or settlers, or null when there is none (water, another land mass). */
  private route(from: number, to: number): number[] | null {
    const { realm, world } = this.game;
    if (to < 0 || BIOMES[world.biome[to]].water || realm.landmass[from] !== realm.landmass[to]) return null;
    return findPath(world, from, to);
  }

  /** Strength of an army in a fight, roughly, with its commander. */
  private armyStrength(a: Army): number {
    return troopStrength(a.troops) * (1 + 0.06 * staffSkill(this.game.realm, 'army', a.id, 'commander'));
  }

  /** Updates the route preview, tile outline and cursor hint for the current order. */
  private updateModeHover(): void {
    const renderer = this.renderer;
    if (!renderer) return;
    const { realm, world } = this.game;
    const tick = this.game.clock.tick;
    const t = this.hoverTile;
    const m = this.mode;
    this.renderDirty = true;
    if (m.kind === 'none') return;
    if (t < 0 || !this.pointer.over) {
      renderer.realm.drawPreview(renderer.preview, -1, null, true);
      renderer.setHover(-1);
      this.hint.hide();
      return;
    }
    const bad = (title: string, detail = '') => {
      renderer.setHover(t, 'bad');
      this.hint.show(title, detail, 'bad');
    };
    const good = (title: string, detail = '') => {
      renderer.setHover(t, 'good');
      this.hint.show(title, detail, 'good');
    };

    if (m.kind === 'move') {
      const a = armyById(realm, m.army);
      if (!a) return;
      const path = t === a.tile ? [] : this.route(a.tile, t);
      renderer.realm.drawPreview(renderer.preview, a.tile, path, true);
      if (BIOMES[world.biome[t]].water) return bad('Armies cannot cross water yet.');
      if (!path) return bad('There is no land route there.');
      const hours = Math.max(0, pathCost(world, path) - a.progress) / armySpeed(realm, a);
      const eta = path.length ? `Arrives in ${timeLeft(hours)}.` : 'Already here.';
      const dest = settlementAt(realm, t);
      if (dest && dest.owner === PLAYER_ID) return good(`Go to ${dest.name}`, `${eta} The soldiers join its garrison.`);
      if (dest) {
        if (!hostile(realm, PLAYER_ID, dest.owner, tick)) return bad(`The peace protects ${dest.name}`, `Lords may attack each other from day ${realm.settings.peaceDays + 1}.`);
        const odds = oddsText(this.armyStrength(a), defenseStrength(realm, world, dest));
        return good(`Attack ${dest.name}`, `${eta} ${odds.text}`);
      }
      const enemies = armiesAt(realm, t).filter((x) => hostile(realm, PLAYER_ID, x.owner, tick));
      if (enemies.length) {
        const total = enemies.reduce((sum, x) => sum + this.armyStrength(x), 0);
        return good(`Attack the army here`, `${eta} ${oddsText(this.armyStrength(a), total).text} It may move before you arrive.`);
      }
      return good('Move here', eta);
    }

    if (m.kind === 'found') {
      const s = realm.settlements[m.settlement];
      const problem = foundProblem(realm, world, PLAYER_ID, t) ?? (world.grid.distance(s.tile, t) > FOUND_MAX_DISTANCE ? `Too far: settlers go at most ${FOUND_MAX_DISTANCE} tiles from ${s.name}.` : null);
      const path = problem ? null : this.route(s.tile, t);
      renderer.realm.drawPreview(renderer.preview, s.tile, path, true);
      if (problem) return bad('Cannot settle here', problem);
      if (!path) return bad('Cannot settle here', 'There is no land route there.');
      const fert = BIOMES[world.biome[t]].water ? 0 : world.fertility[t];
      return good('Found a settlement here', `Settlers arrive in ${timeLeft(pathCost(world, path) / SETTLER_SPEED)}. Fertility ${fert}.`);
    }

    if (m.kind === 'place') {
      const s = realm.settlements[m.settlement];
      const problem = buildProblem(realm, world, s, m.building, t);
      if (problem) return bad(`No ${buildingInfo(m.building).name.toLowerCase()} here`, problem);
      return good(`Build a ${buildingInfo(m.building).name.toLowerCase()} here`, `${landYield(world, m.building, t).text}.`);
    }
  }

  /** A click on the map while choosing a target. */
  private modeClick(tile: number): void {
    const m = this.mode;
    if (tile < 0) return;
    const run = (c: RealmCommand) => {
      const r = this.game.run(c);
      this.refreshUi(true);
      return r;
    };
    if (m.kind === 'move') {
      if (run({ type: 'moveArmy', lord: PLAYER_ID, army: m.army, target: tile }).ok) this.endMode();
    } else if (m.kind === 'found') {
      const r = run({ type: 'found', lord: PLAYER_ID, settlement: m.settlement, target: tile });
      if (r.ok) {
        this.endMode();
        if (r.id !== undefined) this.select({ kind: 'army', id: r.id });
      }
    } else if (m.kind === 'place') {
      const r = run({ type: 'build', lord: PLAYER_ID, settlement: m.settlement, building: m.building, tile });
      if (r.ok) {
        this.endMode();
        showToast(`Building a ${buildingInfo(m.building).name.toLowerCase()}.`);
      }
    }
  }

  /** Everything that can be selected under a point, armies first. */
  private candidatesAt(sx: number, sy: number): Selection[] {
    const { realm } = this.game;
    const out: Selection[] = [];
    const p = this.camera.screenToWorld(sx, sy);
    const scale = Math.min(4, Math.max(1, 0.75 / this.camera.zoom));
    const near: { a: Army; d: number }[] = [];
    for (const a of realm.armies) {
      const pos = this.renderer!.realm.armyPosition(a, 0);
      const d = Math.hypot(pos.x - p.x, pos.y + 6 * scale - p.y);
      if (d < 13 * scale) near.push({ a, d });
    }
    near.sort((x, y) => Number(y.a.owner === PLAYER_ID) - Number(x.a.owner === PLAYER_ID) || x.d - y.d);
    for (const { a } of near) out.push({ kind: 'army', id: a.id });
    const tile = this.tileAtScreen(sx, sy);
    if (tile >= 0) {
      const s = settlementAt(realm, tile);
      if (s) out.push({ kind: 'settlement', id: s.id });
      out.push({ kind: 'tile', tile });
    }
    return out;
  }

  private selectAt(sx: number, sy: number): void {
    if (this.mode.kind !== 'none') {
      this.modeClick(this.tileAtScreen(sx, sy));
      return;
    }
    const options = this.candidatesAt(sx, sy);
    if (!options.length) {
      this.select({ kind: 'none' });
      return;
    }
    // Clicking the same spot again picks the next thing there.
    const idx = options.findIndex((o) => selectionKey(o) === selectionKey(this.sel));
    this.select(options[(idx + 1) % options.length]);
  }

  /** Right-click: the selected army goes there. */
  private orderAt(sx: number, sy: number): void {
    if (this.mode.kind !== 'none' && this.mode.kind !== 'move') {
      this.endMode();
      return;
    }
    if (this.sel.kind !== 'army') return;
    const a = armyById(this.game.realm, this.sel.id);
    if (!a || a.owner !== PLAYER_ID || a.settlers > 0) return;
    const tile = this.tileAtScreen(sx, sy);
    if (tile < 0) return;
    const r = this.game.run({ type: 'moveArmy', lord: PLAYER_ID, army: a.id, target: tile });
    if (r.ok) this.endMode();
    this.refreshUi(true);
  }

  // ---------- input ----------

  private bindInput(): void {
    const canvas = this.pixi.canvas;
    canvas.style.touchAction = 'none';
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    canvas.addEventListener('pointerdown', (e) => {
      canvas.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
      if (this.pointers.size === 1) this.dragDistance = 0;
    });

    canvas.addEventListener('pointermove', (e) => {
      this.pointer = { x: e.clientX, y: e.clientY, over: true };
      this.hint.moveTo(e.clientX, e.clientY);
      const prev = this.pointers.get(e.pointerId);
      if (!prev) {
        this.updateHover(e.offsetX, e.offsetY);
        return;
      }
      if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        const other = a === prev ? b : a;
        const before = Math.hypot(prev.x - other.x, prev.y - other.y);
        const after = Math.hypot(e.offsetX - other.x, e.offsetY - other.y);
        const midX = (e.offsetX + other.x) / 2;
        const midY = (e.offsetY + other.y) / 2;
        if (before > 0) this.camera.zoomAt(midX, midY, after / before);
        this.camera.pan((e.offsetX - prev.x) / 2, (e.offsetY - prev.y) / 2);
        this.dragDistance += DRAG_THRESHOLD;
      } else {
        this.dragDistance += Math.hypot(e.offsetX - prev.x, e.offsetY - prev.y);
        if (this.dragDistance > DRAG_THRESHOLD) this.camera.pan(e.offsetX - prev.x, e.offsetY - prev.y);
      }
      prev.x = e.offsetX;
      prev.y = e.offsetY;
      this.updateHover(e.offsetX, e.offsetY);
    });

    const release = (e: PointerEvent) => {
      const wasTap = this.pointers.size === 1 && this.dragDistance <= DRAG_THRESHOLD && e.type === 'pointerup';
      this.pointers.delete(e.pointerId);
      if (!wasTap) return;
      if (e.button === 0) this.selectAt(e.offsetX, e.offsetY);
      else if (e.button === 2) this.orderAt(e.offsetX, e.offsetY);
    };
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
    canvas.addEventListener('pointerleave', () => {
      this.pointer.over = false;
      if (this.pointers.size === 0) this.setHover(-1);
    });

    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const amount = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
        this.camera.zoomAt(e.offsetX, e.offsetY, Math.exp(-amount * 0.0015));
      },
      { passive: false },
    );

    window.addEventListener('keydown', (e) => this.onKey(e));
    window.addEventListener('keyup', (e) => this.keys.delete(e.key.length === 1 ? e.key.toLowerCase() : e.key));
    window.addEventListener('blur', () => this.keys.clear());
  }

  private onKey(e: KeyboardEvent): void {
    const target = e.target as HTMLElement | null;
    const typing = target && (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA');
    if (e.key === 'Escape') {
      if (dialogOpen()) closeDialog();
      else if (this.mode.kind !== 'none') this.endMode();
      else this.select({ kind: 'none' });
      return;
    }
    if (typing || dialogOpen() || e.ctrlKey || e.metaKey || e.altKey) return;
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'w', 'a', 's', 'd'].includes(key)) {
      this.keys.add(key);
      e.preventDefault();
      return;
    }
    const center = () => ({ x: this.camera.viewWidth / 2, y: this.camera.viewHeight / 2 });
    switch (key) {
      case ' ':
        e.preventDefault();
        this.game.enqueue({ type: 'togglePause' });
        break;
      case '1':
      case '2':
      case '3':
      case '4':
        this.game.enqueue({ type: 'setSpeed', speed: SPEEDS[Number(key) - 1] });
        this.game.enqueue({ type: 'setPaused', paused: false });
        break;
      case '+':
      case '=':
        this.camera.zoomAt(center().x, center().y, 1.25);
        break;
      case '-':
      case '_':
        this.camera.zoomAt(center().x, center().y, 0.8);
        break;
      case 'o': {
        const idx = OVERLAYS.findIndex((o) => o.key === this.overlay);
        this.setOverlay(OVERLAYS[(idx + 1) % OVERLAYS.length].key);
        break;
      }
      case 'f':
        this.camera.fitWorld();
        break;
      case 'h':
        showHelpDialog();
        break;
      case 'r':
        this.openRealms();
        break;
      case 'c':
        this.openCourt();
        break;
      case 'm':
        if (this.sel.kind === 'army') this.startMove(this.sel.id);
        break;
    }
  }

  private tileAtScreen(sx: number, sy: number): number {
    const p = this.camera.screenToWorld(sx, sy);
    return tileAt(this.game.world, p.x, p.y);
  }

  private updateHover(sx: number, sy: number): void {
    this.setHover(this.tileAtScreen(sx, sy));
    if (this.mode.kind === 'none') this.describeHover(sx, sy);
  }

  private setHover(i: number): void {
    if (i === this.hoverTile) {
      if (i < 0) this.hint.hide();
      return;
    }
    this.hoverTile = i;
    this.renderDirty = true;
    if (this.mode.kind !== 'none') this.updateModeHover();
    else {
      this.renderer?.setHover(i);
      if (i < 0) this.hint.hide();
    }
  }

  /** Names the settlement or army under the pointer. */
  private describeHover(sx: number, sy: number): void {
    if (this.pointers.size > 0 && this.dragDistance > DRAG_THRESHOLD) {
      this.hint.hide();
      return;
    }
    const { realm } = this.game;
    const first = this.candidatesAt(sx, sy)[0];
    const owner = (id: number) => {
      const l = realm.lords[id];
      return l.kind === 'player' ? 'Yours' : l.kind === 'neutral' ? 'Free village' : l.name;
    };
    if (first?.kind === 'army') {
      const a = armyById(realm, first.id)!;
      this.hint.show(a.settlers > 0 ? `Settlers (${a.settlers})` : `Army of ${troopCount(a.troops)}`, owner(a.owner));
    } else if (first?.kind === 'settlement') {
      const s = realm.settlements[first.id];
      this.hint.show(s.name, `${owner(s.owner)} · ${Math.round(s.pop)} people`);
    } else {
      this.hint.hide();
    }
  }
}
