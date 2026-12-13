import { MAP_SIZES, MAP_SIZE_KEYS, type MapSizeKey } from '../content/mapSizes';
import { fileExportMayWork } from '../platform/claudeHost';
import { SLOTS, slotName, type SaveMeta, type SaveStore, type SlotId } from '../platform/storage';
import { button, el } from './dom';

let closeCurrent: (() => void) | null = null;

/** True while a dialog is open. */
export function dialogOpen(): boolean {
  return closeCurrent !== null;
}

export function closeDialog(): void {
  closeCurrent?.();
}

/** Opens a modal dialog. Esc, the close button or a click outside closes it. */
function openDialog(title: string, body: HTMLElement, footer?: HTMLElement): () => void {
  closeDialog();
  const heading = el('h2', 'dialog-title', title);
  heading.id = 'dialog-title';
  const closeBtn = button('Close', () => close(), 'btn btn-quiet dialog-close', 'Close (Esc)');
  const dialog = el('div', 'dialog', el('div', 'dialog-head', heading, closeBtn), body, footer);
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-labelledby', 'dialog-title');
  const backdrop = el('div', 'dialog-backdrop', dialog);
  backdrop.addEventListener('pointerdown', (e) => {
    if (e.target === backdrop) close();
  });
  const previousFocus = document.activeElement as HTMLElement | null;
  document.body.append(backdrop);
  const first = dialog.querySelector<HTMLElement>('input, select, button:not(.dialog-close)');
  (first ?? closeBtn).focus();
  function close() {
    backdrop.remove();
    closeCurrent = null;
    previousFocus?.focus?.();
  }
  closeCurrent = close;
  return close;
}

// ---------- New world ----------

const WORDS_A = ['amber', 'iron', 'silver', 'misty', 'golden', 'quiet', 'stormy', 'ancient', 'green', 'frozen', 'hidden', 'royal', 'wild', 'scarlet', 'northern', 'sunny'];
const WORDS_B = ['vale', 'crown', 'river', 'march', 'forest', 'harbor', 'keep', 'meadow', 'ridge', 'isle', 'moor', 'realm', 'coast', 'banner', 'hollow', 'wold'];

/** A friendly random seed such as "misty-harbor-482". Uses real randomness: only for new games. */
export function randomSeed(): string {
  const pick = (list: string[]) => list[Math.floor(Math.random() * list.length)];
  return `${pick(WORDS_A)}-${pick(WORDS_B)}-${Math.floor(Math.random() * 900 + 100)}`;
}

export function showNewWorldDialog(currentSize: MapSizeKey, onCreate: (seed: string, size: MapSizeKey) => void): void {
  const seedInput = el('input', 'text-input');
  seedInput.type = 'text';
  seedInput.value = randomSeed();
  seedInput.maxLength = 64;
  seedInput.setAttribute('aria-label', 'World seed');
  seedInput.spellcheck = false;
  const sizes = el('div', 'size-options');
  sizes.setAttribute('role', 'radiogroup');
  let chosen: MapSizeKey = currentSize;
  for (const key of MAP_SIZE_KEYS) {
    const s = MAP_SIZES[key];
    const radio = el('input');
    radio.type = 'radio';
    radio.name = 'map-size';
    radio.value = key;
    radio.checked = key === currentSize;
    radio.addEventListener('change', () => (chosen = key));
    sizes.append(
      el('label', 'size-option', radio, el('span', 'size-name', s.name), el('span', 'size-detail', `${(s.width * s.height).toLocaleString()} tiles · ${s.provinces} provinces`)),
    );
  }
  const create = () => {
    const seed = seedInput.value.trim() || randomSeed();
    close();
    onCreate(seed, chosen);
  };
  seedInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') create();
  });
  const body = el(
    'div',
    'dialog-body',
    el('label', 'field-label', 'Seed'),
    el('div', 'seed-row', seedInput, button('Random', () => (seedInput.value = randomSeed()), 'btn')),
    el('p', 'muted small', 'The same seed and size always make the same world, so you can share a seed with a friend.'),
    el('div', 'field-label', 'Map size'),
    sizes,
    el('p', 'warning small', 'Your current game will be replaced. Save it first if you want to keep it.'),
  );
  const footer = el('div', 'dialog-foot', button('Create world', create, 'btn btn-primary'));
  const close = openDialog('New world', body, footer);
}

// ---------- Save and load ----------

export interface SaveLoadHandlers {
  save(slot: SlotId): Promise<void>;
  load(slot: SlotId): Promise<void>;
  remove(slot: SlotId): Promise<void>;
  exportFile(): Promise<void>;
  importFile(file: File): Promise<void>;
}

