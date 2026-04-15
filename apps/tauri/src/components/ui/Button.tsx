import { type ButtonHTMLAttributes, forwardRef } from 'react';
import type { IconProps } from '../../lib/icons';

type ButtonSize = 'xs' | 'sm' | 'md' | 'lg';
type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost' | 'link';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: React.ComponentType<IconProps>;
  iconPosition?: 'left' | 'right' | 'only';
  loading?: boolean;
}

const sizeClasses: Record<ButtonSize, string> = {
  xs: 'h-6 px-2 text-[10px] gap-1',
  sm: 'h-7 px-2.5 text-xs gap-1.5',
  md: 'h-8 px-3.5 text-sm gap-1.5',
  lg: 'h-10 px-5 text-base gap-2',
};

const variantClasses: Record<ButtonVariant, string> = {
  primary: 'bg-primary text-white hover:bg-primary/80 active:bg-primary/70',
  secondary: 'bg-bg-surface border border-border text-text2 hover:bg-bg-hover hover:text-text',
  danger: 'bg-danger text-white hover:bg-danger/80 active:bg-danger/70',
  ghost: 'text-text2 hover:bg-bg-hover hover:text-text',
  link: 'text-primary hover:text-primary/80 underline-offset-2 hover:underline p-0 h-auto',
};

const loader = (
  <svg className="animate-spin h-3.5 w-3.5" viewBox="0 0 24 24" fill="none">
    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" />
    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
  </svg>
);

const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ variant = 'secondary', size = 'md', icon: Icon, iconPosition = 'left', loading, className = '', children, disabled, ...props }, ref) => {
    const isOnly = iconPosition === 'only' && !children;
    const sizeClass = isOnly && variant !== 'link'
      ? { xs: 'h-6 w-6 p-1', sm: 'h-7 w-7 p-1.5', md: 'h-8 w-8 p-2', lg: 'h-10 w-10 p-2.5' }[size]
      : sizeClasses[size];

    return (
      <button
        ref={ref}
        disabled={disabled || loading}
        className={`
          inline-flex items-center justify-center font-medium rounded-md
          transition-all duration-ui ease-ui
          disabled:opacity-40 disabled:cursor-not-allowed
          focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 focus-visible:ring-offset-1 focus-visible:ring-offset-bg-deep
          ${variantClasses[variant]}
          ${sizeClass}
          ${className}
        `}
        {...props}
      >
        {loading && loader}
        {!loading && Icon && iconPosition !== 'right' && <Icon size={size === 'xs' ? 12 : size === 'sm' ? 13 : size === 'lg' ? 18 : 15} />}
        {children && <span>{children}</span>}
        {!loading && Icon && iconPosition === 'right' && <Icon size={size === 'xs' ? 12 : size === 'sm' ? 13 : size === 'lg' ? 18 : 15} />}
      </button>
    );
  },
);

Button.displayName = 'Button';
export default Button;
