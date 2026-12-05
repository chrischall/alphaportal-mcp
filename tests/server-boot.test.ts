/**
 * End-to-end boot guard: the npm bin (`dist/index.js`, with node_modules) and
 * the `.mcpb` bundle (`dist/bundle.js`, copied alone — no node_modules, so an
 * eager import of the externalised `dotenv` would crash it) must both answer
 * `initialize` → `tools/list` with NO refresh token: the deferred-config-error
 * contract. The session file points at a throwaway path so a developer's real
 * saved token is never read or touched.
 */
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { defineServerBootSuite } from '@chrischall/mcp-utils/test';

defineServerBootSuite({
  root: join(import.meta.dirname, '..'),
  // A floor, never the exact count (tests/index.test.ts owns the roster).
  minTools: 15,
  mustInclude: ['alphaportal_session_status', 'alphaportal_list_students', 'alphaportal_healthcheck'],
  blankEnv: ['ALPHAPORTAL_REFRESH_TOKEN'],
  env: { ALPHAPORTAL_SESSION_FILE: join(tmpdir(), `alphaportal-boot-${process.pid}`, 'session.json') },
  timeoutMs: 20_000,
});
