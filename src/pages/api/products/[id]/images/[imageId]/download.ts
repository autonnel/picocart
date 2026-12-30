import type { APIRoute } from 'astro';
import { withAuth, jsonError } from '@/lib/api-helpers';
import { FEATURES } from '@/lib/permissions';
import { prisma } from '@/lib/db';
import { withTenantWhere } from '@/lib/repositories/tenant-helpers';
import { getStorageConfig, storagePublicBase } from '@/lib/dashboard/storage-config';
import { imageFilename, isStoredImage } from '@/lib/products/image-download';
import { createLogger } from '@/lib/logger';

const logger = createLogger('Api:ProductImageDownload');

export const GET: APIRoute = withAuth(FEATURES.PRODUCTS, async ({ params }) => {
  const product = await prisma.product.findFirst({
    where: withTenantWhere({ id: params.id }),
    select: { handle: true, images: { where: { id: params.imageId } } },
  });
  const image = product?.images[0];
  if (!product || !image) return jsonError('Not found', 404);

  // Only the configured storage is proxied, so image URLs cannot make the server fetch arbitrary hosts.
  const storage = await getStorageConfig();
  if (!storage || !isStoredImage(image.src, storagePublicBase(storage))) {
    if (!/^https?:\/\//i.test(image.src)) return jsonError('Unsupported image URL', 400);
    return new Response(null, { status: 302, headers: { Location: image.src } });
  }

  const upstream = await fetch(image.src).catch((error: unknown) => {
    logger.error('Image fetch failed', { error, imageId: image.id });
    return null;
  });
  if (!upstream?.ok || !upstream.body) {
    logger.error('Image unavailable', { imageId: image.id, status: upstream?.status });
    return jsonError('Image unavailable', 502);
  }

  const contentType = upstream.headers.get('Content-Type') ?? 'application/octet-stream';
  return new Response(upstream.body, {
    headers: {
      'Content-Type': contentType,
      'Content-Disposition': `attachment; filename="${imageFilename(product.handle, image.position, contentType)}"`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    },
  });
});
