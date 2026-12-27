/**
 * 纯手机端（Android Capacitor APK）直连 B 站游戏 SDK 与《公主连结》国服游戏服务器。
 *
 * 通过原生插件 PcrHttp 发送无 CORS 限制的二进制/表单 HTTP 请求，
 * 使用 node-forge（MD5 / RSA-PKCS1v15 / AES-256-CBC）与 @msgpack/msgpack 完成协议加解密。
 * 密码仅用于当次登录，绝不落盘；uid / access_key 仅保存在手机 App 私有存储中。
 */

import { registerPlugin } from '@capacitor/core';
import { decode as msgpackDecode, encode as msgpackEncode } from '@msgpack/msgpack';
import forge from 'node-forge';

interface PcrHttpPluginInterface {
  request(options: {
    url: string;
    method?: string;
    headers?: Record<string, string>;
    bodyBase64?: string;
    timeoutMs?: number;
  }): Promise<{
    status: number;
    headers: Record<string, string>;
    bodyBase64: string;
  }>;
}

const PcrHttp = registerPlugin<PcrHttpPluginInterface>('PcrHttp');

const CRED_STORAGE_KEY = 'pcr.nativeCreds.v1';

interface StoredCreds {
  uid: string;
  access_key: string;
  viewer_id: number;
  user_name: string;
}

function loadCreds(): StoredCreds | null {
  try {
    const raw = window.localStorage.getItem(CRED_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredCreds;
    if (parsed && parsed.uid && parsed.access_key) return parsed;
  } catch {
    // ignore
  }
  return null;
}

function saveCreds(creds: StoredCreds): void {
  window.localStorage.setItem(CRED_STORAGE_KEY, JSON.stringify(creds));
}

function clearCreds(): void {
  window.localStorage.removeItem(CRED_STORAGE_KEY);
}

// ── 编码与加密工具 ────────────────────────────────────────────────────────

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/\s+/g, '');
  const binary = atob(clean);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function utf8ToBytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function bytesToUtf8(bytes: Uint8Array): string {
  return new TextDecoder('utf-8').decode(bytes);
}

function md5Hex(text: string): string {
  const md = forge.md.md5.create();
  md.update(text, 'utf8');
  return md.digest().toHex();
}

function createKeyString(): string {
  const hex = '0123456789abcdef';
  const rand = new Uint8Array(32);
  crypto.getRandomValues(rand);
  let out = '';
  for (let i = 0; i < 32; i += 1) out += hex[rand[i] & 15];
  return out;
}

const AES_IV = '7Fk9Lm3Np8Qr4Sv2';

function aesEncrypt(plainBytes: Uint8Array, keyAscii: string): Uint8Array {
  const cipher = forge.cipher.createCipher('AES-CBC', forge.util.createBuffer(keyAscii, 'raw'));
  cipher.start({ iv: forge.util.createBuffer(AES_IV, 'raw') });
  let raw = '';
  for (let i = 0; i < plainBytes.length; i += 1) raw += String.fromCharCode(plainBytes[i]);
  cipher.update(forge.util.createBuffer(raw, 'raw'));
  cipher.finish();
  const encStr = cipher.output.getBytes();
  const out = new Uint8Array(encStr.length);
  for (let i = 0; i < encStr.length; i += 1) out[i] = encStr.charCodeAt(i);
  return out;
}

function aesDecrypt(cipherBytes: Uint8Array, keyAscii: string): Uint8Array {
  const decipher = forge.cipher.createDecipher('AES-CBC', forge.util.createBuffer(keyAscii, 'raw'));
  decipher.start({ iv: forge.util.createBuffer(AES_IV, 'raw') });
  let raw = '';
  for (let i = 0; i < cipherBytes.length; i += 1) raw += String.fromCharCode(cipherBytes[i]);
  decipher.update(forge.util.createBuffer(raw, 'raw'));
  const ok = decipher.finish();
  if (!ok) throw new Error('游戏响应 AES 解密失败');
  const decStr = decipher.output.getBytes();
  const out = new Uint8Array(decStr.length);
  for (let i = 0; i < decStr.length; i += 1) out[i] = decStr.charCodeAt(i);
  return out;
}

function rsaEncryptPassword(message: string, publicKeyPem: string): string {
  const pub = forge.pki.publicKeyFromPem(publicKeyPem.trim());
  const encrypted = pub.encrypt(forge.util.encodeUtf8(message), 'RSAES-PKCS1-V1_5');
  return forge.util.encode64(encrypted);
}

// ── B 站游戏 SDK 登录 ─────────────────────────────────────────────────────

const SDK_BASE = 'https://line1-sdk-center-login-sh.biligame.net/';
const SDK_USER_AGENT = 'Mozilla/5.0 BSGameSDK';
const SIGN_SALT = 'fe8aac4e02f845b8ad67c427d48bfaf1';

const MODOL_RSA =
  '{"operators":"5","merchant_id":"1","isRoot":"0","domain_switch_count":"0","sdk_type":"1","sdk_log_type":"1","timestamp":"1613035485639","support_abis":"x86,armeabi-v7a,armeabi","access_key":"","sdk_ver":"3.4.2","oaid":"","dp":"1280*720","original_domain":"","imei":"227656364311444","version":"1","udid":"KREhESMUIhUjFnJKNko2TDQFYlZkB3cdeQ==","apk_sign":"e89b158e4bcf988ebd09eb83f5378e87","platform_type":"3","old_buvid":"XZA2FA4AC240F665E2F27F603ABF98C615C29","android_id":"84567e2dda72d1d4","fingerprint":"","mac":"08:00:27:53:DD:12","server_id":"1592","domain":"line1-sdk-center-login-sh.biligame.net","app_id":"1370","version_code":"90","net":"4","pf_ver":"6.0.1","cur_buvid":"XZA2FA4AC240F665E2F27F603ABF98C615C29","c":"1","brand":"Android","client_timestamp":"1613035486888","channel_id":"1","uid":"","game_id":"1370","ver":"2.4.10","model":"MuMu"}';
