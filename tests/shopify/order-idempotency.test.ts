import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/config/get-config', () => ({ getConfig: async () => undefined }));
import { executeGraphql } from '@/lib/shopify/graphql/handler';
import { setVariantRepository, type IVariantRepository, type VariantWithRelations } from '@/lib/repositories/variant.repository';
import {
  setOrderRepository,
  type IOrderRepository,
  type OrderWithRelations,
  type CreateOrderInput,
} from '@/lib/repositories/order.repository';

const NOW = new Date('2026-12-01T13:27:10.000Z');
const VARIANT_GID = 'gid://shopify/ProductVariant/var11';

const ORDER_CREATE = `mutation OrderCreate($order: OrderCreateOrderInput!) {
  orderCreate(order: $order) { order { id } userErrors { field message } }
}`;
const DRAFT_CREATE = `mutation DraftOrderCreate($input: DraftOrderInput!) {
  draftOrderCreate(input: $input) { draftOrder { id } userErrors { field message } }
}`;
const DRAFT_COMPLETE = `mutation DraftOrderComplete($id: ID!) {
  draftOrderComplete(id: $id) { draftOrder { id order { id } } userErrors { field message } }
}`;

const ORDER = { currency: 'PLN', lineItems: [{ variantId: VARIANT_GID, quantity: 1 }] };

let stored: Array<OrderWithRelations & { externalSource: string | null; externalRef: string | null }>;
let createCalls: number;
let raceOnNextCreate: boolean;

function toOrder(input: CreateOrderInput, n: number) {
  return {
    id: `ord${n}`,
    orderNumber: String(1000 + n),
    currencyCode: input.currencyCode,
    externalSource: input.externalSource ?? null,
    externalRef: input.externalRef ?? null,
    tags: input.tags ?? [],
    lineItems: [],
    refunds: [],
    createdAt: NOW,
    updatedAt: NOW,
  } as unknown as OrderWithRelations & { externalSource: string | null; externalRef: string | null };
}

beforeEach(() => {
  stored = [];
  createCalls = 0;
  raceOnNextCreate = false;
  (globalThis as { prisma?: unknown }).prisma = { appConfig: { findUnique: async () => null } };
  const variant = {
    id: 'var11',
    productId: 'prod1',
    sku: 'SKU1',
    title: 'Default',
    prices: [{ id: 'p', variantId: 'var11', currencyCode: 'PLN', price: '159.99', compareAtPrice: null }],
  } as unknown as VariantWithRelations;
  setVariantRepository({
    getById: async (id: string) => (id === 'var11' ? variant : null),
  } as unknown as IVariantRepository);
  setOrderRepository({
    create: async (input: CreateOrderInput) => {
      createCalls++;
      if (raceOnNextCreate) {
        raceOnNextCreate = false;
        stored.push(toOrder(input, 99));
        throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });
      }
      if (input.externalRef && stored.some((o) => o.externalRef === input.externalRef)) {
        throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });
      }
      const order = toOrder(input, stored.length + 1);
      stored.push(order);
      return order;
    },
    findByExternalRef: async (source: string, ref: string) =>
      stored.find((o) => o.externalSource === source && o.externalRef === ref) ?? null,
  } as unknown as IOrderRepository);
});

afterEach(() => {
  delete (globalThis as { prisma?: unknown }).prisma;
});

const create = (idempotencyKey?: string) =>
  executeGraphql({ query: ORDER_CREATE, variables: { order: ORDER } }, { writeAccess: true, idempotencyKey });

describe('order creation idempotency', () => {
  it('returns the first order when the same key is retried', async () => {
    const first = await create('default:sale-1');
    const retry = await create('default:sale-1');
    expect((first.body.data as any).orderCreate.order.id).toBe('gid://shopify/Order/ord1');
    expect((retry.body.data as any).orderCreate.order.id).toBe('gid://shopify/Order/ord1');
    expect((retry.body.data as any).orderCreate.userErrors).toEqual([]);
    expect(stored).toHaveLength(1);
    expect(stored[0].externalSource).toBe('idempotency-key');
    expect(stored[0].externalRef).toBe('default:sale-1');
  });

  it('creates separate orders for different keys', async () => {
    await create('default:sale-1');
    await create('default:sale-2');
    expect(stored.map((o) => o.externalRef)).toEqual(['default:sale-1', 'default:sale-2']);
  });

  it('keeps creating a new order per call without a key', async () => {
    await create();
    await create();
    expect(stored).toHaveLength(2);
    expect(stored[0].externalRef).toBeNull();
  });

  it('returns the concurrent winner when the insert hits the unique key', async () => {
    raceOnNextCreate = true;
    const res = await create('default:sale-3');
    expect((res.body.data as any).orderCreate.userErrors).toEqual([]);
    expect((res.body.data as any).orderCreate.order.id).toBe('gid://shopify/Order/ord99');
    expect(createCalls).toBe(1);
  });

  it('draft complete with a retried key returns the same order', async () => {
    const ctx = { writeAccess: true, idempotencyKey: 'default:sale-4' };
    const draft = await executeGraphql({ query: DRAFT_CREATE, variables: { input: ORDER } }, ctx);
    const id = (draft.body.data as any).draftOrderCreate.draftOrder.id as string;
    const a = await executeGraphql({ query: DRAFT_COMPLETE, variables: { id } }, ctx);
    const b = await executeGraphql({ query: DRAFT_COMPLETE, variables: { id } }, ctx);
    expect((a.body.data as any).draftOrderComplete.draftOrder.order.id).toBe('gid://shopify/Order/ord1');
    expect((b.body.data as any).draftOrderComplete.draftOrder.order.id).toBe('gid://shopify/Order/ord1');
    expect(stored).toHaveLength(1);
  });
});

describe('order tags', () => {
  const TAGGED = `mutation OrderCreate($order: OrderCreateOrderInput!) {
  orderCreate(order: $order) { order { id tags } userErrors { field message } }
}`;

  it('stores trimmed, de-duplicated tags and returns them', async () => {
    const order = { ...ORDER, tags: [' autonnel:order:123 ', 'autonnel:order:123', '', 'vip'] };
    const res = await executeGraphql({ query: TAGGED, variables: { order } }, { writeAccess: true });
    expect(stored[0].tags).toEqual(['autonnel:order:123', 'vip']);
    expect((res.body.data as any).orderCreate.order.tags).toEqual(['autonnel:order:123', 'vip']);
  });

  it('accepts a comma-separated tag string', async () => {
    await executeGraphql({ query: TAGGED, variables: { order: { ...ORDER, tags: 'a, b' } } }, { writeAccess: true });
    expect(stored[0].tags).toEqual(['a', 'b']);
  });

  it('keeps tags through draft complete', async () => {
    const ctx = { writeAccess: true };
    const draft = await executeGraphql({ query: DRAFT_CREATE, variables: { input: { ...ORDER, tags: ['autonnel:parent:9'] } } }, ctx);
    const id = (draft.body.data as any).draftOrderCreate.draftOrder.id as string;
    await executeGraphql({ query: DRAFT_COMPLETE, variables: { id } }, ctx);
    expect(stored[0].tags).toEqual(['autonnel:parent:9']);
  });
});
