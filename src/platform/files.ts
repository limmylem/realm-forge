import { fromPortable, toPortable, type SaveData } from '../core/save';
import { claudeDownloads, claudeErrorCode, inClaudeHost } from './claudeHost';

const MAGIC_GZIP = [0x1f, 0x8b];

async function gzip(text: string): Promise<Blob> {
  if (typeof CompressionStream === 'undefined') return new Blob([text], { type: 'application/json' });
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Response(stream).blob();
}

async function readText(file: Blob): Promise<string> {
  const head = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  if (head[0] === MAGIC_GZIP[0] && head[1] === MAGIC_GZIP[1]) {
    if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot open compressed save files.');
    const stream = file.stream().pipeThrough(new DecompressionStream('gzip'));
    return new Response(stream).text();
  }
  return file.text();
}

export type ExportResult = 'saved' | 'declined' | 'unavailable' | 'busy';

/**
 * Offers the save to the player as a file. Outside claude.ai it downloads a
 * compressed .realm file. Inside a claude.ai artifact, where plain downloads are
 * blocked, it asks the page's downloads capability to save a .realm.json file.
 */
export async function exportSaveFile(data: SaveData, baseName: string): Promise<ExportResult> {
  const json = JSON.stringify(toPortable(data));
  if (inClaudeHost()) {
    const downloads = await claudeDownloads();
    if (!downloads) return 'unavailable';
    try {
      await downloads.save({ filename: `${baseName}.realm.json`, data: new Blob([json], { type: 'application/json' }) });
      return 'saved';
    } catch (err) {
      const code = claudeErrorCode(err);
      if (code === 'declined') return 'declined';
      if (code === 'rate_limited') return 'busy';
      if (code === 'too_large' || code === 'bad_request') throw new Error(`the file could not be saved (${code}).`);
      return 'unavailable';
    }
  }
  const blob = await gzip(json);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${baseName}.realm`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return 'saved';
}

/** Reads a save from a .realm or .realm.json file chosen by the player. */
export async function importSaveFile(file: File): Promise<SaveData> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readText(file));
  } catch {
    throw new Error('This file is not a Realmforge save.');
  }
  return fromPortable(parsed);
}
