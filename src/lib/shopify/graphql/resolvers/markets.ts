import { currencyMarkets } from '../country';
import { encodeGid } from '../gid';

const EMPTY_PAGE = { hasNextPage: false, endCursor: null };

// Shopify Admin `markets` shape (API 2024-01): one market per enabled currency, every
// country priced in that currency (`localCurrencies` is implied by the per-country currency).
export async function resolveMarkets(): Promise<Record<string, unknown>> {
  const markets = await currencyMarkets();
  return {
    markets: {
      pageInfo: EMPTY_PAGE,
      nodes: markets.map((m) => ({
        id: encodeGid('Market', m.currency),
        name: m.currency,
        enabled: true,
        status: 'ACTIVE',
        primary: m.primary,
        currencySettings: { baseCurrency: { currencyCode: m.currency }, localCurrencies: false },
        regions: {
          pageInfo: EMPTY_PAGE,
          nodes: m.countries.map((code) => ({
            __typename: 'MarketRegionCountry',
            id: encodeGid('MarketRegionCountry', code),
            code,
            name: code,
            currency: { currencyCode: m.currency, enabled: true },
          })),
        },
      })),
    },
  };
}
