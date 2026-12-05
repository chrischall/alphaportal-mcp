import type { McpServer } from '@modelcontextprotocol/server';
import { client } from '../src/client.js';
import { registerStudentTools } from '../src/tools/students.js';
import { registerNotificationTools } from '../src/tools/notifications.js';
import { registerReferenceTools } from '../src/tools/reference.js';
import { registerWriteTools } from '../src/tools/writes.js';
import { registerSessionTools } from '../src/tools/session.js';
import { registerHealthcheckTools } from '../src/tools/healthcheck.js';

/** Every registrar `src/index.ts` hands to runMcp, bound to the module singleton. */
export function registerAll(server: McpServer): void {
  registerStudentTools(server, client);
  registerNotificationTools(server, client);
  registerReferenceTools(server, client);
  registerWriteTools(server, client);
  registerSessionTools(server, client);
  registerHealthcheckTools(server, client);
}
