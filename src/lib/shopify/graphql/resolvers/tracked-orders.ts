import type { OrderFulfillmentStatus } from '@prisma/client';
import { getOrderRepository, type OrderWithRelations } from '@/lib/repositories/order.repository';
import { decodeGid } from '../gid';
import { projectOrder } from '../projectors';
import type { GraphqlVariables } from '../router';
import type { UserError } from './orders';

// Picocart extension (not in Shopify): shipment trackers page through orders that carry a
// tracking number and push SHIPPED / DELIVERED back. Nodes add the raw fulfillment fields,
// because Shopify's fulfillments list is empty while an order is UNFULFILLED.

const FULFILLMENT_STATUSES: OrderFulfillmentStatus[] = ['UNFULFILLED', 'SHIPPED', 'DELIVERED'];

function encodeCursor(order: Pick<OrderWithRelations, 'updatedAt' | 'id'>): string {
  return Buffer.from(`${order.updatedAt.toISOString()}|${order.id}`, 'utf8').toString('base64url');
}

function decodeCursor(cursor: unknown): { updatedAt: Date; id: string } | undefined {
  if (typeof cursor !== 'string' || !cursor) return undefined;
  const [iso, id] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
  const updatedAt = new Date(iso ?? '');
  if (!id || Number.isNaN(updatedAt.getTime())) throw new Error('Invalid cursor');
  return { updatedAt, id };
}

function date(value: unknown, name: string): Date | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const d = new Date(String(value));
  if (Number.isNaN(d.getTime())) throw new Error(`Invalid ${name}`);
  return d;
}

export function projectTrackedOrder(order: OrderWithRelations): Record<string, unknown> {
  return {
    ...projectOrder(order),
    orderNumber: order.orderNumber,
    updatedAt: order.updatedAt.toISOString(),
    fulfillmentStatus: order.fulfillmentStatus,
    trackingNumber: order.trackingNumber ?? null,
    trackingCompany: order.trackingCompany ?? null,
  };
}

export async function resolveTrackedOrders(vars: GraphqlVariables): Promise<Record<string, unknown>> {
  const first = Math.min(Math.max(Number(vars.first) || 50, 1), 250);
  const rows = await getOrderRepository().listTracked({
    updatedAtMin: date(vars.updatedAtMin, 'updatedAtMin'),
    createdAtMin: date(vars.createdAtMin, 'createdAtMin'),
    after: decodeCursor(vars.after),
    limit: first + 1,
  });
  const page = rows.slice(0, first);
  const last = page[page.length - 1];
  return {
    trackedOrders: {
      nodes: page.map(projectTrackedOrder),
      pageInfo: { hasNextPage: rows.length > first, endCursor: last ? encodeCursor(last) : null },
    },
  };
}

export async function resolveOrderFulfillmentUpdate(vars: GraphqlVariables): Promise<Record<string, unknown>> {
  const userErrors: UserError[] = [];
  const status = vars.status as OrderFulfillmentStatus;
  if (!FULFILLMENT_STATUSES.includes(status)) {
    userErrors.push({ field: ['status'], message: `status must be one of ${FULFILLMENT_STATUSES.join(', ')}` });
    return { orderFulfillmentUpdate: { order: null, userErrors } };
  }
  const repo = getOrderRepository();
  const id = decodeGid((vars.id as string) ?? '');
  const order = id ? await repo.getById(id) : null;
  if (!order) {
    userErrors.push({ field: ['id'], message: 'Order not found' });
    return { orderFulfillmentUpdate: { order: null, userErrors } };
  }
  if (order.fulfillmentStatus !== status) await repo.updateStatus(order.id, { fulfillmentStatus: status });
  const fresh = (await repo.getById(order.id)) ?? order;
  return { orderFulfillmentUpdate: { order: projectTrackedOrder(fresh), userErrors } };
}
