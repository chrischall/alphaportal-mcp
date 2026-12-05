import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import type { AlphaPortalClient } from '../src/client.js';
import { registerNotificationTools } from '../src/tools/notifications.js';
import {
  createTestHarness,
  expectMintHintContract,
  listRegisteredTools,
  mintHintReport,
  textOf,
  type ListedTool,
} from '@chrischall/mcp-utils/test';
import { registerAll } from './_registrars.js';

/**
 * Context-group hints (`_meta.mint`, the mcp-host context-groups contract),
 * asserted against the SERVED tools/list — what a host sees — so a tool added
 * without a decision fails here. The contract rules are mcp-utils' kit; the
 * intent table below is this server's decision.
 */

/** The intent every tool declares — this table is the assertion. */
const EXPECTED_INTENT: Record<string, string> = {
  alphaportal_list_students: 'lookup',
  alphaportal_get_student: 'lookup',
  alphaportal_get_student_stops: 'lookup',
  alphaportal_get_bus_location: 'lookup',
  alphaportal_get_report_link: 'other',
  alphaportal_list_notifications: 'whats-new',
  alphaportal_get_profile: 'lookup',
  alphaportal_get_account: 'lookup',
  alphaportal_get_settings: 'lookup',
  alphaportal_list_schools: 'lookup',
  alphaportal_list_grades: 'lookup',
  alphaportal_list_requests: 'lookup',
  alphaportal_session_status: 'other',
  alphaportal_edit_walk_radius: 'change',
  alphaportal_set_notification: 'turn-on-off',
};

function byIntent(table: Record<string, string>): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [name, intent] of Object.entries(table)) (out[intent] ??= []).push(name);
  for (const names of Object.values(out)) names.sort();
  return out;
}

describe('_meta.mint on every served tool', () => {
  let tools: ListedTool[];

  beforeAll(async () => {
    tools = await listRegisteredTools(registerAll);
  });

  it('meets the host contract: domain school, valid shape, a hint on every tool but the healthcheck', () => {
    expectMintHintContract(tools, { prefix: 'alphaportal', domain: 'school' });
  });

  it('declares the intent table, so a new tool cannot skip the decision', () => {
    const report = mintHintReport(tools, { prefix: 'alphaportal' });
    const actual = Object.fromEntries(
      Object.entries(report.byIntent).map(([intent, names]) => [intent, [...names].sort()]),
    );
    expect(actual).toEqual(byIntent(EXPECTED_INTENT));
  });

  it('marks exactly one tool canonical: notifications for whats-new, with no subject or range', () => {
    expect(mintHintReport(tools, { prefix: 'alphaportal' }).canonical).toEqual(['alphaportal_list_notifications']);
    const mint = tools.find((t) => t.name === 'alphaportal_list_notifications')!._meta!.mint as Record<string, unknown>;
    expect(mint.intent).toBe('whats-new');
    expect(mint).not.toHaveProperty('subject');
    expect(mint).not.toHaveProperty('when');
  });
});

