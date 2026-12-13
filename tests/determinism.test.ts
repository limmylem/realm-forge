import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** Source code with comments removed, so documentation can mention forbidden calls. */
function codeOf(file: string): string {
  return readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? filesUnder(p) : p.endsWith('.ts') ? [p] : [];
  });
}

describe('simulation core rules', () => {
  // Roadmap: "All randomness comes from a seeded generator. Time is counted in ticks,
  // never read from the computer clock."
  const files = filesUnder(join(__dirname, '../src/core'));

  it('never uses unseeded randomness or the real clock', () => {
    for (const file of files) {
      const code = codeOf(file);
      expect(code, file).not.toMatch(/Math\.random|Date\.now|performance\.now|new Date\(/);
    }
  });

  it('never touches the page or the renderer', () => {
    for (const file of files) {
      const code = codeOf(file);
      expect(code, file).not.toMatch(/from ['"](pixi\.js|\.\.\/(render|ui|platform))/);
      expect(code, file).not.toMatch(/\bdocument\.|\bwindow\./);
    }
  });
});
