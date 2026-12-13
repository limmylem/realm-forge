import { MAP_SIZES } from '../content/mapSizes';
import { SPEEDS, formatDate, formatHour, tickToDate, type ClockState, type Speed } from '../core/time';
import { OVERLAYS, type Overlay } from '../render/colors';
import { button, el } from './dom';

export interface TopBarHandlers {
  onTogglePause(): void;
  onSpeed(speed: Speed): void;
  onOverlay(overlay: Overlay): void;
  onNewGame(): void;
  onSaveLoad(): void;
  onHelp(): void;
}

const SEASON_CLASSES = ['season-spring', 'season-summer', 'season-autumn', 'season-winter'];

/** The bar across the top: world name, date, speed controls, overlays and menus. */
export class TopBar {
  readonly root: HTMLElement;
  private readonly worldInfo: HTMLElement;
  private readonly dateText: HTMLElement;
  private readonly hourText: HTMLElement;
  private readonly seasonDot: HTMLElement;
  private readonly pauseButton: HTMLButtonElement;
  private readonly speedButtons = new Map<Speed, HTMLButtonElement>();
  private readonly overlaySelect: HTMLSelectElement;
  private lastTick = -1;
  private lastPaused: boolean | null = null;
  private lastSpeed: Speed | null = null;

  constructor(handlers: TopBarHandlers) {
    this.worldInfo = el('div', 'world-info');
    this.seasonDot = el('span', 'season-dot');
    this.dateText = el('span', 'date-text');
    this.hourText = el('span', 'hour-text');
    this.pauseButton = button('Pause', handlers.onTogglePause, 'btn btn-pause', 'Pause or resume (Space)');
    const speeds = el('div', 'speed-group');
    speeds.setAttribute('role', 'group');
    speeds.setAttribute('aria-label', 'Game speed');
    SPEEDS.forEach((s, idx) => {
      const b = button(`${s}x`, () => handlers.onSpeed(s), 'btn btn-speed', `Speed ${s}x (key ${idx + 1})`);
      this.speedButtons.set(s, b);
      speeds.append(b);
    });

    this.overlaySelect = el('select', 'overlay-select');
    this.overlaySelect.title = 'Map overlay (O)';
    this.overlaySelect.setAttribute('aria-label', 'Map overlay');
    for (const o of OVERLAYS) {
      const opt = el('option', undefined, o.name);
      opt.value = o.key;
      this.overlaySelect.append(opt);
    }
    this.overlaySelect.addEventListener('change', () => handlers.onOverlay(this.overlaySelect.value as Overlay));

    this.root = el(
      'header',
      'top-bar',
      el('div', 'brand', 'Realmforge'),
      this.worldInfo,
      el('div', 'spacer'),
      el('div', 'clock', this.seasonDot, el('div', 'clock-text', this.dateText, this.hourText)),
      el('div', 'time-controls', this.pauseButton, speeds),
      el('label', 'overlay-label', el('span', 'overlay-caption', 'Map'), this.overlaySelect),
      el(
        'div',
        'menu-buttons',
        button('New game', handlers.onNewGame, 'btn', 'Start a new game on a new world'),
        button('Save / Load', handlers.onSaveLoad, 'btn', 'Save or load a game'),
        button('?', handlers.onHelp, 'btn btn-help', 'Controls and help (H)'),
        // Inside claude.ai this shows the page's Share button; elsewhere it stays empty.
        document.createElement('claude-share'),
      ),
    );
  }

  setWorld(seed: string, sizeKey: keyof typeof MAP_SIZES): void {
    this.worldInfo.textContent = `World "${seed}" · ${MAP_SIZES[sizeKey].name}`;
    this.worldInfo.title = `Seed: ${seed}. The same seed and size always make the same world.`;
    this.lastTick = -1;
    this.lastPaused = null;
    this.lastSpeed = null;
  }

  setOverlay(overlay: Overlay): void {
    this.overlaySelect.value = overlay;
  }

  /** Cheap to call every frame: only touches the page when something changed. */
  setClock(clock: ClockState): void {
    if (clock.tick !== this.lastTick) {
      this.lastTick = clock.tick;
      const d = tickToDate(clock.tick);
      this.dateText.textContent = formatDate(d);
      this.hourText.textContent = formatHour(d);
      this.seasonDot.className = `season-dot ${SEASON_CLASSES[d.season]}`;
      this.seasonDot.title = d.seasonName;
    }
    if (clock.paused !== this.lastPaused) {
      this.lastPaused = clock.paused;
      this.pauseButton.textContent = clock.paused ? 'Play' : 'Pause';
      this.pauseButton.classList.toggle('is-paused', clock.paused);
      this.pauseButton.setAttribute('aria-pressed', String(clock.paused));
    }
    if (clock.speed !== this.lastSpeed) {
      this.lastSpeed = clock.speed;
      for (const [s, b] of this.speedButtons) {
        b.classList.toggle('is-active', s === clock.speed);
        b.setAttribute('aria-pressed', String(s === clock.speed));
      }
    }
  }
}
