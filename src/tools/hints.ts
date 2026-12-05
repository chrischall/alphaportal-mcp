/**
 * Context-group hints, published on each tool as `_meta.mint` (the mcp-host
 * context-groups contract). The types and builder live in
 * `@chrischall/mcp-utils/mint`; this module only binds the domain.
 *
 * Every tool here is in the `school` group (school-bus transportation). The one
 * canonical read is the notifications feed, for "what's new" — arrival and
 * departure alerts. Nothing here answers "what's due" or "what's on". There is
 * no `subject`: the students can only be listed after the refresh token is
 * resolved, which may need the browser bridge, and this server does no I/O at
 * boot; the brief lines name the student instead.
 */
import { mintMeta } from '@chrischall/mcp-utils/mint';

/** `_meta` for an AlphaPortal tool. */
export const schoolMeta = mintMeta('school');
