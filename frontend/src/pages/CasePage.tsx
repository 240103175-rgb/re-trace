import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { EntitiesTab } from '../components/EntitiesTab';
import { EvidenceTab } from '../components/EvidenceTab';
import { GraphTab } from '../components/GraphTab';
import { Icon, type IconName } from '../components/icons';
import { ReportsTab } from '../components/ReportsTab';
import { RiskTab } from '../components/RiskTab';
import { Avatar, CopyButton, ErrorBox, Field, FormError, Loading, Menu, RiskBadge, RiskMeter, StatusPill, VerificationPill } from '../components/ui';
import { useAuth } from '../lib/auth';
import { date, dateTime, relative } from '../lib/format';
import { downloadText, slug } from '../lib/download';
import { useHotkey } from '../lib/hotkeys';
import { EVIDENCE_TYPE, LEVEL, STATUS, T, t } from '../lib/text';
import { useToast } from '../lib/toast';
import { errorKey, useAsync } from '../lib/useAsync';
import { useTitle } from '../lib/useTitle';
import { useCaseNote, usePins, useRecent } from '../lib/workspace';
import { useApi } from '../services/ApiContext';
import type { CaseStatus, CaseSummary, EvidenceType } from '../services/types';

const TABS = ['overview', 'evidence', 'entities', 'graph', 'risk', 'reports'] as const;
export type Tab = (typeof TABS)[number];
const TAB_LABEL: Record<Tab, string> = {
  overview: T.overview,
  evidence: T.evidence,
  entities: T.entities,
  graph: T.graph,
  risk: T.risk,
  reports: T.reports,
};
const TAB_ICON: Record<Tab, IconName> = { overview: 'list', evidence: 'file', entities: 'user', graph: 'graph', risk: 'target', reports: 'print' };

export interface CaseTabProps {
  caseData: CaseSummary;
  /** Owner and the case is not closed/archived. */
  editable: boolean;
  /** The signed-in user owns the case. */
  owner: boolean;
  onChanged(): void;
  /** Switch tab, optionally pointing at one item (evidence or entity id) to highlight. */
  goTo?(tab: Tab, item?: number): void;
  /** Item id to scroll to and highlight, from ?item=. */
  focusItem?: number | null;
}

