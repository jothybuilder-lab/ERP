/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        // SVCE Signature Palette: Royal Blue, Vibrant Orange, Crisp Slate
        mono: {
          950: '#0A254D', // Deep Navy
          900: '#184E9C', // Primary SVCE Royal Blue
          850: '#1B54A6',
          800: '#2060BC',
          700: '#2C73D2',
          600: '#4389E5',
          500: '#67A3EF',
          400: '#95C0F6',
          300: '#C2DCFB',
          200: '#E1EDFB',
          100: '#EEF4FC',
          50: '#F8FAFC',
          white: '#FFFFFF',
          black: '#000000',
        },
        brand: {
          primary: '#184E9C',       // SVCE Royal Blue
          dark: '#0D336A',
          deep: '#071F42',
          light: '#2563EB',
          hover: '#144285',
          gold: '#F37021',          // SVCE Vibrant Orange
          goldDark: '#C2410C',
          goldLight: '#FFF7ED',
          goldMuted: '#FFFBF5',
          goldBorder: '#FED7AA',
          cream: '#F8FAFC',
          canvas: '#F8FAFC',
          slate: '#475569',
          slateLight: '#F1F5F9',
          accent: '#F37021',
          accentHover: '#DE5D10',
          accentLight: '#FFF7ED',
          accentBorder: '#FDBA74',
        },
        surface: {
          bg: '#F8FAFC',
          card: '#FFFFFF',
          sidebar: '#FFFFFF',
          sidebarBorder: '#E2E8F0',
          border: '#E2E8F0',
          borderSubtle: '#F1F5F9',
          hover: '#F1F5F9',
        },
        content: {
          primary: '#0F172A',
          secondary: '#475569',
          muted: '#64748B',
          inverted: '#FFFFFF',
        },
        state: {
          success: '#059669',
          successBg: '#ECFDF5',
          successBorder: '#A7F3D0',
          warning: '#D97706',
          warningBg: '#FFFBEB',
          warningBorder: '#FDE68A',
          error: '#DC2626',
          errorBg: '#FEF2F2',
          errorBorder: '#FECACA',
          info: '#184E9C',
          infoBg: '#EFF6FF',
          infoBorder: '#BFDBFE',
        },
      },
      fontFamily: {
        sans: [
          'Inter',
          '-apple-system',
          'BlinkMacSystemFont',
          'Segoe UI',
          'Roboto',
          'sans-serif',
        ],
        serif: ['Cinzel', 'Playfair Display', 'Georgia', 'serif'],
        script: ['"Playfair Display"', 'Georgia', 'serif'],
      },
      boxShadow: {
        subtle: '0 1px 2px 0 rgba(0, 0, 0, 0.05)',
        card: '0 1px 3px 0 rgba(0, 0, 0, 0.07), 0 1px 2px -1px rgba(0, 0, 0, 0.04)',
        elevated: '0 4px 6px -1px rgba(0, 0, 0, 0.08), 0 2px 4px -2px rgba(0, 0, 0, 0.05)',
        blackBtn: '0 1px 2px 0 rgba(0, 0, 0, 0.25)',
      },
      borderRadius: {
        sm: '4px',
        DEFAULT: '6px',
        md: '8px',
        lg: '10px',
        xl: '14px',
      },
    },
  },
  plugins: [],
};
