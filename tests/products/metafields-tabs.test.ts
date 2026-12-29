import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import type { Definition } from '@/lib/metafields/types';
import { renderToStaticMarkup } from 'react-dom/server';
import ProductForm from '@/components/products/ProductForm';
import VariantEditor from '@/components/products/VariantEditor';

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

  it('offers a collapsed metafield form on every variant row', () => {
    const variant = (clientId: string) => ({ clientId, sku: clientId, title: '', position: 0, inventoryQuantity: 0, options: [], prices: [] });
    const render = (metafieldDefinitions: Definition[]) => renderToStaticMarkup(createElement(VariantEditor, {
      variants: [variant('a'), variant('b')], images: [], metafieldDefinitions, onChange: () => {},
    }));
    const html = render([{ displayName: 'Bin location', key: 'bin_location', type: 'single_line_text_field' }]);
    expect(html.match(/aria-expanded="false"/g)).toHaveLength(2);
    expect(html).not.toContain('Bin location');
    expect(render([])).not.toContain('aria-expanded');
  });
});
