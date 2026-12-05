import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  SESSION_DIR_NAME,
  createSessionIO,
  diskSessionIO,
  nullSessionIO,
  openSessionStore,
  sessionFilePath,
} from '../src/session.js';

let dir: string;
let file: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'alphaportal-session-'));
  file = join(dir, 'session.json');
  process.env.ALPHAPORTAL_SESSION_FILE = file;
});
afterEach(() => {
  delete process.env.ALPHAPORTAL_SESSION_FILE;
  rmSync(dir, { recursive: true, force: true });
});

describe('disk session IO', () => {
  it('round-trips a refresh token and rolls it forward', () => {
    expect(diskSessionIO.load('default')).toBeNull();
    diskSessionIO.save('default', 'rt-1');
    expect(existsSync(file)).toBe(true);
    expect(diskSessionIO.load('default')).toBe('rt-1');
    diskSessionIO.save('default', 'rt-2');
    expect(diskSessionIO.load('default')).toBe('rt-2');
  });

  it('normalizes the account key (case-insensitive)', () => {
    diskSessionIO.save('Default', 'rt-x');
    expect(diskSessionIO.load('default')).toBe('rt-x');
  });

  it('clears a stored token', () => {
    diskSessionIO.save('default', 'rt');
    diskSessionIO.clear('default');
    expect(diskSessionIO.load('default')).toBeNull();
  });

  it('degrades to null (never throws) when the store cannot be opened', () => {
    const broken = createSessionIO(() => {
      throw new Error('no filesystem');
    });
    expect(broken.load('default')).toBeNull();
    expect(() => broken.save('default', 'rt')).not.toThrow();
    expect(() => broken.clear('default')).not.toThrow();
  });

  it('the store factory honours ALPHAPORTAL_SESSION_FILE dynamically', () => {
    openSessionStore().add({ accountId: 'default', refreshToken: 'rt', updatedAt: 'now' });
    expect(diskSessionIO.load('default')).toBe('rt');
  });
});

describe('null session IO', () => {
  it('never persists and always loads null', () => {
    nullSessionIO.save('default', 'rt');
    expect(nullSessionIO.load('default')).toBeNull();
  });
});

describe('session file location', () => {
  const saved = { file: process.env.ALPHAPORTAL_SESSION_FILE, data: process.env.MCP_DATA_DIR };
  afterEach(() => {
    for (const [k, v] of [['ALPHAPORTAL_SESSION_FILE', saved.file], ['MCP_DATA_DIR', saved.data]] as const) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  it('ALPHAPORTAL_SESSION_FILE wins outright', () => {
    process.env.ALPHAPORTAL_SESSION_FILE = file;
    process.env.MCP_DATA_DIR = join(dir, 'data');
    expect(sessionFilePath()).toBe(file);
  });

  it('lives under MCP_DATA_DIR (mint.yaml state.dataDir) when the host injects one', () => {
    delete process.env.ALPHAPORTAL_SESSION_FILE;
    process.env.MCP_DATA_DIR = join(dir, 'data');
    expect(sessionFilePath()).toBe(join(dir, 'data', SESSION_DIR_NAME, 'session.json'));
  });

  it('falls back to $HOME/.alphaportal-mcp/session.json', () => {
    delete process.env.ALPHAPORTAL_SESSION_FILE;
    delete process.env.MCP_DATA_DIR;
    expect(sessionFilePath()).toBe(join(homedir(), SESSION_DIR_NAME, 'session.json'));
  });
});
