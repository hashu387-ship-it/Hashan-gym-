import 'react';

// React 18 passes these on to the page but does not know their types yet.
declare module 'react' {
  interface HTMLAttributes<T> {
    popover?: 'auto' | 'manual' | '';
  }
}
