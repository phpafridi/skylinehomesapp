import type { Config } from 'tailwindcss';
export default {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // set from Project settings → Theme (see src/lib/theme.ts)
        brand: {
          DEFAULT: 'rgb(var(--brand) / <alpha-value>)', dark: 'rgb(var(--brand-dark) / <alpha-value>)', soft: 'rgb(var(--brand-soft) / <alpha-value>)',
          night: 'rgb(var(--brand-night) / <alpha-value>)', mid: 'rgb(var(--brand-mid) / <alpha-value>)', line: 'rgb(var(--brand-line) / <alpha-value>)',
          sel: 'rgb(var(--brand-sel) / <alpha-value>)', pale: 'rgb(var(--brand-pale) / <alpha-value>)',
        },
        gold: 'rgb(var(--gold) / <alpha-value>)',
      },
      fontFamily: { sans: ['Inter', 'system-ui', 'sans-serif'] },
    },
  },
  plugins: [],
} satisfies Config;
