import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { dateTime, relative } from '../lib/format';
import { T, t } from '../lib/text';
import { useToast } from '../lib/toast';
import { errorKey, useAsync } from '../lib/useAsync';
import type { CaseTabProps } from '../pages/CasePage';
import { useApi } from '../services/ApiContext';
import { Icon } from './icons';
import { Empty, ErrorBox, Skeleton } from './ui';

export function ReportsTab({ caseData, owner }: CaseTabProps) {
  const api = useApi();
  const toast = useToast();
  const navigate = useNavigate();
  const list = useAsync(() => api.listReports(caseData.id), [api, caseData.id]);
  const [busy, setBusy] = useState(false);

  const generate = async () => {
    setBusy(true);
    try {
      const report = await api.createReport(caseData.id);
      toast('ok', T.ok_created, { action: { label: T.open, run: () => navigate(`/cases/${caseData.id}/reports/${report.id}`) } });
      list.reload();
    } catch (err) {
      toast('err', t(errorKey(err)));
    } finally {
      setBusy(false);
    }
  };

  const newest = list.data?.reduce<number | null>((max, r) => (max == null || r.id > max ? r.id : max), null);
  return (
    <>
      <div className="tab-head">
        <div>
          <h2>{T.reports}</h2>
          <p className="tab-sub">{T.reportsHint}</p>
        </div>
        {owner && (
          <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => void generate()}>
            {busy ? <span className="spinner spinner-sm" aria-hidden="true" /> : <Icon name="file" size={14} />}
            {T.generateReport}
          </button>
        )}
      </div>
      {list.error ? (
        <ErrorBox error={list.error} onRetry={list.reload} />
      ) : !list.data ? (
        <Skeleton rows={2} height={52} />
      ) : list.data.length === 0 ? (
        <Empty icon="print">{owner ? T.noReportsOwner : T.noReports}</Empty>
      ) : (
        <ul className="items">
          {[...list.data]
            .sort((a, b) => b.id - a.id)
            .map((r) => (
              <li key={r.id} className="item report-item" data-testid="report-row">
                <span className="report-icon" aria-hidden="true">
                  <Icon name="file" size={18} />
                </span>
                <span className="report-text">
                  <Link to={`/cases/${caseData.id}/reports/${r.id}`}>
                    {T.reportFrom} {dateTime(r.createdAt)}
                  </Link>
                  <span className="muted small">
                    {' · '}
                    {T.generatedBy}: {r.createdByName}
                  </span>
                </span>
                <span className="report-meta muted small" title={dateTime(r.createdAt)}>
                  {r.id === newest && <span className="pill pill-accent">{T.latest}</span>} {relative(r.createdAt)}
                </span>
              </li>
            ))}
        </ul>
      )}
    </>
  );
}
