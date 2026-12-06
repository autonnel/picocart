import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/config/get-config', () => ({ getConfig: async () => undefined }));
import { executeGraphql } from '@/lib/shopify/graphql/handler';
import {
  setOrderRepository,
  type IOrderRepository,
  type ListTrackedOrdersOptions,
  type OrderWithRelations,
} from '@/lib/repositories/order.repository';

const TRACKED = `query TrackedOrders($first: Int, $after: String, $updatedAtMin: DateTime) {
  trackedOrders(first: $first, after: $after, updatedAtMin: $updatedAtMin) {
    nodes { id orderNumber updatedAt fulfillmentStatus trackingNumber trackingCompany }
    pageInfo { hasNextPage endCursor }
  }
}`;
const UPDATE = `mutation OrderFulfillmentUpdate($id: ID!, $status: String!) {
  orderFulfillmentUpdate(id: $id, status: $status) { order { id fulfillmentStatus } userErrors { field message } }
}`;

function order(id: string, minute: number, fulfillmentStatus = 'SHIPPED'): OrderWithRelations {
  return {
    id,
    orderNumber: id.replace('ord', '10'),
    fulfillmentStatus,
    financialStatus: 'PAID',
    trackingNumber: `LP${id}`,
    trackingCompany: 'YunExpress',
    currencyCode: 'USD',
    totalPrice: '1.00',
    subtotalPrice: '1.00',
    taxPrice: '0',
    shippingPrice: '0',
    discountPrice: '0',
    tags: [],
    lineItems: [],
    refunds: [],
    createdAt: new Date('2026-12-01T00:00:00Z'),
    updatedAt: new Date(`2026-12-01T00:${String(minute).padStart(2, '0')}:00Z`),
  } as unknown as OrderWithRelations;
}

let orders: OrderWithRelations[];
let listCalls: ListTrackedOrdersOptions[];

beforeEach(() => {
  orders = [order('ord1', 1), order('ord2', 2, 'UNFULFILLED'), order('ord3', 3)];
  listCalls = [];
  setOrderRepository({
    getById: async (id: string) => orders.find((o) => o.id === id) ?? null,
    listTracked: async (opts: ListTrackedOrdersOptions = {}) => {
      listCalls.push(opts);
      const after = opts.after;
      return orders
        .filter((o) => !after || o.updatedAt > after.updatedAt || (+o.updatedAt === +after.updatedAt && o.id > after.id))
        .slice(0, opts.limit);
    },
    updateStatus: async (id: string, s: { fulfillmentStatus?: string }) => {
      const o = orders.find((x) => x.id === id)!;
      (o as { fulfillmentStatus: string }).fulfillmentStatus = s.fulfillmentStatus!;
      return o;
    },
  } as unknown as IOrderRepository);
});

describe('TrackedOrders', () => {
  it('pages with a cursor and exposes raw fulfillment fields', async () => {
    const first = await executeGraphql({ query: TRACKED, variables: { first: 2, updatedAtMin: '2026-12-01T00:00:00Z' } }, { writeAccess: false });
    const page1 = (first.body.data as any).trackedOrders;
    expect(page1.nodes.map((n: any) => n.id)).toEqual(['gid://shopify/Order/ord1', 'gid://shopify/Order/ord2']);
    expect(page1.nodes[1]).toMatchObject({ fulfillmentStatus: 'UNFULFILLED', trackingNumber: 'LPord2', orderNumber: '102' });
    expect(page1.pageInfo.hasNextPage).toBe(true);
    expect(listCalls[0].updatedAtMin?.toISOString()).toBe('2026-12-01T00:00:00.000Z');

    const second = await executeGraphql({ query: TRACKED, variables: { first: 2, after: page1.pageInfo.endCursor } }, { writeAccess: false });
    const page2 = (second.body.data as any).trackedOrders;
    expect(page2.nodes.map((n: any) => n.id)).toEqual(['gid://shopify/Order/ord3']);
    expect(page2.pageInfo.hasNextPage).toBe(false);
  });

  it('rejects a malformed cursor', async () => {
    const res = await executeGraphql({ query: TRACKED, variables: { after: 'bm9wZQ' } }, { writeAccess: false });
    expect(res.body.errors?.[0].message).toBe('Invalid cursor');
  });
});

describe('OrderFulfillmentUpdate', () => {
  it('requires write access', async () => {
    const res = await executeGraphql({ query: UPDATE, variables: { id: 'gid://shopify/Order/ord1', status: 'DELIVERED' } }, { writeAccess: false });
    expect(res.status).toBe(403);
  });

  it('sets the status', async () => {
    const res = await executeGraphql({ query: UPDATE, variables: { id: 'gid://shopify/Order/ord1', status: 'DELIVERED' } }, { writeAccess: true });
    const out = (res.body.data as any).orderFulfillmentUpdate;
    expect(out.userErrors).toEqual([]);
    expect(out.order.fulfillmentStatus).toBe('DELIVERED');
  });

  it('reports unknown orders and statuses as userErrors', async () => {
    const missing = await executeGraphql({ query: UPDATE, variables: { id: 'nope', status: 'SHIPPED' } }, { writeAccess: true });
    expect((missing.body.data as any).orderFulfillmentUpdate.userErrors[0].field).toEqual(['id']);
    const bad = await executeGraphql({ query: UPDATE, variables: { id: 'ord1', status: 'LOST' } }, { writeAccess: true });
    expect((bad.body.data as any).orderFulfillmentUpdate.userErrors[0].field).toEqual(['status']);
  });
});