const MODOL_LOGIN =
  '{"operators":"5","merchant_id":"1","isRoot":"0","domain_switch_count":"0","sdk_type":"1","sdk_log_type":"1","timestamp":"1613035508188","support_abis":"x86,armeabi-v7a,armeabi","access_key":"","sdk_ver":"3.4.2","oaid":"","dp":"1280*720","original_domain":"","imei":"227656364311444","gt_user_id":"fac83ce4326d47e1ac277a4d552bd2af","seccode":"","version":"1","udid":"KREhESMUIhUjFnJKNko2TDQFYlZkB3cdeQ==","apk_sign":"e89b158e4bcf988ebd09eb83f5378e87","platform_type":"3","old_buvid":"XZA2FA4AC240F665E2F27F603ABF98C615C29","android_id":"84567e2dda72d1d4","fingerprint":"","validate":"84ec07cff0d9c30acb9fe46b8745e8df","mac":"08:00:27:53:DD:12","server_id":"1592","domain":"line1-sdk-center-login-sh.biligame.net","app_id":"1370","pwd":"rxwA8J+GcVdqa3qlvXFppusRg4Ss83tH6HqxcciVsTdwxSpsoz2WuAFFGgQKWM1+GtFovrLkpeMieEwOmQdzvDiLTtHeQNBOiqHDfJEKtLj7h1nvKZ1Op6vOgs6hxM6fPqFGQC2ncbAR5NNkESpSWeYTO4IT58ZIJcC0DdWQqh4=","version_code":"90","net":"4","pf_ver":"6.0.1","cur_buvid":"XZA2FA4AC240F665E2F27F603ABF98C615C29","c":"1","brand":"Android","client_timestamp":"1613035509437","channel_id":"1","uid":"","captcha_type":"1","game_id":"1370","challenge":"efc825eaaef2405c954a91ad9faf29a2","user_id":"doo349","ver":"2.4.10","model":"MuMu"}';
const MODOL_CAPTCHA =
  '{"operators":"5","merchant_id":"1","isRoot":"0","domain_switch_count":"0","sdk_type":"1","sdk_log_type":"1","timestamp":"1613035486182","support_abis":"x86,armeabi-v7a,armeabi","access_key":"","sdk_ver":"3.4.2","oaid":"","dp":"1280*720","original_domain":"","imei":"227656364311444","version":"1","udid":"KREhESMUIhUjFnJKNko2TDQFYlZkB3cdeQ==","apk_sign":"e89b158e4bcf988ebd09eb83f5378e87","platform_type":"3","old_buvid":"XZA2FA4AC240F665E2F27F603ABF98C615C29","android_id":"84567e2dda72d1d4","fingerprint":"","mac":"08:00:27:53:DD:12","server_id":"1592","domain":"line1-sdk-center-login-sh.biligame.net","app_id":"1370","version_code":"90","net":"4","pf_ver":"6.0.1","cur_buvid":"XZA2FA4AC240F665E2F27F603ABF98C615C29","c":"1","brand":"Android","client_timestamp":"1613035487431","channel_id":"1","uid":"","game_id":"1370","ver":"2.4.10","model":"MuMu"}';

function biliSign(data: Record<string, string | number>): string {
  const joined =
    Object.keys(data)
      .sort()
      .map((k) => String(data[k] ?? ''))
      .join('') + SIGN_SALT;
  return md5Hex(joined);
}

function biliBuildBody(template: string, overrides: Array<[string, string | number]> = []): string {
  const data = JSON.parse(template) as Record<string, string | number>;
  for (const [k, v] of overrides) data[k] = v;
  const now = Math.floor(Date.now() / 1000);
  data.timestamp = now;
  data.client_timestamp = now;
  const parts: string[] = [];
  for (const [k, v] of Object.entries(data)) {
    const s = String(v ?? '');
    if (k === 'pwd') {
      parts.push(`pwd=${encodeURIComponent(s)}&`);
    }
    parts.push(`${k}=${s}&`);
  }
  parts.push(`sign=${biliSign(data)}`);
  return parts.join('');
}

