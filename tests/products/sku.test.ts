import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { installTestPrisma } from '../setup/global';
import { resetDb } from '../setup/db';
import { runWithTenant } from '@/lib/tenant/context';

vi.mock('@/lib/api-helpers', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api-helpers')>('@/lib/api-helpers');
  return {
    ...actual,
    withAuth: (_feature: string, handler: any) => async (context: any) =>
      handler(context, { user: { id: 'u-test' }, auth: {} }),
  };
});

vi.mock('@/lib/dashboard/currencies', () => ({
  getCurrencyConfig: async () => ({ list: ['USD'], default: 'USD', rates: {} }),
}));

let prisma: PrismaClient | null = null;

beforeAll(async () => {
  prisma = await installTestPrisma();
  if (!prisma) throw new Error('Test database is required for SKU tests');
});

beforeEach(async () => {
  await resetDb(prisma!);
  for (const id of ['tA', 'tB']) {
    await prisma!.tenant.upsert({ where: { id }, create: { id }, update: {} });
  }
});

afterAll(async () => {
  if (prisma) await prisma.$disconnect();
});

const json = (url: string, method: string, body: unknown) =>
  new Request(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

async function create(tenant: string, title: string, variants: { title: string; sku?: string | null }[]) {
  const { POST } = await import('@/pages/api/products/index');
  const request = json('http://test/api/products', 'POST', { title, variants });
  const res = await runWithTenant({ id: tenant }, () => POST({ request, url: new URL(request.url) } as any));
  return { status: res.status, body: (await res.json()) as any };
}

async function update(tenant: string, id: string, body: unknown) {
  const { PUT } = await import('@/pages/api/products/[id]');
  const request = json(`http://test/api/products/${id}`, 'PUT', body);
  const res = await runWithTenant({ id: tenant }, () =>
    PUT({ request, params: { id }, url: new URL(request.url) } as any),
  );
  return { status: res.status, body: (await res.json()) as any };
}

const skusOf = async (productId: string) =>
  (await prisma!.productVariant.findMany({ where: { productId }, orderBy: { position: 'asc' } })).map((v) => v.sku);

describe('variant SKU', () => {
  it('generates a SKU for blank input, trims the rest and stamps the tenant', async () => {
    const { status, body } = await create('tA', 'Mug', [
      { title: 'A', sku: '' },
      { title: 'B', sku: '  MUG-B ' },
      { title: 'C' },
    ]);
    expect(status).toBe(201);
    const rows = await prisma!.productVariant.findMany({ where: { productId: body.product.id }, orderBy: { position: 'asc' } });
    expect(rows[0].sku).toMatch(/^SKU-[0-9A-F]{10}$/);
    expect(rows[1].sku).toBe('MUG-B');
    expect(rows[2].sku).toMatch(/^SKU-[0-9A-F]{10}$/);
    expect(rows[0].sku).not.toBe(rows[2].sku);
    expect(rows.every((r) => r.tenantId === 'tA')).toBe(true);
  });

  it('rejects a SKU repeated inside one product', async () => {
    const { status, body } = await create('tA', 'Mug', [{ title: 'A', sku: 'X' }, { title: 'B', sku: 'X' }]);
    expect(status).toBe(409);
    expect(body.error).toBe('SKU "X" is used by more than one variant');
    expect(await prisma!.product.count()).toBe(0);
  });

  it('rejects a SKU used by another product of the same tenant only', async () => {
    expect((await create('tA', 'Mug', [{ title: 'A', sku: 'X' }])).status).toBe(201);
    const dup = await create('tA', 'Cup', [{ title: 'A', sku: 'X' }]);
    expect(dup.status).toBe(409);
    expect(dup.body.error).toBe('SKU "X" is already used by "Mug"');
    expect((await create('tB', 'Mug', [{ title: 'A', sku: 'X' }])).status).toBe(201);
  });

  it('keeps the stored SKU when an existing variant is saved blank', async () => {
    const { body } = await create('tA', 'Mug', [{ title: 'A', sku: 'KEEP' }, { title: 'B' }]);
    const [a, b] = body.product.variants;
    const res = await update('tA', body.product.id, {
      variants: [{ id: a.id, title: 'A', sku: '' }, { id: b.id, title: 'B2', sku: null }],
    });
    expect(res.status).toBe(200);
    expect(await skusOf(body.product.id)).toEqual(['KEEP', b.sku]);
  });

  it('lets two variants swap SKUs in one save', async () => {
    const { body } = await create('tA', 'Mug', [{ title: 'A', sku: 'S1' }, { title: 'B', sku: 'S2' }]);
    const [a, b] = body.product.variants;
    const res = await update('tA', body.product.id, {
      variantChanges: {
        upsert: [{ id: a.id, title: 'A', sku: 'S2' }, { id: b.id, title: 'B', sku: 'S1' }],
        remove: [],
      },
    });
    expect(res.status).toBe(200);
    expect(await skusOf(body.product.id)).toEqual(['S2', 'S1']);
  });

  it('reuses the SKU of a variant removed in the same save', async () => {
    const { body } = await create('tA', 'Mug', [{ title: 'A', sku: 'OLD' }]);
    const [a] = body.product.variants;
    const res = await update('tA', body.product.id, {
      variantChanges: { upsert: [{ title: 'New', sku: 'OLD' }], remove: [a.id] },
    });
    expect(res.status).toBe(200);
    expect(await skusOf(body.product.id)).toEqual(['OLD']);
  });

  it('rejects an edit that collides with an untouched sibling or another product', async () => {
    const mug = (await create('tA', 'Mug', [{ title: 'A', sku: 'S1' }, { title: 'B', sku: 'S2' }])).body.product;
    await create('tA', 'Cup', [{ title: 'A', sku: 'CUP' }]);
    const [a] = mug.variants;
    const sibling = await update('tA', mug.id, {
      variantChanges: { upsert: [{ id: a.id, title: 'A', sku: 'S2' }], remove: [] },
    });
    expect(sibling.status).toBe(409);
    expect(sibling.body.error).toBe('SKU "S2" is used by more than one variant');
    const other = await update('tA', mug.id, {
      variantChanges: { upsert: [{ id: a.id, title: 'A', sku: 'CUP' }], remove: [] },
    });
    expect(other.status).toBe(409);
    expect(other.body.error).toBe('SKU "CUP" is already used by "Cup"');
    expect(await skusOf(mug.id)).toEqual(['S1', 'S2']);
  });

  it('maps a unique-index violation that slips past the pre-check to 409', async () => {
    const { isSkuConflict } = await import('@/lib/products/sku');
    const product = await prisma!.product.create({ data: { tenantId: 'tA', handle: 'p', title: 'P' } });
    await prisma!.productVariant.create({ data: { tenantId: 'tA', productId: product.id, title: 'A', sku: 'Z' } });
    const error = await prisma!.productVariant
      .create({ data: { tenantId: 'tA', productId: product.id, title: 'B', sku: 'Z' } })
      .catch((e) => e);
    expect(isSkuConflict(error)).toBe(true);
    const handleError = await prisma!.product
      .create({ data: { tenantId: 'tA', handle: 'p', title: 'P2' } })
      .catch((e) => e);
    expect(isSkuConflict(handleError)).toBe(false);
  });
});
