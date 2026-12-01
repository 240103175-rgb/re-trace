import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Icon } from '../components/icons';
import { Chips, Empty, ErrorBox, Field, FormError, Highlight, Kbd, RiskBadge, RiskMeter, Skeleton, StatusPill } from '../components/ui';
import { downloadText, toCsv } from '../lib/download';
import { count, dateTime, relative } from '../lib/format';
import { modKey } from '../lib/hotkeys';
import { LEVEL, STATUS, T, t } from '../lib/text';
import { errorKey, useAsync } from '../lib/useAsync';
import { useTitle } from '../lib/useTitle';
import { usePins } from '../lib/workspace';
import { useApi } from '../services/ApiContext';
import type { CaseSort, CaseStatus, CaseSummary, RiskLevel } from '../services/types';

const EVIDENCE_FORMS: [string, string, string] = ['доказательство', 'доказательства', 'доказательств'];
const ENTITY_FORMS: [string, string, string] = ['сущность', 'сущности', 'сущностей'];

export function CaseTable({ cases, showOwner = false, query = '' }: { cases: CaseSummary[]; showOwner?: boolean; query?: string }) {
  const { isPinned, toggle } = usePins();
  // Pinned cases first, keeping the chosen sort inside each group.
  const ordered = useMemo(() => [...cases.filter((c) => isPinned(c.id)), ...cases.filter((c) => !isPinned(c.id))], [cases, isPinned]);
  return (
    <ul className="case-list">
      {ordered.map((c) => {
        const pinned = isPinned(c.id);
        return (
          <li key={c.id} className={`case-li risk-edge-${c.riskLevel}${pinned ? ' is-pinned' : ''}`}>
            <Link to={`/cases/${c.id}`} className="case-row" data-testid="case-row">
              <div className="case-main">
                <strong>
                  <Highlight text={c.title} query={query} />
                </strong>
                {c.description && (
                  <span className="case-desc">
                    <Highlight text={c.description} query={query} />
                  </span>
                )}
                <span className="case-facts">
                  <span>{count(c.evidenceCount, EVIDENCE_FORMS)}</span>
                  <span>{count(c.entityCount, ENTITY_FORMS)}</span>
                  <span title={`${T.updated} ${dateTime(c.updatedAt)}`}>
                    <Icon name="clock" size={12} /> {relative(c.updatedAt)}
                  </span>
                  {showOwner && (
                    <span>
                      <Icon name="user" size={12} /> {c.ownerName}
                    </span>
                  )}
                </span>
              </div>
              <StatusPill status={c.status} />
              <span className="case-risk">
                <RiskBadge score={c.riskScore} level={c.riskLevel} />
                <RiskMeter score={c.riskScore} level={c.riskLevel} />
              </span>
            </Link>
            <button
              type="button"
              className={`pin${pinned ? ' is-on' : ''}`}
              aria-pressed={pinned}
              aria-label={`${pinned ? T.unpin : T.pin}: ${c.title}`}
              title={pinned ? T.unpin : T.pin}
              onClick={() => toggle(c.id)}
            >
              <Icon name="star" size={16} />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Search input that updates the URL 250 ms after typing stops. */
function SearchInput({ value, onCommit }: { value: string; onCommit(q: string): void }) {
  const [text, setText] = useState(value);
  const sent = useRef(value);
  // Always call the latest onCommit: an old one would carry stale URL params (e.g. drop a status filter).
  const commit = useRef(onCommit);
  commit.current = onCommit;
  // Follow outside changes (reset button, back/forward) without fighting the user's typing.
  useEffect(() => {
    if (value !== sent.current) {
      sent.current = value;
      setText(value);
    }
  }, [value]);
  useEffect(() => {
    if (text === sent.current) return;
    const timer = setTimeout(() => {
      sent.current = text;
      commit.current(text);
    }, 250);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);
  return (
    <span className="search-box">
      <Icon name="search" />
      <input
        type="search"
        placeholder={T.search}
        aria-label={T.search}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && text) {
            e.stopPropagation();
            setText('');
          }
        }}
        maxLength={100}
        data-search-input
      />
      {!text && <Kbd>/</Kbd>}
    </span>
  );
}

export function CaseFilters({
  q,
  status,
  sort,
  onChange,
}: {
  q: string;
  status: CaseStatus | null;
  sort: CaseSort;
  onChange(next: { q?: string; status?: CaseStatus | null; sort?: CaseSort }): void;
}) {
  return (
    <div className="filters">
      <SearchInput value={q} onCommit={(next) => onChange({ q: next })} />
      <select aria-label={T.status} value={status ?? ''} onChange={(e) => onChange({ status: (e.target.value || null) as CaseStatus | null })}>
        <option value="">{T.allStatuses}</option>
        {(Object.keys(STATUS) as CaseStatus[]).map((s) => (
          <option key={s} value={s}>
            {STATUS[s]}
          </option>
        ))}
      </select>
      <select aria-label={T.sortLabel} value={sort} onChange={(e) => onChange({ sort: e.target.value as CaseSort })}>
        <option value="updated">{T.sortUpdated}</option>
        <option value="created">{T.sortCreated}</option>
        <option value="title">{T.sortTitle}</option>
        <option value="risk">{T.sortRisk}</option>
      </select>
    </div>
  );
}

export function useCaseFilters() {
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const status = (params.get('status') as CaseStatus | null) || null;
  const sort = (params.get('sort') as CaseSort | null) ?? 'updated';
  const risk = (params.get('risk') as RiskLevel | null) || null;
  const onChange = (next: { q?: string; status?: CaseStatus | null; sort?: CaseSort; risk?: RiskLevel | null; new?: string | null }) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) {
      if (v) p.set(k, String(v));
      else p.delete(k);
    }
    setParams(p, { replace: true });
  };
  return { q, status, sort, risk, params, onChange };
}

export function casesCsv(cases: CaseSummary[]): string {
  return toCsv([
    ['id', T.title, T.status, T.score, T.riskLevel, T.evidence, T.entities, T.relationships, T.owner, T.createdAt, T.updated],
    ...cases.map((c) => [c.id, c.title, STATUS[c.status], c.riskScore, LEVEL[c.riskLevel], c.evidenceCount, c.entityCount, c.relationshipCount, c.ownerName, c.createdAt, c.updatedAt]),
  ]);
}

/** Starting points for common scams: a title and a description scaffold the investigator fills in. */
const TEMPLATES: { id: string; label: string; title: string; description: string }[] = [
  { id: 'job', label: T.tplJob, title: 'Фейковая вакансия: ', description: 'Где нашли вакансию:\nЧто попросили оплатить:\nКонтакты «работодателя»:' },
  { id: 'bank', label: T.tplBank, title: 'Звонок «из банка»: ', description: 'С какого номера звонили:\nЧто просили (код, перевод, приложение):\nСколько и куда перевели:' },
  { id: 'market', label: T.tplMarket, title: 'Покупка/продажа на маркетплейсе: ', description: 'Площадка и объявление:\nСсылка на «оплату/доставку»:\nКонтакты продавца/покупателя:' },
  { id: 'invest', label: T.tplInvest, title: 'Инвестиции/криптовалюта: ', description: 'Платформа и как о ней узнали:\nКуда переводили деньги (карта, кошелёк):\nОбещанная доходность:' },
];

function NewCaseForm({ onClose }: { onClose(): void }) {
  const api = useApi();
  const navigate = useNavigate();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const create = async (e?: FormEvent) => {
    e?.preventDefault();
    setError(null);
    if (title.trim().length < 3) {
      setError('Название: от 3 до 120 символов');
      return;
    }
    setBusy(true);
    try {
      const c = await api.createCase({ title, description });
      navigate(`/cases/${c.id}`);
    } catch (err) {
      setError(t(errorKey(err)));
      setBusy(false);
    }
  };

  const onKey = (e: KeyboardEvent<HTMLFormElement>) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void create();
    if (e.key === 'Escape') onClose();
  };

  return (
    <form className="panel form new-case" onSubmit={create} onKeyDown={onKey}>
      <div className="form-title">
        <h2>{T.newCase}</h2>
        <span className="muted small">{T.newCaseHint}</span>
      </div>
      <div className="templates" role="group" aria-label={T.templates}>
        <span className="muted small">{T.templates}:</span>
        {TEMPLATES.map((tp) => (
          <button
            key={tp.id}
            type="button"
            className="chip"
            onClick={() => {
              if (!title.trim() || TEMPLATES.some((x) => x.title === title)) setTitle(tp.title);
              if (!description.trim() || TEMPLATES.some((x) => x.description === description)) setDescription(tp.description);
            }}
          >
            {tp.label}
          </button>
        ))}
      </div>
      <FormError message={error} />
      <Field label={T.title} counter={{ value: title.length, max: 120 }}>
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} autoFocus placeholder={T.titlePlaceholder} />
      </Field>
      <Field label={T.description} counter={{ value: description.length, max: 2000 }}>
        <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} rows={4} placeholder={T.descriptionPlaceholder} />
      </Field>
      <div className="row-end">
        <span className="muted small form-kbd">
          <Kbd>{modKey()} Enter</Kbd>
        </span>
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          {T.cancel}
        </button>
        <button className="btn btn-primary" disabled={busy}>
          {T.create}
        </button>
      </div>
    </form>
  );
}

