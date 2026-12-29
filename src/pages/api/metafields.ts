import type { APIRoute } from 'astro';
import { z } from 'zod';
import { jsonError, jsonResponse, withAuth } from '@/lib/api-helpers';
import { prisma } from '@/lib/db';
import { FEATURES, userHasFeature } from '@/lib/permissions';
import { definitions, editFields, FieldError, readFields } from '@/lib/metafields/store';
import { owners } from '@/lib/metafields/types';
import { changesSchema } from '@/lib/metafields/validation';

const access = {
  Product: [FEATURES.PRODUCTS, FEATURES.PRODUCTS_WRITE],
  ProductVariant: [FEATURES.PRODUCTS, FEATURES.PRODUCTS_WRITE],
  Order: [FEATURES.ORDERS, FEATURES.ORDERS_WRITE],
  LineItem: [FEATURES.ORDERS, FEATURES.ORDERS_WRITE],
  Customer: [FEATURES.CUSTOMERS, FEATURES.CUSTOMERS_WRITE],
} as const;

const handle: APIRoute = context => {
  const params = context.url.searchParams;
  const parsed = z.enum(owners).safeParse(params.get('ownerType'));
  const id = params.get('id');
  if (!parsed.success || !id) return jsonError('Invalid owner', 400);
  const owner = parsed.data;
  const [read, write] = access[owner];
  return withAuth(read, async ({ request }, { user }) => {
    const canWrite = await userHasFeature(user.id, write);
    if (request.method === 'GET') {
      const row = await readFields(owner, id);
      if (!row) return jsonError('Not found', 404);
      return jsonResponse({ ...row, canWrite, definitions: await definitions(owner) });
    }
    if (!canWrite) return jsonError('Forbidden', 403);
    const body = await request.json().catch(() => null);
    const changes = changesSchema.safeParse(request.method === 'PATCH' ? body :
      request.method === 'DELETE' ? { set: [], remove: [body] } : { set: [body], remove: [] });
    if (!changes.success) return jsonError(changes.error.issues[0].message, 400);
    const { set, remove } = changes.data;
    try {
      const metafields = await prisma.$transaction(tx => editFields(tx, owner, id, set, remove));
      return jsonResponse({ metafields });
    } catch (err) {
      if (err instanceof FieldError) return jsonError(err.message, err.status);
      throw err;
    }
  })(context);
};

export { handle as GET, handle as PATCH, handle as PUT, handle as DELETE };