async function biliPostForm(path: string, body: string): Promise<Record<string, unknown>> {
  const resp = await PcrHttp.request({
    url: SDK_BASE + path,
    method: 'POST',
    headers: {
      'User-Agent': SDK_USER_AGENT,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    bodyBase64: bytesToBase64(utf8ToBytes(body)),
    timeoutMs: 20000,
  });
  if (resp.status >= 400) throw new Error(`B 站登录接口返回 HTTP ${resp.status}`);
  return JSON.parse(bytesToUtf8(base64ToBytes(resp.bodyBase64))) as Record<string, unknown>;
}

async function biliLogin(
  account: string,
  password: string,
  captcha?: { gt_user_id: string; challenge: string; validate: string },
): Promise<
  | { kind: 'authorized'; uid: string; access_key: string }
  | { kind: 'captcha'; gt: string; challenge: string; gt_user_id: string }
> {
  const rsa = await biliPostForm('api/client/rsa', biliBuildBody(MODOL_RSA));
  const rsaKey = String(rsa.rsa_key || '');
  const hashVal = String(rsa.hash || '');
  if (!rsaKey || !hashVal) throw new Error('B 站 RSA 接口响应缺少公钥');

  const encPwd = rsaEncryptPassword(`${hashVal}${password}`, rsaKey);
  const overrides: Array<[string, string | number]> = [
    ['access_key', ''],
    ['uid', ''],
    ['user_id', account.trim()],
    ['pwd', encPwd],
    ['gt_user_id', captcha?.gt_user_id ?? ''],
    ['challenge', captcha?.challenge ?? ''],
    ['validate', captcha?.validate ?? ''],
    ['seccode', captcha ? `${captcha.validate}|jordan` : ''],
  ];
  const res = await biliPostForm('api/client/login', biliBuildBody(MODOL_LOGIN, overrides));
  const uid = res.uid != null && res.uid !== '' ? String(res.uid) : '';
  const accessKey = typeof res.access_key === 'string' ? res.access_key.trim() : '';
  if (uid && accessKey) {
    return { kind: 'authorized', uid, access_key: accessKey };
  }
  const code = Number(res.code ?? -1);
  const message = String(res.message || '');
  if (code === 200000) {
    const cap = await biliPostForm('api/client/start_captcha', biliBuildBody(MODOL_CAPTCHA));
    const gt = String(cap.gt || '');
    const challenge = String(cap.challenge || '');
    const gtUserId = String(cap.gt_user_id || '');
    if (!gt || !challenge || !gtUserId) throw new Error('获取 B 站极验参数失败');
    return { kind: 'captcha', gt, challenge, gt_user_id: gtUserId };
  }
  if (code === 200001) throw new Error('验证码未通过，请重新点击登录。');
  if (code === 500053) throw new Error(`B 站风控拦截了本次登录：${message || '请稍后再试'}`);
  if (message.includes('密码错误') || message.includes('账号不存在')) {
    throw new Error('B 站账号或密码不正确。');
  }
  throw new Error(`B 站登录失败（code=${code}）${message ? `：${message}` : ''}`);
}

// ── 游戏服务器会话 ────────────────────────────────────────────────────────

const DEFAULT_APIROOT = 'https://l3-prod-all-gs-gzlj.bilibiligame.net/';
const DEFAULT_APP_VER = '11.7.2';
const RES_KEY_BILIBILI = 'ab00a0a6dd915a052a2ef7fd649083e5';

const BASE_HEADERS: Record<string, string> = {
  'User-Agent': 'Dalvik/2.1.0 (Linux, U, Android 5.1.1, PCRT00 Build/LMY48Z)',
  'X-Unity-Version': '2021.3.20f1c1',
  'BATTLE-LOGIC-VERSION': '4',
  'BUNDLE-VER': '',
  DEVICE: '2',
  'DEVICE-NAME': 'OPPO PCRT00',
  'EXCEL-VER': '1.0.0',
  'GRAPHICS-DEVICE-NAME': 'Adreno (TM) 640',
  'IP-ADDRESS': '10.0.2.15',
  KEYCHAIN: '',
  LOCALE: 'CN',
  'PLATFORM-OS-VERSION': 'Android OS 5.1.1 / API-22 (LMY48Z/rel.se.infra.20200612.100533)',
  'REGION-CODE': '',
  'RES-VER': '10002200',
  'SHORT-UDID': '0',
  'CHANNEL-ID': '1',
  PLATFORM: '2',
  'PLATFORM-ID': '2',
};

function asDict(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

function asList(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

function asInt(v: unknown): number {
  if (typeof v === 'number' && Number.isFinite(v)) return Math.trunc(v);
  if (typeof v === 'string' && /^-?\d+$/.test(v.trim())) return parseInt(v.trim(), 10);
  return 0;
}

const NULL_KEY_SENTINEL = '__PCR_NIL__';

function noNullKey(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(noNullKey);
  if (value && typeof value === 'object') {
    const rec = value as Record<string, unknown>;
    const keys = Object.keys(rec);
    if (NULL_KEY_SENTINEL in rec) {
      const nonNullKeys = keys.filter((k) => k !== NULL_KEY_SENTINEL);
      if (nonNullKeys.every((k) => /^-?\d+$/.test(k))) {
        return nonNullKeys
          .map((k) => [Number(k), noNullKey(rec[k])] as const)
          .sort((a, b) => a[0] - b[0])
          .map(([, v]) => v);
      }
      const out: Record<string, unknown> = {};
      for (const k of nonNullKeys) out[k] = noNullKey(rec[k]);
      return out;
    }
    const out: Record<string, unknown> = {};
    for (const k of keys) out[k] = noNullKey(rec[k]);
    return out;
  }
  return value;
}

class NativeGameSession {
  uid: string;
  accessKey: string;
  viewerId = 0;
  deviceIndex = 0;
  appVer = DEFAULT_APP_VER;
  apiroot = DEFAULT_APIROOT;
  headers: Record<string, string>;

  constructor(uid: string, accessKey: string) {
    this.uid = uid;
    this.accessKey = accessKey;
    this.headers = {
      ...BASE_HEADERS,
      'APP-VER': this.appVer,
      'RES-KEY': RES_KEY_BILIBILI,
      'DEVICE-ID': md5Hex(`${uid}:${accessKey}:0`),
    };
  }

  private viewerPayload(keyAscii: string): string {
    const enc = aesEncrypt(utf8ToBytes(String(this.viewerId)), keyAscii);
    const keyBytes = utf8ToBytes(keyAscii);
    const combined = new Uint8Array(enc.length + keyBytes.length);
    combined.set(enc, 0);
    combined.set(keyBytes, enc.length);
    return bytesToBase64(combined);
  }

  private applyHeaders(dh: Record<string, unknown>): void {
    if (typeof dh.sid === 'string' && dh.sid) {
      this.headers.SID = md5Hex(`${dh.sid}c!SID!n`);
    }
    if (dh.request_id != null && String(dh.request_id)) {
      this.headers['REQUEST-ID'] = String(dh.request_id);
    }
    const vid = asInt(dh.viewer_id);
    if (vid > 0) this.viewerId = vid;
  }

  private applyVersionHint(dh: Record<string, unknown>): boolean {
    const storeUrl = typeof dh.store_url === 'string' ? dh.store_url : '';
    const m = storeUrl.match(/gzlj_(\d+\.\d+\.\d+)/) || storeUrl.match(/(\d+\.\d+\.\d+)/);
    if (m && m[1] !== this.appVer) {
      this.appVer = m[1];
      this.headers['APP-VER'] = this.appVer;
      return true;
    }
    return false;
  }

  async request(
    path: string,
    crypted: boolean,
    fields: Record<string, unknown> = {},
  ): Promise<{ data: Record<string, unknown>; dataHeaders: Record<string, unknown> }> {
    const keyAscii = createKeyString();
    const headers: Record<string, string> = { ...this.headers };
    let bodyBytes: Uint8Array;
    if (crypted) {
      const payload: Record<string, unknown> = { ...fields, viewer_id: this.viewerPayload(keyAscii) };
      const packed = msgpackEncode(payload);
      const enc = aesEncrypt(packed, keyAscii);
      const keyBytes = utf8ToBytes(keyAscii);
      bodyBytes = new Uint8Array(enc.length + keyBytes.length);
      bodyBytes.set(enc, 0);
      bodyBytes.set(keyBytes, enc.length);
      headers['Content-Type'] = 'application/octet-stream';
    } else {
      bodyBytes = utf8ToBytes(JSON.stringify({ viewer_id: String(this.viewerId) }));
      headers['Content-Type'] = 'application/json';
    }

    const resp = await PcrHttp.request({
      url: this.apiroot + path,
      method: 'POST',
      headers,
      bodyBase64: bytesToBase64(bodyBytes),
      timeoutMs: 25000,
    });
    if (resp.status >= 400) throw new Error(`游戏服务器返回 HTTP ${resp.status}`);

    const rawBytes = base64ToBytes(resp.bodyBase64);
    let value: Record<string, unknown>;
    if (crypted) {
      const b64Str = bytesToUtf8(rawBytes);
      const decoded = base64ToBytes(b64Str);
      if (decoded.length < 48) throw new Error('游戏服务器响应体长度异常');
      const ct = decoded.subarray(0, decoded.length - 32);
      const rk = bytesToUtf8(decoded.subarray(decoded.length - 32));
      const plain = aesDecrypt(ct, rk);
      const rawDecoded = msgpackDecode(plain, {
        mapKeyConverter: (key) => (key === null || key === undefined ? NULL_KEY_SENTINEL : String(key)),
      });
      value = asDict(noNullKey(rawDecoded));
    } else {
      value = asDict(JSON.parse(bytesToUtf8(rawBytes)));
    }
    const dh = asDict(value.data_headers);
    this.applyHeaders(dh);
    const data = asDict(value.data);
    if (data.server_error) {
      const errObj = asDict(data.server_error);
      const code = asInt(dh.result_code);
      const msg = String(errObj.message || '');
      if (code === 201 || code === 202) {
        throw new Error('游戏登录态已失效，请退出后重新登录 B 站账号。');
      }
      throw new Error(`游戏服务器返回错误（code=${code}）${msg ? `：${msg}` : ''}`);
    }
    return { data, dataHeaders: dh };
  }

  async login(): Promise<number> {
    try {
      const { data } = await this.request('source_ini/index?format=json', false);
      const servers = asList(data.server);
      for (const s of servers) {
        if (typeof s === 'string' && s.trim()) {
          let root = s.trim();
          if (!root.startsWith('http')) root = `https://${root}`;
          if (!root.endsWith('/')) root += '/';
          this.apiroot = root;
          break;
        }
      }
    } catch {
      // fallback to default apiroot
    }

    for (let i = 0; i < 3; i += 1) {
      const { data, dataHeaders } = await this.request('source_ini/get_maintenance_status?format=json', false);
      const bumped = this.applyVersionHint(dataHeaders);
      if (typeof data.res_key === 'string' && data.res_key) this.headers['RES-KEY'] = data.res_key;
      const manifest = data.required_manifest_ver ?? data.manifest_ver;
      if (manifest != null && String(manifest)) this.headers['MANIFEST-VER'] = String(manifest);
      if (typeof data.maintenance_message === 'string' && data.maintenance_message.trim()) {
        throw new Error(`游戏服务器维护中：${data.maintenance_message.trim()}`);
      }
      if (!bumped) break;
    }

    await this.request('tool/sdk_login', true, {
      uid: this.uid,
      access_key: this.accessKey,
      platform: '2',
      channel_id: '1',
    });

    for (let i = 0; i < 2; i += 1) {
      const { dataHeaders } = await this.request('check/game_start', true, {
        apptype: 0,
        campaign_data: '',
        campaign_user: Math.floor(Math.random() * 50000) * 2,
      });
      if (!this.applyVersionHint(dataHeaders)) break;
    }
    if (!this.viewerId) throw new Error('游戏服务器登录后未返回 viewer_id');
    return this.viewerId;
  }

  async fetchWebData(): Promise<Record<string, unknown>> {
    await this.login();
    const { data: load } = await this.request('load/index', true, { carrier: 'OPPO' });
    let profile: Record<string, unknown> = {};
    let profileError = '';
    try {
      profile = (await this.request('profile/get_profile', true, { target_viewer_id: this.viewerId })).data;
    } catch (e) {
      profileError = e instanceof Error ? e.message : String(e);
    }
    let support: Record<string, unknown> = {};
    let supportError = '';
    try {
      support = (await this.request('support_unit/get_setting', true, {})).data;
    } catch (e) {
      supportError = e instanceof Error ? e.message : String(e);
    }

    const loadUser = asDict(load.user_info);
    const profUser = asDict(profile.user_info);
    const jewel = asDict(load.user_jewel);
    const tower = asDict(load.tower_status);

    const units = asList(load.unit_list)
      .map((raw) => {
        const u = asDict(raw);
        const unitId = asInt(u.id);
        if (unitId <= 0) return null;
        return {
          unit_id: unitId,
          char_id: Math.floor(unitId / 100),
          level: asInt(u.unit_level),
          rarity: asInt(u.unit_rarity),
          rank: asInt(u.promotion_level),
          favorite: Boolean(u.favorite_flag),
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) => b.level - a.level || b.rarity - a.rarity || b.rank - a.rank);

    return {
      fetched_at: new Date().toISOString(),
      profile_error: profileError,
      profile: {
        viewer_id: this.viewerId,
        user_name: String(profUser.user_name || loadUser.user_name || ''),
        team_level: asInt(profUser.team_level || loadUser.team_level),
        team_exp: asInt(loadUser.team_exp),
        total_power: asInt(profUser.total_power),
        unit_num: asInt(profUser.unit_num) || units.length,
        user_comment: String(profUser.user_comment || ''),
        last_login_time: asInt(profUser.last_login_time || loadUser.last_login_time),
        friend_num: asInt(profUser.friend_num),
        open_story_num: asInt(profUser.open_story_num),
        arena_rank: asInt(profUser.arena_rank || loadUser.arena_rank),
        arena_group: asInt(profUser.arena_group),
        grand_arena_rank: asInt(profUser.grand_arena_rank),
        grand_arena_group: asInt(profUser.grand_arena_group),
      },
      resources: {
        user_stamina: asInt(loadUser.user_stamina),
        max_stamina: asInt(loadUser.max_stamina),
        stamina_full_recovery_time: asInt(loadUser.stamina_full_recovery_time),
        jewel: asInt(jewel.jewel),
        free_jewel: asInt(jewel.free_jewel),
        paid_jewel: asInt(jewel.paid_jewel),
        present_count: asInt(load.present_count),
        equip_count: asList(load.user_equip).length,
        ex_equip_count: asList(load.user_ex_equip).length,
        item_count: asList(load.item_list).length,
      },
      box: { total: units.length, units },
      progress: {
        unlocked_story_count: asList(load.unlock_story_ids).length,
        read_story_count: asList(load.read_story_ids).length,
        open_story_num: asInt(profUser.open_story_num),
        tower_cleared_floor_num: asInt(tower.cleared_floor_num),
        tower_cleared_ex_quest_count: asList(tower.cleared_ex_quest_ids).length,
      },
      clan_battle: {
        clan_name: String(profile.clan_name || ''),
        clan_battle_id: asInt(profile.clan_battle_id),
        clan_battle_mode: asInt(profile.clan_battle_mode),
        clan_battle_own_score: asInt(profile.clan_battle_own_score),
      },
      support: buildSupportSummary(profile, support, load, supportError),
    };
  }

  async fetchExEquip(): Promise<Record<string, unknown>> {
    await this.login();
    const { data: load } = await this.request('load/index', true, { carrier: 'OPPO' });
    return buildExEquipSummary(load);
  }

  async updateSupport(body: Record<string, unknown>): Promise<Record<string, unknown>> {
    const group = String(body.group || '');
    const position = asInt(body.position);
    const action = String(body.action || '');
    const unitId = asInt(body.unit_id);
    const supportType = group === 'friend' ? 2 : 1;
    const actionCode = action === 'remove' ? 2 : 1;
    await this.login();
    await this.request('support_unit/change_setting', true, {
      support_type: supportType,
      position,
      action: actionCode,
      unit_id: unitId,
    });
    const { data: load } = await this.request('load/index', true, { carrier: 'OPPO' });
    const { data: profile } = await this.request('profile/get_profile', true, { target_viewer_id: this.viewerId });
    const { data: support } = await this.request('support_unit/get_setting', true, {});
    return buildSupportSummary(profile, support, load, '');
  }

  async updateExEquip(body: Record<string, unknown>): Promise<Record<string, unknown>> {
    const unitId = asInt(body.unit_id);
    const frame = String(body.frame || 'normal') === 'clan_battle' ? 'cb_ex_equip_slot' : 'ex_equip_slot';
    const position = asInt(body.position);
    const serialId = asInt(body.serial_id);
    await this.login();
    const { data: load } = await this.request('load/index', true, { carrier: 'OPPO' });
    const removeOps: unknown[] = [];
    if (serialId > 0) {
      for (const raw of asList(load.unit_list)) {
        const u = asDict(raw);
        const uid = asInt(u.id);
        for (const s of asList(u[frame])) {
          const sd = asDict(s);
          if (asInt(sd.serial_id) === serialId && (uid !== unitId || asInt(sd.slot) !== position)) {
            removeOps.push({
              unit_id: uid,
              ex_equip_slot: null,
              cb_ex_equip_slot: null,
              [frame]: [{ slot: asInt(sd.slot), serial_id: 0 }],
            });
          }
        }
      }
    }
    if (removeOps.length > 0) {
      await this.request('unit/equip_ex', true, { ex_equip_change_unit_list: removeOps });
    }
    await this.request('unit/equip_ex', true, {
      ex_equip_change_unit_list: [
        {
          unit_id: unitId,
          ex_equip_slot: null,
          cb_ex_equip_slot: null,
          [frame]: [{ slot: position, serial_id: serialId }],
        },
      ],
    });
    const { data: nextLoad } = await this.request('load/index', true, { carrier: 'OPPO' });
    return buildExEquipSummary(nextLoad);
  }

  async updateExEquipBatch(changes: Array<Record<string, unknown>>): Promise<Record<string, unknown>> {
    await this.login();
    const { data: load } = await this.request('load/index', true, { carrier: 'OPPO' });
    const removeOps: Record<string, unknown>[] = [];
    const applyByUnit = new Map<number, Record<string, unknown>>();
    let applied = 0;

    for (const ch of changes) {
      const unitId = asInt(ch.unit_id);
      const frame = String(ch.frame || 'clan_battle') === 'clan_battle' ? 'cb_ex_equip_slot' : 'ex_equip_slot';
      const slot = asInt(ch.position);
      const serialId = asInt(ch.serial_id);
      if (serialId > 0) {
        for (const raw of asList(load.unit_list)) {
          const u = asDict(raw);
          const uid = asInt(u.id);
          for (const s of asList(u[frame])) {
            const sd = asDict(s);
            if (asInt(sd.serial_id) === serialId && (uid !== unitId || asInt(sd.slot) !== slot)) {
              removeOps.push({
                unit_id: uid,
                ex_equip_slot: null,
                cb_ex_equip_slot: null,
                [frame]: [{ slot: asInt(sd.slot), serial_id: 0 }],
              });
            }
          }
        }
      }
      let rec = applyByUnit.get(unitId);
      if (!rec) {
        rec = { unit_id: unitId, ex_equip_slot: null, cb_ex_equip_slot: null };
        applyByUnit.set(unitId, rec);
      }
      if (!Array.isArray(rec[frame])) rec[frame] = [];
      (rec[frame] as unknown[]).push({ slot, serial_id: serialId });
      applied += 1;
    }

    if (removeOps.length > 0) {
      await this.request('unit/equip_ex', true, { ex_equip_change_unit_list: removeOps });
    }
    if (applyByUnit.size > 0) {
      await this.request('unit/equip_ex', true, { ex_equip_change_unit_list: [...applyByUnit.values()] });
    }
    const { data: nextLoad } = await this.request('load/index', true, { carrier: 'OPPO' });
    return { applied, skipped: 0, ex_equip: buildExEquipSummary(nextLoad) };
  }

  async fetchClanBattle(): Promise<Record<string, unknown>> {
    await this.login();
    const { data: load } = await this.request('load/index', true, { carrier: 'OPPO' });
    const { data: profile } = await this.request('profile/get_profile', true, { target_viewer_id: this.viewerId });
    let home: Record<string, unknown> = {};
    try {
      home = (
        await this.request('home/index', true, {
          message_id: 1,
          tips_id_list: [],
          is_first: 1,
          gold_history: 0,
        })
      ).data;
    } catch {
      // ignore
    }
    const homeClan = asDict(home.user_clan);
    const clanId = asInt(homeClan.clan_id || profile.clan_id);
    const clanName = String(homeClan.clan_name || profile.clan_name || '');
    let top: Record<string, unknown> | null = null;
    let mylog: Record<string, unknown> = {};
    let clanInfo: Record<string, unknown> = {};
    let supportList: Record<string, unknown> = {};
    let topError = '';
    if (clanId > 0) {
      let coin = 0;
      for (const rawItem of asList(load.item_list)) {
        const it = asDict(rawItem);
        if (asInt(it.id) === 90006) coin += Math.max(0, asInt(it.stock));
      }
      try {
        top = (
          await this.request('clan_battle/top', true, {
            clan_id: clanId,
            is_first: 1,
            current_clan_battle_coin: coin,
          })
        ).data;
        try {
          mylog = (await this.request('clan_battle/mylog', true, { clan_id: clanId })).data;
        } catch {
          // ignore
        }
        try {
          clanInfo = (await this.request('clan/info', true, { clan_id: clanId, get_user_equip: 0 })).data;
        } catch {
          // ignore
        }
        try {
          supportList = (await this.request('clan_battle/support_unit_list_2', true, { clan_id: clanId })).data;
        } catch {
          // ignore
        }
      } catch (e) {
        topError = e instanceof Error ? e.message : String(e);
      }
    }

    const t = top ?? {};
    const bosses = asList(t.map_data)
      .map((raw) => {
        const b = asDict(raw);
        return {
          order_num: asInt(b.order_num),
          lap_num: asInt(b.lap_num || t.lap_num),
          phase_num: asInt(b.phase_num),
          enemy_id: asInt(b.enemy_id),
          current_hp: asInt(b.current_hp),
          max_hp: asInt(b.max_hp),
          trying_count: asList(b.battle_user_list).length,
        };
      })
      .filter((b) => b.order_num > 0)
      .sort((a, b) => a.order_num - b.order_num);

    const carryOver = asList(t.carry_over || t.remaining_time_list)
      .map((raw) => {
        const c = asDict(raw);
        return {
          order_num: asInt(c.order_num),
          lap_num: asInt(c.lap_num),
          remaining_time: asInt(c.remaining_time || c.carry_over_time),
          battle_log_id: asInt(c.battle_log_id),
        };
      })
      .filter((c) => c.remaining_time > 0);

    const usedUnitIds = asList(t.used_unit_list || t.used_units)
      .map((u) => (typeof u === 'object' && u ? asInt(asDict(u).unit_id || asDict(u).id) : asInt(u)))
      .filter((id) => id > 0);

    const clanSupports = asList(supportList.support_unit_list)
      .map((raw) => {
        const s = asDict(raw);
        const ud = asDict(s.unit_data);
        const uid = asInt(ud.id || s.unit_id);
        if (uid <= 0) return null;
        return {
          owner_viewer_id: asInt(s.owner_viewer_id || s.viewer_id),
          owner_name: String(s.owner_name || s.user_name || ''),
          position: asInt(s.position),
          unit_id: uid,
          char_id: Math.floor(uid / 100),
          level: asInt(ud.unit_level),
          rarity: asInt(ud.unit_rarity),
          rank: asInt(ud.promotion_level),
          power: asInt(ud.battle_power),
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    return {
      viewer_id: this.viewerId,
      profile_error: '',
      profile: {
        viewer_id: this.viewerId,
        clan_id: clanId,
        clan_name: clanName,
        clan_battle_id: asInt(t.clan_battle_id || profile.clan_battle_id),
        clan_battle_mode: asInt(t.clan_battle_mode || profile.clan_battle_mode),
        clan_battle_own_score: asInt(profile.clan_battle_own_score),
      },
      detail: {
        available: top !== null,
        error: topError,
        period: asInt(t.period),
        lap_num: asInt(t.lap_num),
        period_rank: asInt(t.period_rank),
        own_rank: asInt(t.own_rank),
        remaining_count: top !== null && t.remaining_count != null ? asInt(t.remaining_count) : -1,
        clan_battle_id: asInt(t.clan_battle_id),
        clan_current_rank: asInt(clanInfo.current_period_ranking),
        clan_info_error: '',
        bosses,
        carry_over: carryOver,
        used_unit_ids: usedUnitIds,
        clan_supports: clanSupports,
        clan_supports_error: '',
        damage_history: asList(t.damage_history).slice(0, 10),
        damage_history_total: asList(t.damage_history).length,
        own_logs: asList(mylog.actual_logs).slice(0, 10),
        own_logs_total: asList(mylog.actual_logs).length,
        own_logs_error: '',
      },
    };
  }

  async fetchCalendar(): Promise<Record<string, unknown>> {
    await this.login();
    const { data: load } = await this.request('load/index', true, { carrier: 'OPPO' });
    let home: Record<string, unknown> = {};
    let gacha: Record<string, unknown> = {};
    try {
      home = (
        await this.request('home/index', true, {
          message_id: 1,
          tips_id_list: [],
          is_first: 1,
          gold_history: 0,
        })
      ).data;
    } catch {
      // ignore
    }
    try {
      gacha = (await this.request('gacha/index', true, {})).data;
    } catch {
      // ignore
    }

    const toIso = (val: unknown): string => {
      const n = asInt(val);
      if (n > 1_000_000_000) {
        const ms = n > 10_000_000_000 ? n : n * 1000;
        return new Date(ms).toISOString();
      }
      const s = String(val || '').trim().replace(/\//g, '-');
      if (!s) return '';
      if (s.includes('T')) return s;
      return s.includes(' ') ? `${s.replace(' ', 'T')}+08:00` : `${s}T00:00:00+08:00`;
    };

    const events: Record<string, unknown>[] = [];
    for (const raw of [...asList(home.campaign_list), ...asList(load.campaign_list)]) {
      const c = asDict(raw);
      const start = toIso(c.start_time);
      const end = toIso(c.end_time);
      if (!start || !end) continue;
      events.push({
        id: `game-camp-${asInt(c.id || c.campaign_id)}-${start.slice(0, 10)}`,
        title: String(c.name || c.title || `游戏庆典活动（类型 ${asInt(c.campaign_category)}）`),
        kind: '福利',
        start,
        end,
        description: '来自游戏服务器实时庆典。',
      });
    }
    for (const raw of [...asList(home.event_statuses), ...asList(load.event_statuses)]) {
      const e = asDict(raw);
      const start = toIso(e.start_time);
      const end = toIso(e.end_time);
      if (!start || !end) continue;
      events.push({
        id: `game-evt-${asInt(e.event_id || e.id)}`,
        title: String(e.title || e.name || `剧情活动 #${asInt(e.event_id || e.id)}`),
        kind: e.is_revival ? '复刻' : '活动',
        start,
        end,
        description: '来自游戏服务器实时活动状态。',
      });
    }

    const gachaPools: Record<string, unknown>[] = [];
    for (const raw of [...asList(gacha.gacha_info), ...asList(load.gacha_info)]) {
      const g = asDict(raw);
      const gid = asInt(g.id || g.gacha_id);
      if (gid > 0 && gid <= 10002) continue;
      const start = toIso(g.start_time);
      const end = toIso(g.end_time);
      if (!start || !end) continue;
      const title = String(g.gacha_name || g.name || `扭蛋卡池 #${gid}`);
      gachaPools.push({
        id: `game-gacha-${gid}`,
        title,
        type: title.includes('复刻') ? '复刻' : title.includes('限定') ? '限定' : '精选',
        start,
        end,
        featured: [],
        note: String(g.description || ''),
      });
    }

    return {
      source: 'game_server',
      fetched_at: new Date().toISOString(),
      events,
      gacha_pools: gachaPools,
      errors: { home: '', gacha: '' },
    };
  }
}

function buildSupportSummary(
  profile: Record<string, unknown>,
  support: Record<string, unknown>,
  load: Record<string, unknown>,
  error: string,
): Record<string, unknown> {
  const dispatch = asList(load.dispatch_units).map((raw) => {
    const d = asDict(raw);
    return {
      unit_id: asInt(d.unit_id),
      position: asInt(d.position),
      support_start_time: asInt(d.dispatch_start_time),
      friend_support_reward: asInt(d.current_dispatch_bonus),
    };
  });
  const boxById = new Map<number, Record<string, unknown>>();
  for (const raw of asList(load.unit_list)) {
    const u = asDict(raw);
    boxById.set(asInt(u.id), u);
  }
  const makeSlot = (source: 'clan' | 'friend', position: number) => {
    const list =
      source === 'clan' && dispatch.length > 0
        ? dispatch
        : asList(support[source === 'clan' ? 'clan_support_units' : 'friend_support_units']).map(asDict);
    const found = list.find((s) => asInt(s.position) === position) ?? {};
    const uid = asInt(found.unit_id);
    const box = uid > 0 ? boxById.get(uid) ?? {} : {};
    return {
      position,
      unit_id: uid,
      char_id: uid > 0 ? Math.floor(uid / 100) : 0,
      level: asInt(box.unit_level),
      rarity: asInt(box.unit_rarity),
      rank: asInt(box.promotion_level),
      start_time: asInt(found.support_start_time),
      reward_mana: asInt(found.friend_support_reward),
    };
  };
  void profile;
  return {
    available: !error,
    error,
    groups: [
      { key: 'dungeon', label: '地下城', slots: [makeSlot('clan', 1), makeSlot('clan', 2)] },
      { key: 'clan_battle', label: '团队战·露娜之塔', slots: [makeSlot('clan', 3), makeSlot('clan', 4)] },
      { key: 'friend', label: '关卡·活动', slots: [makeSlot('friend', 1), makeSlot('friend', 2)] },
    ],
  };
}

function buildExEquipSummary(load: Record<string, unknown>): Record<string, unknown> {
  const invMap = new Map<number, Record<string, unknown>>();
  for (const raw of asList(load.user_ex_equip)) {
    const item = asDict(raw);
    const serial = asInt(item.serial_id);
    if (serial > 0) invMap.set(serial, item);
  }
  const itemView = (serialId: number) => {
    const item = serialId > 0 ? invMap.get(serialId) ?? {} : {};
    const equipId = asInt(item.ex_equipment_id);
    return {
      serial_id: serialId,
      ex_equipment_id: equipId,
      rank: asInt(item.rank),
      enhancement_pt: asInt(item.enhancement_pt),
      name: equipId > 0 ? `EX 装备 #${equipId}` : '',
      name_jp: '',
      category: 0,
      rarity: 0,
      talent: 0,
    };
  };
  const units = asList(load.unit_list)
    .map((raw) => {
      const u = asDict(raw);
      const uid = asInt(u.id);
      if (uid <= 0) return null;
      const slotsFor = (key: string) =>
        [1, 2, 3].map((slot) => {
          const found = asList(u[key]).map(asDict).find((s) => asInt(s.slot) === slot);
          return { slot, ...itemView(found ? asInt(found.serial_id) : 0) };
        });
      return {
        unit_id: uid,
        talent: 0,
        slot_categories: [],
        normal: slotsFor('ex_equip_slot'),
        clan_battle: slotsFor('cb_ex_equip_slot'),
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const restriction = asList(load.user_clan_battle_ex_equip_restriction)
    .map((raw) => {
      const r = asDict(raw);
      return { serial_id: asInt(r.serial_id), unit_id: asInt(r.unit_id) };
    })
    .filter((r) => r.serial_id > 0);

  return {
    available: true,
    categories: {},
    units,
    inventory: [...invMap.keys()].map(itemView),
    restriction,
  };
}

// ── 本地 API 路由分发（供 apiFetch 在 APK 独立模式下直接调用） ───────────

function jsonResp(status: number, payload: Record<string, unknown>): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

export async function nativeHttpText(
  url: string,
  options: { method?: string; headers?: Record<string, string>; timeoutMs?: number } = {},
): Promise<{ status: number; headers: Record<string, string>; text: string }> {
  const resp = await PcrHttp.request({
    url,
    method: options.method ?? 'GET',
    headers: options.headers ?? {},
    timeoutMs: options.timeoutMs ?? 20000,
  });
  return {
    status: resp.status,
    headers: resp.headers ?? {},
    text: bytesToUtf8(base64ToBytes(resp.bodyBase64 || '')),
  };
}

export async function handleNativeApiRequest(
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  const method = (init.method || 'GET').toUpperCase();
  const body =
    typeof init.body === 'string' && init.body.trim()
      ? (JSON.parse(init.body) as Record<string, unknown>)
      : {};

  try {
    if (method === 'POST' && path === '/api/account/login-password') {
      const outcome = await biliLogin(String(body.account || ''), String(body.password || ''));
      if (outcome.kind === 'captcha') {
        return jsonResp(200, {
          status: 'captcha',
          gt: outcome.gt,
          challenge: outcome.challenge,
          gt_user_id: outcome.gt_user_id,
        });
      }
      const session = new NativeGameSession(outcome.uid, outcome.access_key);
      const vid = await session.login();
      saveCreds({ uid: outcome.uid, access_key: outcome.access_key, viewer_id: vid, user_name: '' });
      return jsonResp(200, { status: 'ok', viewer_id: vid });
    }

    if (method === 'POST' && path === '/api/account/login-verify') {
      const outcome = await biliLogin(String(body.account || ''), String(body.password || ''), {
        gt_user_id: String(body.gt_user_id || ''),
        challenge: String(body.challenge || ''),
        validate: String(body.validate || ''),
      });
      if (outcome.kind !== 'authorized') {
        return jsonResp(400, { status: 'error', message: '验证码未通过，请重新登录。' });
      }
      const session = new NativeGameSession(outcome.uid, outcome.access_key);
      const vid = await session.login();
      saveCreds({ uid: outcome.uid, access_key: outcome.access_key, viewer_id: vid, user_name: '' });
      return jsonResp(200, { status: 'ok', viewer_id: vid });
    }

    if (method === 'POST' && (path === '/api/account/logout' || path === '/api/account/unbind')) {
      clearCreds();
      return jsonResp(200, { status: 'ok' });
    }

    if (method === 'GET' && path === '/api/master/characters') {
      return jsonResp(501, {
        status: 'error',
        code: 'unsupported_in_native',
        message: '手机直连模式暂不支持直接解包 43MB 官方 master.mdb；如需同步全量角色图鉴，请在「个人中心 → 高级」填写后端地址后再同步。',
      });
    }
    const creds = loadCreds();
    if (!creds) {
      return jsonResp(401, {
        status: 'error',
        code: 'unauthenticated',
        message: '尚未登录，请直接使用 B 站账号登录。',
      });
    }

    const session = new NativeGameSession(creds.uid, creds.access_key);
    if (method === 'GET' && path === '/api/account/data') {
      return jsonResp(200, { status: 'ok', data: await session.fetchWebData() });
    }
    if (method === 'POST' && path === '/api/account/support') {
      return jsonResp(200, { status: 'ok', data: await session.updateSupport(body) });
    }
    if (method === 'GET' && path === '/api/account/ex_equip') {
      return jsonResp(200, { status: 'ok', data: await session.fetchExEquip() });
    }
    if (method === 'POST' && path === '/api/account/ex_equip') {
      return jsonResp(200, { status: 'ok', data: await session.updateExEquip(body) });
    }
    if (method === 'POST' && path === '/api/account/ex_equip/batch') {
      const changes = Array.isArray(body.changes) ? (body.changes as Array<Record<string, unknown>>) : [];
      return jsonResp(200, { status: 'ok', data: await session.updateExEquipBatch(changes) });
    }
    if (method === 'GET' && path === '/api/account/clan_battle') {
      return jsonResp(200, { status: 'ok', data: await session.fetchClanBattle() });
    }
    if (method === 'GET' && path === '/api/account/calendar') {
      return jsonResp(200, { status: 'ok', data: await session.fetchCalendar() });
    }
    return jsonResp(404, { status: 'error', message: `手机独立模式暂不支持该接口：${path}` });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return jsonResp(400, { status: 'error', message });
  }
}
