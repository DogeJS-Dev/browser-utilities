/** Display settings shared by the tool pages. Kept in memory only: nothing is stored or sent. */
import { formatDoge } from '@dogejs/core';

export type DisplayUnit = 'doge' | 'koinu';

export const display: { unit: DisplayUnit; expand: boolean } = { unit: 'doge', expand: false };

export const unitName = (): string => (display.unit === 'koinu' ? 'koinu' : 'DOGE');

/** An amount in the chosen unit. DOGE keeps `decimals` decimals; koinu is a whole number with thousands separators. */
export function formatAmount(koinu: bigint, decimals = 2): string {
  if (display.unit === 'koinu') return koinu.toLocaleString('en-US');
  return formatDoge(koinu, { minDecimals: decimals });
}

/** "12.5 DOGE" or "1,250,000,000 koinu". */
export function amountWithUnit(koinu: bigint, decimals = 2): string {
  return `${formatAmount(koinu, decimals)} ${unitName()}`;
}
