/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        // ── Purple SaaS ERP Design System ──────────────────────────────
        sidebar: '#292260',           // Deep purple sidebar background
        'sidebar-hover': '#3D3480',   // Sidebar nav item hover
        'sidebar-active': '#6250B5',  // Sidebar active nav item
        'sidebar-border': '#3D3480',  // Sidebar internal borders
        'purple-primary': '#6250B5',  // Primary purple accent
        'purple-secondary': '#7564CD',// Secondary purple / icons
        'purple-dark': '#292260',     // Darkest purple
        'purple-light': '#8B7FD4',    // Light purple
        'lavender-light': '#F0EDFA',  // Light lavender tints
        'lavender-muted': '#E8E4F5',  // Muted lavender
        // ── App Surfaces ────────────────────────────────────────────────
        'surface-bg': '#F6F5FA',      // Page background
        'surface-card': '#FFFFFF',    // Card background
        'surface-hover': '#F0EDFA',   // Hover surface
        // ── Typography ──────────────────────────────────────────────────
        'content-primary': '#25243A', // Primary text
        'content-secondary': '#858398', // Secondary / muted text
        'content-inverted': '#FFFFFF',
        // ── Borders ─────────────────────────────────────────────────────
        'border-default': '#EAE8F0',  // Default borders
        'border-strong': '#D5D1E8',   // Stronger borders
        // ── Status ──────────────────────────────────────────────────────
        'status-success': '#239B79',
        'status-success-bg': '#E8F8F3',
        'status-warning': '#E5A343',
        'status-warning-bg': '#FEF7E8',
        'status-error': '#D95763',
        'status-error-bg': '#FDEDEF',
        'status-info': '#3B82F6',
        'status-info-bg': '#EFF6FF',
        // ── Legacy aliases (kept for backward compat) ───────────────────
        mono: {
          950: '#0A254D',
          900: '#184E9C',
          850: '#1B54A6',
          800: '#2060BC',
          700: '#2C73D2',
          600: '#4389E5',
          500: '#67A3EF',
          400: '#95C0F6',
          300: '#C2DCFB',
          200: '#E1EDFB',
          100: '#EEF4FC',
          50:  '#F8FAFC',
          white: '#FFFFFF',
          black: '#000000',
        },
        brand: {
          primary: '#6250B5',
          dark: '#292260',
          deep: '#1A1545',
          light: '#7564CD',
          hover: '#503FA0',
          gold: '#E5A343',
          goldDark: '#C2410C',
          goldLight: '#FEF7E8',
          goldMuted: '#FFFBF5',
          goldBorder: '#FDE68A',
          cream: '#F6F5FA',
          canvas: '#F6F5FA',
          slate: '#858398',
          slateLight: '#F0EDFA',
          accent: '#6250B5',
          accentHover: '#503FA0',
          accentLight: '#F0EDFA',
          accentBorder: '#D5D1E8',
        },
        surface: {
          bg: '#F6F5FA',
          card: '#FFFFFF',
          sidebar: '#292260',
          sidebarBorder: '#3D3480',
          border: '#EAE8F0',
          borderSubtle: '#F0EDFA',
          hover: '#F0EDFA',
        },
        content: {
          primary: '#25243A',
          secondary: '#858398',
          muted: '#A09DB8',
          inverted: '#FFFFFF',
        },
        state: {
          success: '#239B79',
          successBg: '#E8F8F3',
          successBorder: '#A7F3D0',
          warning: '#E5A343',
          warningBg: '#FEF7E8',
          warningBorder: '#FDE68A',
          error: '#D95763',
          errorBg: '#FDEDEF',
          errorBorder: '#F8BDBF',
          info: '#3B82F6',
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
        card: '0 1px 3px 0 rgba(0,0,0,0.07), 0 1px 2px -1px rgba(0,0,0,0.04)',
        elevated: '0 4px 6px -1px rgba(0,0,0,0.08), 0 2px 4px -2px rgba(0,0,0,0.05)',
        'card-purple': '0 1px 4px 0 rgba(98,80,181,0.08), 0 2px 8px -2px rgba(98,80,181,0.06)',
        blackBtn: '0 1px 2px 0 rgba(0, 0, 0, 0.25)',
      },
      borderRadius: {
        sm: '4px',
        DEFAULT: '6px',
        md: '8px',
        lg: '10px',
        xl: '14px',
        '2xl': '16px',
      },
    },
  },
  plugins: [],
};
