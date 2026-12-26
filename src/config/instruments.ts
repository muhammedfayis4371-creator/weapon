import type { InstrumentSpec, InstrumentSymbol, Timeframe } from '../types';

export const INSTRUMENT_SPECS: Record<InstrumentSymbol, InstrumentSpec> = {
  'EUR/USD': {
    symbol: 'EUR/USD',
    label: 'EUR/USD',
    pipSize: 0.0001,
    pipLabel: 'pips',
    pipValuePerStandardLot: 10,
    decimals: 5,
    entryBucketSize: 0.0005, // 5-pip bucket for dedupe fingerprint
    defaultPrice: 1.0842,
  },
  'GBP/USD': {
    symbol: 'GBP/USD',
    label: 'GBP/USD',
    pipSize: 0.0001,
    pipLabel: 'pips',
    pipValuePerStandardLot: 10,
    decimals: 5,
    entryBucketSize: 0.0006, // 6-pip bucket
    defaultPrice: 1.2685,
  },
  'USD/JPY': {
    symbol: 'USD/JPY',
    label: 'USD/JPY',
    pipSize: 0.01,
    pipLabel: 'pips',
    pipValuePerStandardLot: 6.7, // approx at ~149 USD/JPY; conservative estimate
    decimals: 3,
    entryBucketSize: 0.05, // 5-pip bucket
    defaultPrice: 149.62,
  },
  'XAU/USD': {
    symbol: 'XAU/USD',
    label: 'XAU/USD (Gold)',
    pipSize: 0.1,
    pipLabel: 'pts',
    pipValuePerStandardLot: 10, // 100 oz * $0.10 = $10/pt
    decimals: 2,
    entryBucketSize: 1.5, // $1.50 bucket
    defaultPrice: 2642.5,
  },
};

export const INSTRUMENT_LIST: InstrumentSymbol[] = ['EUR/USD', 'GBP/USD', 'USD/JPY', 'XAU/USD'];
export const TIMEFRAME_LIST: Timeframe[] = ['M5', 'M15', 'H1', 'H4', 'D1'];

export function formatPrice(pair: InstrumentSymbol, price: number | null | undefined): string {
  if (price === null || price === undefined || !Number.isFinite(price)) return '—';
  return price.toFixed(INSTRUMENT_SPECS[pair].decimals);
}
