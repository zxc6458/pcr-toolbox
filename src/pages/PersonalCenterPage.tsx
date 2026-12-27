import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Info, LogOut, RefreshCw, Search, ShieldOff } from 'lucide-react';
import { Avatar } from '../components/Avatar';
import { Modal } from '../components/Modal';
import { PageHeader } from '../components/PageHeader';
import { Stars } from '../components/Stars';
import { Tabs } from '../components/Tabs';
import { characterMap } from '../data/characters';
import { formatDateTime } from '../lib/date';
import { formatInt } from '../lib/format';
import { showToast } from '../lib/toast';
import {
  apiFetch,
  clearApkSessionToken,
  getApiOrigin,
  isNativeApp,
  setApiOrigin,
  setApkSessionToken,
} from '../lib/api';
import { applyTheme, getSavedTheme, THEME_OPTIONS, type ThemeId } from '../lib/theme';
import { ExEquipTab } from './account/ExEquipTab';
import { ClanBattleTab } from './account/ClanBattleTab';

type AccountStatus = 'checking' | 'loading' | 'ready' | 'unauthenticated' | 'error';
type AccountTab = 'overview' | 'box' | 'resources' | 'progress' | 'clanbattle' | 'support' | 'ex_equip';

interface SupportSlot {
  position: number;
  unit_id: number;
  char_id: number;
  level: number;
  rarity: number;
  rank: number;
  start_time: number;
  reward_mana: number;
}

interface SupportGroup {
  key: string;
  label: string;
  slots: SupportSlot[];
}

interface SupportInfo {
  available: boolean;
  error: string;
  groups: SupportGroup[];
}

interface AccountProfile {
  viewer_id: number;
  user_name: string;
  team_level: number;
  team_exp: number;
  total_power: number;
  unit_num: number;
  user_comment: string;
  last_login_time: number;
  friend_num: number;
  open_story_num: number;
  arena_rank: number;
  arena_group: number;
  grand_arena_rank: number;
  grand_arena_group: number;
}

interface AccountResources {
  user_stamina: number;
  max_stamina: number;
  stamina_full_recovery_time: number;
  jewel: number;
  free_jewel: number;
  paid_jewel: number;
  present_count: number;
  equip_count: number;
  ex_equip_count: number;
  item_count: number;
}

interface BoxUnit {
  unit_id: number;
  char_id: number;
  level: number;
  rarity: number;
  rank: number;
  favorite: boolean;
}

interface AccountProgress {
  unlocked_story_count: number;
  read_story_count: number;
  open_story_num: number;
  tower_cleared_floor_num: number;
  tower_cleared_ex_quest_count: number;
}

interface ClanBattleInfo {
  clan_name: string;
  clan_battle_id: number;
  clan_battle_mode: number;
  clan_battle_own_score: number;
}

interface AccountData {
  fetched_at: string;
  profile_error: string;
  profile: AccountProfile;
  resources: AccountResources;
  box: {
    total: number;
    units: BoxUnit[];
  };
  progress: AccountProgress;
  clan_battle: ClanBattleInfo;
  support: SupportInfo;
}

interface ApiEnvelope<T> {
  status?: string;
  code?: string;
  message?: string;
  data?: T;
}

const API_BASE = '/api/account';
const EMPTY_UNITS: BoxUnit[] = [];

interface GeetestInstance {
  appendTo: (selector: string | HTMLElement) => void;
  onReady: (cb: () => void) => void;
  onSuccess: (cb: () => void) => void;
  onError: (cb: () => void) => void;
  getValidate: () => {
    geetest_challenge: string;
    geetest_validate: string;
    geetest_seccode?: string;
  };
}

declare global {
  interface Window {
    initGeetest?: (
      options: {
        gt: string;
        challenge: string;
        new_captcha: boolean;
        product: string;
        lang: string;
      },
      callback: (instance: GeetestInstance) => void,
    ) => void;
  }
}

function loadGeetestScript(): Promise<void> {
  if (typeof window.initGeetest === 'function') return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-pcr-gt="1"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('极验脚本加载失败')), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://static.geetest.com/static/tools/gt.js';
    script.async = true;
    script.dataset.pcrGt = '1';
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('无法访问 static.geetest.com 加载极验组件'));
    document.head.appendChild(script);
  });
}

function formatUnixSeconds(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '—';
  const date = new Date(value < 1e12 ? value * 1000 : value);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hour = String(date.getHours()).padStart(2, '0');
  const minute = String(date.getMinutes()).padStart(2, '0');
  return `${date.getFullYear()}/${month}/${day} ${hour}:${minute}`;
}

