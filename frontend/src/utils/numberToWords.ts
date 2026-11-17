/**
 * Formal number-to-words converter for Indian and International financial amounts.
 * Converts numerical currency values and pure numbers into clear, unambiguous English words.
 *
 * Example:
 *  15000000 -> "One Crore Fifty Lakh Rupees Only"
 *  1500000  -> "Fifteen Lakh Rupees Only"
 *  750000   -> "Seven Lakh Fifty Thousand Rupees Only"
 *  45000    -> "Forty-Five Thousand Rupees Only"
 *  900      -> "Nine Hundred Rupees Only"
 */

const units = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];

const tens = [
  '',
  '',
  'Twenty',
  'Thirty',
  'Forty',
  'Fifty',
  'Sixty',
  'Seventy',
  'Eighty',
  'Ninety',
];

function convertTwoDigits(n: number): string {
  if (n <= 0) return '';
  if (n < 20) return units[n];
  const unit = n % 10;
  return tens[Math.floor(n / 10)] + (unit > 0 ? '-' + units[unit] : '');
}

function convertThreeDigits(n: number): string {
  let result = '';
  const hundred = Math.floor(n / 100);
  const rest = n % 100;
  if (hundred > 0) {
    result += units[hundred] + ' Hundred';
    if (rest > 0) result += ' and ';
  }
  if (rest > 0) {
    result += convertTwoDigits(rest);
  }
  return result;
}

/**
 * Converts any non-negative integer into Indian numbering words (without currency suffix).
 */
export function numberToEnglishWords(val: number | string): string {
  const cleanStr = typeof val === 'string' ? val.replace(/,/g, '').trim() : String(val);
  const num = parseFloat(cleanStr);
  if (isNaN(num) || num <= 0) return '';

  const rounded = Math.floor(num);
  if (rounded === 0) return 'Zero';

  const crore = Math.floor(rounded / 10000000);
  let remainder = rounded % 10000000;
  const lakh = Math.floor(remainder / 100000);
  remainder = remainder % 100000;
  const thousand = Math.floor(remainder / 1000);
  remainder = remainder % 1000;
  const hundred = remainder;

  const parts: string[] = [];

  if (crore > 0) {
    parts.push((crore >= 100 ? convertThreeDigits(crore) : convertTwoDigits(crore)) + ' Crore');
  }
  if (lakh > 0) {
    parts.push(convertTwoDigits(lakh) + ' Lakh');
  }
  if (thousand > 0) {
    parts.push(convertTwoDigits(thousand) + ' Thousand');
  }
  if (hundred > 0) {
    parts.push(convertThreeDigits(hundred));
  }

  return parts.join(' ');
}

/**
 * Converts a currency value into Indian format English words (with "Rupees Only").
 */
export function amountToEnglishWords(amount: number | string): string {
  const cleanStr = typeof amount === 'string' ? amount.replace(/,/g, '').trim() : String(amount);
  const num = parseFloat(cleanStr);
  if (isNaN(num) || num <= 0) return '';

  const rounded = Math.floor(num);
  const paise = Math.round((num - rounded) * 100);

  const rupeeWords = numberToEnglishWords(rounded);

  let result = '';
  if (rupeeWords) {
    result = rupeeWords + ' Rupees';
  }

  if (paise > 0) {
    const paiseWords = convertTwoDigits(paise);
    if (paiseWords) {
      result += (result ? ' and ' : '') + paiseWords + ' Paise';
    }
  }

  return result ? result + ' Only' : '';
}

/**
 * Formats a number into Indian currency format (e.g. ₹ 50,00,000)
 */
export function formatInrCurrency(amount: number | string): string {
  const cleanStr = typeof amount === 'string' ? amount.replace(/,/g, '').trim() : String(amount);
  const num = parseFloat(cleanStr);
  if (isNaN(num)) return '₹0';
  return '₹' + num.toLocaleString('en-IN');
}


