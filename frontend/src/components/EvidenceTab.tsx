import { useEffect, useMemo, useState, type FormEvent, type KeyboardEvent } from 'react';
import { linkProblem } from '../../../backend/src/domain/risk.js';
import { useConfirm } from '../lib/confirm';
import { guessAmount, guessEvidenceType, newCandidates } from '../lib/extract';
import { count, date, money } from '../lib/format';
import { modKey } from '../lib/hotkeys';
import { ENTITY_ICON, ENTITY_TYPE, EVIDENCE_TYPE, LINK_PROBLEM, T, t, VERIFICATION } from '../lib/text';
import { useToast } from '../lib/toast';
import { errorKey, useAsync } from '../lib/useAsync';
import type { CaseTabProps } from '../pages/CasePage';
import { useApi } from '../services/ApiContext';
import type { EntityType, Evidence, EvidenceType, Verification } from '../services/types';
import { Icon } from './icons';
import { Chips, CopyButton, Empty, ErrorBox, Field, FormError, Highlight, Kbd, Menu, Skeleton, VerificationPill } from './ui';

interface Draft {
  type: EvidenceType;
  content: string;
  source: string;
  observedOn: string;
  amount: string;
  verification: Verification;
}
const EMPTY: Draft = { type: 'message', content: '', source: '', observedOn: '', amount: '', verification: 'unverified' };
type Sort = 'date' | 'date_desc' | 'added';
const today = () => new Date().toISOString().slice(0, 10);

/** Why a link looks suspicious, using the same rules as the risk score. */
export function LinkWarning({ text }: { text: string }) {
  const problem = linkProblem(text) as string | null;
  if (!problem) return null;
  return (
    <span className="link-warning" role="note">
      <Icon name="alert" size={13} /> {LINK_PROBLEM[problem] ?? problem} · {T.doNotOpen}
    </span>
  );
}

