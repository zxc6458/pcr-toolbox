import { useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import {
  Calculator,
  CalendarDays,
  Home,
  ListChecks,
  Sparkles,
  User,
  Users,
} from 'lucide-react';
import { cx } from '../lib/format';
import { applyTheme, getSavedTheme, THEME_OPTIONS, type ThemeId } from '../lib/theme';
import { ReminderWatcher } from './ReminderWatcher';
import { ToastHost } from './ToastHost';

const NAV_ITEMS = [
  { to: '/', label: '首页', icon: Home, end: true },
  { to: '/calendar', label: '活动日历', icon: CalendarDays, end: false },
  { to: '/characters', label: '角色图鉴', icon: Users, end: false },
  { to: '/calculator', label: '培养计算器', icon: Calculator, end: false },
  { to: '/clanbattle', label: '公会战', icon: ListChecks, end: false },
  { to: '/me', label: '个人中心', icon: User, end: false },
];

const embed = import.meta.env.VITE_EMBED === '1';
const navItems = embed ? NAV_ITEMS.filter((item) => item.to !== '/me') : NAV_ITEMS;

export function Layout() {
  const [theme, setTheme] = useState<ThemeId>(() => getSavedTheme());

  function handleTheme(next: ThemeId): void {
    setTheme(next);
    applyTheme(next);
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand__mark">
            <Sparkles size={18} />
          </span>
          <span className="brand__text">
            <strong>公主连结工具箱</strong>
            <small>PCR TOOLBOX</small>
          </span>
        </div>

        <nav className="side-nav" aria-label="主导航">
          {navItems.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) => cx('side-link', isActive && 'is-active')}
            >
              <Icon size={18} />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="theme-switcher" role="group" aria-label="背景配色">
          <span className="theme-switcher__label">背景</span>
          <div className="theme-switcher__dots">
            {THEME_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={cx('theme-dot', theme === opt.id && 'is-active')}
                style={{ backgroundColor: opt.swatch }}
                title={opt.label}
                aria-label={`切换为${opt.label}背景`}
                onClick={() => handleTheme(opt.id)}
              />
            ))}
          </div>
        </div>
        <div className="side-version">PCR Toolbox · v0.1</div>
      </aside>

      <div className="content-col">
        <header className="mobile-bar">
          <div className="mobile-brand">
            <span className="brand__mark">
              <Sparkles size={16} />
            </span>
            <strong>公主连结工具箱</strong>
            <div className="theme-switcher__dots mobile-theme-dots" role="group" aria-label="背景配色">
              {THEME_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={cx('theme-dot', theme === opt.id && 'is-active')}
                  style={{ backgroundColor: opt.swatch }}
                  title={opt.label}
                  aria-label={`切换为${opt.label}背景`}
                  onClick={() => handleTheme(opt.id)}
                />
              ))}
            </div>
          </div>
          <nav className="mobile-nav" aria-label="主导航">
            {navItems.map(({ to, label, icon: Icon, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                className={({ isActive }) => cx('mobile-link', isActive && 'is-active')}
              >
                <Icon size={15} />
                <span>{label}</span>
              </NavLink>
            ))}
          </nav>
        </header>

        <main className="main">
          <Outlet />
        </main>
      </div>

      <ReminderWatcher />
      <ToastHost />
    </div>
  );
}
