import { Application } from 'pixi.js';
import { MAP_SIZES, type MapSizeKey } from './content/mapSizes';
import { Game } from './core/game';
import { deserializeGame, serializeGame, type SaveData, type ViewState } from './core/save';
import { TICKS_PER_SECOND_AT_1X, formatDate, tickToDate, SPEEDS } from './core/time';
import { claudeDownloads } from './platform/claudeHost';
import { exportSaveFile, importSaveFile } from './platform/files';
import { openSaveStore, slotName, type SaveStore, type SlotId } from './platform/storage';
import { Camera } from './render/camera';
import { OVERLAYS, isOverlay, type Overlay } from './render/colors';
import { MapRenderer, tileAt, tileCenter, worldPixelSize } from './render/mapRenderer';
import { closeDialog, dialogOpen, randomSeed, showHelpDialog, showNewWorldDialog, showSaveLoadDialog } from './ui/dialogs';
import { el } from './ui/dom';
import { Minimap } from './ui/minimap';
import { TilePanel } from './ui/tilePanel';
import { TopBar } from './ui/topBar';
import { showToast } from './ui/toast';

/** Real milliseconds between autosaves while the game is running. */
const AUTOSAVE_MS = 3 * 60 * 1000;
/** Never run more than this many ticks in one frame, so a slow frame cannot freeze the page. */
const MAX_TICKS_PER_FRAME = 8;
const PAN_SPEED = 900; // screen pixels per second for keyboard panning
const DRAG_THRESHOLD = 5;

/** Runs the game in the page: owns the simulation, the map view, input and the interface. */
export class App {
  private readonly pixi = new Application();
  private readonly camera = new Camera();
  private store!: SaveStore;
  private game!: Game;
  private renderer: MapRenderer | null = null;
  private overlay: Overlay = 'terrain';
  private hoverTile = -1;
  private selectedTile = -1;
  private accumulator = 0;
  private cameraDirty = true;
  /** The map is only redrawn when something on it changed. */
  private renderDirty = true;
  private ticksSinceAutosave = 0;
  private lastAutosave = 0;
  private readonly keys = new Set<string>();
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private dragDistance = 0;
  private busy = false;

  private readonly topBar: TopBar;
  private readonly tilePanel = new TilePanel();
  private readonly minimap: Minimap;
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
      onNewWorld: () => showNewWorldDialog(this.game.world.sizeKey, (seed, size) => void this.newWorld(seed, size)),
      onSaveLoad: () => void this.openSaveLoad(),
      onHelp: () => showHelpDialog(),
    });
    this.minimap = new Minimap((x, y) => this.camera.centerOn(x, y));
  }

  async start(): Promise<void> {
    this.uiRoot.append(this.topBar.root, this.tilePanel.root, this.minimap.root, this.pausedBadge, this.loading);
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
      }
    }
    if (!loaded) {
      await this.newWorld(randomSeed(), 'medium', false);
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

  private async newWorld(seed: string, size: MapSizeKey, announce = true): Promise<void> {
    const game = await this.withLoading(`Shaping the world "${seed}"…`, () => {
      const g = Game.create(seed, size);
      this.setGame(g);
      return g;
    });
    this.ticksSinceAutosave = 1;
    await this.autosave();
    if (announce) showToast(`New ${MAP_SIZES[size].name.toLowerCase()} world: ${game.world.provinces.length} provinces. Press Space to start time.`);
  }

  private setGame(game: Game, view?: ViewState): void {
    this.game = game;
    if (view && isOverlay(view.overlay)) this.overlay = view.overlay;
    this.renderer?.destroy();
    this.renderer = new MapRenderer(game.world, this.overlay);
    this.pixi.stage.addChild(this.renderer.root);
    const size = worldPixelSize(game.world);
    this.camera.setWorldSize(size.width, size.height);
    if (view) {
      this.camera.zoom = view.zoom;
      this.camera.centerOn(view.x, view.y);
    } else {
      this.camera.fitWorld();
    }
    this.selectedTile = -1;
    this.hoverTile = -1;
    this.accumulator = 0;
    this.topBar.setWorld(game.world.seed, game.world.sizeKey);
    this.topBar.setOverlay(this.overlay);
    this.minimap.setWorld(game.world, this.overlay);
    this.tilePanel.show(game.world, -1, false);
    this.cameraDirty = true;
    this.renderDirty = true;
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

  // ---------- the frame loop ----------

  private frame(deltaMs: number): void {
    if (!this.game || !this.renderer) return;
    const game = this.game;
    game.processCommands();
    this.syncViewSize();

    if (!game.clock.paused && !this.busy) {
      const msPerTick = 1000 / (TICKS_PER_SECOND_AT_1X * game.clock.speed);
      this.accumulator += Math.min(deltaMs, 250);
      let ran = 0;
      while (this.accumulator >= msPerTick && ran < MAX_TICKS_PER_FRAME) {
        game.tick();
        this.accumulator -= msPerTick;
        ran++;
      }
      if (ran === MAX_TICKS_PER_FRAME) this.accumulator = 0;
      this.ticksSinceAutosave += ran;
      if (performance.now() - this.lastAutosave > AUTOSAVE_MS) void this.autosave();
    }

    this.keyboardPan(deltaMs);
    if (this.cameraDirty) {
      this.cameraDirty = false;
      this.renderer.update(this.camera);
      this.minimap.drawViewport(this.camera);
      this.renderDirty = true;
    }
    if (this.renderDirty) {
      this.renderDirty = false;
      this.pixi.render();
    }
    this.topBar.setClock(game.clock);
    this.pausedBadge.classList.toggle('is-visible', game.clock.paused);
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
      if (wasTap && e.button === 0) this.selectAt(e.offsetX, e.offsetY);
    };
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
    canvas.addEventListener('pointerleave', () => {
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
      else this.select(-1);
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
    }
  }

  private tileAtScreen(sx: number, sy: number): number {
    const p = this.camera.screenToWorld(sx, sy);
    return tileAt(this.game.world, p.x, p.y);
  }

  private updateHover(sx: number, sy: number): void {
    this.setHover(this.tileAtScreen(sx, sy));
  }

  private setHover(i: number): void {
    if (i === this.hoverTile) return;
    this.hoverTile = i;
    this.renderer?.setHover(i);
    this.renderDirty = true;
    if (this.selectedTile < 0) this.tilePanel.show(this.game.world, i, false);
  }

  private selectAt(sx: number, sy: number): void {
    const i = this.tileAtScreen(sx, sy);
    this.select(i === this.selectedTile ? -1 : i);
  }

  private select(i: number): void {
    this.selectedTile = i;
    this.renderer?.setSelected(i);
    this.renderDirty = true;
    this.tilePanel.show(this.game.world, i >= 0 ? i : this.hoverTile, i >= 0);
  }

  /** Moves the camera to a tile (used by tests and, later, by alerts). */
  focusTile(i: number): void {
    const c = tileCenter(this.game.world, i);
    this.camera.centerOn(c.x, c.y);
  }
}
