import { describe, it, expect, beforeAll } from 'vitest';
import { join } from 'node:path';
import { checkManifestRoster, listRegisteredTools } from '@chrischall/mcp-utils/test';
import { registerAll } from './_registrars.js';

const ROOT = join(import.meta.dirname, '..');

const EXPECTED = [
  'alphaportal_list_students',
  'alphaportal_get_student',
  'alphaportal_get_student_stops',
  'alphaportal_get_bus_location',
  'alphaportal_get_report_link',
  'alphaportal_list_notifications',
  'alphaportal_get_profile',
  'alphaportal_get_account',
  'alphaportal_get_settings',
  'alphaportal_list_schools',
  'alphaportal_list_grades',
  'alphaportal_list_requests',
  'alphaportal_edit_walk_radius',
  'alphaportal_set_notification',
  'alphaportal_session_status',
  'alphaportal_healthcheck',
];

describe('tool registry', () => {
  let names: string[];

  beforeAll(async () => {
    names = (await listRegisteredTools(registerAll)).map((t) => t.name);
  });

  it('registers exactly the expected tools', () => {
    expect([...names].sort()).toEqual([...EXPECTED].sort());
  });

  it('manifest.json roster equals the registered roster (both directions, no blank descriptions)', () => {
    expect(checkManifestRoster({ root: ROOT, registered: names })).toEqual([]);
  });
});
