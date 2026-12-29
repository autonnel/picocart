import type { APIRoute } from 'astro';
import { z } from 'zod';
import { withAuth, jsonResponse, jsonError } from '@/lib/api-helpers';
import { FEATURES } from '@/lib/permissions';
import { owners } from '@/lib/metafields/types';
import { identifier } from '@/lib/metafields/validation';
import { changeDefinition } from '@/lib/metafields/definitions';
import { definitions, FieldError } from '@/lib/metafields/store';

const named = identifier.extend({ displayName: z.string().trim().min(1).max(120).regex(/^[^\r\n\0]+$/) });
const create = named.extend({ type: z.enum(['single_line_text_field', 'number_decimal']) });
const changes = z.discriminatedUnion('action', [
  z.object({ action: z.literal('create'), field: create.strict() }),
  z.object({ action: z.literal('rename'), field: named.strict() }),
  z.object({ action: z.literal('delete'), field: identifier.strict() }),
]);

const handle: APIRoute = withAuth(FEATURES.SETTINGS_CUSTOM_DATA, async ({ request, url }) => {
  const owner = z.enum(owners).safeParse(url.searchParams.get('ownerType'));
  if (!owner.success) return jsonError('Invalid resource type', 400);
  if (request.method === 'GET') return jsonResponse({ definitions: await definitions(owner.data) });
  const action = { POST: 'create', PUT: 'rename', DELETE: 'delete' }[request.method];
  const input = changes.safeParse({ action, field: await request.json().catch(() => null) });
  if (!input.success) return jsonError(input.error.issues[0].message, 400);
  try {
    const updated = await changeDefinition(owner.data, input.data);
    return jsonResponse({ definitions: updated }, action === 'create' ? 201 : 200);
  } catch (err) {
    if (err instanceof FieldError) return jsonError(err.message, err.status);
    throw err;
  }
});

export { handle as GET, handle as POST, handle as PUT, handle as DELETE };