export function CasePage() {
  const api = useApi();
  const { user } = useAuth();
  const toast = useToast();
  const caseId = Number(useParams().id);
  const [params, setParams] = useSearchParams();
  const tab = (TABS as readonly string[]).includes(params.get('tab') ?? '') ? (params.get('tab') as Tab) : 'overview';
  const focusItem = params.get('item') ? Number(params.get('item')) : null;
  const c = useAsync(() => api.getCase(caseId), [api, caseId]);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ title: '', description: '' });
  const [error, setError] = useState<string | null>(null);
  const { isPinned, toggle } = usePins();
  const { remember } = useRecent();
  const tabsRef = useRef<HTMLDivElement>(null);
  useTitle(c.data?.title ?? T.cases);

  useEffect(() => {
    if (c.data) remember({ id: c.data.id, title: c.data.title });
  }, [c.data?.id, c.data?.title, remember]); // eslint-disable-line react-hooks/exhaustive-deps

  const goTo = (next: Tab, item?: number) => setParams(item ? { tab: next, item: String(item) } : { tab: next }, { replace: true });
  // 1–6 switch tabs (ignored while typing).
  TABS.forEach((tb, i) => useHotkey(String(i + 1), () => goTo(tb), Boolean(c.data))); // eslint-disable-line react-hooks/rules-of-hooks

  if (c.error) {
    return c.error.code === 'not_found' ? (
      <section className="panel center message-page">
        <span className="message-icon" aria-hidden="true">
          <Icon name="target" size={28} />
        </span>
        <h1>{T.notFound}</h1>
        <p className="muted">{T.caseNotFoundHint}</p>
        <Link to="/cases" className="btn btn-ghost btn-sm">
          {T.back}
        </Link>
      </section>
    ) : (
      <ErrorBox error={c.error} onRetry={c.reload} />
    );
  }
  if (!c.data) return <Loading />;
  const data = c.data;
  const owner = data.ownerId === user?.id;
  const locked = data.status === 'closed' || data.status === 'archived';
  const editable = owner && !locked;

  const setStatus = async (status: CaseStatus) => {
    const previous = data.status;
    try {
      await api.updateCase(data.id, { status });
      c.reload();
      toast('ok', `${T.status}: ${STATUS[status]}`, {
        action: {
          label: T.undo,
          run: () =>
            void api
              .updateCase(data.id, { status: previous })
              .then(() => c.reload())
              .catch((err: unknown) => toast('err', t(errorKey(err)))),
        },
      });
    } catch (err) {
      toast('err', t(errorKey(err)));
    }
  };

  const saveDetails = async () => {
    setError(null);
    if (form.title.trim().length < 3) {
      setError('Название: от 3 до 120 символов');
      return;
    }
    try {
      await api.updateCase(data.id, form);
      setEditing(false);
      toast('ok', T.ok_saved);
      c.reload();
    } catch (err) {
      setError(t(errorKey(err)));
    }
  };

  const exportJson = async () => {
    try {
      const [evidence, entities, relationships, risk] = await Promise.all([
        api.listEvidence(data.id),
        api.listEntities(data.id),
        api.listRelationships(data.id),
        api.risk(data.id),
      ]);
      const payload = { exportedAt: new Date().toISOString(), note: T.reportLimits, case: data, evidence, entities, relationships, risk };
      downloadText(`retrace-case-${data.id}-${slug(data.title)}.json`, JSON.stringify(payload, null, 2), 'application/json');
    } catch (err) {
      toast('err', t(errorKey(err)));
    }
  };

  const onTabKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = TABS.indexOf(tab);
    const next = e.key === 'ArrowRight' ? TABS[(i + 1) % TABS.length] : e.key === 'ArrowLeft' ? TABS[(i - 1 + TABS.length) % TABS.length] : e.key === 'Home' ? TABS[0] : e.key === 'End' ? TABS[TABS.length - 1] : null;
    if (!next) return;
    e.preventDefault();
    goTo(next);
    requestAnimationFrame(() => tabsRef.current?.querySelector<HTMLElement>(`[data-tab="${next}"]`)?.focus());
  };

  const props: CaseTabProps = { caseData: data, editable, owner, onChanged: c.reload, goTo, focusItem };
  const pinned = isPinned(data.id);
  const backTo = user?.role === 'admin' && !owner ? '/admin' : '/cases';

  return (
    <>
      <nav className="crumbs" aria-label={T.breadcrumbs}>
        <Link to={backTo}>
          <Icon name="chevronRight" size={14} className="flip" /> {backTo === '/admin' ? T.admin : T.cases}
        </Link>
        <span aria-hidden="true">/</span>
        <span className="mono muted">#{data.id}</span>
      </nav>
      <section className={`case-head panel risk-edge-${data.riskLevel}`}>
        {editing ? (
          <div
            className="form"
            onKeyDown={(e) => {
              if (e.key === 'Escape') setEditing(false);
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void saveDetails();
            }}
          >
            <FormError message={error} />
            <Field label={T.title} counter={{ value: form.title.length, max: 120 }}>
              <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} maxLength={120} autoFocus />
            </Field>
            <Field label={T.description} counter={{ value: form.description.length, max: 2000 }}>
              <textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} rows={3} maxLength={2000} />
            </Field>
            <div className="row-end">
              <button type="button" className="btn btn-ghost" onClick={() => setEditing(false)}>
                {T.cancel}
              </button>
              <button type="button" className="btn btn-primary" onClick={() => void saveDetails()}>
                {T.save}
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="case-title">
              <h1>{data.title}</h1>
              <div className="case-actions">
                <button
                  type="button"
                  className={`pin pin-inline${pinned ? ' is-on' : ''}`}
                  aria-pressed={pinned}
                  aria-label={pinned ? T.unpin : T.pin}
                  title={pinned ? T.unpin : T.pin}
                  onClick={() => toggle(data.id)}
                >
                  <Icon name="star" size={16} />
                </button>
                <CopyButton text={window.location.href} label={T.copyLink} />
                {editable && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => (setError(null), setForm({ title: data.title, description: data.description }), setEditing(true))}
                  >
                    {T.edit}
                  </button>
                )}
                <Menu label={T.moreActions} button={<Icon name="chevronDown" />}>
                  {(close) => (
                    <>
                      <button type="button" role="menuitem" className="menu-item" onClick={() => (close(), void exportJson())}>
                        <Icon name="download" /> {T.exportJson}
                      </button>
                      <button type="button" role="menuitem" className="menu-item" onClick={() => (close(), goTo('reports'))}>
                        <Icon name="print" /> {T.reports}
                      </button>
                    </>
                  )}
                </Menu>
              </div>
            </div>
            {data.description && <p className="case-description">{data.description}</p>}
          </>
        )}
        <div className="case-meta">
          <StatusPill status={data.status} />
          <RiskBadge score={data.riskScore} level={data.riskLevel} />
          <span className="meta-item">
            <Avatar name={data.ownerName} size={22} />
            {data.ownerName}
          </span>
          <span className="meta-item muted" title={`${T.updated} ${dateTime(data.updatedAt)}`}>
            <Icon name="clock" size={13} /> {T.updated} {relative(data.updatedAt)}
          </span>
          {owner && (
            <select className="status-select" aria-label={T.status} value={data.status} onChange={(e) => void setStatus(e.target.value as CaseStatus)}>
              {(Object.keys(STATUS) as CaseStatus[]).map((s) => (
                <option key={s} value={s}>
                  {STATUS[s]}
                </option>
              ))}
            </select>
          )}
        </div>
        {owner && locked && (
          <div className="notice">
            <Icon name="info" size={16} /> {T.locked}
          </div>
        )}
        {!owner && (
          <div className="notice">
            <Icon name="eye" size={16} /> {T.readOnly}
          </div>
        )}
      </section>

      <div className="tabs" role="tablist" aria-label={T.caseSections} ref={tabsRef} onKeyDown={onTabKey}>
        {TABS.map((tb, i) => (
          <button
            type="button"
            role="tab"
            key={tb}
            data-tab={tb}
            id={`tab-${tb}`}
            aria-controls="tabpanel"
            aria-selected={tab === tb}
            tabIndex={tab === tb ? 0 : -1}
            className={tab === tb ? 'is-active' : ''}
            title={`${TAB_LABEL[tb]} (${i + 1})`}
            onClick={() => goTo(tb)}
          >
            <Icon name={TAB_ICON[tb]} size={15} />
            {TAB_LABEL[tb]}
            {tb === 'evidence' && <span className="count">{data.evidenceCount}</span>}
            {tb === 'entities' && <span className="count">{data.entityCount}</span>}
            {tb === 'risk' && <i className={`tab-dot risk-${data.riskLevel}`} aria-hidden="true" />}
          </button>
        ))}
      </div>

      <section className="panel tab-panel" role="tabpanel" id="tabpanel" aria-labelledby={`tab-${tab}`}>
        {tab === 'overview' && <Overview {...props} />}
        {tab === 'evidence' && <EvidenceTab {...props} />}
        {tab === 'entities' && <EntitiesTab {...props} />}
        {tab === 'graph' && <GraphTab {...props} />}
        {tab === 'risk' && <RiskTab {...props} />}
        {tab === 'reports' && <ReportsTab {...props} />}
      </section>
    </>
  );
}

