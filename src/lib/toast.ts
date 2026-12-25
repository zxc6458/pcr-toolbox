export type ToastTone = 'info' | 'success' | 'warn';

export interface ToastDetail {
  title: string;
  message?: string;
  tone?: ToastTone;
}

export function showToast(detail: ToastDetail): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<ToastDetail>('pcr-toast', { detail }));
}
