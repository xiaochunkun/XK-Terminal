import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: {
          DEFAULT: 'var(--bg)',
          deep: 'var(--bg-deep)',
          surface: 'var(--bg-surface)',
          hover: 'var(--bg-hover)',
        },
        border: 'var(--border)',
        text: {
          DEFAULT: 'var(--text)',
          2: 'var(--text2)',
          3: 'var(--text3)',
        },
        primary: 'var(--primary)',
        success: 'var(--success)',
        warning: 'var(--warning)',
        danger: 'var(--danger)',
        purple: 'var(--purple)',
        teal: 'var(--teal)',
        pink: 'var(--pink)',
      },
      fontFamily: {
        ui: 'var(--font-ui)',
        mono: 'var(--font-mono)',
      },
      fontSize: {
        xs: 'var(--text-xs)',
        sm: 'var(--text-sm)',
        base: 'var(--text-base)',
        md: 'var(--text-md)',
        lg: 'var(--text-lg)',
        xl: 'var(--text-xl)',
        '2xl': 'var(--text-xxl)',
      },
      spacing: {
        titlebar: 'var(--titlebar-height)',
        activitybar: 'var(--activitybar-width)',
        sidebar: 'var(--sidebar-width)',
      },
      borderRadius: {
        xs: 'var(--radius-xs)',
        sm: 'var(--radius-sm)',
        md: 'var(--radius-md)',
        lg: 'var(--radius-lg)',
        xl: 'var(--radius-xl)',
        pill: 'var(--radius-pill)',
      },
      boxShadow: {
        modal: 'var(--shadow-modal)',
        'cmd-palette': 'var(--shadow-cmd-palette)',
        toast: 'var(--shadow-toast)',
        context: 'var(--shadow-context)',
      },
      transitionDuration: {
        fast: 'var(--anim-fast)',
        normal: 'var(--anim-normal)',
        smooth: 'var(--anim-smooth)',
        slow: 'var(--anim-slow)',
      },
      keyframes: {
        indeterminate: {
          '0%': { transform: 'translateX(-100%)' },
          '100%': { transform: 'translateX(400%)' },
        },
      },
      animation: {
        indeterminate: 'indeterminate 1.5s ease-in-out infinite',
      },
    },
  },
  plugins: [],
};

export default config;