/** 把「上架时间」换算成游戏界面显示的已支援时长（天/小时/分钟）。 */
function formatSupportDuration(startSeconds: number, nowMs: number): string {
  if (!Number.isFinite(startSeconds) || startSeconds <= 0) return '—';
  const elapsedSeconds = Math.max(0, Math.floor(nowMs / 1000) - startSeconds);
  const days = Math.floor(elapsedSeconds / 86400);
  const hours = Math.floor((elapsedSeconds % 86400) / 3600);
  const minutes = Math.floor((elapsedSeconds % 3600) / 60);
  const parts: string[] = [];
  if (days > 0) parts.push(`${days}天`);
  if (days > 0 || hours > 0) parts.push(`${hours}小时`);
  parts.push(`${minutes}分钟`);
  return parts.join('');
}

function Stat({
  label,
  value,
  hint,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
}) {
  return (
    <div className="account-stat">
      <div className="account-stat__label">{label}</div>
      <div className="account-stat__value">{value}</div>
      {hint ? <div className="account-stat__hint">{hint}</div> : null}
    </div>
  );
}

export function PersonalCenterPage() {
  const bootedRef = useRef(false);
  const captchaContainerRef = useRef<HTMLDivElement | null>(null);
  const [status, setStatus] = useState<AccountStatus>('checking');
  const [error, setError] = useState('');
  const [data, setData] = useState<AccountData | null>(null);
  const [tab, setTab] = useState<AccountTab>('overview');
  const [boxKeyword, setBoxKeyword] = useState('');
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [supportBusy, setSupportBusy] = useState('');
  const [accountInput, setAccountInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginStatusText, setLoginStatusText] = useState('');
  const [loginError, setLoginError] = useState('');
  const [captchaVisible, setCaptchaVisible] = useState(false);
  const [serverUrlInput, setServerUrlInput] = useState(() => getApiOrigin());
  const [theme, setTheme] = useState<ThemeId>(() => getSavedTheme());
  const nativeApp = isNativeApp();

  function handleThemeChange(next: ThemeId): void {
    setTheme(next);
    applyTheme(next);
  }
  const [pickerSlot, setPickerSlot] = useState<{
    groupKey: string;
    groupLabel: string;
    position: number;
    currentUnitId: number;
  } | null>(null);
  const [pickerKeyword, setPickerKeyword] = useState('');

  useEffect(() => {
    const timer = window.setInterval(() => setNowTick(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const units = data?.box.units ?? EMPTY_UNITS;
  const filteredUnits = useMemo(() => {
    const query = boxKeyword.trim().toLowerCase();
    if (!query) return units;
    return units.filter((unit) => {
      const character = characterMap[String(unit.char_id)];
      return (
        (character?.name.toLowerCase().includes(query) ?? false) ||
        String(unit.unit_id).includes(query)
      );
    });
  }, [units, boxKeyword]);

  function supportBusyKey(groupKey: string, position: number): string {
    return `${groupKey}:${position}`;
  }

  const supportUsedUnitIds = useMemo(() => {
    const used = new Set<number>();
    for (const group of data?.support.groups ?? []) {
      for (const slot of group.slots) {
        if (slot.unit_id > 0) used.add(slot.unit_id);
      }
    }
    return used;
  }, [data]);

  const pickerUnits = useMemo(() => {
    const keyword = pickerKeyword.trim().toLowerCase();
    return units.filter((unit) => {
      if (pickerSlot && unit.unit_id === pickerSlot.currentUnitId) return false;
      if (supportUsedUnitIds.has(unit.unit_id)) return false;
      const character = characterMap[String(unit.char_id)];
      return (
        !keyword ||
        (character?.name.toLowerCase().includes(keyword) ?? false) ||
        String(unit.unit_id).includes(keyword) ||
        String(unit.char_id).includes(keyword)
      );
    });
  }, [units, pickerSlot, pickerKeyword, supportUsedUnitIds]);

  async function loadData(): Promise<void> {
    setStatus('loading');
    setError('');
    let response: Response;
    try {
      response = await apiFetch(`${API_BASE}/data`, {
        method: 'GET',
      });
    } catch (err) {
      setData(null);
      setStatus('error');
      setError('无法连接后端接口。请确认本机 server/app.py 正在运行。');
      return;
    }
    if (response.status === 401) {
      setData(null);
      setStatus('unauthenticated');
      return;
    }
    let payload: ApiEnvelope<AccountData> | null = null;
    try {
      payload = (await response.json()) as ApiEnvelope<AccountData>;
    } catch (err) {
      payload = null;
    }
    if (!response.ok) {
      setData(null);
      setStatus('error');
      setError(payload?.message || `读取资料失败（HTTP ${response.status}）。`);
      return;
    }
    if (!payload?.data) {
      setData(null);
      setStatus('error');
      setError('个人中心返回了意外的数据，请稍后再试。');
      return;
    }
    setData(payload.data);
    setStatus('ready');
  }

  async function changeSupport(
    groupKey: string,
    position: number,
    action: 'set' | 'remove',
    unitId: number
  ): Promise<void> {
    const busyKey = `${groupKey}:${position}`;
    setSupportBusy(busyKey);
    try {
      let response: Response;
      try {
        response = await apiFetch(`${API_BASE}/support`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ group: groupKey, position, action, unit_id: unitId }),
        });
      } catch (err) {
        showToast({ title: '修改支援设定失败', message: '无法连接个人中心接口，请稍后再试。', tone: 'warn' });
        return;
      }
      let payload: ApiEnvelope<SupportInfo> | null = null;
      try {
        payload = (await response.json()) as ApiEnvelope<SupportInfo>;
      } catch (err) {
        payload = null;
      }
      if (!response.ok || !payload?.data) {
        if (response.status === 401) {
          setData(null);
          setStatus('unauthenticated');
        }
        showToast({
          title: '修改支援设定失败',
          message: payload?.message || `修改失败（HTTP ${response.status}）。`,
          tone: 'warn',
        });
        return;
      }
      setData((previous) => (previous ? { ...previous, support: payload.data as SupportInfo } : previous));
      setPickerSlot(null);
      showToast({ title: action === 'set' ? '已上架支援角色' : '已下架支援角色', tone: 'success' });
    } finally {
      setSupportBusy('');
    }
  }

  async function handlePasswordLogin(): Promise<void> {
    const acc = accountInput.trim();
    const pwd = passwordInput;
    if (!acc || !pwd) {
      setLoginError('请输入 B 站账号和密码。');
      return;
    }
    setLoginBusy(true);
    setLoginError('');
    setLoginStatusText('正在连接 B 站游戏 SDK 登录…');
    setCaptchaVisible(false);
    try {
      const response = await apiFetch(`${API_BASE}/login-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ account: acc, password: pwd, return_token: Boolean(getApiOrigin() || nativeApp) }),
      });
      const payload = (await response.json().catch(() => null)) as {
        status?: string;
        message?: string;
        session_token?: string;
        gt?: string;
        challenge?: string;
        gt_user_id?: string;
      } | null;
      if (!response.ok || !payload) {
        throw new Error(payload?.message || `登录失败（HTTP ${response.status}）。`);
      }
      if (payload.status === 'ok') {
        if (payload.session_token) setApkSessionToken(payload.session_token);
        setPasswordInput('');
        setLoginStatusText('');
        await loadData();
        return;
      }
      if (payload.status === 'captcha' && payload.gt && payload.challenge && payload.gt_user_id) {
        setLoginStatusText('B 站要求完成一次人机验证，正在加载极验组件…');
        await loadGeetestScript();
        if (typeof window.initGeetest !== 'function') {
          throw new Error('极验组件初始化失败，请检查网络后重试。');
        }
        setCaptchaVisible(true);
        const gtUserId = payload.gt_user_id;
        window.initGeetest(
          {
            gt: payload.gt,
            challenge: payload.challenge,
            new_captcha: true,
            product: 'float',
            lang: 'zh-cn',
          },
          (instance) => {
            if (captchaContainerRef.current) {
              captchaContainerRef.current.innerHTML = '';
              instance.appendTo(captchaContainerRef.current);
            }
            instance.onReady(() => {
              setLoginStatusText('请完成下方的极验验证，通过后会自动继续登录。');
            });
            instance.onSuccess(() => {
              const result = instance.getValidate();
              setLoginStatusText('验证通过，正在完成登录…');
              void (async () => {
                try {
                  const verifyResp = await apiFetch(`${API_BASE}/login-verify`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      account: acc,
                      password: pwd,
                      gt_user_id: gtUserId,
                      challenge: result.geetest_challenge,
                      validate: result.geetest_validate,
                      return_token: Boolean(getApiOrigin() || nativeApp),
                    }),
                  });
                  const verifyData = (await verifyResp.json().catch(() => null)) as {
                    status?: string;
                    message?: string;
                    session_token?: string;
                  } | null;
                  if (!verifyResp.ok || verifyData?.status !== 'ok') {
                    throw new Error(verifyData?.message || `验证失败（HTTP ${verifyResp.status}）。`);
                  }
                  if (verifyData.session_token) setApkSessionToken(verifyData.session_token);
                  setPasswordInput('');
                  setCaptchaVisible(false);
                  setLoginStatusText('');
                  setLoginBusy(false);
                  await loadData();
                } catch (err) {
                  setCaptchaVisible(false);
                  setLoginStatusText('');
                  setLoginError(err instanceof Error ? err.message : '验证失败，请重新登录。');
                  setLoginBusy(false);
                }
              })();
            });
            instance.onError(() => {
              setCaptchaVisible(false);
              setLoginStatusText('');
              setLoginError('极验加载或校验出错，请重新点击登录。');
              setLoginBusy(false);
            });
          },
        );
        return;
      }
      throw new Error(payload.message || '登录未完成，请重试。');
    } catch (err) {
      setLoginStatusText('');
      setLoginError(err instanceof Error ? err.message : '登录失败，请稍后重试。');
      setLoginBusy(false);
    }
  }

  useEffect(() => {
    if (bootedRef.current) return;
    bootedRef.current = true;
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleLogout(): Promise<void> {
    try {
      await apiFetch(`${API_BASE}/logout`, {
        method: 'POST',
      });
    } catch {
      // 接口不可用时也清理本页状态。
    }
    clearApkSessionToken();
    setData(null);
    setError('');
    setStatus('unauthenticated');
  }

  async function handleUnbind(): Promise<void> {
    try {
      await apiFetch(`${API_BASE}/unbind`, {
        method: 'POST',
      });
    } catch {
      // 忽略网络错误
    }
    clearApkSessionToken();
    setData(null);
    setError('');
    setStatus('unauthenticated');
    showToast({ title: '已解除本机账号绑定', tone: 'success' });
  }

  function handleSaveServerUrl(): void {
    const saved = setApiOrigin(serverUrlInput);
    setServerUrlInput(saved);
    showToast({
      title: saved ? '已保存后端地址' : '已恢复同源默认地址',
      message: saved || '将直接请求当前站点同源接口',
      tone: 'success',
    });
    void loadData();
  }

  function handleUnauthorized(): void {
    setData(null);
    setError('');
    setStatus('unauthenticated');
  }

  let content: ReactNode;
  if (status === 'checking' || status === 'loading') {
    content = (
      <div className="card empty">
        <p>正在登录游戏服务器并读取资料，可能需要几秒，请稍候…</p>
        <p className="muted">读取时会使用已绑定的登录态，可能让正在运行的官方客户端掉线。</p>
      </div>
    );
  } else if (status === 'unauthenticated') {
    content = (
      <>
        <section className="notice">
          <Info size={16} />
          <p>
            使用 B 站账号密码登录《公主连结》国服。密码仅用于本次向 B 站游戏 SDK 换取登录态
            <code>access_key</code>，<strong>不会保存到磁盘</strong>；登录成功后只在本机后端加密保存登录态，浏览器仅持有
            HttpOnly 会话 Cookie。
          </p>
        </section>
        <section className="card account-code-card account-login-card">
          <h3 className="account-code-card__title">B 站账号登录</h3>
          <p className="account-hint">
            {nativeApp && !serverUrlInput
              ? '当前为手机直连模式：无需电脑或服务器，直接登录 B 站账号读取游戏数据。'
              : null}
          </p>
          <form
            className="account-login-form"
            autoComplete="off"
            onSubmit={(event) => {
              event.preventDefault();
              if (!loginBusy) void handlePasswordLogin();
            }}
          >
            <label className="field">
              <span>B 站账号</span>
              <input
                className="input"
                type="text"
                value={accountInput}
                onChange={(event) => setAccountInput(event.target.value)}
                placeholder="手机号 / 邮箱 / B 站 UID"
                autoComplete="off"
                spellCheck={false}
                maxLength={128}
                disabled={loginBusy}
                required
              />
            </label>
            <label className="field">
              <span>B 站密码</span>
              <input
                className="input"
                type="password"
                value={passwordInput}
                onChange={(event) => setPasswordInput(event.target.value)}
                placeholder="仅用于本次登录，不会保存"
                autoComplete="new-password"
                maxLength={512}
                disabled={loginBusy}
                required
              />
            </label>
            <div className="account-login-actions">
              <button
                className="btn btn-primary"
                type="submit"
                disabled={loginBusy || !accountInput.trim() || !passwordInput}
              >
                {loginBusy ? '登录中…' : '登录个人中心'}
              </button>
            </div>
          </form>
          {captchaVisible ? (
            <div className="account-captcha-box">
              <div ref={captchaContainerRef} />
            </div>
          ) : null}
          {loginStatusText ? <p className="account-hint">{loginStatusText}</p> : null}
          {loginError ? <p className="account-alert">{loginError}</p> : null}
        </section>
        <p className="account-hint">
          如 B 站触发人机验证，本页会自动加载 <code>static.geetest.com</code> 极验组件；本工具为非官方开源项目，请在本地自部署环境使用并自行评估风险。
        </p>
        {nativeApp ? (
          <details className="card account-code-card account-login-card" style={{ marginTop: 10 }}>
            <summary style={{ cursor: 'pointer', fontSize: 13, fontWeight: 600 }}>
              高级：连接自建后端服务器（可选，默认手机直连无需填写）
            </summary>
            <div className="account-login-form" style={{ marginTop: 10 }}>
              <label className="field">
                <span>后端地址（留空即使用手机直连模式）</span>
                <input
                  className="input"
                  type="url"
                  value={serverUrlInput}
                  onChange={(event) => setServerUrlInput(event.target.value)}
                  placeholder="留空 = 手机直连；或填 https://your-domain.example.com"
                />
              </label>
              <div className="account-login-actions">
                <button type="button" className="btn btn-soft btn-sm" onClick={handleSaveServerUrl}>
                  保存设置
                </button>
              </div>
            </div>
          </details>
        ) : null}
      </>
    );
  } else if (status === 'error') {
    content = (
      <>
        <section className="notice">
          <Info size={16} />
          <p>{error}</p>
        </section>
        <p className="account-hint">
          请确认后端 <code>python server/app.py</code> 正在运行；如果是 Android APK，请先在下方填写你的后端地址（如局域网 IP 或公网域名）。
        </p>
        <section className="card account-code-card account-login-card" style={{ marginBottom: 12 }}>
          <div className="account-login-form">
            <label className="field">
              <span>后端服务器地址</span>
              <input
                className="input"
                type="url"
                value={serverUrlInput}
                onChange={(event) => setServerUrlInput(event.target.value)}
                placeholder="例如 https://your-domain.example.com 或 http://192.168.1.10:3100"
              />
            </label>
            <div className="account-login-actions">
              <button type="button" className="btn btn-primary btn-sm" onClick={handleSaveServerUrl}>
                保存并重新连接
              </button>
            </div>
          </div>
        </section>
        <div className="account-actions">
          <button type="button" className="btn btn-soft btn-sm account-retry" onClick={() => void loadData()}>
            <RefreshCw size={15} />
            重新检查
          </button>
          <button
            type="button"
            className="btn btn-soft btn-sm account-retry"
            onClick={() => void handleLogout()}
          >
            <LogOut size={15} />
            返回登录页
          </button>
        </div>
      </>
    );
  } else if (!data) {
    content = (
      <div className="card empty">
        <p>没有读取到个人资料，请重新获取登录链接。</p>
      </div>
    );
  } else {
    const { profile, resources, progress, clan_battle: clanBattle, support } = data;
    const countRarity = (minimum: number, maximum: number) =>
      units.filter((unit) => unit.rarity >= minimum && unit.rarity <= maximum).length;
    const rare6 = countRarity(6, 99);
    const rare5 = countRarity(5, 5);
    const rare4 = countRarity(4, 4);
    const rareLower = units.filter((unit) => unit.rarity < 4).length;
    const arenaNormal = profile.arena_rank > 0 ? `第 ${formatInt(profile.arena_rank)} 名` : '未上榜';
    const arenaGrand =
      profile.grand_arena_rank > 0 ? `第 ${formatInt(profile.grand_arena_rank)} 名` : '未上榜';

    let panel: ReactNode;
    if (tab === 'overview') {
      panel = (
        <div className="tab-panel">
          {data.profile_error ? (
            <p className="account-alert">部分资料未读取：{data.profile_error}</p>
          ) : null}
          <div className="account-stat-grid">
            <Stat label="玩家等级" value={formatInt(profile.team_level)} hint={`经验 ${formatInt(profile.team_exp)}`} />
            <Stat label="总战力" value={formatInt(profile.total_power)} />
            <Stat label="角色数" value={formatInt(profile.unit_num)} hint={`Box 已读取 ${data.box.total} 名`} />
            <Stat
              label="体力"
              value={`${formatInt(resources.user_stamina)} / ${formatInt(resources.max_stamina)}`}
              hint={
                resources.stamina_full_recovery_time > 0
                  ? `回满：${formatUnixSeconds(resources.stamina_full_recovery_time)}`
                  : undefined
              }
            />
            <Stat
              label="宝石"
              value={formatInt(resources.jewel)}
              hint={`免费 ${formatInt(resources.free_jewel)} · 付费 ${formatInt(resources.paid_jewel)}`}
            />
            <Stat
              label="普通竞技场"
              value={arenaNormal}
              hint={profile.arena_group > 0 ? `分组 ${formatInt(profile.arena_group)}` : undefined}
            />
            <Stat
              label="公主竞技场"
              value={arenaGrand}
              hint={
                profile.grand_arena_group > 0
                  ? `分组 ${formatInt(profile.grand_arena_group)}`
                  : undefined
              }
            />
            <Stat label="上次登录" value={formatUnixSeconds(profile.last_login_time)} />
            <Stat label="好友数" value={formatInt(profile.friend_num)} />
          </div>
          {profile.user_comment ? <p className="account-hint">签名：{profile.user_comment}</p> : null}
        </div>
      );
    } else if (tab === 'box') {
      panel = (
        <div className="tab-panel">
          <div className="account-stat-grid">
            <Stat label="角色 Box" value={formatInt(units.length)} />
            <Stat label="6★" value={formatInt(rare6)} />
            <Stat label="5★" value={formatInt(rare5)} />
            <Stat label="4★" value={formatInt(rare4)} />
            <Stat label="3★及以下" value={formatInt(rareLower)} />
          </div>
          <div className="account-box-head">
            <div className="search-box account-search">
              <Search size={16} />
              <input
                className="input"
                value={boxKeyword}
                onChange={(event) => setBoxKeyword(event.target.value)}
                placeholder="搜索角色名或 unit_id"
                aria-label="搜索角色"
              />
            </div>
            <span className="muted">
              显示 {filteredUnits.length} / {units.length} 名
            </span>
          </div>
          {filteredUnits.length === 0 ? (
            <p className="account-empty">没有匹配的角色。</p>
          ) : (
            <div className="account-unit-grid">
              {filteredUnits.map((unit) => {
                const character = characterMap[String(unit.char_id)];
                return (
                  <article className="account-unit" key={unit.unit_id}>
                    {character ? (
                      <Avatar char={character} size="sm" />
                    ) : (
                      <span
                        className="avatar avatar--sm account-avatar--missing"
                        role="img"
                        aria-label="未知角色"
                      >
                        <span className="avatar__glyph">?</span>
                      </span>
                    )}
                    <div className="account-unit__body">
                      <div className="account-unit__name">
                        {character?.name ?? `角色 ${unit.char_id}`}
                      </div>
                      <div className="account-unit__meta">
                        <span>Lv.{formatInt(unit.level)}</span>
                        <span>Rank {formatInt(unit.rank)}</span>
                        {unit.favorite ? (
                          <span className="account-unit__favorite">收藏</span>
                        ) : null}
                      </div>
                      <div className="account-unit__stars">
                        <Stars count={Math.max(0, Math.min(6, unit.rarity))} size="sm" />
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      );
    } else if (tab === 'resources') {
      panel = (
        <div className="tab-panel">
          <div className="account-stat-grid">
            <Stat
              label="体力"
              value={`${formatInt(resources.user_stamina)} / ${formatInt(resources.max_stamina)}`}
              hint={
                resources.stamina_full_recovery_time > 0
                  ? `回满：${formatUnixSeconds(resources.stamina_full_recovery_time)}`
                  : undefined
              }
            />
            <Stat label="宝石" value={formatInt(resources.jewel)} />
            <Stat label="免费宝石" value={formatInt(resources.free_jewel)} />
            <Stat label="付费宝石" value={formatInt(resources.paid_jewel)} />
            <Stat label="装备条目数" value={formatInt(resources.equip_count)} />
            <Stat label="EX 装备条目数" value={formatInt(resources.ex_equip_count)} />
            <Stat label="道具条目数" value={formatInt(resources.item_count)} />
            <Stat label="礼物箱" value={formatInt(resources.present_count)} />
          </div>
          <p className="account-hint">
            资源数值来自本次登录的游戏服务器返回；不同货币的余额以游戏内显示为准。
          </p>
        </div>
      );
    } else if (tab === 'progress') {
      panel = (
        <div className="tab-panel">
          <div className="account-stat-grid">
            <Stat label="已解锁剧情条目" value={formatInt(progress.unlocked_story_count)} />
            <Stat label="已读剧情条目" value={formatInt(progress.read_story_count)} />
            <Stat label="开放故事数" value={formatInt(progress.open_story_num)} />
            <Stat label="露娜之塔通关层数" value={formatInt(progress.tower_cleared_floor_num)} />
            <Stat label="露娜之塔 EX 通关数" value={formatInt(progress.tower_cleared_ex_quest_count)} />
          </div>
          <p className="account-hint">
            剧情、任务与露娜之塔进度按游戏存档读取；条目数可能包含不同版本或已读记录。
          </p>
        </div>
      );
    } else if (tab === 'ex_equip') {
      panel = <ExEquipTab units={units} onUnauthorized={handleUnauthorized} />;
    } else if (tab === 'support') {
      panel = (
        <div className="tab-panel">
          {!support.available ? (
            <p className="account-alert">
              支援设定读取失败：{support.error || '游戏服务器没有返回支援数据'}。
            </p>
          ) : (
            <>
              <p className="account-hint">
                以下为游戏内「支援设定」：可查看当前上架角色、等级/星级/Rank、已支援时长与已获得玛那，并可直接上架、下架或更换支援角色。
                上架后的 30 分钟内不能下架或更换；同一角色一次只能挂在一个支援栏位。
              </p>
              <div className="account-support-grid">
                {support.groups.map((group) => (
                  <section className="account-support-group" key={group.key}>
                    <h3 className="account-support-group__title">{group.label}</h3>
                    <div className="account-support-slots">
                      {group.slots.map((slot) => {
                        const character = slot.unit_id > 0 ? characterMap[String(slot.char_id)] : undefined;
                        const busy = supportBusy === supportBusyKey(group.key, slot.position);
                        const slotKey = `${group.key}:${slot.position}`;
                        if (slot.unit_id <= 0) {
                          return (
                            <article className="account-support-slot account-support-slot--empty" key={slotKey}>
                              <div className="account-support-slot__head">
                                <span className="account-support-slot__pos">槽位 {slot.position}</span>
                                <span className="account-support-slot__empty">未设置支援角色</span>
                              </div>
                              <button
                                type="button"
                                className="btn btn-soft btn-sm"
                                disabled={busy}
                                onClick={() =>
                                  setPickerSlot({
                                    groupKey: group.key,
                                    groupLabel: group.label,
                                    position: slot.position,
                                    currentUnitId: 0,
                                  })
                                }
                              >
                                {busy ? '处理中…' : '上架角色'}
                              </button>
                            </article>
                          );
                        }
                        return (
                          <article className="account-support-slot" key={slotKey}>
                            <div className="account-support-slot__head">
                              <span className="account-support-slot__pos">槽位 {slot.position}</span>
                              <div className="account-support-slot__actions">
                                <button
                                  type="button"
                                  className="btn btn-soft btn-sm"
                                  disabled={busy}
                                  onClick={() =>
                                    setPickerSlot({
                                      groupKey: group.key,
                                      groupLabel: group.label,
                                      position: slot.position,
                                      currentUnitId: slot.unit_id,
                                    })
                                  }
                                >
                                  更换
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-soft btn-sm"
                                  disabled={busy}
                                  onClick={() => void changeSupport(group.key, slot.position, 'remove', slot.unit_id)}
                                >
                                  {busy ? '处理中…' : '下架'}
                                </button>
                              </div>
                            </div>
                            {character ? (
                              <Avatar char={character} size="md" />
                            ) : (
                              <span
                                className="avatar avatar--md account-avatar--missing"
                                role="img"
                                aria-label="未知角色"
                              >
                                <span className="avatar__glyph">?</span>
                              </span>
                            )}
                            <div className="account-support-slot__body">
                              <div className="account-support-slot__name">
                                {character?.name ?? `角色 ${slot.char_id}`}
                              </div>
                              <div className="account-support-slot__meta">
                                <span>Lv.{formatInt(slot.level)}</span>
                                <span>Rank {formatInt(slot.rank)}</span>
                              </div>
                              <div className="account-support-slot__stars">
                                <Stars count={Math.max(0, Math.min(6, slot.rarity))} size="sm" />
                              </div>
                              <div className="account-support-slot__time">
                                支援时间：{formatSupportDuration(slot.start_time, nowTick)}
                              </div>
                              <div className="account-support-slot__reward">
                                获得玛那：{formatInt(slot.reward_mana)}
                              </div>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  </section>
                ))}
              </div>
              <p className="account-hint">
                「地下城」「团队战·露娜之塔」来自公会支援栏位（未加入公会也能设置，数据来自游戏返回的 dispatch_units）。
                每次操作都会重新登录游戏服务器，可能让正在运行的官方客户端掉线。
              </p>
            </>
          )}
        </div>
      );
    } else {
      panel = (
        <ClanBattleTab
          units={units}
          fallback={clanBattle}
          onUnauthorized={handleUnauthorized}
        />
      );
    }

    content = (
      <>
        <section className="card account-toolbar">
          <div>
            <div className="account-toolbar__name">{profile.user_name || '未知玩家'}</div>
            <div className="account-toolbar__meta">
              viewer_id {profile.viewer_id} · 读取于 {formatDateTime(data.fetched_at)}
            </div>
          </div>
          <div className="account-actions">
            <button
              type="button"
              className="btn btn-soft btn-sm"
              onClick={() => void loadData()}
            >
              <RefreshCw size={15} />
              刷新数据
            </button>
            <button type="button" className="btn btn-soft btn-sm" onClick={() => void handleLogout()}>
              <LogOut size={15} />
              退出登录
            </button>
            <button type="button" className="btn btn-soft btn-sm" onClick={() => void handleUnbind()}>
              <ShieldOff size={15} />
              解除绑定
            </button>
          </div>
        </section>
        <p className="account-hint">
          刷新会重新登录一次游戏服务器，可能让正在运行的官方客户端掉线。网页只接收这里展示的白名单资料，
          access_key 始终留在后台，不会发送给浏览器。
        </p>
        <Tabs
          items={[
            { id: 'overview', label: '概览' },
            { id: 'box', label: '角色 Box' },
            { id: 'resources', label: '资源' },
            { id: 'progress', label: '进度' },
            { id: 'clanbattle', label: '公会战' },
            { id: 'support', label: '支援角色' },
            { id: 'ex_equip', label: 'EX 装备' },
          ]}
          active={tab}
          onChange={setTab}
        />
        {panel}
      </>
    );
  }

  return (
    <div className="page account-page">
      <PageHeader
        eyebrow="ACCOUNT"
        title="个人中心"
        desc="查看自己的游戏角色 Box、资源、进度、支援角色、EX 装备和公会战资料；可管理支援角色上架与 EX 装备切换。"
      >
        <label className="field" style={{ minWidth: 120 }}>
          <span>背景配色</span>
          <select
            className="select"
            aria-label="选择背景配色"
            value={theme}
            onChange={(event) => handleThemeChange(event.target.value as ThemeId)}
          >
            {THEME_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>
      </PageHeader>
      {content}
      <Modal
        open={Boolean(pickerSlot)}
        onClose={() => setPickerSlot(null)}
        title={
          pickerSlot
            ? `${pickerSlot.groupLabel} · 槽位 ${pickerSlot.position} · 选择支援角色`
            : '选择支援角色'
        }
        wide
      >
        {pickerSlot && (
          <div className="account-picker">
            <p className="account-hint">
              从当前 Box 中选择角色上架；已在其他支援槽位的角色不会出现在这里。
            </p>
            <div className="search-box account-picker__search">
              <Search size={16} />
              <input
                className="input"
                value={pickerKeyword}
                onChange={(event) => setPickerKeyword(event.target.value)}
                placeholder="搜索角色名或 ID"
                aria-label="搜索可上架角色"
              />
            </div>
            {pickerUnits.length === 0 ? (
              <p className="account-empty">没有可用角色。</p>
            ) : (
              <div className="account-picker__list">
                {pickerUnits.map((unit) => {
                  const character = characterMap[String(unit.char_id)];
                  const busy = supportBusy === supportBusyKey(pickerSlot.groupKey, pickerSlot.position);
                  return (
                    <button
                      type="button"
                      className="account-picker__item"
                      key={unit.unit_id}
                      disabled={busy}
                      onClick={() =>
                        void changeSupport(pickerSlot.groupKey, pickerSlot.position, 'set', unit.unit_id)
                      }
                    >
                      {character ? (
                        <Avatar char={character} size="sm" />
                      ) : (
                        <span className="avatar avatar--sm account-avatar--missing" aria-hidden="true">
                          <span className="avatar__glyph">?</span>
                        </span>
                      )}
                      <span className="account-picker__body">
                        <span className="account-picker__name">
                          {character?.name ?? `角色 ${unit.char_id}`}
                        </span>
                        <span className="account-picker__meta">
                          Lv.{formatInt(unit.level)} · Rank {formatInt(unit.rank)} · ID {unit.unit_id}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
