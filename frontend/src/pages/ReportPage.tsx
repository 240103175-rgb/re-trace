import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Icon } from '../components/icons';
import { RiskView } from '../components/RiskTab';
import { CopyButton, ErrorBox, Loading } from '../components/ui';
import { downloadText, sha256, slug } from '../lib/download';
import { date, dateTime, money } from '../lib/format';
import { useHotkey } from '../lib/hotkeys';
import { ENTITY_ICON, ENTITY_TYPE, EVIDENCE_TYPE, LEVEL, LINK_PROBLEM, RELATIONSHIP, RULE, STATUS, T, VERIFICATION } from '../lib/text';
import { useAsync } from '../lib/useAsync';
import { useTitle } from '../lib/useTitle';
import { useApi } from '../services/ApiContext';
import type { Report } from '../services/types';

/** Plain-text version of the report for e-mail, messengers and case files. */
export function reportMarkdown(r: Report, fingerprint: string | null): string {
  const s = r.snapshot;
  const name = (id: number) => s.entities.find((e) => e.id === id)?.label ?? `#${id}`;
  const lines = [
    `# ${s.case.title}`,
    '',
    `Re:Trace · ${T.reportFrom} ${dateTime(r.createdAt)} · ${T.generatedBy}: ${r.createdByName ?? '—'}`,
    `${T.status}: ${STATUS[s.case.status]} · ${T.owner}: ${s.case.ownerName}`,
    '',
    s.case.description,
    '',
    `## 1. ${T.risk}: ${s.risk.score}/100 — ${LEVEL[s.risk.level]}`,
    '',
    ...s.risk.rules.map(
      (rule) =>
        `- ${RULE[rule.id].title} (+${rule.weight}): ${rule.refs.map((ref) => `${ref.label}${ref.detail ? ` — ${LINK_PROBLEM[ref.detail] ?? ref.detail}` : ''}`).join('; ')}`,
    ),
    s.risk.basedOnlyOnUnverified ? `\n> ${T.onlyUnverified}` : '',
    `> ${T.disclaimer}`,
    '',
    `## 2. ${T.evidence} (${s.evidence.length})`,
    '',
    `| ${T.observedOn} | ${T.type} | ${T.content} | ${T.verification} |`,
    '|---|---|---|---|',
    ...s.evidence.map(
      (e) =>
        `| ${e.observedOn ? date(e.observedOn) : '—'} | ${EVIDENCE_TYPE[e.type]} | ${e.content.replace(/\|/g, '\\|').replace(/\n/g, ' ')}${e.amount != null ? ` (${money(e.amount)})` : ''} | ${VERIFICATION[e.verification]} |`,
    ),
    '',
    `## 3. ${T.entities} (${s.entities.length})`,
    '',
    ...s.entities.map((e) => `- ${ENTITY_TYPE[e.type]}: ${e.label}${e.note ? ` — ${e.note}` : ''}`),
    '',
    `## 4. ${T.relationships} (${s.relationships.length})`,
    '',
    ...s.relationships.map((rel) => `- ${name(rel.sourceId)} ${RELATIONSHIP[rel.type]} ${name(rel.targetId)} (${T.evidence.toLowerCase()}: ${rel.evidenceIds.length})`),
    '',
    `## 5. ${T.limitations}`,
    '',
    T.reportLimits,
    '',
    fingerprint ? `${T.fingerprint} (SHA-256): ${fingerprint}` : '',
  ];
  return `${lines.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`;
}

