type Child = Node | string | null | undefined | false;

/** Creates an element with an optional class name and children. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child);
  }
  return node;
}

/** Creates a button that runs a handler when clicked. */
export function button(label: string, onClick: () => void, className = 'btn', title?: string): HTMLButtonElement {
  const b = el('button', className, label);
  b.type = 'button';
  if (title) b.title = title;
  b.addEventListener('click', onClick);
  return b;
}

/** Formats a 0xRRGGBB color as a CSS color. */
export function cssColor(color: number): string {
  return `#${color.toString(16).padStart(6, '0')}`;
}
