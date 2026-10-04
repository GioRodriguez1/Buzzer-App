import type { Config } from 'tailwindcss';
import preset from '../shared/theme/tailwind-preset';

export default {
  presets: [preset as unknown as Partial<Config>],
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  plugins: [],
} satisfies Config;
