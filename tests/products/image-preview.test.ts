import { describe, expect, it } from 'vitest';
import { MAX_SCALE, RESET_VIEW, zoomAt } from '@/components/products/image-zoom';
import { imageFilename, isStoredImage } from '@/lib/products/image-download';

describe('zoomAt', () => {
  it('keeps the point under the cursor in place', () => {
    const point = { x: 100, y: -40 };
    const first = zoomAt(RESET_VIEW, 2, point);
    const second = zoomAt(first, 4, point);
    expect(first).toEqual({ scale: 2, x: -100, y: 40 });
    expect(second).toEqual({ scale: 4, x: -300, y: 120 });
  });

  it('clamps the scale and recenters at the minimum', () => {
    expect(zoomAt(RESET_VIEW, 99, { x: 0, y: 0 }).scale).toBe(MAX_SCALE);
    expect(zoomAt({ scale: 3, x: 50, y: 50 }, 0.2, { x: 10, y: 10 })).toEqual(RESET_VIEW);
  });
});

describe('isStoredImage', () => {
  it('accepts only URLs under the storage base', () => {
    const base = 'https://cdn.example.com/shop/';
    expect(isStoredImage('https://cdn.example.com/shop/products/a.png', base)).toBe(true);
    expect(isStoredImage('https://cdn.example.com/shop/../secret', base)).toBe(false);
    expect(isStoredImage('https://cdn.example.com/shopping/a.png', base)).toBe(false);
    expect(isStoredImage('https://cdn.example.com.evil.test/shop/a.png', base)).toBe(false);
    expect(isStoredImage('http://169.254.169.254/latest', base)).toBe(false);
    expect(isStoredImage('/relative.png', base)).toBe(false);
  });
});

describe('imageFilename', () => {
  it('builds a safe name with the matching extension', () => {
    expect(imageFilename('silk-comb', 0, 'image/jpeg; charset=binary')).toBe('silk-comb-1.jpg');
    expect(imageFilename('a"\r\nb', 1, 'image/webp')).toBe('a-b-2.webp');
    expect(imageFilename('', 2, 'application/octet-stream')).toBe('image-3');
  });
});
