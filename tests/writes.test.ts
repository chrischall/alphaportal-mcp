import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  CONFIRM_ENV_KEYS,
  ELICIT_ACCEPT,
  ELICIT_DECLINE,
  callConfirmed,
  confirmPreview,
  createTestHarness,
  fakeJwt,
  parseToolResult,
  restoreEnvAfterEach,
  textOf,
  type TestHarnessOptions,
} from '@chrischall/mcp-utils/test';
import { buildNotificationBody } from '../src/tools/writes.js';
import { AlphaPortalClient } from '../src/client.js';
import { nullSessionIO } from '../src/session.js';
import { registerWriteTools } from '../src/tools/writes.js';

/** A minimal unsigned JWT with the given `exp` (seconds). */
const jwt = (exp: number): string => fakeJwt({ exp }, { alg: 'HS512' });
const FUTURE = Math.floor(Date.now() / 1000) + 3600;

describe('buildNotificationBody', () => {
  it('flattens categories to the 0/1 wire fields and includes studentId', () => {
    const body = buildNotificationBody({
      studentId: 218652901,
      studentOriginalId: '4895683826',
      preferences: {
        schoolArrival: { pushAm: true, pushPm: false, emailAm: true },
        stopServiced: { pushPm: true },
      },
    });
    expect(body).toMatchObject({
      studentId: 218652901,
      studentOriginalId: '4895683826',
      schoolArrivalNotifyAm: 1,
      schoolArrivalNotifyPm: 0,
      schoolArrivalEmailAm: 1,
      stopServicedNotifyPm: 1,
    });
    // Omitted channels are not sent (partial update is explicit).
    expect(body).not.toHaveProperty('schoolArrivalEmailPm');
    expect(body).not.toHaveProperty('backupBusNotifyAm');
  });

  it('omits studentOriginalId when not provided', () => {
    const body = buildNotificationBody({ studentId: 1, preferences: {} });
    expect(body).toEqual({ studentId: 1 });
  });
});

