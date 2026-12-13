import { el } from './dom';

let host: HTMLElement | null = null;

/** Shows a short message at the bottom of the screen. */
export function showToast(text: string, kind: 'info' | 'error' = 'info'): void {
  if (!host) {
    host = el('div', 'toasts');
    host.setAttribute('role', 'status');
    host.setAttribute('aria-live', 'polite');
    document.body.append(host);
  }
  const t = el('div', `toast toast-${kind}`, text);
  host.append(t);
  setTimeout(() => t.classList.add('toast-hide'), kind === 'error' ? 6000 : 2600);
  setTimeout(() => t.remove(), kind === 'error' ? 6600 : 3200);
}
