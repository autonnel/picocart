import { beforeEach, describe, expect, it, vi } from 'vitest';

const config = vi.hoisted(() => ({ value: undefined as unknown }));
vi.mock('@/lib/config/get-config', () => ({ getConfig: async () => config.value }));

import { executeGraphql } from '@/lib/shopify/graphql/handler';
import { currencyForCountry } from '@/lib/shopify/graphql/country';
import { CURRENCY_COUNTRIES } from '@/lib/shopify/graphql/country-currencies';

const MARKETS = `query Markets { markets(first: 50) { nodes { enabled currencySettings { baseCurrency { currencyCode } } regions(first: 250) { nodes { ... on MarketRegionCountry { code currency { currencyCode } } } } } } }`;

interface MarketNode {
  primary: boolean;
  currencySettings: { baseCurrency: { currencyCode: string } };
  regions: { nodes: Array<{ code: string; currency: { currencyCode: string } }> };
}

async function markets(): Promise<MarketNode[]> {
  const res = await executeGraphql({ query: MARKETS }, { writeAccess: false });
  expect(res.status).toBe(200);
  return (res.body.data as { markets: { nodes: MarketNode[] } }).markets.nodes;
}

describe('Markets operation', () => {
  beforeEach(() => {
    config.value = undefined;
  });

  it('lists one market per enabled currency with a representative country first', async () => {
    config.value = { list: ['USD', 'EUR', 'RON'], default: 'USD' };
    const nodes = await markets();
    expect(nodes.map((n) => n.currencySettings.baseCurrency.currencyCode)).toEqual(['USD', 'EUR', 'RON']);
    expect(nodes.map((n) => n.regions.nodes[0].code)).toEqual(['US', 'DE', 'RO']);
    expect(nodes[0].primary).toBe(true);
    expect(nodes[2].regions.nodes[0].currency.currencyCode).toBe('RON');
  });

  it('every listed country prices back into its market currency', async () => {
    config.value = { list: ['USD', 'EUR', 'PLN', 'RON'], default: 'USD', countries: { DE: 'USD', CN: 'EUR' } };
    for (const node of await markets()) {
      for (const region of node.regions.nodes) {
        expect(await currencyForCountry(region.code)).toBe(node.currencySettings.baseCurrency.currencyCode);
      }
    }
  });

  it('puts override countries first and drops countries overridden elsewhere', async () => {
    config.value = { list: ['USD', 'EUR'], default: 'USD', countries: { DE: 'USD', CN: 'EUR' } };
    const [usd, eur] = await markets();
    expect(usd.regions.nodes[0].code).toBe('DE');
    expect(eur.regions.nodes[0].code).toBe('CN');
    expect(eur.regions.nodes.some((r) => r.code === 'DE')).toBe(false);
  });

  it('defaults to a single USD market when unconfigured', async () => {
    const nodes = await markets();
    expect(nodes).toHaveLength(1);
    expect(nodes[0].regions.nodes[0].code).toBe('US');
  });
});

describe('country table', () => {
  it('assigns every country to exactly one currency', () => {
    const seen = new Map<string, string>();
    for (const [currency, countries] of Object.entries(CURRENCY_COUNTRIES)) {
      for (const country of countries) {
        expect(seen.get(country), `${country} in ${currency} and ${seen.get(country)}`).toBeUndefined();
        seen.set(country, currency);
      }
    }
    expect(seen.size).toBeGreaterThan(230);
  });
});
