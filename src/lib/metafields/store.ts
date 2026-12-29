import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { withTenantWhere, currentTenantId } from '@/lib/repositories/tenant-helpers';
import { storedFields, type Owner, type Identifier, type Field, type Definition } from './types';
import { fieldsSchema } from './validation';

type Tx = Prisma.TransactionClient;
export class FieldError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

export async function definitions(ownerType: Owner, db: Tx = prisma): Promise<Definition[]> {
  const rows = await db.metafieldDefinition.findMany({
    where: withTenantWhere({ ownerType }),
    select: { displayName: true, key: true, type: true },
    orderBy: [{ displayName: 'asc' }, { key: 'asc' }],
  });
  return rows.map(row => ({ ...row, displayName: row.displayName || row.key, type: row.type as Definition['type'] }));
}

export async function prepareFields(tx: Tx, ownerType: Owner, input: unknown): Promise<Field[]> {
  const parsed = fieldsSchema.safeParse(input);
  if (!parsed.success) throw new FieldError(parsed.error.issues[0].message);
  const fields = parsed.data;
  if (!fields.length) return fields;
  // Allow concurrent value writes, but exclude definition changes until commit.
  const scope = 'metafields:' + currentTenantId() + ':' + ownerType;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtext(${scope}))`;
  const types = new Map((await definitions(ownerType, tx)).map(d => [d.key, d.type]));
  for (const f of fields) {
    const expected = types.get(f.key);
    if (!expected) throw new FieldError('Undefined metafield ' + f.key + '. Define it in Settings > Custom data first.', 409);
    if (expected !== f.type) throw new FieldError(f.key + ' requires type ' + expected, 409);
  }
  return fields;
}

export async function readFields(owner: Owner, id: string, db: Tx = prisma) {
  const where = withTenantWhere({ id });
  const select = { metafields: true };
  switch (owner) {
    case 'Product': return db.product.findFirst({ where, select });
    case 'ProductVariant': return db.productVariant.findFirst({ where: { ...where, product: withTenantWhere({}) }, select });
    case 'Customer': return db.customer.findFirst({ where, select });
    case 'Order': return db.order.findFirst({ where, select });
    case 'LineItem': return db.orderLineItem.findFirst({ where: { id, order: withTenantWhere({}) }, select });
  }
}

export async function editFields(tx: Tx, owner: Owner, id: string, set: Field[], remove: Identifier[]) {
  const row = await readFields(owner, id, tx);
  if (!row) throw new FieldError('Resource not found', 404);
  const current = storedFields(row.metafields);
  const byKey = new Map(current.map(f => [f.key, f]));
  for (const f of remove) byKey.delete(f.key);
  for (const f of set) byKey.set(f.key, f);
  const metafields = await prepareFields(tx, owner, [...byKey.values()]);
  const match = { id, metafields: { equals: current } };
  const update = { where: withTenantWhere(match), data: { metafields } };
  let count: number;
  switch (owner) {
    case 'Product': count = (await tx.product.updateMany(update)).count; break;
    case 'ProductVariant':
      count = (await tx.productVariant.updateMany({
        ...update, where: { ...update.where, product: withTenantWhere({}) },
      })).count;
      if (count) await tx.product.updateMany({
        where: withTenantWhere({ variants: { some: { id } } }), data: { updatedAt: new Date() },
      });
      break;
    case 'Customer': count = (await tx.customer.updateMany(update)).count; break;
    case 'Order': count = (await tx.order.updateMany(update)).count; break;
    case 'LineItem':
      count = (await tx.orderLineItem.updateMany({
        where: { ...match, order: withTenantWhere({}) }, data: { metafields },
      })).count;
      if (count) await tx.order.updateMany({
        where: withTenantWhere({ lineItems: { some: { id } } }), data: { updatedAt: new Date() },
      });
      break;
  }
  if (!count) throw new FieldError('Metafields changed. Reload and retry.', 409);
  return metafields;
}
