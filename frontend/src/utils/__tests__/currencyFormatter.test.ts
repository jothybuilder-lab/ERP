import { describe, expect, it } from 'vitest';
import { formatIndianCurrency } from '../currencyFormatter';

describe('formatIndianCurrency (exact numeric default)', () => {
  it('formats amounts without K/L/Cr rounding by default', () => {
    expect(formatIndianCurrency(2635)).toBe('₹2,635');
    expect(formatIndianCurrency(155 * 17)).toBe('₹2,635');
    expect(formatIndianCurrency(125340)).toBe('₹1,25,340');
    expect(formatIndianCurrency(1500000)).toBe('₹15,00,000');
    expect(formatIndianCurrency(-4250.5)).toBe('-₹4,250.5');
    expect(formatIndianCurrency(0)).toBe('₹0');
  });

  it('still supports explicit compact mode when requested', () => {
    expect(formatIndianCurrency(2635, { compact: true })).toBe('₹2.6k');
    expect(formatIndianCurrency(125340, { compact: true })).toBe('₹1.25 L');
  });
});
