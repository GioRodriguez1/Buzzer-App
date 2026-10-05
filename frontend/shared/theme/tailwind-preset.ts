// Shared Tailwind preset (T9). Replaces Tailwind's colour palette and radius
// scale with the semantic tokens defined in ./tokens.css.
// No imports and no type annotations: tailwindcss types cannot resolve from
// frontend/shared/. Each app casts it at the use site in tailwind.config.ts.

const colors = {
  transparent: 'transparent',
  current: 'currentColor',
  inherit: 'inherit',
  canvas: 'rgb(var(--canvas) / <alpha-value>)',
  surface: 'rgb(var(--surface) / <alpha-value>)',
  'surface-sunken': 'rgb(var(--surface-sunken) / <alpha-value>)',
  border: 'rgb(var(--border) / <alpha-value>)',
  'border-strong': 'rgb(var(--border-strong) / <alpha-value>)',
  fg: 'rgb(var(--fg) / <alpha-value>)',
  'fg-secondary': 'rgb(var(--fg-secondary) / <alpha-value>)',
  'fg-muted': 'rgb(var(--fg-muted) / <alpha-value>)',
  'fg-disabled': 'rgb(var(--fg-disabled) / <alpha-value>)',
  primary: 'rgb(var(--primary) / <alpha-value>)',
  'primary-hover': 'rgb(var(--primary-hover) / <alpha-value>)',
  'on-primary': 'rgb(var(--on-primary) / <alpha-value>)',
  'primary-subtle': 'rgb(var(--primary-subtle) / <alpha-value>)',
  link: 'rgb(var(--link) / <alpha-value>)',
  focus: 'rgb(var(--focus) / <alpha-value>)',
  'success-fg': 'rgb(var(--success-fg) / <alpha-value>)',
  'danger-fg': 'rgb(var(--danger-fg) / <alpha-value>)',
  'warning-fg': 'rgb(var(--warning-fg) / <alpha-value>)',
  'success-subtle': 'rgb(var(--success-subtle) / <alpha-value>)',
  'danger-subtle': 'rgb(var(--danger-subtle) / <alpha-value>)',
  'warning-subtle': 'rgb(var(--warning-subtle) / <alpha-value>)',
  'success-solid': 'rgb(var(--success-solid) / <alpha-value>)',
  'danger-solid': 'rgb(var(--danger-solid) / <alpha-value>)',
  'warning-solid': 'rgb(var(--warning-solid) / <alpha-value>)',
  'on-success': 'rgb(var(--on-success) / <alpha-value>)',
  'on-danger': 'rgb(var(--on-danger) / <alpha-value>)',
  'on-warning': 'rgb(var(--on-warning) / <alpha-value>)',
  'tile-1': 'rgb(var(--tile-1) / <alpha-value>)',
  'tile-2': 'rgb(var(--tile-2) / <alpha-value>)',
  'tile-3': 'rgb(var(--tile-3) / <alpha-value>)',
  'tile-4': 'rgb(var(--tile-4) / <alpha-value>)',
  'tile-5': 'rgb(var(--tile-5) / <alpha-value>)',
  'tile-6': 'rgb(var(--tile-6) / <alpha-value>)',
  'tile-7': 'rgb(var(--tile-7) / <alpha-value>)',
  'tile-8': 'rgb(var(--tile-8) / <alpha-value>)',
  'on-tile-1': 'rgb(var(--on-tile-1) / <alpha-value>)',
  'on-tile-2': 'rgb(var(--on-tile-2) / <alpha-value>)',
  'on-tile-3': 'rgb(var(--on-tile-3) / <alpha-value>)',
  'on-tile-4': 'rgb(var(--on-tile-4) / <alpha-value>)',
  'on-tile-5': 'rgb(var(--on-tile-5) / <alpha-value>)',
  'on-tile-6': 'rgb(var(--on-tile-6) / <alpha-value>)',
  'on-tile-7': 'rgb(var(--on-tile-7) / <alpha-value>)',
  'on-tile-8': 'rgb(var(--on-tile-8) / <alpha-value>)',
  'tile-edge': 'rgb(var(--tile-edge) / <alpha-value>)',
  'qr-plate': 'rgb(var(--qr-plate) / <alpha-value>)',
};

const preset = {
  theme: {
    colors,
    borderRadius: {
      none: '0',
      DEFAULT: '4px',
      xs: '4px',
      sm: '5px',
      md: '8px',
      lg: '12px',
      xl: '16px',
      '2xl': '20px',
      full: '9999px',
    },
    extend: {
      fontFamily: {
        sans: ['"Inter Variable"', 'Inter', '-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'Helvetica', 'Arial', 'sans-serif'],
      },
      // Keep these custom size names in sync with the `font-size` class group
      // in each app's src/lib/utils.ts (tailwind-merge config).
      fontSize: {
        'display-1': ['64px', { lineHeight: '1.0', letterSpacing: '-2.125px', fontWeight: '700' }],
        'display-2': ['54px', { lineHeight: '1.04', letterSpacing: '-1.875px', fontWeight: '700' }],
        'heading-1': ['40px', { lineHeight: '1.1', letterSpacing: '-1px', fontWeight: '700' }],
        'heading-2': ['26px', { lineHeight: '1.23', letterSpacing: '-0.625px', fontWeight: '700' }],
        'heading-3': ['22px', { lineHeight: '1.27', letterSpacing: '-0.25px', fontWeight: '700' }],
        title: ['20px', { lineHeight: '1.4', letterSpacing: '-0.125px', fontWeight: '600' }],
        body: ['16px', { lineHeight: '1.5' }],
        'body-sm': ['15px', { lineHeight: '1.33' }],
        caption: ['14px', { lineHeight: '1.43' }],
        eyebrow: ['12px', { lineHeight: '1.33', letterSpacing: '0.125px', fontWeight: '600' }],
        'stage-question': ['clamp(1.75rem, min(3vw, 5.5vh), 3.5rem)', { lineHeight: '1.1', letterSpacing: '-1px', fontWeight: '700' }],
      },
      boxShadow: {
        1: 'var(--shadow-1)',
        2: 'var(--shadow-2)',
      },
      borderColor: {
        DEFAULT: 'rgb(var(--border) / <alpha-value>)',
      },
      ringColor: {
        DEFAULT: 'rgb(var(--focus) / <alpha-value>)',
      },
    },
  },
};

export default preset;
