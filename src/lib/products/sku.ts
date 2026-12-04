import { prisma } from '@/lib/db';

export function normalizeSku(raw: string | null | undefined): string | undefined {
  const sku = raw?.trim();
  return sku ? sku : undefined;
}

export function isSkuConflict(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { code, meta } = error as { code?: unknown; meta?: unknown };
  return code === 'P2002' && JSON.stringify(meta ?? {}).includes('sku');
}

export async function findSkuConflict(
  tenantId: string,
  skus: (string | undefined)[],
  ownProductId?: string,
): Promise<string | null> {
  const seen = new Set<string>();
  for (const sku of skus) {
    if (!sku) continue;
    if (seen.has(sku)) return `SKU "${sku}" is used by more than one variant`;
    seen.add(sku);
  }
  if (seen.size === 0) return null;
  const taken = await prisma.productVariant.findFirst({
    where: {
      tenantId,
      sku: { in: [...seen] },
      ...(ownProductId ? { productId: { not: ownProductId } } : {}),
    },
    select: { sku: true, product: { select: { title: true } } },
  });
  return taken ? `SKU "${taken.sku}" is already used by "${taken.product.title}"` : null;
}