export function EvidenceTab({ caseData, editable, onChanged, focusItem }: CaseTabProps) {
  const api = useApi();
  const toast = useToast();
  const confirm = useConfirm();
  const list = useAsync(() => api.listEvidence(caseData.id), [api, caseData.id]);
  const entities = useAsync(() => api.listEntities(caseData.id), [api, caseData.id, caseData.updatedAt]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [typeTouched, setTypeTouched] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');
  const [type, setType] = useState<EvidenceType | null>(null);
  const [verification, setVerification] = useState<Verification | null>(null);
  const [sort, setSort] = useState<Sort>('date');

  // Scroll to the item linked from the risk explanation or the timeline.
  useEffect(() => {
    if (!focusItem || !list.data) return;
    const el = document.getElementById(`evidence-${focusItem}`);
    el?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    el?.classList.add('flash');
    const timer = setTimeout(() => el?.classList.remove('flash'), 2200);
    return () => clearTimeout(timer);
  }, [focusItem, list.data]);

  const open = (e?: Evidence) => {
    setError(null);
    setEditingId(e?.id ?? null);
    setTypeTouched(Boolean(e));
    setDraft(
      e
        ? { type: e.type, content: e.content, source: e.source ?? '', observedOn: e.observedOn ?? '', amount: e.amount == null ? '' : String(e.amount), verification: e.verification }
        : EMPTY,
    );
  };

  const save = async (ev?: FormEvent) => {
    ev?.preventDefault();
    if (!draft) return;
    if (!draft.content.trim()) {
      setError('Содержание: от 1 до 5000 символов');
      return;
    }
    setBusy(true);
    setError(null);
    const body = {
      type: draft.type,
      content: draft.content,
      source: draft.source || null,
      observedOn: draft.observedOn || null,
      amount: draft.type === 'payment' && draft.amount !== '' ? Number(draft.amount) : null,
      verification: draft.verification,
    };
    try {
      if (editingId) await api.updateEvidence(caseData.id, editingId, body);
      else await api.createEvidence(caseData.id, body);
      toast('ok', editingId ? T.ok_saved : T.ok_created);
      setDraft(null);
      list.reload();
      onChanged();
    } catch (err) {
      setError(t(errorKey(err)));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (e: Evidence) => {
    const ok = await confirm({
      title: T.deleteEvidenceTitle,
      body: (
        <>
          <p className="quote">{e.content.length > 160 ? `${e.content.slice(0, 160)}…` : e.content}</p>
          <p className="muted small">{T.deleteEvidenceHint}</p>
        </>
      ),
      confirmLabel: T.delete,
      danger: true,
    });
    if (!ok) return;
    try {
      await api.deleteEvidence(caseData.id, e.id);
      toast('ok', T.ok_deleted);
      list.reload();
      onChanged();
    } catch (err) {
      toast('err', t(errorKey(err)));
    }
  };

  const setQuickVerification = async (e: Evidence, v: Verification) => {
    if (v === e.verification) return;
    try {
      await api.updateEvidence(caseData.id, e.id, { verification: v });
      toast('ok', `${VERIFICATION[v]}`);
      list.reload();
      onChanged();
    } catch (err) {
      toast('err', t(errorKey(err)));
    }
  };

  const createEntity = async (c: { type: EntityType; label: string }) => {
    try {
      await api.createEntity(caseData.id, { type: c.type, label: c.label, note: T.fromEvidence });
      toast('ok', `${T.entityCreated}: ${c.label}`);
      entities.reload();
      onChanged();
    } catch (err) {
      toast('err', t(errorKey(err)));
    }
  };

  const shown = useMemo(() => {
    const q = query.trim().toLocaleLowerCase();
    const items = (list.data ?? []).filter(
      (e) =>
        (!type || e.type === type) &&
        (!verification || e.verification === verification) &&
        (!q || `${e.content} ${e.source ?? ''}`.toLocaleLowerCase().includes(q)),
    );
    const byDate = (a: Evidence, b: Evidence) => (a.observedOn ?? '9999').localeCompare(b.observedOn ?? '9999') || a.id - b.id;
    if (sort === 'date') return [...items].sort(byDate);
    if (sort === 'date_desc') return [...items].sort((a, b) => -byDate(a, b));
    return [...items].sort((a, b) => b.id - a.id);
  }, [list.data, query, type, verification, sort]);

  const suggestions = useMemo(() => {
    if (!editable || !list.data || !entities.data) return new Map<number, ReturnType<typeof newCandidates>>();
    const all = newCandidates(list.data.map((e) => ({ id: e.id, text: e.content })), entities.data);
    const byEvidence = new Map<number, typeof all>();
    for (const c of all) for (const id of c.evidenceIds.slice(0, 1)) byEvidence.set(id, [...(byEvidence.get(id) ?? []), c]);
    return byEvidence;
  }, [editable, list.data, entities.data]);

  const typeGuess = draft && !typeTouched ? guessEvidenceType(draft.content) : null;
  const amountGuess = draft?.type === 'payment' && draft.amount === '' ? guessAmount(draft.content) : null;
  const total = list.data?.length ?? 0;
  const confirmed = list.data?.filter((e) => e.verification === 'confirmed').length ?? 0;
  const onFormKey = (e: KeyboardEvent<HTMLFormElement>) => {
    if (e.key === 'Escape') setDraft(null);
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void save();
  };

  return (
    <>
      <div className="tab-head">
        <div>
          <h2>{T.evidence}</h2>
          {total > 0 && (
            <p className="tab-sub">
              {count(total, ['доказательство', 'доказательства', 'доказательств'])} · {confirmed} {T.confirmedShort}
            </p>
          )}
        </div>
        {editable && !draft && (
          <button type="button" className="btn btn-primary btn-sm" onClick={() => open()}>
            <Icon name="plus" size={14} /> {T.add}
          </button>
        )}
      </div>
      {draft && (
        <form className="form subpanel" onSubmit={save} onKeyDown={onFormKey} noValidate>
          <h3 className="form-heading">{editingId ? T.editEvidence : T.newEvidence}</h3>
          <FormError message={error} />
          <div className="grid-2">
            <Field label={T.type}>
              <select value={draft.type} onChange={(e) => (setTypeTouched(true), setDraft({ ...draft, type: e.target.value as EvidenceType }))}>
                {(Object.keys(EVIDENCE_TYPE) as EvidenceType[]).map((k) => (
                  <option key={k} value={k}>
                    {EVIDENCE_TYPE[k]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={T.verification}>
              <select value={draft.verification} onChange={(e) => setDraft({ ...draft, verification: e.target.value as Verification })}>
                {(Object.keys(VERIFICATION) as Verification[]).map((k) => (
                  <option key={k} value={k}>
                    {VERIFICATION[k]}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field
            label={T.content}
            counter={{ value: draft.content.length, max: 5000 }}
            hint={
              <>
                {typeGuess && typeGuess !== draft.type && (
                  <button type="button" className="suggest" onClick={() => (setTypeTouched(true), setDraft({ ...draft, type: typeGuess }))}>
                    <Icon name="sparkle" size={13} /> {T.looksLike} «{EVIDENCE_TYPE[typeGuess]}» — {T.apply}
                  </button>
                )}
                {(draft.type === 'link' || typeGuess === 'link') && <LinkWarning text={draft.content} />}
              </>
            }
          >
            <textarea
              value={draft.content}
              onChange={(e) => setDraft({ ...draft, content: e.target.value })}
              rows={4}
              maxLength={5000}
              autoFocus
              placeholder={T.contentPlaceholder}
              className={draft.type === 'link' ? 'mono' : ''}
            />
          </Field>
          <div className="grid-2">
            <Field label={T.source}>
              <input value={draft.source} onChange={(e) => setDraft({ ...draft, source: e.target.value })} maxLength={200} placeholder={T.sourcePlaceholder} />
            </Field>
            <Field
              label={T.observedOn}
              hint={
                draft.observedOn !== today() ? (
                  <button type="button" className="suggest" onClick={() => setDraft({ ...draft, observedOn: today() })}>
                    {T.today}
                  </button>
                ) : undefined
              }
            >
              <input type="date" value={draft.observedOn} max={today()} onChange={(e) => setDraft({ ...draft, observedOn: e.target.value })} />
            </Field>
          </div>
          {draft.type === 'payment' && (
            <Field
              label={T.amount}
              hint={
                amountGuess ? (
                  <button type="button" className="suggest" onClick={() => setDraft({ ...draft, amount: String(amountGuess) })}>
                    <Icon name="sparkle" size={13} /> {T.foundAmount} {money(amountGuess)} — {T.apply}
                  </button>
                ) : undefined
              }
            >
              <input type="number" min={0} step={1} inputMode="numeric" value={draft.amount} onChange={(e) => setDraft({ ...draft, amount: e.target.value })} />
            </Field>
          )}
          <div className="row-end">
            <span className="muted small form-kbd">
              <Kbd>{modKey()} Enter</Kbd>
            </span>
            <button type="button" className="btn btn-ghost" onClick={() => setDraft(null)}>
              {T.cancel}
            </button>
            <button className="btn btn-primary" disabled={busy}>
              {busy ? T.saving : T.save}
            </button>
          </div>
        </form>
      )}
      {total > 2 && (
        <div className="toolbar">
          <span className="search-box search-sm">
            <Icon name="search" />
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={T.searchEvidence} aria-label={T.searchEvidence} />
          </span>
          <Chips
            label={T.filterByType}
            allLabel={T.allTypes}
            value={type}
            onChange={(v) => setType(v)}
            options={(Object.keys(EVIDENCE_TYPE) as EvidenceType[]).filter((k) => list.data?.some((e) => e.type === k)).map((k) => ({ value: k, label: EVIDENCE_TYPE[k] }))}
          />
          <Chips
            label={T.filterByVerification}
            allLabel={T.anyVerification}
            value={verification}
            onChange={(v) => setVerification(v)}
            options={(Object.keys(VERIFICATION) as Verification[]).map((k) => ({ value: k, label: VERIFICATION[k] }))}
          />
          <select className="select-sm" aria-label={T.sortLabel} value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            <option value="date">{T.sortDateAsc}</option>
            <option value="date_desc">{T.sortDateDesc}</option>
            <option value="added">{T.sortAdded}</option>
          </select>
        </div>
      )}
      {list.error ? (
        <ErrorBox error={list.error} onRetry={list.reload} />
      ) : !list.data ? (
        <Skeleton rows={3} height={84} />
      ) : list.data.length === 0 ? (
        <Empty icon="file">{T.noEvidence}</Empty>
      ) : shown.length === 0 ? (
        <Empty icon="search">{T.nothingFoundShort}</Empty>
      ) : (
        <ul className="items">
          {shown.map((e) => {
            const cands = suggestions.get(e.id) ?? [];
            return (
              <li key={e.id} id={`evidence-${e.id}`} className={`item verify-row-${e.verification}`} data-testid="evidence-row">
                <div className="item-head">
                  <span className="tl-type">{EVIDENCE_TYPE[e.type]}</span>
                  {editable ? (
                    <Menu label={`${T.verification}: ${VERIFICATION[e.verification]}`} align="left" button={<><VerificationPill value={e.verification} /><Icon name="chevronDown" size={12} /></>}>
                      {(close) =>
                        (Object.keys(VERIFICATION) as Verification[]).map((v) => (
                          <button key={v} type="button" role="menuitemradio" aria-checked={v === e.verification} className="menu-item" onClick={() => (close(), void setQuickVerification(e, v))}>
                            <VerificationPill value={v} />
                            {v === e.verification && <Icon name="check" size={14} />}
                          </button>
                        ))
                      }
                    </Menu>
                  ) : (
                    <VerificationPill value={e.verification} />
                  )}
                  {e.observedOn && <span className="muted small">{date(e.observedOn)}</span>}
                  {e.amount != null && <span className="mono amount">{money(e.amount)}</span>}
                  <span className="item-tools">
                    <CopyButton text={e.content} label={T.copyText} />
                  </span>
                </div>
                <p className={e.type === 'link' ? 'mono break' : 'pre-wrap'}>
                  <Highlight text={e.content} query={query} />
                </p>
                {e.type === 'link' && <LinkWarning text={e.content} />}
                {e.source && (
                  <p className="muted small">
                    {T.source}: {e.source}
                  </p>
                )}
                {cands.length > 0 && (
                  <div className="extract">
                    <span className="extract-label">
                      <Icon name="sparkle" size={13} /> {T.foundInText}
                    </span>
                    {cands.map((c) => (
                      <button
                        key={`${c.type}-${c.label}`}
                        type="button"
                        className="chip chip-candidate"
                        title={`${T.createEntity}: ${ENTITY_TYPE[c.type]}`}
                        aria-label={`${T.createEntity}: ${ENTITY_TYPE[c.type]} ${c.label}`}
                        onClick={() => void createEntity(c)}
                      >
                        <span aria-hidden="true">{ENTITY_ICON[c.type]}</span> <span className="mono">{c.label}</span> <Icon name="plus" size={12} />
                      </button>
                    ))}
                  </div>
                )}
                {editable && (
                  <div className="item-actions">
                    <button type="button" className="btn btn-ghost btn-xs" onClick={() => open(e)}>
                      <Icon name="edit" size={12} /> {T.edit}
                    </button>
                    <button type="button" className="btn btn-danger btn-xs" onClick={() => void remove(e)}>
                      <Icon name="trash" size={12} /> {T.delete}
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
