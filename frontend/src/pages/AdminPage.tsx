import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../components/icons';
import { Avatar, Chips, Empty, ErrorBox, Skeleton } from '../components/ui';
import { useAuth } from '../lib/auth';
import { downloadText, toCsv } from '../lib/download';
import { dateTime, relative } from '../lib/format';
import { STATUS, T, t } from '../lib/text';
import { useToast } from '../lib/toast';
import { errorKey, useAsync } from '../lib/useAsync';
import { useTitle } from '../lib/useTitle';
import { useApi } from '../services/ApiContext';
import type { AuditEvent, CaseStatus, Role } from '../services/types';
import { CaseFilters, CaseTable, casesCsv, useCaseFilters } from './CasesPage';

const ACTION: Record<string, string> = {
  'user.register': 'регистрация',
  'user.login': 'вход',
  'case.create': 'создал дело',
  'case.update': 'изменил дело',
  'evidence.create': 'добавил доказательство',
  'evidence.update': 'изменил доказательство',
  'evidence.delete': 'удалил доказательство',
  'entity.create': 'добавил сущность',
  'entity.update': 'изменил сущность',
  'entity.delete': 'удалил сущность',
  'relationship.create': 'создал связь',
  'relationship.delete': 'удалил связь',
  'report.create': 'сформировал отчёт',
};
const actionText = (a: string) =>
  ACTION[a] ??
  (a.startsWith('case.status.') ? `статус → ${STATUS[a.slice(12) as CaseStatus] ?? a.slice(12)}` : a.startsWith('user.role.') ? `роль → ${a.slice(10)}` : a);

type AuditGroup = 'auth' | 'case' | 'evidence' | 'entity' | 'report' | 'role';
const AUDIT_GROUPS: { value: AuditGroup; label: string }[] = [
  { value: 'auth', label: 'Входы' },
  { value: 'case', label: 'Дела' },
  { value: 'evidence', label: 'Доказательства' },
  { value: 'entity', label: 'Сущности и связи' },
  { value: 'report', label: 'Отчёты' },
  { value: 'role', label: 'Роли' },
];
const groupOf = (a: string): AuditGroup =>
  a.startsWith('user.role') ? 'role' : a.startsWith('user.') ? 'auth' : a.startsWith('case.') ? 'case' : a.startsWith('evidence') ? 'evidence' : a.startsWith('report') ? 'report' : 'entity';

export function auditCsv(events: AuditEvent[]): string {
  return toCsv([
    ['id', T.when, T.who, T.action, T.resource, 'caseId'],
    ...events.map((e) => [e.id, e.at, e.actorName ?? '', actionText(e.action), `${e.resourceType} #${e.resourceId ?? ''}`, e.caseId ?? '']),
  ]);
}

