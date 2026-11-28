import fs from 'fs';
import path from 'path';

/**
 * Jothy Builder PDF design system — single source of truth for every generated PDF
 * (reports and quotations). Colours follow the Jothy Builder logo: navy blue, orange and white.
 */
export const PDF_COLORS = {
  navy: '#14305C', // primary brand navy (logo buildings)
  navyDark: '#0C1F3F', // title banners / total bands
  orange: '#E8860C', // brand accent (logo roof lines)
  orangeSoft: '#FDF1E2', // total rows / highlight fills
  text: '#1E293B',
  muted: '#64748B',
  border: '#CBD5E1',
  borderLight: '#E2E8F0',
  zebra: '#F6F8FB',
  panel: '#F8FAFC',
  headerFill: '#E6ECF5',
  white: '#FFFFFF',
  success: '#047857',
  danger: '#B91C1C',
} as const;

export const PDF_FONTS = {
  regular: 'Helvetica',
  bold: 'Helvetica-Bold',
  italic: 'Helvetica-Oblique',
} as const;

export const PDF_SIZES = {
  micro: 6.5,
  small: 7,
  body: 7.5,
  label: 8,
  heading: 8.5,
  title: 11.5,
  company: 17,
} as const;

export const PDF_PAGE = {
  width: 595.28, // A4 portrait
  height: 841.89,
  margin: 36,
  footerHeight: 30, // reserved zone at the bottom of every page; content never enters it
  runningHeaderHeight: 22, // compact header on continuation pages
} as const;

/** Company identity printed on every PDF. Keep in sync with the Excel exports. */
export const COMPANY = {
  name: 'JOTHY BUILDER',
  tagline: 'CREATING PERFECTION',
  proprietor: 'N Vadivelan',
  phone: '9841710313',
  email: 'jothybuilder1981@gmail.com',
  address: '62/1, Swami Naicken Street, Chintadripet, Chennai – 600002',
} as const;

let cachedLogo: string | null | undefined;

/** Resolves the logo mark for both `src/` (tsx) and compiled `dist/` layouts. */
export function resolveLogoPath(): string | null {
  if (cachedLogo !== undefined) return cachedLogo;
  const candidates = [
    path.resolve(__dirname, '../../assets/logo-mark.png'),
    path.resolve(process.cwd(), 'assets/logo-mark.png'),
    path.resolve(process.cwd(), 'backend/assets/logo-mark.png'),
  ];
  cachedLogo = candidates.find((p) => fs.existsSync(p)) || null;
  return cachedLogo;
}
