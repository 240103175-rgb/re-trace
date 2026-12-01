import { useState, type FormEvent, type KeyboardEvent } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { Icon } from '../components/icons';
import { Field, FormError, Logo } from '../components/ui';
import { useAuth } from '../lib/auth';
import { useEnvironment } from '../lib/environment';
import { usePrefs } from '../lib/prefs';
import { readStored, writeStored } from '../lib/storage';
import { STRENGTH, T, t } from '../lib/text';
import { errorKey } from '../lib/useAsync';
import { useTitle } from '../lib/useTitle';
import { useApi } from '../services/ApiContext';

export function safeNext(next: string | null): string {
  return next && next.startsWith('/') && !next.startsWith('//') ? next : '/cases';
}

const DEMO_ACCOUNTS = [
  { email: 'aigerim@retrace.test', who: 'Айгерим', role: T.roleInvestigator },
  { email: 'daniyar@retrace.test', who: 'Данияр', role: T.roleInvestigator },
  { email: 'admin@retrace.test', who: 'Админ', role: T.roleAdmin },
];
const DEMO_PASSWORD = 'demo-password';

/** 0–4: length, letter case, digits, symbols. Guidance only; the server enforces ≥ 8 characters. */
export function passwordStrength(pw: string): number {
  if (!pw) return 0;
  let s = pw.length >= 8 ? 1 : 0;
  if (pw.length >= 12) s += 1;
  if (/[a-zа-я]/.test(pw) && /[A-ZА-Я]/.test(pw)) s += 1;
  if (/\d/.test(pw) && /[^\p{L}\d]/u.test(pw)) s += 1;
  return Math.min(4, s);
}

export function LoginPage({ mock = false }: { mock?: boolean }) {
  const api = useApi();
  const { user, signIn } = useAuth();
  const prefs = usePrefs();
  const env = useEnvironment(mock);
  const navigate = useNavigate();
  const next = safeNext(useSearchParams()[0].get('next'));
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState(() => readStored<string>('retrace_last_email', ''));
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useTitle(mode === 'login' ? T.login : T.register);

  if (user && !busy) return <Navigate to={next} replace />;

  const submit = async (e?: FormEvent, override?: { email: string; password: string }) => {
    e?.preventDefault();
    setError(null);
    const creds = override ?? { email, password };
    if (mode === 'register' && !override && password.length < 8) {
      setError('Пароль должен быть не короче 8 символов');
      return;
    }
    setBusy(true);
    try {
      const session = mode === 'login' || override ? await api.login(creds) : await api.register({ email, password, name });
      writeStored('retrace_last_email', creds.email);
      signIn(session);
      navigate(next, { replace: true });
    } catch (err) {
      setError(t(errorKey(err)));
    } finally {
      setBusy(false);
    }
  };

  const caps = (e: KeyboardEvent<HTMLInputElement>) => setCapsLock(Boolean(e.getModifierState?.('CapsLock')));
  const strength = passwordStrength(password);
  const showDemo = env.name === 'demo' || env.name === 'development';

  return (
    <div className="auth-page">
      <button
        type="button"
        className="icon-btn auth-theme"
        onClick={prefs.cycleTheme}
        aria-label={prefs.resolvedTheme === 'dark' ? T.themeLight : T.themeDark}
        title={prefs.resolvedTheme === 'dark' ? T.themeLight : T.themeDark}
      >
        <Icon name={prefs.resolvedTheme === 'dark' ? 'sun' : 'moon'} size={18} />
      </button>
      <div className="auth-layout">
        <aside className="auth-aside" aria-hidden="true">
          <Logo />
          <h2>{T.authHeadline}</h2>
          <ul className="auth-points">
            <li>
              <Icon name="file" /> {T.authPoint1}
            </li>
            <li>
              <Icon name="graph" /> {T.authPoint2}
            </li>
            <li>
              <Icon name="target" /> {T.authPoint3}
            </li>
            <li>
              <Icon name="print" /> {T.authPoint4}
            </li>
          </ul>
          <p className="muted small">{T.disclaimer}</p>
        </aside>
        <section className="auth-card">
          <div className="auth-card-logo">
            <Logo />
          </div>
          <p className="muted">{T.appTagline}</p>
          <h1>{mode === 'login' ? T.login : T.register}</h1>
          <FormError message={error} />
          <form className="form" onSubmit={submit}>
            {mode === 'register' && (
              <Field label={T.name}>
                <input value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={80} autoComplete="name" />
              </Field>
            )}
            <Field label={T.email}>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" autoFocus={!email} />
            </Field>
            {/* The show/hide button stays outside <label> so the label names only the input. */}
            <div className="field">
              <label className="field-main" htmlFor="login-password">
                <span className="field-label">{T.password}</span>
              </label>
              <span className="input-with-button">
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onKeyUp={caps}
                  onKeyDown={caps}
                  required
                  autoFocus={Boolean(email)}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                />
                <button
                  type="button"
                  className="input-button"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? T.hidePassword : T.showPassword}
                  title={showPassword ? T.hidePassword : T.showPassword}
                >
                  <Icon name={showPassword ? 'eyeOff' : 'eye'} />
                </button>
              </span>
              {capsLock && (
                <span className="field-hint warn-text">
                  <Icon name="alert" size={13} /> {T.capsLock}
                </span>
              )}
            </div>
            {mode === 'register' && password && (
              <div className={`strength strength-${strength}`} aria-live="polite">
                <span className="strength-bar" aria-hidden="true">
                  {[1, 2, 3, 4].map((i) => (
                    <i key={i} className={i <= strength ? 'on' : ''} />
                  ))}
                </span>
                <small>{STRENGTH[strength]}</small>
              </div>
            )}
            <button className="btn btn-primary btn-block btn-lg" disabled={busy}>
              {busy ? <span className="spinner spinner-sm" aria-hidden="true" /> : null}
              {busy ? T.loading : mode === 'login' ? T.signIn : T.createAccount}
            </button>
          </form>
          <button type="button" className="link" onClick={() => (setMode(mode === 'login' ? 'register' : 'login'), setError(null))}>
            {mode === 'login' ? T.noAccount : T.haveAccount}
          </button>
          {showDemo && mode === 'login' && (
            <div className="demo-box">
              <p className="hint">{T.demoHint}</p>
              <div className="demo-accounts">
                {DEMO_ACCOUNTS.map((a) => (
                  <button
                    key={a.email}
                    type="button"
                    className="demo-account"
                    disabled={busy}
                    onClick={() => {
                      setEmail(a.email);
                      setPassword(DEMO_PASSWORD);
                      void submit(undefined, { email: a.email, password: DEMO_PASSWORD });
                    }}
                  >
                    <b>{a.who}</b>
                    <small>{a.role}</small>
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
