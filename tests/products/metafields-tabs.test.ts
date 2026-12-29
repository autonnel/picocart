import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ProductForm from '@/components/products/ProductForm';

describe('product form metafields', () => {
  it('shows only product metafields on the General tab', () => {
    const html = renderToStaticMarkup(createElement(ProductForm, {
      mode: 'create',
      productFields: [{ displayName: 'Material', key: 'material', type: 'single_line_text_field' }],
      variantFields: [{ displayName: 'Bin location', key: 'bin_location', type: 'single_line_text_field' }],
      canEditFields: true,
      currencies: ['USD'],
      defaultCurrency: 'USD',
      rates: {},
      storageConfigured: false,
    }));
    expect(html).toContain('Material');
    expect(html).not.toContain('Bin location');
  });
});
