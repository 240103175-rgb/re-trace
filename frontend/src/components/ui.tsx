import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { copyText } from '../lib/download';
import { initials } from '../lib/format';
import { LEVEL, STATUS, T, t, VERIFICATION } from '../lib/text';
import { errorKey } from '../lib/useAsync';
import { useToast } from '../lib/toast';
import type { CaseStatus, RiskLevel, Verification } from '../services/types';
import { Icon, type IconName } from './icons';


export function Logo() {
  return (
    <Link to="/cases" className="logo" aria-label="Re:Trace">
      <svg viewBox="0 0 64 64" aria-hidden="true">
        <circle cx="22" cy="24" r="6" />
        <circle cx="44" cy="20" r="5" opacity=".7" />
        <circle cx="36" cy="44" r="7" />
        <path d="M22 24 44 20M22 24l14 20M44 20l-8 24" />
      </svg>
      <span>
        Re<b>:</b>Trace
      </span>
    </Link>
  );
}

export function Loading({ label = T.loading }: { label?: string }) {
  return (
    <div className="loading" role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" />
      {label}
    </div>
  );
}

/** Placeholder rows while a list loads: keeps the layout from jumping. */
export function Skeleton({ rows = 3, height = 58 }: { rows?: number; height?: number }) {
  return (
    <div className="skeleton-list" role="status" aria-live="polite" aria-label={T.loading}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skeleton" style={{ height, animationDelay: `${i * 120}ms` }} />
      ))}
    </div>
  );
}

export function ErrorBox({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const location = useLocation();
  const key = errorKey(error);
  const expired = key === 'err_unauthorized';
  return (
    <div className="error-box" role="alert">
      <Icon name="alert" size={20} />
      <div>
        <strong>{expired ? T.sessionExpired : T.errorTitle}</strong>
        <p>{expired ? T.sessionExpiredHint : t(key)}</p>
      </div>
      {expired ? (
        <Link className="btn btn-ghost btn-sm" to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`}>
          {T.signIn}
        </Link>
      ) : (
        onRetry && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={onRetry}>
            <Icon name="refresh" size={14} />
            {T.retry}
          </button>
        )
      )}
    </div>
  );
}

export function Empty({ children, icon = 'sparkle', action }: { children: ReactNode; icon?: IconName; action?: ReactNode }) {
  return (
    <div className="empty">
      <span className="empty-icon" aria-hidden="true">
        <Icon name={icon} size={22} />
      </span>
      <div>{children}</div>
      {action}
    </div>
  );
}

export function StatusPill({ status }: { status: CaseStatus }) {
  return (
    <span className={`pill status-${status}`}>
      <i className="dot" aria-hidden="true" />
      {STATUS[status]}
    </span>
  );
}

export function RiskBadge({ score, level }: { score: number; level: RiskLevel }) {
  return (
    <span className={`risk risk-${level}`} title={T.disclaimer}>
      <b>{score}</b> {LEVEL[level]}
    </span>
  );
}

/** Thin 0–100 bar in the risk colour (decorative: the number and word are shown next to it). */
export function RiskMeter({ score, level }: { score: number; level: RiskLevel }) {
  return (
    <span className={`risk-meter risk-${level}`} aria-hidden="true">
      <span style={{ width: `${Math.max(3, score)}%` }} />
    </span>
  );
}

export function VerificationPill({ value }: { value: Verification }) {
  return <span className={`pill verify-${value}`}>{VERIFICATION[value]}</span>;
}

export function Field({ label, children, hint, counter }: { label: string; children: ReactNode; hint?: ReactNode; counter?: { value: number; max: number } }) {
  // Hint and counter stay outside <label> so the accessible name is exactly `label`.
  return (
    <div className="field">
      <label className="field-main">
        <span className="field-label">{label}</span>
        {children}
      </label>
      {(hint || counter) && (
        <div className="field-foot">
          <span className="field-hint">{hint}</span>
          {counter && (
            <small className={`counter${counter.value > counter.max * 0.9 ? ' is-near' : ''}`} aria-hidden="true">
              {counter.value}/{counter.max}
            </small>
          )}
        </div>
      )}
    </div>
  );
}

export function FormError({ message }: { message: string | null }) {
  return message ? (
    <div className="form-error" role="alert">
      <Icon name="alert" size={16} />
      {message}
    </div>
  ) : null;
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd">{children}</kbd>;
}

export function Avatar({ name, size = 32 }: { name: string; size?: number }) {
  // Stable hue per name so people are easy to tell apart.
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.4, background: `hsl(${h} 55% 42%)` }} aria-hidden="true">
      {initials(name)}
    </span>
  );
}

export function CopyButton({ text, label = T.copy, className = 'icon-btn icon-btn-plain' }: { text: string; label?: string; className?: string }) {
  const toast = useToast();
  const [done, setDone] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <button
      type="button"
      className={className}
      title={label}
      aria-label={label}
      onClick={async (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (await copyText(text)) {
          setDone(true);
          clearTimeout(timer.current);
          timer.current = setTimeout(() => setDone(false), 1500);
        } else toast('err', T.copyFailed);
      }}
    >
      <Icon name={done ? 'check' : 'copy'} size={14} />
    </button>
  );
}

/** Highlights occurrences of `query` in `text` (case-insensitive). */
export function Highlight({ text, query }: { text: string; query: string }) {
  const q = query.trim();
  if (q.length < 2) return <>{text}</>;
  const lower = text.toLocaleLowerCase();
  const needle = q.toLocaleLowerCase();
  const parts: ReactNode[] = [];
  let from = 0;
  for (let i = lower.indexOf(needle); i !== -1; i = lower.indexOf(needle, from)) {
    if (i > from) parts.push(text.slice(from, i));
    parts.push(<mark key={i}>{text.slice(i, i + needle.length)}</mark>);
    from = i + needle.length;
  }
  parts.push(text.slice(from));
  return <>{parts}</>;
}

/** Row of toggle chips; `value` null means "all". */
export function Chips<V extends string>({
  options,
  value,
  onChange,
  allLabel,
  label,
  counts,
}: {
  options: { value: V; label: string }[];
  value: V | null;
  onChange(v: V | null): void;
  allLabel: string;
  label: string;
  counts?: Partial<Record<V | 'all', number>>;
}) {
  return (
    <div className="chips" role="group" aria-label={label}>
      <button type="button" className={`chip${value === null ? ' is-on' : ''}`} aria-pressed={value === null} onClick={() => onChange(null)}>
        {allLabel}
        {counts?.all != null && <span className="chip-count">{counts.all}</span>}
      </button>
      {options.map((o) => (
        <button
          type="button"
          key={o.value}
          className={`chip${value === o.value ? ' is-on' : ''}`}
          aria-pressed={value === o.value}
          onClick={() => onChange(value === o.value ? null : o.value)}
        >
          {o.label}
          {counts?.[o.value] != null && <span className="chip-count">{counts[o.value]}</span>}
        </button>
      ))}
    </div>
  );
}

/** Dropdown menu anchored to a button; closes on outside click and Esc. */
export function Menu({ button, label, children, align = 'right' }: { button: ReactNode; label: string; children: (close: () => void) => ReactNode; align?: 'left' | 'right' }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return (
    <div className="menu" ref={ref}>
      <button type="button" className="menu-button" aria-haspopup="menu" aria-expanded={open} aria-label={label} onClick={() => setOpen(!open)}>
        {button}
      </button>
      {open && (
        <div className={`menu-pop menu-${align}`} role="menu">
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}
