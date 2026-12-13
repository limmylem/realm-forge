import { el } from './dom';

/** A small label that follows the pointer over the map, e.g. "Arrives in about 2 days". */
export class CursorHint {
  readonly root: HTMLElement;
  private readonly title: HTMLElement;
  private readonly detail: HTMLElement;
  private x = 0;
  private y = 0;

  constructor() {
    this.title = el('div', 'hint-title');
    this.detail = el('div', 'hint-detail');
    this.root = el('div', 'cursor-hint', this.title, this.detail);
    this.root.setAttribute('aria-live', 'polite');
  }

  moveTo(x: number, y: number): void {
    this.x = x;
    this.y = y;
    this.place();
  }

  show(title: string, detail = '', kind: 'info' | 'good' | 'bad' = 'info'): void {
    if (this.title.textContent !== title) this.title.textContent = title;
    if (this.detail.textContent !== detail) this.detail.textContent = detail;
    this.detail.hidden = !detail;
    this.root.className = `cursor-hint is-visible hint-${kind}`;
    this.place();
  }

  hide(): void {
    this.root.classList.remove('is-visible');
  }

  private place(): void {
    const w = this.root.offsetWidth || 200;
    const h = this.root.offsetHeight || 40;
    const left = this.x + 18 + w > window.innerWidth ? this.x - 14 - w : this.x + 18;
    const top = this.y + 20 + h > window.innerHeight ? this.y - 12 - h : this.y + 20;
    this.root.style.transform = `translate(${Math.max(4, left)}px, ${Math.max(4, top)}px)`;
  }
}