export function AdminPage() {
  const api = useApi();
  const { user } = useAuth();
  const toast = useToast();
  useTitle(T.admin);
  const { q, status, sort, risk, onChange } = useCaseFilters();
  const [limit, setLimit] = useState(50);
  const stats = useAsync(() => api.adminStats(), [api]);
  const cases = useAsync(() => api.adminCases({ q, status, sort }), [api, q, status, sort]);
  const users = useAsync(() => api.adminUsers(), [api]);
  const audit = useAsync(() => api.adminAudit({ limit }), [api, limit]);
  const [userQuery, setUserQuery] = useState('');
  const [auditGroup, setAuditGroup] = useState<AuditGroup | null>(null);

  const shownCases = useMemo(() => (cases.data ?? []).filter((c) => !risk || c.riskLevel === risk), [cases.data, risk]);
  const casesPerOwner = useMemo(() => {
    const m = new Map<number, number>();
    for (const c of cases.data ?? []) m.set(c.ownerId, (m.get(c.ownerId) ?? 0) + 1);
    return m;
  }, [cases.data]);
  const shownUsers = (users.data ?? []).filter((u) => !userQuery.trim() || `${u.name} ${u.email}`.toLocaleLowerCase().includes(userQuery.trim().toLocaleLowerCase()));
  const shownAudit = (audit.data ?? []).filter((e) => !auditGroup || groupOf(e.action) === auditGroup);

  const setRole = async (id: number, role: Role) => {
    try {
      await api.adminSetRole(id, role);
      toast('ok', T.ok_saved);
    } catch (err) {
      toast('err', t(errorKey(err)));
    } finally {
      users.reload();
      audit.reload();
    }
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{T.admin}</h1>
          <p className="page-sub">{T.adminSub}</p>
        </div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => (stats.reload(), cases.reload(), users.reload(), audit.reload())}>
          <Icon name="refresh" size={14} /> {T.refresh}
        </button>
      </div>
      <section className="panel">
        <h2>{T.stats}</h2>
        {stats.error ? (
          <ErrorBox error={stats.error} onRetry={stats.reload} />
        ) : !stats.data ? (
          <Skeleton rows={1} height={86} />
        ) : (
          <>
            <div className="stats-row">
              <div className="stat">
                <span className="stat-icon" aria-hidden="true">
                  <Icon name="user" size={16} />
                </span>
                <b>{stats.data.users}</b>
                {T.users}
              </div>
              <div className="stat">
                <span className="stat-icon" aria-hidden="true">
                  <Icon name="folder" size={16} />
                </span>
                <b>{stats.data.cases}</b>
                {T.cases}
              </div>
              {(Object.keys(STATUS) as CaseStatus[]).map((s) => (
                <button type="button" className="stat stat-link" key={s} onClick={() => onChange({ status: s })} title={T.showTheseCases}>
                  <b>{stats.data!.casesByStatus[s]}</b>
                  {STATUS[s]}
                </button>
              ))}
              <div className="stat">
                <span className="stat-icon" aria-hidden="true">
                  <Icon name="file" size={16} />
                </span>
                <b>{stats.data.evidence}</b>
                {T.evidence}
              </div>
              <button type="button" className="stat stat-link stat-high" onClick={() => onChange({ risk: 'high' })} title={T.showTheseCases}>
                <span className="stat-icon" aria-hidden="true">
                  <Icon name="alert" size={16} />
                </span>
                <b>{stats.data.highRiskCases}</b>
                {T.highRisk}
              </button>
            </div>
            {stats.data.cases > 0 && (
              <div className="dist" aria-hidden="true">
                {(Object.keys(STATUS) as CaseStatus[]).map((s) =>
                  stats.data!.casesByStatus[s] ? (
                    <span key={s} className={`dist-${s}`} style={{ flexGrow: stats.data!.casesByStatus[s] }} title={`${STATUS[s]}: ${stats.data!.casesByStatus[s]}`} />
                  ) : null,
                )}
              </div>
            )}
          </>
        )}
      </section>

      <section className="panel">
        <div className="section-head">
          <h2>{T.allCases}</h2>
          {shownCases.length > 0 && (
            <button type="button" className="btn btn-ghost btn-xs" onClick={() => downloadText(`retrace-all-cases-${new Date().toISOString().slice(0, 10)}.csv`, casesCsv(shownCases), 'text/csv')}>
              <Icon name="download" size={12} /> CSV
            </button>
          )}
        </div>
        <CaseFilters q={q} status={status} sort={sort} onChange={onChange} />
        {risk && (
          <p className="small">
            <span className="chip is-on">
              {T.onlyHighRisk}
              <button type="button" className="chip-x" aria-label={T.resetFilters} onClick={() => onChange({ risk: null })}>
                ×
              </button>
            </span>
          </p>
        )}
        {cases.error ? (
          <ErrorBox error={cases.error} onRetry={cases.reload} />
        ) : !cases.data ? (
          <Skeleton rows={3} height={78} />
        ) : shownCases.length ? (
          <CaseTable cases={shownCases} showOwner query={q} />
        ) : (
          <Empty icon="search">{T.nothingFound}</Empty>
        )}
      </section>

      <section className="panel">
        <div className="section-head">
          <h2>{T.users}</h2>
          {(users.data?.length ?? 0) > 5 && (
            <span className="search-box search-sm">
              <Icon name="search" />
              <input type="search" value={userQuery} onChange={(e) => setUserQuery(e.target.value)} placeholder={T.searchUsers} aria-label={T.searchUsers} />
            </span>
          )}
        </div>
        {users.error ? (
          <ErrorBox error={users.error} onRetry={users.reload} />
        ) : !users.data ? (
          <Skeleton rows={3} height={44} />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>{T.name}</th>
                  <th>{T.email}</th>
                  <th className="num">{T.cases}</th>
                  <th>{T.registered}</th>
                  <th>{T.role}</th>
                </tr>
              </thead>
              <tbody>
                {shownUsers.map((u) => (
                  <tr key={u.id}>
                    <td>
                      <span className="user-cell">
                        <Avatar name={u.name} size={26} />
                        {u.name}
                        {u.id === user?.id && <span className="pill pill-accent">{T.you}</span>}
                      </span>
                    </td>
                    <td className="mono small">{u.email}</td>
                    <td className="num mono">{casesPerOwner.get(u.id) ?? 0}</td>
                    <td className="muted small nowrap" title={dateTime(u.createdAt)}>
                      {relative(u.createdAt)}
                    </td>
                    <td>
                      <select className={`role-select role-${u.role}`} aria-label={`${T.role} ${u.email}`} value={u.role} onChange={(e) => void setRole(u.id, e.target.value as Role)}>
                        <option value="investigator">{T.roleInvestigator}</option>
                        <option value="admin">{T.roleAdmin}</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="panel">
        <div className="section-head">
          <h2>{T.auditLog}</h2>
          <div className="section-actions">
            <select className="select-sm" aria-label={T.auditLimit} value={limit} onChange={(e) => setLimit(Number(e.target.value))}>
              {[50, 100, 200, 500].map((n) => (
                <option key={n} value={n}>
                  {T.last} {n}
                </option>
              ))}
            </select>
            {shownAudit.length > 0 && (
              <button type="button" className="btn btn-ghost btn-xs" onClick={() => downloadText(`retrace-audit-${new Date().toISOString().slice(0, 10)}.csv`, auditCsv(shownAudit), 'text/csv')}>
                <Icon name="download" size={12} /> CSV
              </button>
            )}
          </div>
        </div>
        <Chips label={T.auditFilter} allLabel={T.all} value={auditGroup} onChange={(v) => setAuditGroup(v)} options={AUDIT_GROUPS} />
        {audit.error ? (
          <ErrorBox error={audit.error} onRetry={audit.reload} />
        ) : !audit.data ? (
          <Skeleton rows={4} height={36} />
        ) : (
          <div className="table-wrap">
            <table className="table" data-testid="audit">
              <thead>
                <tr>
                  <th>{T.when}</th>
                  <th>{T.who}</th>
                  <th>{T.action}</th>
                  <th>{T.resource}</th>
                </tr>
              </thead>
              <tbody>
                {shownAudit.map((e) => (
                  <tr key={e.id} className={`audit-${groupOf(e.action)}`}>
                    <td className="nowrap" title={dateTime(e.at)}>
                      {dateTime(e.at)}
                    </td>
                    <td>{e.actorName ?? '—'}</td>
                    <td>
                      <span className="audit-action">{actionText(e.action)}</span>
                    </td>
                    <td className="mono small">
                      {e.caseId != null ? (
                        <Link to={`/cases/${e.caseId}`}>
                          {e.resourceType} #{e.resourceId}
                          {e.resourceType !== 'case' ? ` (дело #${e.caseId})` : ''}
                        </Link>
                      ) : (
                        <>
                          {e.resourceType} #{e.resourceId}
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {shownAudit.length === 0 && <p className="muted small center">{T.nothingFoundShort}</p>}
          </div>
        )}
      </section>
    </>
  );
}
