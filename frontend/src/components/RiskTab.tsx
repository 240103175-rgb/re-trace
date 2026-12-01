import { LEVEL, LINK_PROBLEM, RULE, T } from '../lib/text';
import { useAsync } from '../lib/useAsync';
import type { CaseTabProps, Tab } from '../pages/CasePage';
import { useApi } from '../services/ApiContext';
import type { Risk, RuleId } from '../services/types';
import { Icon } from './icons';
import { ErrorBox, Loading } from './ui';

/** Half-circle gauge, decorative: the number and level are printed next to it. */
function Gauge({ score }: { score: number }) {
  const r = 52;
  const len = Math.PI * r;
  return (
    <svg className="gauge" viewBox="0 0 128 72" aria-hidden="true">
      <path d="M12 66a52 52 0 0 1 104 0" className="gauge-track" pathLength={len} />
      <path d="M12 66a52 52 0 0 1 104 0" className="gauge-value" pathLength={len} strokeDasharray={`${(score / 100) * len} ${len}`} />
      <line x1="64" y1="66" x2="64" y2="22" className="gauge-needle" transform={`rotate(${(score / 100) * 180 - 90} 64 66)`} />
      <circle cx="64" cy="66" r="4" className="gauge-hub" />
    </svg>
  );
}

/** What an investigator can do next, by triggered rule. Advice only; never a verdict. */
const ADVICE: Record<RuleId, string> = {
  credential_request: 'Если код или пароль уже сообщили — позвоните в банк по номеру с обратной стороны карты и заблокируйте её.',
  urgent_payment: 'Зафиксируйте, кто и как торопил с оплатой: время сообщений и формулировки.',
  suspicious_link: 'Не переходите по ссылкам из дела; сохраните скриншот страницы и полный адрес.',
  personal_payment: 'Запросите у банка выписку или чек перевода: получатель, время, сумма.',
  hub_entity: 'Проверьте центральную сущность в других делах: она может связывать несколько эпизодов.',
  disputed_evidence: 'Разберите оспоренные сведения: найдите источник, который их подтверждает или опровергает.',
};

export function RiskView({ risk, goTo }: { risk: Risk; goTo?: (tab: Tab, item?: number) => void }) {
  const total = risk.rules.reduce((s, r) => s + r.weight, 0) || 1;
  return (
    <div className="risk-view" data-testid="risk-view">
      <div className={`risk-score risk-${risk.level}`}>
        <Gauge score={risk.score} />
        <div className="risk-score-text">
          <span className="risk-number">{risk.score}</span>
          <span>
            <b>{LEVEL[risk.level]}</b>
            <small>{T.score} 0–100</small>
          </span>
        </div>
        {risk.rules.length > 0 && (
          <div className="contrib" aria-hidden="true">
            {risk.rules.map((r) => (
              <span key={r.id} style={{ flexGrow: r.weight / total }} title={`${RULE[r.id].title}: +${r.weight}`} />
            ))}
          </div>
        )}
      </div>
      {risk.basedOnlyOnUnverified && (
        <div className="notice">
          <Icon name="info" size={16} /> {T.onlyUnverified}
        </div>
      )}
      <h3>{T.rulesTriggered}</h3>
      {risk.rules.length === 0 ? (
        <p className="muted">{T.noRules}</p>
      ) : (
        <ul className="rules">
          {risk.rules.map((r) => (
            <li key={r.id}>
              <div className="rule-head">
                <b>{RULE[r.id].title}</b>
                <span className="weight">+{r.weight}</span>
              </div>
              <p className="muted small">{RULE[r.id].hint}</p>
              <p className="small">{T.triggeredBy}:</p>
              <ul className="refs">
                {r.refs.map((ref) => {
                  const body = (
                    <>
                      <span className="ref-kind">{ref.kind === 'evidence' ? 'доказательство' : 'сущность'}</span> {ref.label}
                      {ref.detail && <em> — {LINK_PROBLEM[ref.detail] ?? `${ref.detail} связи`}</em>}
                    </>
                  );
                  return (
                    <li key={`${ref.kind}-${ref.id}`}>
                      {goTo ? (
                        <button type="button" className="ref-link" onClick={() => goTo(ref.kind === 'evidence' ? 'evidence' : 'entities', ref.id)} title={T.showSource}>
                          {body}
                          <Icon name="chevronRight" size={12} />
                        </button>
                      ) : (
                        body
                      )}
                    </li>
                  );
                })}
              </ul>
            </li>
          ))}
        </ul>
      )}
      <p className="disclaimer">{T.disclaimer}</p>
    </div>
  );
}

export function RiskTab({ caseData, goTo }: CaseTabProps) {
  const api = useApi();
  const risk = useAsync(() => api.risk(caseData.id), [api, caseData.id, caseData.updatedAt]);
  if (risk.error) return <ErrorBox error={risk.error} onRetry={risk.reload} />;
  if (!risk.data) return <Loading />;
  const advice = [
    ...(risk.data.basedOnlyOnUnverified ? [T.adviceVerify] : []),
    ...risk.data.rules.map((r) => ADVICE[r.id]),
  ];
  return (
    <div className="risk-layout">
      <RiskView risk={risk.data} goTo={goTo} />
      {advice.length > 0 && (
        <aside className="side-card advice">
          <h3>
            <Icon name="sparkle" size={15} /> {T.nextSteps}
          </h3>
          <ul>
            {advice.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
          <p className="muted small">{T.adviceNote}</p>
        </aside>
      )}
    </div>
  );
}
