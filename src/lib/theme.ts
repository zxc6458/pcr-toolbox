/**
 * 全局主题 / 背景配色管理（持久化到 localStorage）。
 */

export type ThemeId = 'light' | 'dark' | 'oled' | 'pink' | 'ocean';

export interface ThemeOption {
  id: ThemeId;
  label: string;
  swatch: string;
}

export const THEME_OPTIONS: ThemeOption[] = [
  { id: 'light', label: '浅色', swatch: '#f4f5fb' },
  { id: 'dark', label: '深黑', swatch: '#181a24' },
  { id: 'oled', label: '纯黑', swatch: '#000000' },
  { id: 'ocean', label: '夜蓝', swatch: '#0d1526' },
  { id: 'pink', label: '樱粉', swatch: '#fdeef4' },
];

const THEME_STORAGE_KEY = 'pcr.theme.v1';

export function getSavedTheme(): ThemeId {
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY) || '';
    if (THEME_OPTIONS.some((opt) => opt.id === raw)) return raw as ThemeId;
  } catch {
    // ignore
  }
  return 'light';
}

export function applyTheme(theme: ThemeId): void {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = theme;
  }
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // ignore
  }
}

export function initTheme(): void {
  applyTheme(getSavedTheme());
}
