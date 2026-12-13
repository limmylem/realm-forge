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
export function openDialog(title: string, body: HTMLElement, footer?: HTMLElement, className = ''): () => void {
  closeDialog();
  const heading = el('h2', 'dialog-title', title);
  heading.id = 'dialog-title';
  const closeBtn = button('Close', () => close(), 'btn btn-quiet dialog-close', 'Close (Esc)');
  const dialog = el('div', `dialog ${className}`.trim(), el('div', 'dialog-head', heading, closeBtn), body, footer);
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

// ---------- Seeds ----------

const WORDS_A = ['amber', 'iron', 'silver', 'misty', 'golden', 'quiet', 'stormy', 'ancient', 'green', 'frozen', 'hidden', 'royal', 'wild', 'scarlet', 'northern', 'sunny'];
const WORDS_B = ['vale', 'crown', 'river', 'march', 'forest', 'harbor', 'keep', 'meadow', 'ridge', 'isle', 'moor', 'realm', 'coast', 'banner', 'hollow', 'wold'];

/** A friendly random seed such as "misty-harbor-482". Uses real randomness: only for new games. */
export function randomSeed(): string {
  const pick = (list: string[]) => list[Math.floor(Math.random() * list.length)];
  return `${pick(WORDS_A)}-${pick(WORDS_B)}-${Math.floor(Math.random() * 900 + 100)}`;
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

/** A button that asks for a second click instead of a browser confirm box. */
export function deleteButton(
  what: string,
  onDelete: () => Promise<void>,
  labels = { idle: 'Delete', armed: 'Really delete?', title: `Delete the save in ${what}`, armedTitle: 'Click again to delete this save' },
): HTMLButtonElement {
  let armed = false;
  let timer = 0;
  const reset = () => {
    armed = false;
    b.textContent = labels.idle;
    b.classList.remove('btn-danger');
    b.title = labels.title;
  };
  const b = button(labels.idle, async () => {
    if (!armed) {
      armed = true;
      b.textContent = labels.armed;
      b.classList.add('btn-danger');
      b.title = labels.armedTitle;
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
    ['Click', 'Select a settlement, army or tile. Click again to pick the next thing on the same tile'],
    ['Right-click', 'Send the selected army there'],
    ['M', 'Choose where the selected army goes'],
    ['Esc', 'Cancel an order, close a menu, or clear the selection'],
    ['Drag, arrow keys or WASD', 'Move around the map'],
    ['Mouse wheel, pinch, + / -', 'Zoom'],
    ['Space', 'Pause or resume time'],
    ['1, 2, 3, 4', 'Speed 1x, 2x, 5x, 10x'],
    ['R / C', 'Realms rankings / your court'],
    ['O / F', 'Next map overlay / show the whole map'],
    ['H', 'This help'],
  ];
  const table = el('dl', 'facts keys');
  for (const [k, v] of keys) table.append(el('dt', undefined, k), el('dd', undefined, v));
  const steps = el(
    'ol',
    'help-steps',
    el('li', undefined, 'Click your capital (the blue banner). In its Build tab add farms, lumber camps and houses on the land around it.'),
    el('li', undefined, 'Grow: more people pay more tax and work more buildings. A bigger settlement claims more land and unlocks higher building levels.'),
    el('li', undefined, 'In the Army tab recruit spearmen, archers and horsemen. Spears beat horses, horses beat archers, archers beat spears.'),
    el('li', undefined, 'March an army out and right-click a free village (grey) to take it. Settlers can found new settlements on empty land.'),
    el('li', undefined, 'When the peace ends, rival lords may attack you, and you them. Hold most of the settlements, or outlast every rival, to win.'),
  );
  const body = el(
    'div',
    'dialog-body',
    el('p', undefined, 'Realmforge is a strategy game of land, people and war. You and three rival lords start with one settlement each on an open world full of free villages.'),
    steps,
    table,
    el('p', 'muted small', 'A game day lasts about 10 seconds at 1x. Food, wood, stone, taxes and growth are counted once a day. Your game is saved automatically every few minutes.'),
  );
  openDialog('How to play', body, el('div', 'dialog-foot', button('Play', () => closeDialog(), 'btn btn-primary')), 'dialog-wide');
}
