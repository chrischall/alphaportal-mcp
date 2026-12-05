import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');

/**
 * The fpx skill's setup reference is @fetchproxy/cli's shared
 * `skill-reference/SETUP.md`, copied verbatim (the skill ships on its own, so
 * it cannot link into node_modules). This keeps the copy in step with the CLI
 * version in devDependencies: when a bump changes the text, refresh it with
 * `cp node_modules/@fetchproxy/cli/skill-reference/SETUP.md skills/alphaportal-fpx/references/fpx-setup.md`.
 */
describe('alphaportal-fpx shared setup reference', () => {
  it('is an unedited copy of @fetchproxy/cli skill-reference/SETUP.md', () => {
    // The package's exports map hides package.json, so read the installed tree.
    const upstream = readFileSync(
      join(ROOT, 'node_modules', '@fetchproxy', 'cli', 'skill-reference', 'SETUP.md'),
      'utf8',
    );
    const copy = readFileSync(join(ROOT, 'skills', 'alphaportal-fpx', 'references', 'fpx-setup.md'), 'utf8');
    expect(copy).toBe(upstream);
  });

  it('is what SKILL.md points at', () => {
    const skill = readFileSync(join(ROOT, 'skills', 'alphaportal-fpx', 'SKILL.md'), 'utf8');
    expect(skill).toContain('references/fpx-setup.md');
  });
});
