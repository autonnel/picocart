import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { currentTenantId, withTenantWhere } from '@/lib/repositories/tenant-helpers';
import { definitions, FieldError } from './store';
import { type Owner, type Identifier, type Definition } from './types';

type Change =
  | { action: 'create'; field: Definition }
  | { action: 'rename'; field: Identifier & { displayName: string } }
  | { action: 'delete'; field: Identifier };

async function inUse(tx: Prisma.TransactionClient, owner: Owner, { key }: Identifier) {
  const metafields = { array_contains: [{ key }] };
  const where = withTenantWhere({ metafields });
  const select = { id: true };
  switch (owner) {
    case 'Product': return tx.product.findFirst({ where, select });
    case 'ProductVariant': return tx.productVariant.findFirst({ where, select });
    case 'Order': return tx.order.findFirst({ where, select });
    case 'LineItem': return tx.orderLineItem.findFirst({ where: { order: withTenantWhere({}), metafields }, select });
    case 'Customer': return tx.customer.findFirst({ where, select });
  }
}

export async function changeDefinition(ownerType: Owner, change: Change) {
  return prisma.$transaction(async tx => {
    const scope = 'metafields:' + currentTenantId() + ':' + ownerType;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${scope}))`;
    const { key } = change.field;
    const where = withTenantWhere({ ownerType, key });
    const rows = await definitions(ownerType, tx);
    const existing = rows.find(d => d.key === change.field.key);
    if (change.action === 'create' && existing) throw new FieldError('This key already exists.', 409);
    if (change.action !== 'create' && !existing) throw new FieldError('Definition not found.', 404);
    if (change.action !== 'delete') {
      const displayName = change.field.displayName;
      if (rows.some(d => d !== existing && d.displayName.toLowerCase() === displayName.toLowerCase())) {
        throw new FieldError('Choose a different display name for this resource.', 409);
      }
    }
    if (change.action === 'create') {
      if (rows.length >= 100) throw new FieldError('The limit is 100 definitions per resource.', 409);
      await tx.metafieldDefinition.create({ data: { ...where, displayName: change.field.displayName, type: change.field.type } });
    } else if (change.action === 'rename') {
      await tx.metafieldDefinition.updateMany({ where, data: { displayName: change.field.displayName } });
    } else {
      if (await inUse(tx, ownerType, change.field)) {
        throw new FieldError('This field has saved values. Clear them before deleting its definition.', 409);
      }
      await tx.metafieldDefinition.deleteMany({ where });
    }
    return definitions(ownerType, tx);
  });
}