function timeAgo(ms: number): string {
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(ms).toLocaleDateString();
}

/** A Delete button that asks for a second click instead of a browser confirm box. */
function deleteButton(what: string, onDelete: () => Promise<void>): HTMLButtonElement {
  let armed = false;
  let timer = 0;
  const reset = () => {
    armed = false;
    b.textContent = 'Delete';
    b.classList.remove('btn-danger');
    b.title = `Delete the save in ${what}`;
  };
  const b = button('Delete', async () => {
    if (!armed) {
      armed = true;
      b.textContent = 'Really delete?';
      b.classList.add('btn-danger');
      b.title = 'Click again to delete this save';
      window.clearTimeout(timer);
      timer = window.setTimeout(reset, 4000);
      return;
    }
    window.clearTimeout(timer);
    b.disabled = true;
    await onDelete();
  }, 'btn btn-quiet');
  b.addEventListener('blur', reset);
  reset();
  return b;
}

export async function showSaveLoadDialog(store: SaveStore, handlers: SaveLoadHandlers): Promise<void> {
  const list = el('div', 'slot-list');
  const body = el('div', 'dialog-body', list);
  if (!store.persistent) {
    const tip = fileExportMayWork() ? ' Use "Export to file" to keep your game.' : '';
    body.prepend(el('p', 'warning small', `This page cannot keep saves after it is closed.${tip}`));
  }
  const fileInput = el('input');
  fileInput.type = 'file';
  fileInput.accept = '.realm,.json,application/json,application/gzip';
  fileInput.hidden = true;
  fileInput.addEventListener('change', async () => {
    const f = fileInput.files?.[0];
    if (!f) return;
    close();
    await handlers.importFile(f);
  });
  const footer = el(
    'div',
    'dialog-foot',
    ...(fileExportMayWork()
      ? [button('Export to file', async () => {
          await handlers.exportFile();
        }, 'btn', 'Save this game as a file you can keep or share')]
      : []),
    button('Import from file', () => fileInput.click(), 'btn'),
    fileInput,
  );
  const close = openDialog('Save and load', body, footer);

  const render = async () => {
    const metas = new Map<SlotId, SaveMeta>((await store.list()).map((m) => [m.slot, m]));
    list.replaceChildren();
    for (const slot of SLOTS) {
      const meta = metas.get(slot);
      const info = meta
        ? el('div', 'slot-info', el('div', 'slot-line', `"${meta.seed}" · ${meta.sizeName}`), el('div', 'muted small', `${meta.dateText} · saved ${timeAgo(meta.savedAt)}`))
        : el('div', 'slot-info muted', 'Empty');
      const actions = el('div', 'slot-actions');
      if (slot !== 'autosave') {
        actions.append(button(meta ? 'Overwrite' : 'Save here', async () => {
          await handlers.save(slot);
          await render();
        }, 'btn'));
      }
      if (meta) {
        actions.append(button('Load', async () => {
          close();
          await handlers.load(slot);
        }, 'btn btn-primary'));
        actions.append(deleteButton(slotName(slot), async () => {
          await handlers.remove(slot);
          await render();
        }));
      }
      list.append(el('div', 'slot', el('div', 'slot-name', slotName(slot)), info, actions));
    }
  };
  await render();
}

// ---------- Help ----------

export function showHelpDialog(): void {
  const keys: [string, string][] = [
    ['Drag, or arrow keys / WASD', 'Move around the map'],
    ['Mouse wheel, pinch, or + / -', 'Zoom in and out'],
    ['Click a tile', 'Pin its details in the panel'],
    ['Space', 'Pause or resume time'],
    ['1, 2, 3, 4', 'Speed 1x, 2x, 5x, 10x'],
    ['O', 'Switch map overlay'],
    ['F', 'Show the whole map'],
    ['Esc', 'Clear the pinned tile or close a menu'],
    ['H', 'This help'],
  ];
  const table = el('dl', 'facts keys');
  for (const [k, v] of keys) table.append(el('dt', undefined, k), el('dd', undefined, v));
  const body = el(
    'div',
    'dialog-body',
    el('p', undefined, 'Realmforge is a strategy game about growing a realm on an open world. This first version (Phase 0) lets you generate worlds, explore them, and run the game clock.'),
    table,
    el('p', 'muted small', 'A game day lasts about 10 seconds at 1x. A year has four seasons of 30 days. Your game is saved automatically every few minutes.'),
  );
  openDialog('How to play', body, el('div', 'dialog-foot', button('Start exploring', () => closeDialog(), 'btn btn-primary')));
}
