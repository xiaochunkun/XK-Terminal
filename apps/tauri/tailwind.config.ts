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
        statusbar: 'var(--statusbar-height)',
      },
      borderRadius: {
        xs: 'var(--radius-xs)',
        sm: 'var(--radius-sm)',
        md: 'var(--radius-md)',
        lg: 'var(--radius-lg)',
        xl: 'var(--radius-xl)',
        pill: 'var(--radius-pill)',
      },
      transitionTimingFunction: {
        ui: 'var(--ease-out)',
        'ui-spring': 'var(--ease-spring)',
      },
      zIndex: {
        base: 'var(--z-base)',
        sticky: 'var(--z-sticky)',
        dropdown: 'var(--z-dropdown)',
        'modal-backdrop': 'var(--z-modal-backdrop)',
        modal: 'var(--z-modal)',
        toast: 'var(--z-toast)',
        tooltip: 'var(--z-tooltip)',
        'cmd-palette': 'var(--z-command-palette)',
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
        ui: '150ms',
        'ui-slow': '250ms',
      },
      keyframes: {
        indeterminate: {
          '0%': { transform: 'translateX(-100%)' },
          '100%': { transform: 'translateX(400%)' },
        },
        'sidebar-slide-in': {
          'from': { width: '0', opacity: '0' },
          'to': { width: 'var(--sidebar-width)', opacity: '1' },
        },
        'sidebar-slide-out': {
          'from': { width: 'var(--sidebar-width)', opacity: '1' },
          'to': { width: '0', opacity: '0' },
        },
        'modal-in': {
          'from': { opacity: '0', transform: 'scale(0.96)' },
          'to': { opacity: '1', transform: 'scale(1)' },
        },
        'modal-backdrop-in': {
          'from': { opacity: '0' },
          'to': { opacity: '1' },
        },
        'ctx-menu-in': {
          'from': { opacity: '0', transform: 'scale(0.95)' },
          'to': { opacity: '1', transform: 'scale(1)' },
        },
        'skeleton-pulse': {
          '0%, 100%': { opacity: '0.4' },
          '50%': { opacity: '0.7' },
        },
      },
      animation: {
        indeterminate: 'indeterminate 1.5s ease-in-out infinite',
        'sidebar-in': 'sidebar-slide-in 200ms var(--ease-out) forwards',
        'sidebar-out': 'sidebar-slide-out 200ms var(--ease-in-out) forwards',
        'modal-in': 'modal-in 200ms var(--ease-out) forwards',
        'ctx-menu-in': 'ctx-menu-in 120ms var(--ease-spring) forwards',
        'skeleton-pulse': 'skeleton-pulse 1.5s ease-in-out infinite',
      },
    },
  },
  plugins: [],
};

export default config;