describe('write tools confirm gate', () => {
  restoreEnvAfterEach(CONFIRM_ENV_KEYS);
  beforeEach(() => {
    for (const k of CONFIRM_ENV_KEYS) delete process.env[k];
  });

  async function harnessWithMock(options?: TestHarnessOptions, userName = 'parent-a@example.com') {
    const fetchImpl = vi.fn(async (url: string) => {
      if (url.includes('/user/profile'))
        return new Response(JSON.stringify({ success: true, data: { Profile: { UserName: userName } } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      if (url.includes('/public/refresh-token'))
        return new Response(
          JSON.stringify({ success: true, data: { token: jwt(FUTURE), refreshToken: jwt(FUTURE) } }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      if (url.includes('/user-students/lightlist'))
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              students: [
                { originalId: '1001', studentName: 'Ada Lovelace', studentId: 42 },
                { originalId: '1002', studentName: 'Alan Turing', studentId: 7 },
              ],
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      return new Response(JSON.stringify({ success: true, data: { ok: true } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as unknown as typeof fetch;
    const client = new AlphaPortalClient({ refreshToken: jwt(FUTURE), sessionIO: nullSessionIO, fetchImpl });
    const harness = await createTestHarness((server) => registerWriteTools(server, client), options);
    const calls = (fragment: string) =>
      (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls
        .map((c) => c[0] as string)
        .filter((u) => u.includes(fragment)).length;
    return { harness, fetchImpl, calls };
  }

  type PhaseOne = {
    status: string;
    confirmToken: string;
    preview: {
      action: string;
      method: string;
      path: string;
      student?: string;
      willSend: Record<string, unknown>;
    };
  };

  it('radius edit phase 1 returns a preview + token and makes no write call', async () => {
    const { harness, calls } = await harnessWithMock();
    const parsed = (await confirmPreview(harness, 'alphaportal_edit_walk_radius', {
      studentId: 42,
      radiusMeters: 800,
    })) as PhaseOne;
    expect(parsed.preview).toEqual({
      action: 'Edit walk-zone radius',
      method: 'POST',
      path: 'AlphaPortal/v1/user-students/radius-edit',
      student: 'Ada Lovelace (42)',
      willSend: { studentId: 42, radius: 800 },
    });
    expect(calls('radius-edit')).toBe(0);
    await harness.close();
  });

  it('flags a studentId that is not on the signed-in account in the preview', async () => {
    const { harness, calls } = await harnessWithMock();
    const parsed = parseToolResult<PhaseOne>(
      await harness.callTool('alphaportal_edit_walk_radius', { studentId: 99, radiusMeters: 800 }),
    );
    expect(parsed.preview.student).toBe('99 (not a student on this account)');
    expect(calls('radius-edit')).toBe(0);
    await harness.close();
  });

  it('names the student in the elicitation prompt too', async () => {
    let shown = '';
    const { harness } = await harnessWithMock({
      elicitation: async (req) => {
        shown = JSON.stringify(req);
        return { action: 'decline' };
      },
    });
    await harness.callTool('alphaportal_edit_walk_radius', { studentId: 42, radiusMeters: 800 });
    expect(shown).toContain('Ada Lovelace (42)');
    await harness.close();
  });

  it('radius edit phase 2 with the token performs the write exactly once', async () => {
    const { harness, calls } = await harnessWithMock();
    const result = await callConfirmed(harness, 'alphaportal_edit_walk_radius', { studentId: 42, radiusMeters: 800 });
    expect(result.isError).toBeFalsy();
    expect(parseToolResult<{ ok: boolean }>(result)).toEqual({ ok: true });
    expect(calls('radius-edit')).toBe(1);
    await harness.close();
  });

  it('replaying a used token is refused as TOKEN_REUSED with no second write', async () => {
    const { harness, calls } = await harnessWithMock();
    const args = { studentId: 42, radiusMeters: 800 };
    const { confirmToken } = parseToolResult<PhaseOne>(
      await harness.callTool('alphaportal_edit_walk_radius', args),
    );
    await harness.callTool('alphaportal_edit_walk_radius', { ...args, confirmToken });
    const replay = await harness.callTool('alphaportal_edit_walk_radius', { ...args, confirmToken });
    expect(textOf(replay)).toContain('TOKEN_REUSED');
    expect(calls('radius-edit')).toBe(1);
    await harness.close();
  });

  it('changing an argument between the phases is refused as DRAFT_CHANGED with no write', async () => {
    const { harness, calls } = await harnessWithMock();
    const { confirmToken } = parseToolResult<PhaseOne>(
      await harness.callTool('alphaportal_edit_walk_radius', { studentId: 42, radiusMeters: 800 }),
    );
    const changed = await harness.callTool('alphaportal_edit_walk_radius', {
      studentId: 42,
      radiusMeters: 1600,
      confirmToken,
    });
    expect(textOf(changed)).toContain('DRAFT_CHANGED');
    expect(calls('radius-edit')).toBe(0);
    await harness.close();
  });

  it('a token minted for one student is refused for another (target bound) with no write', async () => {
    const { harness, calls } = await harnessWithMock();
    const { confirmToken } = parseToolResult<PhaseOne>(
      await harness.callTool('alphaportal_edit_walk_radius', { studentId: 42, radiusMeters: 800 }),
    );
    const other = await harness.callTool('alphaportal_edit_walk_radius', {
      studentId: 43,
      radiusMeters: 800,
      confirmToken,
    });
    expect(textOf(other)).toContain('TOKEN_INVALID');
    expect(calls('radius-edit')).toBe(0);
    await harness.close();
  });

  it('under a shared MCP_CONFIRM_SECRET a token minted for one account is refused for another', async () => {
    process.env.MCP_CONFIRM_SECRET = 'shared-across-tenants-secret-0123456789';
    const a = await harnessWithMock(undefined, 'parent-a@example.com');
    const b = await harnessWithMock(undefined, 'parent-b@example.com');
    const args = { studentId: 42, radiusMeters: 800 };
    const { confirmToken } = parseToolResult<PhaseOne>(await a.harness.callTool('alphaportal_edit_walk_radius', args));
    const cross = await b.harness.callTool('alphaportal_edit_walk_radius', { ...args, confirmToken });
    expect(textOf(cross)).toContain('TOKEN_INVALID');
    expect(b.calls('radius-edit')).toBe(0);
    // The same account still redeems it.
    const same = await a.harness.callTool('alphaportal_edit_walk_radius', { ...args, confirmToken });
    expect(same.isError).toBeFalsy();
    expect(a.calls('radius-edit')).toBe(1);
    await a.harness.close();
    await b.harness.close();
  });

  it('resolves the signed-in account once per client, not on every write', async () => {
    const { harness, calls } = await harnessWithMock();
    const args = { studentId: 42, radiusMeters: 800 };
    const { confirmToken } = parseToolResult<PhaseOne>(await harness.callTool('alphaportal_edit_walk_radius', args));
    await harness.callTool('alphaportal_edit_walk_radius', { ...args, confirmToken });
    expect(calls('/user/profile')).toBe(1);
    await harness.close();
  });

  it('a client that accepts the elicitation prompt gets the write', async () => {
    const { harness, calls } = await harnessWithMock(ELICIT_ACCEPT);
    await harness.callTool('alphaportal_edit_walk_radius', { studentId: 42, radiusMeters: 800 });
    expect(calls('radius-edit')).toBe(1);
    await harness.close();
  });

  it('a client that declines the elicitation prompt gets no write', async () => {
    const { harness, calls } = await harnessWithMock(ELICIT_DECLINE);
    await harness.callTool('alphaportal_edit_walk_radius', { studentId: 42, radiusMeters: 800 });
    expect(calls('radius-edit')).toBe(0);
    await harness.close();
  });

  it('MCP_CONFIRM_MODE=refuse refuses on a client that cannot be prompted', async () => {
    process.env.MCP_CONFIRM_MODE = 'refuse';
    const { harness, calls } = await harnessWithMock();
    const result = await harness.callTool('alphaportal_edit_walk_radius', {
      studentId: 42,
      radiusMeters: 800,
    });
    expect(parseToolResult<{ reason: string }>(result).reason).toBe('confirmation-unsupported');
    expect(calls('radius-edit')).toBe(0);
    await harness.close();
  });

  it('set_notification is annotated destructive + idempotent (fleet-audit#44)', async () => {
    // A partial body can reset the categories it omits (e.g. turn off a
    // child's schoolArrival alerts), and the confirmation is model-mediated on
    // clients without prompts, so the annotation is the host-side safeguard.
    const { harness } = await harnessWithMock();
    const { tools } = await harness.client.listTools();
    const tool = tools.find((t) => t.name === 'alphaportal_set_notification');
    expect(tool?.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
    });
    await harness.close();
  });

  it('no write tool still accepts a confirm parameter', async () => {
    const { harness } = await harnessWithMock();
    const { tools } = await harness.client.listTools();
    for (const t of tools) {
      const props = (t.inputSchema as { properties?: Record<string, unknown> }).properties ?? {};
      expect(props).not.toHaveProperty('confirm');
      expect(props).toHaveProperty('confirmToken');
    }
    await harness.close();
  });

  it('set_notification phase 1 previews the flattened body and makes no write call', async () => {
    const { harness, calls } = await harnessWithMock();
    const parsed = (await confirmPreview(harness, 'alphaportal_set_notification', {
      studentId: 7,
      preferences: { schoolArrival: { pushAm: true } },
    })) as PhaseOne;
    expect(parsed.preview).toMatchObject({
      action: 'Set notification preferences',
      method: 'POST',
      path: 'AlphaPortal/v1/user-students/setnotification',
      student: 'Alan Turing (7)',
    });
    expect(parsed.preview.willSend).toMatchObject({ studentId: 7, schoolArrivalNotifyAm: 1 });
    expect(calls('setnotification')).toBe(0);
    await harness.close();
  });

  it('set_notification phase 2 with the token performs the write exactly once', async () => {
    const { harness, calls } = await harnessWithMock();
    const result = await callConfirmed(harness, 'alphaportal_set_notification', {
      studentId: 7,
      preferences: { schoolArrival: { pushAm: true } },
    });
    expect(result.isError).toBeFalsy();
    expect(calls('setnotification')).toBe(1);
    await harness.close();
  });
});