export function ReportPage() {
  const api = useApi();
  const { id, reportId } = useParams();
  const report = useAsync(() => api.getReport(Number(id), Number(reportId)), [api, id, reportId]);
  const [fingerprint, setFingerprint] = useState<string | null>(null);
  useTitle(report.data ? `${T.reportFrom} ${dateTime(report.data.createdAt)}` : T.reports);
  useHotkey('mod+p', () => window.print(), Boolean(report.data));

  // Integrity fingerprint of the frozen snapshot: anyone can recompute it from the JSON export.
  useEffect(() => {
    if (!report.data) return;
    let alive = true;
    void sha256(JSON.stringify(report.data.snapshot)).then((h) => alive && setFingerprint(h));
    return () => {
      alive = false;
    };
  }, [report.data]);

  if (report.error) return <ErrorBox error={report.error} onRetry={report.reload} />;
  if (!report.data) return <Loading />;
  const r = report.data;
  const s = r.snapshot;
  const entity = new Map(s.entities.map((e) => [e.id, e]));
  const name = (eid: number) => (entity.get(eid) ? `${ENTITY_ICON[entity.get(eid)!.type]} ${entity.get(eid)!.label}` : '?');
  const file = `retrace-report-${r.id}-${slug(s.case.title)}`;
  const sections = [
    ['risk', `1. ${T.risk}`],
    ['evidence', `2. ${T.evidence}`],
    ['entities', `3. ${T.entities}`],
    ['relationships', `4. ${T.relationships}`],
    ['limits', `5. ${T.limitations}`],
  ] as const;

  return (
    <>
      <div className="no-print report-bar">
        <Link to={`/cases/${id}?tab=reports`} className="back">
          ← {T.back}
        </Link>
        <div className="report-actions">
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => downloadText(`${file}.md`, reportMarkdown(r, fingerprint), 'text/markdown')}>
            <Icon name="download" size={14} /> Markdown
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => downloadText(`${file}.json`, JSON.stringify({ report: { id: r.id, createdAt: r.createdAt, createdBy: r.createdByName, sha256: fingerprint }, snapshot: s }, null, 2), 'application/json')}
          >
            <Icon name="download" size={14} /> JSON
          </button>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => window.print()}>
            <Icon name="print" size={14} /> {T.print}
          </button>
        </div>
      </div>
      <div className="report-layout">
        <nav className="report-toc no-print" aria-label={T.contents}>
          <b>{T.contents}</b>
          {sections.map(([anchor, title]) => (
            <a key={anchor} href={`#r-${anchor}`} onClick={(e) => (e.preventDefault(), document.getElementById(`r-${anchor}`)?.scrollIntoView?.({ behavior: 'smooth' }))}>
              {title}
            </a>
          ))}
        </nav>
        <article className="report" data-testid="report">
          <header>
            <p className="report-kicker">
              Re:Trace · {T.reportFrom} {dateTime(r.createdAt)}
            </p>
            <h1>{s.case.title}</h1>
            <p>{s.case.description}</p>
            <p className="small">
              {T.status}: {STATUS[s.case.status]} · {T.owner}: {s.case.ownerName} · {T.generatedBy}: {r.createdByName}
            </p>
            <div className="report-summary">
              <span>
                <b>{s.evidence.length}</b> {T.evidence.toLowerCase()}
              </span>
              <span>
                <b>{s.entities.length}</b> {T.entities.toLowerCase()}
              </span>
              <span>
                <b>{s.relationships.length}</b> {T.relationships.toLowerCase()}
              </span>
              <span>
                <b>{s.evidence.filter((e) => e.verification === 'confirmed').length}</b> {T.confirmedShort}
              </span>
            </div>
          </header>

          <section id="r-risk">
            <h2>1. {T.risk}</h2>
            <RiskView risk={s.risk} />
          </section>

          <section id="r-evidence">
            <h2>
              2. {T.evidence} ({s.evidence.length})
            </h2>
            <table>
              <thead>
                <tr>
                  <th>{T.observedOn}</th>
                  <th>{T.type}</th>
                  <th>{T.content}</th>
                  <th>{T.verification}</th>
                </tr>
              </thead>
              <tbody>
                {s.evidence.map((e) => (
                  <tr key={e.id}>
                    <td className="nowrap">{e.observedOn ? date(e.observedOn) : '—'}</td>
                    <td>{EVIDENCE_TYPE[e.type]}</td>
                    <td className={e.type === 'link' ? 'break' : ''}>
                      {e.content}
                      {e.amount != null && ` (${money(e.amount)})`}
                      {e.source && <div className="small">{e.source}</div>}
                    </td>
                    <td>{VERIFICATION[e.verification]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section id="r-entities">
            <h2>
              3. {T.entities} ({s.entities.length})
            </h2>
            <ul>
              {s.entities.map((e) => (
                <li key={e.id}>
                  {ENTITY_ICON[e.type]} <b>{e.label}</b> — {ENTITY_TYPE[e.type]}
                  {e.note && `, ${e.note}`}
                </li>
              ))}
            </ul>
          </section>

          <section id="r-relationships">
            <h2>
              4. {T.relationships} ({s.relationships.length})
            </h2>
            <ul>
              {s.relationships.map((rel) => (
                <li key={rel.id}>
                  {name(rel.sourceId)} <i>{RELATIONSHIP[rel.type]}</i> {name(rel.targetId)} — {T.evidence.toLowerCase()}: {rel.evidenceIds.length}
                </li>
              ))}
            </ul>
          </section>

          <section className="limits" id="r-limits">
            <h2>5. {T.limitations}</h2>
            <p>{T.reportLimits}</p>
          </section>

          <footer className="report-foot">
            <span>
              {T.reportId}: <span className="mono">#{r.id}</span>
            </span>
            {fingerprint && (
              <span className="fingerprint" title={T.fingerprintHint}>
                {T.fingerprint} (SHA-256): <span className="mono">{fingerprint.slice(0, 16)}…{fingerprint.slice(-8)}</span>
                <CopyButton text={fingerprint} label={T.copy} className="icon-btn icon-btn-plain no-print" />
              </span>
            )}
          </footer>
        </article>
      </div>
    </>
  );
}
