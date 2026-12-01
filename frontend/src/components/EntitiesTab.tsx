import { useEffect, useMemo, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useConfirm } from '../lib/confirm';
import { newCandidates } from '../lib/extract';
import { count } from '../lib/format';
import { ENTITY_ICON, ENTITY_TYPE, EVIDENCE_TYPE, LABEL_PLACEHOLDER, RELATIONSHIP, T, t } from '../lib/text';
import { useToast } from '../lib/toast';
import { errorKey, useAsync } from '../lib/useAsync';
import type { CaseTabProps } from '../pages/CasePage';
import { useApi } from '../services/ApiContext';
import type { Entity, EntityType, RelationshipType } from '../services/types';
import { Icon } from './icons';
import { Chips, CopyButton, Empty, ErrorBox, Field, FormError, Highlight, Skeleton } from './ui';

const MONO_TYPES: EntityType[] = ['link', 'card', 'phone', 'wallet', 'account'];

interface EntityDraft {
  id: number | null;
  type: EntityType;
  label: string;
  note: string;
}

export function EntitiesTab({ caseData, editable, onChanged, goTo, focusItem }: CaseTabProps) {
  const api = useApi();
  const toast = useToast();
  const confirm = useConfirm();
  const data = useAsync(
    async () => {
      const [entities, relationships, evidence] = await Promise.all([
        api.listEntities(caseData.id),
        api.listRelationships(caseData.id),
        api.listEvidence(caseData.id),
      ]);
      return { entities, relationships, evidence };
    },
    [api, caseData.id],
  );
  const [entityForm, setEntityForm] = useState<EntityDraft | null>(null);
  const [linkForm, setLinkForm] = useState<{ sourceId: string; targetId: string; type: RelationshipType; evidenceIds: number[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] = useState<EntityType | null>(null);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!focusItem || !data.data) return;
    const el = document.getElementById(`entity-${focusItem}`);
    el?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    el?.classList.add('flash');
    const timer = setTimeout(() => el?.classList.remove('flash'), 2200);
    return () => clearTimeout(timer);
  }, [focusItem, data.data]);

  const after = (msg: string) => {
    toast('ok', msg);
    setError(null);
    data.reload();
    onChanged();
  };

  const saveEntity = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!entityForm) return;
    if (!entityForm.label.trim()) {
      setError('Обозначение: от 1 до 200 символов');
      return;
    }
    setBusy(true);
    try {
      const body = { type: entityForm.type, label: entityForm.label, note: entityForm.note || null };
      if (entityForm.id) await api.updateEntity(caseData.id, entityForm.id, body);
      else await api.createEntity(caseData.id, body);
      after(entityForm.id ? T.ok_saved : T.ok_created);
      setEntityForm(null);
    } catch (err) {
      setError(t(errorKey(err)));
    } finally {
      setBusy(false);
    }
  };

  const addLink = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!linkForm) return;
    if (linkForm.sourceId === linkForm.targetId) {
      setError(T.err_invalid_relationship);
      return;
    }
    setBusy(true);
    try {
      await api.createRelationship(caseData.id, {
        sourceId: Number(linkForm.sourceId),
        targetId: Number(linkForm.targetId),
        type: linkForm.type,
        evidenceIds: linkForm.evidenceIds,
      });
      setLinkForm(null);
      after(T.ok_created);
    } catch (err) {
      setError(t(errorKey(err)));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (title: string, body: string, fn: () => Promise<void>) => {
    if (!(await confirm({ title, body, confirmLabel: T.delete, danger: true }))) return;
    try {
      await fn();
      after(T.ok_deleted);
    } catch (err) {
      toast('err', t(errorKey(err)));
    }
  };

  const createCandidates = async (items: { type: EntityType; label: string }[]) => {
    setBusy(true);
    let created = 0;
    try {
      for (const c of items) {
        await api.createEntity(caseData.id, { type: c.type, label: c.label, note: T.fromEvidence });
        created += 1;
      }
      after(created === 1 ? `${T.entityCreated}: ${items[0]!.label}` : `${T.entitiesCreated}: ${created}`);
    } catch (err) {
      toast('err', t(errorKey(err)));
      if (created) data.reload();
    } finally {
      setBusy(false);
    }
  };

  const candidates = useMemo(
    () => (data.data && editable ? newCandidates(data.data.evidence.map((e) => ({ id: e.id, text: e.content })), data.data.entities) : []),
    [data.data, editable],
  );

  if (data.error) return <ErrorBox error={data.error} onRetry={data.reload} />;
  if (!data.data) return <Skeleton rows={4} height={56} />;
  const { entities, relationships, evidence } = data.data;
  const byId = new Map<number, Entity>(entities.map((en) => [en.id, en]));
  const name = (id: number) => {
    const en = byId.get(id);
    return en ? `${ENTITY_ICON[en.type]} ${en.label}` : '?';
  };
  const degree = (id: number) => relationships.filter((r) => r.sourceId === id || r.targetId === id).length;
  const q = query.trim().toLocaleLowerCase();
  const shown = entities.filter((en) => (!typeFilter || en.type === typeFilter) && (!q || `${en.label} ${en.note ?? ''}`.toLocaleLowerCase().includes(q)));
  const typeCounts = Object.fromEntries((Object.keys(ENTITY_TYPE) as EntityType[]).map((k) => [k, entities.filter((e) => e.type === k).length]));
  const evidenceById = new Map(evidence.map((e) => [e.id, e]));
  const onKey = (submit: () => void, cancel: () => void) => (e: KeyboardEvent<HTMLFormElement>) => {
    if (e.key === 'Escape') cancel();
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submit();
  };

  const entityFormView = entityForm && (
    <form className="form subpanel" onSubmit={saveEntity} onKeyDown={onKey(() => void saveEntity(), () => setEntityForm(null))} noValidate>
      <h3 className="form-heading">{entityForm.id ? T.editEntity : T.newEntity}</h3>
      <div className="grid-2">
        <Field label={T.type}>
          <select value={entityForm.type} onChange={(e) => setEntityForm({ ...entityForm, type: e.target.value as EntityType })}>
            {(Object.keys(ENTITY_TYPE) as EntityType[]).map((k) => (
              <option key={k} value={k}>
                {ENTITY_ICON[k]} {ENTITY_TYPE[k]}
              </option>
            ))}
          </select>
        </Field>
        <Field label={T.label} counter={{ value: entityForm.label.length, max: 200 }}>
          <input
            value={entityForm.label}
            onChange={(e) => setEntityForm({ ...entityForm, label: e.target.value })}
            maxLength={200}
            autoFocus
            className={MONO_TYPES.includes(entityForm.type) ? 'mono' : ''}
            placeholder={LABEL_PLACEHOLDER[entityForm.type]}
          />
        </Field>
      </div>
      <Field label={T.note}>
        <input value={entityForm.note} onChange={(e) => setEntityForm({ ...entityForm, note: e.target.value })} maxLength={1000} placeholder={T.notePlaceholder} />
      </Field>
      <div className="row-end">
        <button type="button" className="btn btn-ghost" onClick={() => setEntityForm(null)}>
          {T.cancel}
        </button>
        <button className="btn btn-primary" disabled={busy}>
          {T.save}
        </button>
      </div>
    </form>
  );

  return (
    <>
      <FormError message={error} />
      <div className="tab-head">
        <div>
          <h2>{T.entities}</h2>
          {entities.length > 0 && <p className="tab-sub">{count(entities.length, ['сущность', 'сущности', 'сущностей'])}</p>}
        </div>
        {editable && !entityForm && (
          <button type="button" className="btn btn-primary btn-sm" onClick={() => (setError(null), setEntityForm({ id: null, type: 'account', label: '', note: '' }))}>
            <Icon name="plus" size={14} /> {T.add}
          </button>
        )}
      </div>
      {entityForm && !entityForm.id && entityFormView}

      {candidates.length > 0 && !entityForm && (
        <div className="suggest-panel">
          <div className="suggest-head">
            <span>
              <Icon name="sparkle" size={15} /> <b>{T.foundInEvidence}</b> <span className="muted small">{T.foundInEvidenceHint}</span>
            </span>
            {candidates.length > 1 && (
              <button type="button" className="btn btn-ghost btn-xs" disabled={busy} onClick={() => void createCandidates(candidates)}>
                {T.createAll} ({candidates.length})
              </button>
            )}
          </div>
          <div className="suggest-list">
            {candidates.map((c) => (
              <button
                key={`${c.type}-${c.label}`}
                type="button"
                className="chip chip-candidate"
                disabled={busy}
                aria-label={`${T.createEntity}: ${ENTITY_TYPE[c.type]} ${c.label}`}
                title={c.evidenceIds.map((id) => evidenceById.get(id)?.content.slice(0, 80)).join('\n')}
                onClick={() => void createCandidates([c])}
              >
                <span aria-hidden="true">{ENTITY_ICON[c.type]}</span>
                <span className="mono">{c.label}</span>
                <small>{ENTITY_TYPE[c.type]}</small>
                <Icon name="plus" size={12} />
              </button>
            ))}
          </div>
        </div>
      )}

      {entities.length > 3 && (
        <div className="toolbar">
          <span className="search-box search-sm">
            <Icon name="search" />
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={T.searchEntities} aria-label={T.searchEntities} />
          </span>
          <Chips
            label={T.filterByType}
            allLabel={T.allTypes}
            value={typeFilter}
            onChange={(v) => setTypeFilter(v)}
            options={(Object.keys(ENTITY_TYPE) as EntityType[]).filter((k) => typeCounts[k]).map((k) => ({ value: k, label: `${ENTITY_ICON[k]} ${ENTITY_TYPE[k]}` }))}
            counts={typeCounts}
          />
        </div>
      )}

      {entities.length === 0 ? (
        <Empty icon="user">{T.noEntities}</Empty>
      ) : shown.length === 0 ? (
        <Empty icon="search">{T.nothingFoundShort}</Empty>
      ) : (
        <ul className="chips-list">
          {shown.map((en) =>
            entityForm?.id === en.id ? (
              <li key={en.id} className="chips-list-form">
                {entityFormView}
              </li>
            ) : (
              <li key={en.id} id={`entity-${en.id}`} className={`entity entity-${en.type}`} data-testid="entity">
                <span className="entity-icon" aria-hidden="true">
                  {ENTITY_ICON[en.type]}
                </span>
                <span className="entity-body">
                  <b className={MONO_TYPES.includes(en.type) ? 'mono' : ''} title={en.label}>
                    <Highlight text={en.label} query={query} />
                  </b>
                  <small>
                    {ENTITY_TYPE[en.type]}
                    {degree(en.id) > 0 && ` · ${T.linksShort}: ${degree(en.id)}`}
                    {en.note ? ` · ${en.note}` : ''}
                  </small>
                </span>
                <span className="entity-tools">
                  <CopyButton text={en.label} label={T.copyText} />
                  <button type="button" className="icon-btn icon-btn-plain" title={T.showOnGraph} aria-label={`${T.showOnGraph}: ${en.label}`} onClick={() => goTo?.('graph', en.id)}>
                    <Icon name="graph" size={14} />
                  </button>
                  {editable && (
                    <>
                      <button
                        type="button"
                        className="icon-btn icon-btn-plain"
                        title={T.edit}
                        aria-label={`${T.edit} ${en.label}`}
                        onClick={() => (setError(null), setLinkForm(null), setEntityForm({ id: en.id, type: en.type, label: en.label, note: en.note ?? '' }))}
                      >
                        <Icon name="edit" size={14} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label={`${T.delete} ${en.label}`}
                        title={T.delete}
                        onClick={() =>
                          void remove(
                            `${T.deleteEntityTitle} «${en.label}»?`,
                            degree(en.id) ? `${T.deleteEntityLinks} ${count(degree(en.id), ['связь', 'связи', 'связей'])}.` : T.deleteIrreversible,
                            () => api.deleteEntity(caseData.id, en.id),
                          )
                        }
                      >
                        <Icon name="trash" size={14} />
                      </button>
                    </>
                  )}
                </span>
              </li>
            ),
          )}
        </ul>
      )}

      <div className="tab-head">
        <div>
          <h2>{T.relationships}</h2>
          {relationships.length > 0 && <p className="tab-sub">{count(relationships.length, ['связь', 'связи', 'связей'])}</p>}
        </div>
        {editable && !linkForm && entities.length >= 2 && (
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => (setError(null), setEntityForm(null), setLinkForm({ sourceId: String(entities[0]!.id), targetId: String(entities[1]!.id), type: 'contacted', evidenceIds: [] }))}
          >
            <Icon name="plus" size={14} /> {T.add}
          </button>
        )}
      </div>
      {editable && entities.length < 2 && <p className="muted small">{T.needTwoEntities}</p>}
      {linkForm && (
        <form className="form subpanel" onSubmit={addLink} onKeyDown={onKey(() => void addLink(), () => setLinkForm(null))}>
          <h3 className="form-heading">{T.newRelationship}</h3>
          <div className="grid-link">
            <Field label={T.from}>
              <select value={linkForm.sourceId} onChange={(e) => setLinkForm({ ...linkForm, sourceId: e.target.value })}>
                {entities.map((en) => (
                  <option key={en.id} value={en.id}>
                    {name(en.id)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={T.linkType}>
              <select value={linkForm.type} onChange={(e) => setLinkForm({ ...linkForm, type: e.target.value as RelationshipType })}>
                {(Object.keys(RELATIONSHIP) as RelationshipType[]).map((k) => (
                  <option key={k} value={k}>
                    {RELATIONSHIP[k]}
                  </option>
                ))}
              </select>
            </Field>
            <button
              type="button"
              className="icon-btn swap-btn"
              aria-label={T.swap}
              title={T.swap}
              onClick={() => setLinkForm({ ...linkForm, sourceId: linkForm.targetId, targetId: linkForm.sourceId })}
            >
              <Icon name="swap" size={16} />
            </button>
            <Field label={T.to}>
              <select value={linkForm.targetId} onChange={(e) => setLinkForm({ ...linkForm, targetId: e.target.value })}>
                {entities.map((en) => (
                  <option key={en.id} value={en.id}>
                    {name(en.id)}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <p className="link-preview">
            {name(Number(linkForm.sourceId))} <i>{RELATIONSHIP[linkForm.type]}</i> {name(Number(linkForm.targetId))}
          </p>
          {evidence.length > 0 && (
            <fieldset className="checks">
              <legend>
                {T.supportedBy} <span className="muted">({linkForm.evidenceIds.length})</span>
              </legend>
              {evidence.map((ev) => (
                <label key={ev.id}>
                  <input
                    type="checkbox"
                    checked={linkForm.evidenceIds.includes(ev.id)}
                    onChange={(e) =>
                      setLinkForm({
                        ...linkForm,
                        evidenceIds: e.target.checked ? [...linkForm.evidenceIds, ev.id] : linkForm.evidenceIds.filter((x) => x !== ev.id),
                      })
                    }
                  />
                  <span className="check-type">{EVIDENCE_TYPE[ev.type]}</span>
                  <span className="check-text">{ev.content.slice(0, 90)}</span>
                </label>
              ))}
            </fieldset>
          )}
          <div className="row-end">
            <button type="button" className="btn btn-ghost" onClick={() => setLinkForm(null)}>
              {T.cancel}
            </button>
            <button className="btn btn-primary" disabled={busy}>
              {T.save}
            </button>
          </div>
        </form>
      )}
      {relationships.length === 0 ? (
        <p className="muted">{T.noRelationships}</p>
      ) : (
        <ul className="items">
          {relationships.map((r) => (
            <li key={r.id} className="item rel" data-testid="relationship">
              <button type="button" className="rel-end" onClick={() => goTo?.('graph', r.sourceId)}>
                {name(r.sourceId)}
              </button>
              <span className="rel-type">
                <Icon name="chevronRight" size={12} /> {RELATIONSHIP[r.type]} <Icon name="chevronRight" size={12} />
              </span>
              <button type="button" className="rel-end" onClick={() => goTo?.('graph', r.targetId)}>
                {name(r.targetId)}
              </button>
              <span
                className={`rel-evidence${r.evidenceIds.length ? '' : ' is-none'}`}
                title={r.evidenceIds.map((id) => `• ${evidenceById.get(id)?.content.slice(0, 80) ?? `#${id}`}`).join('\n') || T.noSupport}
              >
                {T.evidence}: {r.evidenceIds.length}
              </span>
              {editable && (
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={T.delete}
                  title={T.delete}
                  onClick={() => void remove(T.deleteRelationshipTitle, `${name(r.sourceId)} ${RELATIONSHIP[r.type]} ${name(r.targetId)}`, () => api.deleteRelationship(caseData.id, r.id))}
                >
                  <Icon name="trash" size={14} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
