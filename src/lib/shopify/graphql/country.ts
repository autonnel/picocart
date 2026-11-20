import { getConfig } from '@/lib/config/get-config';
import { getDefaultCurrencyCode } from '@/lib/shopify/api-utils';
import type { VariantPrice } from '@prisma/client';
import { COUNTRY_CURRENCY, CURRENCY_COUNTRIES } from './country-currencies';

interface CurrenciesConfig {
  default?: string;
  list?: string[];
  countries?: Record<string, string>;
}

export async function currencyForCountry(countryCode: string | null | undefined): Promise<string> {
  const code = (countryCode ?? '').toUpperCase();
  const cfg = await getConfig<CurrenciesConfig>('catalog.currencies');
  if (code && cfg?.countries && typeof cfg.countries[code] === 'string') {
    return cfg.countries[code].toUpperCase();
  }
  // The static map only applies to currencies the store sells in; a USD-only store prices every
  // country in USD instead of resolving CN to an unpriced CNY.
  // An unconfigured store sells only in its default currency, matching the dashboard default.
  const enabled = Array.isArray(cfg?.list) && cfg.list.length > 0
    ? cfg.list.map((c) => c.toUpperCase())
    : [await getDefaultCurrencyCode()];
  const mapped = code ? COUNTRY_CURRENCY[code] : undefined;
  if (mapped && enabled.includes(mapped)) {
    return mapped;
  }
  return getDefaultCurrencyCode();
}

export interface CurrencyMarket {
  currency: string;
  primary: boolean;
  countries: string[];
}

// One market per enabled currency, listing the countries currencyForCountry resolves to it.
// The first country is the one clients should price that currency with.
export async function currencyMarkets(): Promise<CurrencyMarket[]> {
  const cfg = await getConfig<CurrenciesConfig>('catalog.currencies');
  const defaultCurrency = await getDefaultCurrencyCode();
  const listed = Array.isArray(cfg?.list) && cfg.list.length > 0 ? cfg.list.map((c) => c.toUpperCase()) : [defaultCurrency];
  const enabled = [...new Set([defaultCurrency, ...listed])];
  const overrides = Object.entries(cfg?.countries ?? {})
    .filter((entry): entry is [string, string] => typeof entry[1] === 'string')
    .map(([country, currency]) => [country.toUpperCase(), currency.toUpperCase()] as const);
  const overridden = new Set(overrides.map(([country]) => country));
  return enabled.map((currency) => ({
    currency,
    primary: currency === defaultCurrency,
    countries: [
      ...overrides.filter(([, c]) => c === currency).map(([country]) => country),
      ...(CURRENCY_COUNTRIES[currency] ?? []).filter((country) => !overridden.has(country)),
    ],
  }));
}

// Non-throwing price lookup: contextualPricing must surface `null` (not error)
// when the variant carries no price in the resolved currency.
export function pickPriceOrNull(prices: VariantPrice[], currencyCode: string): VariantPrice | null {
  const target = currencyCode.toUpperCase();
  return prices.find((p) => p.currencyCode.toUpperCase() === target) ?? null;
}
