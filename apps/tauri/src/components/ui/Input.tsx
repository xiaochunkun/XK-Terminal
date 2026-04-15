import { type InputHTMLAttributes, forwardRef } from 'react';

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  error?: boolean;
}

const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ className = '', error, ...props }, ref) => {
    return (
      <input
        ref={ref}
        className={`
          w-full px-3 py-1.5 text-sm rounded-md
          bg-bg-deep border text-text placeholder:text-text3
          transition-colors duration-ui ease-ui
          focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/30
          disabled:opacity-40 disabled:cursor-not-allowed
          ${error ? 'border-danger' : 'border-border hover:border-text3/50'}
          ${className}
        `}
        {...props}
      />
    );
  },
);

Input.displayName = 'Input';
export default Input;
