/**
 * 后端 API 地址与 Android APK（Capacitor）跨源会话辅助。
 *
 * - 在网页同源部署下，apiOrigin 默认为空字符串，所有请求走相对路径 `/api/...` 与 HttpOnly Cookie；
 * - 在 Android APK（Capacitor）环境下，用户可在「个人中心」填写自己的后端地址（如 https://example.com 或 http://192.168.1.10:3100），
 *   并通过 `X-Session-Token` 请求头保持登录态（避免跨源 Cookie 限制）。
 */

const API_ORIGIN_KEY = 'pcr.apiOrigin.v1';
const SESSION_TOKEN_KEY = 'pcr.apkSessionToken.v1';

import { handleNativeApiRequest } from './pcrNative';

export function isNativeApp(): boolean {
  if (typeof window === 'undefined') return false;
  const proto = window.location?.protocol ?? '';
  const host = window.location?.hostname ?? '';
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  if (cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform()) {
    return true;
  }
  return proto === 'capacitor:' || (host === 'localhost' && proto === 'https:' && !window.location.port);
}

export function normalizeApiOrigin(raw: string): string {
  const text = String(raw || '').trim().replace(/\/+$/, '');
  if (!text) return '';
  if (!/^https?:\/\//i.test(text)) {
    return `http://${text}`;
  }
  return text;
}

export function getApiOrigin(): string {
  try {
    return normalizeApiOrigin(window.localStorage.getItem(API_ORIGIN_KEY) || '');
  } catch {
    return '';
  }
}

export function setApiOrigin(raw: string): string {
  const normalized = normalizeApiOrigin(raw);
  try {
    if (normalized) {
      window.localStorage.setItem(API_ORIGIN_KEY, normalized);
    } else {
      window.localStorage.removeItem(API_ORIGIN_KEY);
    }
  } catch {
    // ignore storage errors
  }
  return normalized;
}

export function getApkSessionToken(): string {
  try {
    return window.localStorage.getItem(SESSION_TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function setApkSessionToken(token: string): void {
  try {
    if (token) {
      window.localStorage.setItem(SESSION_TOKEN_KEY, token);
    } else {
      window.localStorage.removeItem(SESSION_TOKEN_KEY);
    }
  } catch {
    // ignore
  }
}

export function clearApkSessionToken(): void {
  setApkSessionToken('');
}

export function apiUrl(path: string): string {
  const origin = getApiOrigin();
  return origin ? `${origin}${path}` : path;
}

/** 统一封装后端请求：APK 未配后端时直连 B 站/游戏服务器；否则自动拼接服务器地址。 */
export function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const origin = getApiOrigin();
  if (!origin && isNativeApp() && (path.startsWith('/api/account/') || path.startsWith('/api/master/'))) {
    return handleNativeApiRequest(path, init);
  }
  const headers = new Headers(init.headers);
  const token = getApkSessionToken();
  if (token && (origin || isNativeApp())) {
    headers.set('X-Session-Token', token);
  }
  return fetch(apiUrl(path), {
    ...init,
    headers,
    credentials: origin ? 'include' : 'same-origin',
    cache: 'no-store',
  });
}
