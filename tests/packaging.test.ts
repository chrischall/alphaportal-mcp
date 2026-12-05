import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkPackaging, checkReleaseFiles } from '@chrischall/mcp-utils/test';
import { BASE_URL } from '../src/endpoints.js';

const ROOT = join(import.meta.dirname, '..');
const read = (p: string) => JSON.parse(readFileSync(join(ROOT, p), 'utf8'));

// These only fail once a tag exists (npm provenance validates repository.url,
// mcp-publisher 422s a long server.json description, a manifest left out of
// release-please's extra-files falls behind), so assert them up front.
describe('packaging', () => {
  it('meets the fleet publish invariants (package.json, plugin, .mcp.json, server.json, manifest schema)', () => {
    expect(checkPackaging({ root: ROOT, requireFiles: ['.claude-plugin'] })).toEqual([]);
  });

  it('every version-bearing file agrees with package.json and is registered for release-please', () => {
    expect(checkReleaseFiles({ root: ROOT, versionFiles: ['src/version.ts'] })).toEqual([]);
  });

  it('the plugin forwards the refresh token to the npx-launched server', () => {
    expect(read('.mcp.json').mcpServers.alphaportal.env.ALPHAPORTAL_REFRESH_TOKEN).toBe('${ALPHAPORTAL_REFRESH_TOKEN}');
  });

  it('mint.yaml egress allows the host the client actually calls', () => {
    // A base-URL change that outran mint.yaml would pass every unit test and
    // then fail only in production on the isolated tier, where a blocked
    // fetch surfaces as the opaque "could not reach the API".
    const mint = readFileSync(join(ROOT, 'mint.yaml'), 'utf8');
    const allowBlock = mint.match(/egress:\s*\n\s*allow:\s*\n((?:\s*(?:#[^\n]*|-\s*[^\n]+)\n)+)/);
    expect(allowBlock, 'mint.yaml must declare egress.allow').toBeTruthy();
    const hosts = [...allowBlock![1]!.matchAll(/^\s*-\s*(\S+)/gm)].map((m) => m[1]);
    expect(hosts).toContain(new URL(BASE_URL).host);
  });

  it('mint.yaml declares a one-line catalog summary within the 200-char limit', () => {
    // Without `summary` the public mcp-host catalog card shows no description.
    const mint = readFileSync(join(ROOT, 'mint.yaml'), 'utf8');
    const summary = mint.match(/^summary:\s*(.+)$/m)?.[1]?.trim();
    expect(summary, 'mint.yaml must declare a top-level summary').toBeTruthy();
    expect(summary!.length).toBeLessThanOrEqual(200);
  });
});
