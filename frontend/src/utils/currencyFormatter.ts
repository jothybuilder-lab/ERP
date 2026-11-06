/**
 * Indian Currency and Number Formatting Utility for Jyothi Builders CRM
 */

export const formatIndianCurrency = (
  amount: number,
  options: {
    showSymbol?: boolean;
    compact?: boolean;
    decimals?: number;
  } = {}
): string => {
  const { showSymbol = true, compact = true, decimals = 2 } = options;
  const symbol = showSymbol ? '₹' : '';

  if (amount === undefined || amount === null || isNaN(amount)) {
    return `${symbol}0`;
  }

  const isNegative = amount < 0;
  const absAmount = Math.abs(amount);

  if (compact) {
    if (absAmount >= 10000000) {
      // 1 Crore = 10,000,000 (100 Lakhs)
      const inCrores = absAmount / 10000000;
      return `${isNegative ? '-' : ''}${symbol}${inCrores.toFixed(decimals)} Cr`;
    }
    if (absAmount >= 100000) {
      // 1 Lakh = 100,000
      const inLakhs = absAmount / 100000;
      return `${isNegative ? '-' : ''}${symbol}${inLakhs.toFixed(decimals)} L`;
    }
    if (absAmount >= 1000) {
      const inThousands = absAmount / 1000;
      return `${isNegative ? '-' : ''}${symbol}${inThousands.toFixed(decimals > 1 ? 1 : decimals)}k`;
    }
  }

  // Full Indian number formatting (e.g. 1,50,000)
  const formatted = new Intl.NumberFormat('en-IN', {
    maximumFractionDigits: decimals,
    minimumFractionDigits: 0,
  }).format(absAmount);

  return `${isNegative ? '-' : ''}${symbol}${formatted}`;
};

export const formatLakhsRaw = (amount: number): string => {
  return (amount / 100000).toFixed(2);
};

export const formatCroresRaw = (amount: number): string => {
  return (amount / 10000000).toFixed(2);
};

