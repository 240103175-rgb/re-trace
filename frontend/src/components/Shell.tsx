import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { Dialog } from '../lib/confirm';
import { useEnvironment, useOnline } from '../lib/environment';
import { relative } from '../lib/format';
import { modKey, useHotkey } from '../lib/hotkeys';
import { usePrefs, type ThemeChoice } from '../lib/prefs';
import { LEVEL, STATUS, T } from '../lib/text';
import { useRecent } from '../lib/workspace';
import { useApi } from '../services/ApiContext';
import type { CaseSummary } from '../services/types';
import { Icon, type IconName } from './icons';
import { Avatar, Kbd, Logo, Menu } from './ui';

export function Shell({ children, mock }: { children: ReactNode; mock: boolean }) {
  const { user, signOut } = useAuth();
  const prefs = usePrefs();
  const env = useEnvironment(mock);
  const online = useOnline();
  const navigate = useNavigate();
  const location = useLocation();
  const [palette, setPalette] = useState(false);
  const [help, setHelp] = useState(false);

  // New page: start at the top and move focus to the content for screen readers.
  const mainRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (typeof window.scrollTo === 'function') window.scrollTo(0, 0);
  }, [location.pathname]);

  const signedIn = Boolean(user);
  useHotkey('mod+k', () => setPalette((v) => !v), signedIn);
  useHotkey('?', () => setHelp(true), signedIn);
  useHotkey('g c', () => navigate('/cases'), signedIn);
  useHotkey('g a', () => navigate('/admin'), user?.role === 'admin');
  useHotkey('n', () => navigate('/cases?new=1'), signedIn);
  useHotkey('t', () => prefs.cycleTheme(), signedIn);
  useHotkey(
    '/',
    () => {
      const input = document.querySelector<HTMLInputElement>('[data-search-input]');
      if (input) input.focus();
      else setPalette(true);
    },
    signedIn,
  );

  return (
    <div className="shell">
      <a href="#main" className="skip-link">
        {T.skipToContent}
      </a>
      <header className="topbar">
        <Logo />
        {env.name === 'demo' && <span className="badge-env badge-demo">{T.demoBadge}</span>}
        {env.name === 'development' && (
          <span className="badge-env badge-dev" title={T.envDevHint}>
            DEV
          </span>
        )}
        {user && (
          <>
            <nav className="nav" aria-label={T.mainNav}>
              <NavLink to="/cases">
                <Icon name="folder" />
                <span>{T.cases}</span>
              </NavLink>
              {user.role === 'admin' && (
                <NavLink to="/admin">
                  <Icon name="shield" />
                  <span>{T.admin}</span>
                </NavLink>
              )}
            </nav>
            <button type="button" className="palette-trigger" onClick={() => setPalette(true)} aria-label={T.paletteOpen}>
              <Icon name="search" />
              <span className="palette-trigger-text">{T.paletteHint}</span>
              <Kbd>{modKey()} K</Kbd>
            </button>
            <div className="who">
              <button
                type="button"
                className="icon-btn"
                onClick={prefs.cycleTheme}
                title={prefs.resolvedTheme === 'dark' ? T.themeLight : T.themeDark}
                aria-label={prefs.resolvedTheme === 'dark' ? T.themeLight : T.themeDark}
              >
                <Icon name={prefs.resolvedTheme === 'dark' ? 'sun' : 'moon'} size={18} />
              </button>
              <Menu
                label={T.accountMenu}
                button={
                  <>
                    <Avatar name={user.name} size={30} />
                    <span className="who-name">
                      {user.name}
                      <small>{user.role === 'admin' ? T.roleAdmin : T.roleInvestigator}</small>
                    </span>
                    <Icon name="chevronDown" size={14} />
                  </>
                }
              >
                {(close) => (
                  <>
                    <div className="menu-head">
                      <b>{user.name}</b>
                      <span className="muted small">{user.email}</span>
                    </div>
                    <div className="menu-section" role="group" aria-label={T.theme}>
                      <span className="menu-label">{T.theme}</span>
                      <div className="segmented">
                        {(['light', 'dark', 'system'] as ThemeChoice[]).map((th) => (
                          <button key={th} type="button" className={prefs.theme === th ? 'is-on' : ''} aria-pressed={prefs.theme === th} onClick={() => prefs.setTheme(th)}>
                            {th === 'light' ? T.themeLightShort : th === 'dark' ? T.themeDarkShort : T.themeSystem}
                          </button>
                        ))}
                      </div>
                      <span className="menu-label">{T.density}</span>
                      <div className="segmented">
                        <button type="button" className={prefs.density === 'comfortable' ? 'is-on' : ''} aria-pressed={prefs.density === 'comfortable'} onClick={() => prefs.setDensity('comfortable')}>
                          {T.densityComfortable}
                        </button>
                        <button type="button" className={prefs.density === 'compact' ? 'is-on' : ''} aria-pressed={prefs.density === 'compact'} onClick={() => prefs.setDensity('compact')}>
                          {T.densityCompact}
                        </button>
                      </div>
                    </div>
                    <button type="button" role="menuitem" className="menu-item" onClick={() => (close(), setHelp(true))}>
                      <Icon name="keyboard" /> {T.shortcuts}
                      <Kbd>?</Kbd>
                    </button>
                    <button type="button" role="menuitem" className="menu-item danger" onClick={() => (close(), void signOut())}>
                      <Icon name="logout" /> {T.logout}
                    </button>
                  </>
                )}
              </Menu>
            </div>
          </>
        )}
      </header>
      {!online && (
        <div className="offline" role="status">
          <Icon name="wifiOff" /> {T.offline}
        </div>
      )}
      <main className="main" id="main" ref={mainRef} tabIndex={-1}>
        {children}
      </main>
      <footer className="footer no-print">
        <span>Re:Trace · {T.disclaimer}</span>
        <span>
          {env.version && <span className="mono">v {env.version} · </span>}
          {user && (
            <button type="button" className="link" onClick={() => setHelp(true)}>
              {T.shortcuts}
            </button>
          )}
        </span>
      </footer>
      {palette && user && <CommandPalette onClose={() => setPalette(false)} onHelp={() => (setPalette(false), setHelp(true))} />}
      {help && <ShortcutsDialog onClose={() => setHelp(false)} />}
    </div>
  );
}