export function CasesPage() {
  const api = useApi();
  useTitle(T.cases);
  const { q, status, sort, risk, params, onChange } = useCaseFilters();
  const cases = useAsync(() => api.listCases({ q, status, sort }), [api, q, status, sort]);
  // Summary and chip counts come from the latest unfiltered response (no extra request).
  const [all, setAll] = useState<CaseSummary[] | null>(null);
  useEffect(() => {
    if (cases.data && !q && !status) setAll(cases.data);
  }, [cases.data, q, status]);
  const creating = params.get('new') === '1';
  const setCreating = (on: boolean) => onChange({ new: on ? '1' : null });

  const shown = useMemo(() => (cases.data ?? []).filter((c) => !risk || c.riskLevel === risk), [cases.data, risk]);
  const counts = useMemo(() => {
    const list = all ?? [];
    const by = (s: CaseStatus) => list.filter((c) => c.status === s).length;
    return { all: list.length, open: by('open'), in_review: by('in_review'), closed: by('closed'), archived: by('archived'), high: list.filter((c) => c.riskLevel === 'high').length };
  }, [all]);

  const filtered = Boolean(q || status || risk);
  return (
    <>
      <div className="page-head">
        <div>
          <h1>{T.cases}</h1>
          {all && all.length > 0 && (
            <p className="page-sub">
              {count(counts.all, ['дело', 'дела', 'дел'])} · {counts.open + counts.in_review} {T.inWork}
              {counts.high > 0 && (
                <>
                  {' · '}
                  <span className="risk-text risk-high">
                    {counts.high} {T.highRiskShort}
                  </span>
                </>
              )}
            </p>
          )}
        </div>
        <div className="page-actions">
          {shown.length > 0 && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => downloadText(`retrace-cases-${new Date().toISOString().slice(0, 10)}.csv`, casesCsv(shown), 'text/csv')}>
              <Icon name="download" size={14} /> CSV
            </button>
          )}
          <button type="button" className="btn btn-primary" onClick={() => setCreating(!creating)} title={`${T.newCase} (N)`}>
            <Icon name="plus" size={16} /> {T.newCase}
          </button>
        </div>
      </div>
      {creating && <NewCaseForm onClose={() => setCreating(false)} />}
      <CaseFilters q={q} status={status} sort={sort} onChange={onChange} />
      <div className="quick-filters">
        <Chips
          label={T.statusQuick}
          allLabel={T.allStatuses}
          value={status}
          onChange={(s) => onChange({ status: s })}
          options={(Object.keys(STATUS) as CaseStatus[]).map((s) => ({ value: s, label: STATUS[s] }))}
          counts={all ? counts : undefined}
        />
        <button type="button" className={`chip chip-high${risk === 'high' ? ' is-on' : ''}`} aria-pressed={risk === 'high'} onClick={() => onChange({ risk: risk === 'high' ? null : 'high' })}>
          <Icon name="alert" size={13} /> {T.onlyHighRisk}
        </button>
        {filtered && (
          <button type="button" className="link small" onClick={() => onChange({ q: '', status: null, risk: null })}>
            {T.resetFilters}
          </button>
        )}
      </div>
      {cases.error ? (
        <ErrorBox error={cases.error} onRetry={cases.reload} />
      ) : !cases.data ? (
        <Skeleton rows={3} height={78} />
      ) : shown.length ? (
        <>
          {filtered && <p className="results-count muted small">{count(shown.length, ['дело найдено', 'дела найдено', 'дел найдено'])}</p>}
          <CaseTable cases={shown} query={q} />
        </>
      ) : filtered ? (
        <Empty icon="search" action={<button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange({ q: '', status: null, risk: null })}>{T.resetFilters}</button>}>
          {T.nothingFound}
        </Empty>
      ) : (
        <Empty icon="folder" action={!creating && <button type="button" className="btn btn-primary btn-sm" onClick={() => setCreating(true)}><Icon name="plus" size={14} /> {T.createFirst}</button>}>
          <b>{T.noCasesTitle}</b>
          <p className="muted">{T.noCases}</p>
        </Empty>
      )}
    </>
  );
}
