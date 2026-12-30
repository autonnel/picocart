const EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
};

export function isStoredImage(src: string, storageBase: string): boolean {
  try {
    const url = new URL(src);
    const base = new URL(`${storageBase.replace(/\/+$/, '')}/`);
    return url.origin === base.origin && url.pathname.startsWith(base.pathname);
  } catch {
    return false;
  }
}

export function imageFilename(handle: string, position: number, contentType: string): string {
  const name = handle.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'image';
  const extension = EXTENSIONS[contentType.split(';')[0].trim().toLowerCase()];
  return `${name}-${position + 1}${extension ? `.${extension}` : ''}`;
}