interface Command {
  id: string;
  icon: IconName;
  label: string;
  hint?: ReactNode;
  group: string;
  run(): void;
}

function CommandPalette({ onClose, onHelp }: { onClose(): void; onHelp(): void }) {
  const api = useApi();
  const { user, signOut } = useAuth();
  const prefs = usePrefs();
  const navigate = useNavigate();
  const { recent } = useRecent();
  const [query, setQuery] = useState('');
  const [cases, setCases] = useState<CaseSummary[]>([]);
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);

  // Search cases as you type (admins search all cases).
  useEffect(() => {
    let alive = true;
    const timer = setTimeout(() => {
      const load = user?.role === 'admin' ? api.adminCases({ q: query, sort: 'updated' }) : api.listCases({ q: query, sort: 'updated' });
      load.then((list) => alive && setCases(list.slice(0, 6))).catch(() => alive && setCases([]));
    }, 120);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [api, query, user?.role]);

  const go = (to: string) => () => (onClose(), navigate(to));
  const commands = useMemo<Command[]>(() => {
    const q = query.trim().toLocaleLowerCase();
    const caseItems: Command[] = cases.map((c) => ({
      id: `case-${c.id}`,
      icon: 'folder',
      label: c.title,
      hint: (
        <span className="palette-meta">
          {STATUS[c.status]} · <span className={`risk-text risk-${c.riskLevel}`}>{c.riskScore} {LEVEL[c.riskLevel]}</span>
        </span>
      ),
      group: T.paletteCases,
      run: go(`/cases/${c.id}`),
    }));
    const recentItems: Command[] = q
      ? []
      : recent
          .filter((r) => !cases.some((c) => c.id === r.id))
          .slice(0, 4)
          .map((r) => ({ id: `recent-${r.id}`, icon: 'clock', label: r.title, hint: relative(new Date(r.at).toISOString()), group: T.paletteRecent, run: go(`/cases/${r.id}`) }));
    const allActions: Command[] = [
      { id: 'new', icon: 'plus', label: T.newCase, hint: <Kbd>N</Kbd>, group: T.paletteActions, run: go('/cases?new=1') },
      { id: 'cases', icon: 'folder', label: T.goCases, hint: <Kbd>G C</Kbd>, group: T.paletteActions, run: go('/cases') },
      ...(user?.role === 'admin' ? [{ id: 'admin', icon: 'shield' as IconName, label: T.goAdmin, hint: <Kbd>G A</Kbd>, group: T.paletteActions, run: go('/admin') }] : []),
      {
        id: 'theme',
        icon: prefs.resolvedTheme === 'dark' ? 'sun' : 'moon',
        label: prefs.resolvedTheme === 'dark' ? T.themeLight : T.themeDark,
        hint: <Kbd>T</Kbd>,
        group: T.paletteActions,
        run: () => (prefs.cycleTheme(), onClose()),
      },
      { id: 'help', icon: 'keyboard', label: T.shortcuts, hint: <Kbd>?</Kbd>, group: T.paletteActions, run: onHelp },
      { id: 'logout', icon: 'logout', label: T.logout, group: T.paletteActions, run: () => (onClose(), void signOut()) },
    ];
    const actions = allActions.filter((a) => !q || a.label.toLocaleLowerCase().includes(q));
    return [...recentItems, ...caseItems, ...actions];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cases, recent, query, prefs.resolvedTheme, user?.role]);

  useEffect(() => setActive(0), [query]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView?.({ block: 'nearest' });
  }, [active]);

  const onKey = (e: ReactKeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((i) => Math.min(i + 1, commands.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      commands[active]?.run();
    }
  };

  let lastGroup = '';
  return (
    <Dialog title={T.paletteTitle} onClose={onClose} className="palette">
      <div className="palette-input">
        <Icon name="search" size={18} />
        <input
          autoFocus
          data-autofocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKey}
          placeholder={T.palettePlaceholder}
          aria-label={T.palettePlaceholder}
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-list"
          aria-activedescendant={commands[active] ? `palette-${commands[active]!.id}` : undefined}
        />
        <Kbd>Esc</Kbd>
      </div>
      <ul className="palette-list" id="palette-list" role="listbox" ref={listRef}>
        {commands.length === 0 && <li className="palette-empty">{T.nothingFound}</li>}
        {commands.map((c, i) => {
          const header = c.group !== lastGroup ? c.group : null;
          lastGroup = c.group;
          return (
            <li key={c.id} role="presentation">
              {header && <div className="palette-group">{header}</div>}
              <div
                id={`palette-${c.id}`}
                role="option"
                aria-selected={i === active}
                data-index={i}
                className={`palette-item${i === active ? ' is-active' : ''}`}
                onMouseMove={() => setActive(i)}
                onClick={() => c.run()}
              >
                <Icon name={c.icon} />
                <span className="palette-label">{c.label}</span>
                {c.hint && <span className="palette-hint">{c.hint}</span>}
              </div>
            </li>
          );
        })}
      </ul>
      <div className="palette-foot">
        <span>
          <Kbd>↑</Kbd> <Kbd>↓</Kbd> {T.paletteNavigate}
        </span>
        <span>
          <Kbd>Enter</Kbd> {T.paletteOpenItem}
        </span>
      </div>
    </Dialog>
  );
}

const SHORTCUTS: [string[], string][] = [
  [[`${modKey()} K`], T.paletteTitle],
  [['/'], T.shortcutSearch],
  [['N'], T.newCase],
  [['G', 'C'], T.goCases],
  [['G', 'A'], T.goAdmin],
  [['T'], T.themeToggle],
  [['1…6'], T.shortcutTabs],
  [['←', '→'], T.shortcutTabsArrows],
  [[`${modKey()} Enter`], T.shortcutSubmit],
  [['Esc'], T.shortcutEsc],
  [['?'], T.shortcuts],
];

function ShortcutsDialog({ onClose }: { onClose(): void }) {
  return (
    <Dialog title={T.shortcuts} onClose={onClose} size="sm">
      <dl className="shortcuts">
        {SHORTCUTS.map(([keys, what]) => (
          <div key={what}>
            <dt>
              {keys.map((k, i) => (
                <span key={k}>
                  {i > 0 && <span className="muted"> {T.then} </span>}
                  <Kbd>{k}</Kbd>
                </span>
              ))}
            </dt>
            <dd>{what}</dd>
          </div>
        ))}
      </dl>
    </Dialog>
  );
}