/** Investigation steps, in the order the method suggests. */
function progressSteps(c: CaseSummary, reports: number | null) {
  return [
    { id: 'evidence', done: c.evidenceCount > 0, label: T.stepEvidence, tab: 'evidence' as Tab },
    { id: 'entities', done: c.entityCount > 0, label: T.stepEntities, tab: 'entities' as Tab },
    { id: 'links', done: c.relationshipCount > 0, label: T.stepLinks, tab: 'entities' as Tab },
    { id: 'risk', done: c.evidenceCount > 0 && c.entityCount > 0, label: T.stepRisk, tab: 'risk' as Tab },
    { id: 'report', done: (reports ?? 0) > 0, label: T.stepReport, tab: 'reports' as Tab },
  ];
}

function Overview({ caseData, goTo, owner }: CaseTabProps) {
  const api = useApi();
  const evidence = useAsync(() => api.listEvidence(caseData.id), [api, caseData.id, caseData.updatedAt]);
  const reports = useAsync(() => api.listReports(caseData.id), [api, caseData.id]);
  const [typeFilter, setTypeFilter] = useState<EvidenceType | null>(null);
  const steps = progressSteps(caseData, reports.data?.length ?? null);
  const done = steps.filter((s) => s.done).length;

  // Dated evidence in date order first, undated at the end, grouped by day.
  const groups = useMemo(() => {
    const list = (evidence.data ?? []).filter((e) => !typeFilter || e.type === typeFilter);
    const sorted = [...list].sort((a, b) => (a.observedOn ?? '9999').localeCompare(b.observedOn ?? '9999') || a.id - b.id);
    const out: { day: string | null; items: typeof sorted }[] = [];
    for (const e of sorted) {
      const last = out[out.length - 1];
      if (last && last.day === e.observedOn) last.items.push(e);
      else out.push({ day: e.observedOn, items: [e] });
    }
    return out;
  }, [evidence.data, typeFilter]);
  const typesPresent = useMemo(() => [...new Set((evidence.data ?? []).map((e) => e.type))], [evidence.data]);

  const stat = (n: number, label: string, tab: Tab, icon: IconName) => (
    <button type="button" className="stat stat-link" onClick={() => goTo?.(tab)}>
      <span className="stat-icon" aria-hidden="true">
        <Icon name={icon} size={16} />
      </span>
      <b>{n}</b>
      {label}
    </button>
  );

  return (
    <div className="overview">
      <div className="overview-main">
        <div className="stats-row">
          {stat(caseData.evidenceCount, T.evidence, 'evidence', 'file')}
          {stat(caseData.entityCount, T.entities, 'entities', 'user')}
          {stat(caseData.relationshipCount, T.relationships, 'graph', 'graph')}
          <button type="button" className={`stat stat-link stat-risk risk-${caseData.riskLevel}`} onClick={() => goTo?.('risk')}>
            <span className="stat-icon" aria-hidden="true">
              <Icon name="target" size={16} />
            </span>
            <b>{caseData.riskScore}</b>
            {T.risk} · {LEVEL[caseData.riskLevel].toLowerCase()}
            <RiskMeter score={caseData.riskScore} level={caseData.riskLevel} />
          </button>
        </div>

        <div className="section-head">
          <h2>{T.timeline}</h2>
          {typesPresent.length > 1 && (
            <div className="chips chips-sm" role="group" aria-label={T.filterByType}>
              <button type="button" className={`chip${!typeFilter ? ' is-on' : ''}`} onClick={() => setTypeFilter(null)}>
                {T.all}
              </button>
              {typesPresent.map((tp) => (
                <button type="button" key={tp} className={`chip${typeFilter === tp ? ' is-on' : ''}`} onClick={() => setTypeFilter(typeFilter === tp ? null : tp)}>
                  {EVIDENCE_TYPE[tp]}
                </button>
              ))}
            </div>
          )}
        </div>
        {evidence.error ? (
          <ErrorBox error={evidence.error} onRetry={evidence.reload} />
        ) : !evidence.data ? (
          <Loading />
        ) : evidence.data.length === 0 ? (
          <p className="muted">{T.noEvidence}</p>
        ) : (
          <ol className="timeline">
            {groups.map((g) =>
              g.items.map((e, i) => (
                <li key={e.id} className={`tl-${e.verification}`}>
                  <span className="tl-date">{i === 0 ? (g.day ? date(g.day) : T.noDate) : ''}</span>
                  <div>
                    <span className="tl-type">{EVIDENCE_TYPE[e.type]}</span> <VerificationPill value={e.verification} />
                    <p>
                      <button type="button" className="tl-content" onClick={() => goTo?.('evidence', e.id)} title={T.openInEvidence}>
                        {e.content}
                      </button>
                    </p>
                  </div>
                </li>
              )),
            )}
          </ol>
        )}
      </div>

      <aside className="overview-side">
        <div className="side-card">
          <div className="side-card-head">
            <h3>{T.progress}</h3>
            <span className="mono small">
              {done}/{steps.length}
            </span>
          </div>
          <div className="progress" aria-hidden="true">
            <span style={{ width: `${(done / steps.length) * 100}%` }} />
          </div>
          <ol className="steps">
            {steps.map((s) => (
              <li key={s.id} className={s.done ? 'is-done' : ''}>
                <span className="step-mark" aria-hidden="true">
                  {s.done ? <Icon name="check" size={12} /> : null}
                </span>
                <button type="button" className="link" onClick={() => goTo?.(s.tab)}>
                  {s.label}
                </button>
                <span className="sr-only">{s.done ? T.stepDone : T.stepTodo}</span>
              </li>
            ))}
          </ol>
        </div>
        {owner && <NotesCard caseId={caseData.id} />}
        <div className="side-card">
          <h3>{T.aboutCase}</h3>
          <dl className="facts">
            <dt>{T.createdAt}</dt>
            <dd>{dateTime(caseData.createdAt)}</dd>
            <dt>{T.updated}</dt>
            <dd>{dateTime(caseData.updatedAt)}</dd>
            <dt>ID</dt>
            <dd className="mono">#{caseData.id}</dd>
          </dl>
        </div>
      </aside>
    </div>
  );
}

/** Private scratchpad: saved in this browser only, never in the case or its reports. */
function NotesCard({ caseId }: { caseId: number }) {
  const [note, setNote] = useCaseNote(caseId);
  const [text, setText] = useState(note);
  const [saved, setSaved] = useState(true);
  useEffect(() => setText(note), [note]);
  useEffect(() => {
    if (text === note) return;
    setSaved(false);
    const timer = setTimeout(() => (setNote(text), setSaved(true)), 600);
    return () => clearTimeout(timer);
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="side-card">
      <div className="side-card-head">
        <h3>
          <Icon name="note" size={15} /> {T.notes}
        </h3>
        <span className="muted small">{saved ? (text ? T.notesSaved : '') : T.saving}</span>
      </div>
      <textarea className="notes" value={text} onChange={(e) => setText(e.target.value)} rows={5} maxLength={5000} placeholder={T.notesPlaceholder} aria-label={T.notes} />
      <p className="muted small">{T.notesPrivate}</p>
    </div>
  );
}
