/**
 * Bridge to the claude.ai artifact page the game may be running in.
 * Outside claude.ai none of this exists and the game uses normal browser features.
 */

export interface ClaudeDownloads {
  save(request: { filename: string; data: string | Blob | ArrayBuffer | ArrayBufferView }): Promise<{ status: 'saved' | 'delivered' }>;
}

interface ClaudeRuntime {
  use(name: string): Promise<unknown>;
}

declare global {
  interface Window {
    claude?: ClaudeRuntime;
  }
}

/** True when the page runs inside a claude.ai artifact, where plain downloads are blocked. */
export function inClaudeHost(): boolean {
  return typeof window.claude?.use === 'function';
}

let downloadsPromise: Promise<ClaudeDownloads | null> | null = null;
let downloadsKnown: ClaudeDownloads | null | undefined;

/** Starts asking for the downloads capability. Safe to call many times. */
export function claudeDownloads(): Promise<ClaudeDownloads | null> {
  if (!inClaudeHost()) return Promise.resolve(null);
  downloadsPromise ??= window
    .claude!.use('downloads')
    .then((ns) => (ns && typeof (ns as ClaudeDownloads).save === 'function' ? (ns as ClaudeDownloads) : null))
    .catch(() => null)
    .then((ns) => {
      downloadsKnown = ns;
      return ns;
    });
  return downloadsPromise;
}

/** False once we know this artifact view cannot save files; true otherwise. */
export function fileExportMayWork(): boolean {
  return !inClaudeHost() || downloadsKnown !== null;
}

/** Reads the error code a claude.ai capability call rejected with. */
export function claudeErrorCode(err: unknown): string | undefined {
  if (err && typeof err === 'object' && 'code' in err && typeof (err as { code: unknown }).code === 'string') {
    return (err as { code: string }).code;
  }
  return undefined;
}