describe('alphaportal_list_notifications view: "brief"', () => {
  let harness: Awaited<ReturnType<typeof createTestHarness>> | undefined;
  afterEach(async () => {
    if (harness) await harness.close();
    harness = undefined;
  });

  function fakeClient(payload: unknown): AlphaPortalClient {
    return { read: vi.fn(async () => payload) } as unknown as AlphaPortalClient;
  }

  async function brief(payload: unknown): Promise<Record<string, unknown>> {
    harness = await createTestHarness((server) => registerNotificationTools(server, fakeClient(payload)));
    const result = await harness.callTool('alphaportal_list_notifications', { view: 'brief' });
    return JSON.parse(textOf(result)) as Record<string, unknown>;
  }

  it('answers one line per notification inside the untrusted-data envelope, newest first', async () => {
    const out = await brief({
      notifications: [
        { id: 1, personName: 'Student A', title: 'Arrived at school', body: 'x', creationDate: '2026-11-03T07:41:12' },
        { id: 2, personName: 'Student B', title: 'Bus departed', body: 'y', creationDate: '2026-11-04 15:02:00' },
      ],
    });
    expect(out.untrusted_content).toBe(true);
    expect(String(out.note)).toMatch(/school district/);
    expect(out.data).toEqual([
      'Student B: Bus departed — 2026-11-04T15:02 — bus alert',
      'Student A: Arrived at school — 2026-11-03T07:41 — bus alert',
    ]);
    // Markers precede the third-party text.
    expect(Object.keys(out)[0]).toBe('untrusted_content');
  });

  it('writes "no date" for a notification without a readable date and keeps lines ≤ 120 chars', async () => {
    const out = await brief({
      notifications: [{ title: 'T'.repeat(300), creationDate: 'not a date' }, { title: 'Second' }],
    });
    const lines = out.data as string[];
    expect(lines).toHaveLength(2);
    for (const l of lines) {
      expect(l.length).toBeLessThanOrEqual(120);
      expect(l).toMatch(/ — no date — bus alert$/);
    }
    expect(lines[0]).toMatch(/…/);
  });

  it('escapes an item whose line would start with "-- " or "\\" with one backslash, still ≤ 120 chars', async () => {
    const out = await brief({
      notifications: [
        { title: '-- none', creationDate: '2026-11-04T08:00:00' },
        { title: '\\back', creationDate: '2026-11-03T08:00:00' },
        { personName: '-- error: x', title: 'Arrived', creationDate: '2026-11-02T08:00:00' },
        { title: `-- ${'T'.repeat(300)}`, creationDate: '2026-11-01T08:00:00' },
        { personName: 'Student A', title: '-- inner', creationDate: '2026-10-31T08:00:00' },
      ],
    });
    const lines = out.data as string[];
    expect(lines[0]).toBe('\\-- none — 2026-11-04T08:00 — bus alert');
    expect(lines[1]).toBe('\\\\back — 2026-11-03T08:00 — bus alert');
    expect(lines[2]).toBe('\\-- error: x: Arrived — 2026-11-02T08:00 — bus alert');
    expect(lines[3].startsWith('\\-- TTT')).toBe(true);
    expect(lines[3].length).toBeLessThanOrEqual(120);
    expect(lines[3]).toMatch(/… — 2026-11-01T08:00 — bus alert$/);
    expect(lines[4]).toBe('Student A: -- inner — 2026-10-31T08:00 — bus alert');
  });

  it('flattens control characters and newlines in district text onto one line', async () => {
    const out = await brief({
      notifications: [{ personName: 'Student\tA', title: 'Arrived\nat\u0000 school  ', creationDate: '2026-11-04T08:00:00' }],
    });
    expect(out.data).toEqual(['Student A: Arrived at school — 2026-11-04T08:00 — bus alert']);
  });

  it('escapes a bare "--" title, which the date tail would turn into a note', async () => {
    const out = await brief({ notifications: [{ title: '--', creationDate: '2026-11-04T08:00:00' }] });
    expect(out.data).toEqual(['\\-- — 2026-11-04T08:00 — bus alert']);
  });

  it('accepts an epoch-millisecond date as an ISO date', async () => {
    const out = await brief({ notifications: [{ title: 'Arrived', creationDate: Date.UTC(2026, 10, 4, 12, 30) }] });
    expect(out.data).toEqual(['Arrived — 2026-11-04T12:30Z — bus alert']);
  });

  it('answers "-- none" for an empty feed', async () => {
    expect((await brief({ notifications: [] })).data).toEqual(['-- none']);
    expect((await brief({})).data).toEqual(['-- none']);
  });

  it('accepts a bare array payload', async () => {
    expect((await brief([{ title: 'Arrived' }])).data).toEqual(['Arrived — no date — bus alert']);
  });

  it('shows at most 20 lines and says how many were held back', async () => {
    const notifications = Array.from({ length: 25 }, (_, i) => ({
      title: `N${i}`,
      creationDate: `2026-11-${String(i + 1).padStart(2, '0')}T08:00:00`,
    }));
    const lines = (await brief({ notifications })).data as string[];
    expect(lines).toHaveLength(21);
    expect(lines[0]).toBe('N24 — 2026-11-25T08:00 — bus alert');
    expect(lines[20]).toBe('-- 20 of 25 shown');
  });

  it('leaves the default answer unchanged (the whole payload, fenced)', async () => {
    const upstream = { notifications: [{ title: 'Arrived' }] };
    harness = await createTestHarness((server) => registerNotificationTools(server, fakeClient(upstream)));
    const result = await harness.callTool('alphaportal_list_notifications', {});
    const parsed = JSON.parse(textOf(result)) as Record<string, unknown>;
    expect(parsed.untrusted_content).toBe(true);
    expect(parsed.notifications).toEqual(upstream.notifications);
  });
});
