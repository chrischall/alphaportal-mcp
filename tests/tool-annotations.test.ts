import { describe, it, expect, beforeAll } from 'vitest';
import { annotationProblems, listRegisteredTools, type ListedTool } from '@chrischall/mcp-utils/test';
import { registerAll } from './_registrars.js';

/**
 * Fleet annotation rules over the SERVED tools/list (mcp-utils' kit): every
 * tool declares boolean readOnlyHint/openWorldHint, every write a boolean
 * destructiveHint, and no read claims to be destructive.
 */
describe('every tool declares its annotations', () => {
  let tools: ListedTool[];
  beforeAll(async () => {
    tools = await listRegisteredTools(registerAll);
  });

  it('follows the fleet annotation rules', () => {
    expect(tools).toHaveLength(16);
    expect(annotationProblems(tools)).toEqual([]);
  });

  it('keeps both writes destructive (no tool here restores the prior state)', () => {
    // alphaportal_edit_walk_radius can change transportation eligibility and no
    // tool reads the prior radius back; alphaportal_set_notification may reset
    // categories the call omits. Neither has an inverse in this tool set.
    for (const name of ['alphaportal_edit_walk_radius', 'alphaportal_set_notification']) {
      const ann = tools.find((t) => t.name === name)?.annotations;
      expect(ann, name).toMatchObject({ readOnlyHint: false, destructiveHint: true, openWorldHint: true });
    }
  });
});
