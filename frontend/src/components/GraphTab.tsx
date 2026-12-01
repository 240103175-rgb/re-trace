import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { downloadText, slug } from '../lib/download';
import { count } from '../lib/format';
import { useStoredState } from '../lib/storage';
import { ENTITY_ICON, ENTITY_TYPE, RELATIONSHIP, T } from '../lib/text';
import { useAsync } from '../lib/useAsync';
import type { CaseTabProps } from '../pages/CasePage';
import { useApi } from '../services/ApiContext';
import type { EntityType, Graph } from '../services/types';
import { Icon } from './icons';
import { Empty, ErrorBox, Loading } from './ui';

const W = 640;
const H = 440;
const NODE_R = 22;
type Point = { x: number; y: number };

/** Circular layout: deterministic, centres never overlap, readable up to a few dozen nodes. */
export function layout(graph: Graph) {
  const n = graph.nodes.length;
  const radius = n <= 1 ? 0 : Math.min(W, H) / 2 - NODE_R - 30;
  return new Map(
    graph.nodes.map((node, i) => {
      const a = (2 * Math.PI * i) / Math.max(n, 1) - Math.PI / 2;
      return [node.id, { x: W / 2 + radius * Math.cos(a), y: H / 2 + radius * Math.sin(a) }];
    }),
  );
}

/**
 * Force-directed layout (Fruchterman–Reingold), started from the circle so the result is deterministic:
 * connected entities pull together, hubs move to the centre, unrelated groups drift apart.
 */
export function forceLayout(graph: Graph, iterations = 280): Map<number, Point> {
  const pos = layout(graph);
  const ids = graph.nodes.map((n) => n.id);
  const n = ids.length;
  if (n <= 2) return pos;
  const k = Math.sqrt((W * H) / n) * 0.62;
  const minX = NODE_R + 50;
  const maxX = W - NODE_R - 50;
  const minY = NODE_R + 16;
  const maxY = H - NODE_R - 34;
  for (let it = 0; it < iterations; it++) {
    const temp = 36 * (1 - it / iterations) + 0.5;
    const disp = new Map(ids.map((id) => [id, { x: 0, y: 0 }]));
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const a = pos.get(ids[i]!)!;
        const b = pos.get(ids[j]!)!;
        let dx = a.x - b.x;
        let dy = a.y - b.y;
        let d = Math.hypot(dx, dy);
        if (d < 0.01) {
          dx = 0.01 * (i - j);
          dy = 0.01;
          d = Math.hypot(dx, dy);
        }
        const f = (k * k) / d;
        const da = disp.get(ids[i]!)!;
        const db = disp.get(ids[j]!)!;
        da.x += (dx / d) * f;
        da.y += (dy / d) * f;
        db.x -= (dx / d) * f;
        db.y -= (dy / d) * f;
      }
    }
    for (const e of graph.edges) {
      const a = pos.get(e.sourceId);
      const b = pos.get(e.targetId);
      if (!a || !b || e.sourceId === e.targetId) continue;
      const dx = a.x - b.x;
      const dy = a.y - b.y;
      const d = Math.max(Math.hypot(dx, dy), 0.01);
      const f = (d * d) / k;
      const da = disp.get(e.sourceId)!;
      const db = disp.get(e.targetId)!;
      da.x -= (dx / d) * f;
      da.y -= (dy / d) * f;
      db.x += (dx / d) * f;
      db.y += (dy / d) * f;
    }
    for (const id of ids) {
      const p = pos.get(id)!;
      const d = disp.get(id)!;
      d.x += (W / 2 - p.x) * 0.05;
      d.y += (H / 2 - p.y) * 0.05;
      const len = Math.max(Math.hypot(d.x, d.y), 0.01);
      const step = Math.min(len, temp);
      pos.set(id, {
        x: Math.min(maxX, Math.max(minX, p.x + (d.x / len) * step)),
        y: Math.min(maxY, Math.max(minY, p.y + (d.y / len) * step)),
      });
    }
  }
  return pos;
}

const NARROW = '(max-width: 760px)';

/** True on phone-width screens, where the SVG is scaled down ~2× (#31). */
function useNarrow(): boolean {
  const query = () => typeof window.matchMedia === 'function' && window.matchMedia(NARROW).matches;
  const [narrow, setNarrow] = useState(query);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(NARROW);
    const on = () => setNarrow(mq.matches);
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);
  return narrow;
}

/** Standalone SVG with the current theme colours inlined, for reports and slides. */
function exportSvg(svg: SVGSVGElement, title: string) {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string) => css.getPropertyValue(name).trim();
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.querySelector('.graph-viewport')?.removeAttribute('transform');
  const style = document.createElementNS('http://www.w3.org/2000/svg', 'style');
  style.textContent = `
    svg { background: ${v('--bg')}; font-family: Inter, Arial, sans-serif; }
    .edge line { stroke: ${v('--edge')}; stroke-width: 1.6; } .edge text { fill: ${v('--text-2')}; font-size: 11px; }
    .arrow-head { fill: ${v('--edge')}; } .node circle { fill: ${v('--surface-2')}; stroke: ${v('--accent')}; stroke-width: 1.5; }
    .node-card circle, .node-wallet circle { stroke: ${v('--high')}; } .node-link circle { stroke: ${v('--medium')}; }
    .node-person circle { stroke: ${v('--low')}; } .node-icon, .node-label { fill: ${v('--text')}; } .is-dim { opacity: .25; }`;
  clone.insertBefore(style, clone.firstChild);
  downloadText(`retrace-graph-${slug(title)}.svg`, new XMLSerializer().serializeToString(clone), 'image/svg+xml');
}

type LayoutMode = 'force' | 'circle';

export function GraphTab({ caseData, goTo, focusItem }: CaseTabProps) {
  const narrow = useNarrow();
  const api = useApi();
  const graph = useAsync(() => api.graph(caseData.id), [api, caseData.id, caseData.updatedAt]);
  const [selected, setSelected] = useState<number | null>(focusItem ?? null);
  const [hidden, setHidden] = useState<EntityType[]>([]);
  const [mode, setMode] = useStoredState<LayoutMode>('retrace_graph_layout', 'force');
  const [view, setView] = useState({ k: 1, x: 0, y: 0 });
  const [moved, setMoved] = useState<Map<number, Point>>(new Map());
  const [search, setSearch] = useState('');
  const svgRef = useRef<SVGSVGElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ kind: 'pan' | 'node'; id?: number; sx: number; sy: number; ox: number; oy: number; movedPx: number } | null>(null);

  useEffect(() => {
    if (focusItem) setSelected(focusItem);
  }, [focusItem]);

  const base = useMemo(() => (graph.data ? (mode === 'force' ? forceLayout(graph.data) : layout(graph.data)) : new Map<number, Point>()), [graph.data, mode]);
  useEffect(() => setMoved(new Map()), [graph.data, mode]);

  if (graph.error) return <ErrorBox error={graph.error} onRetry={graph.reload} />;
  if (!graph.data) return <Loading />;
  const g = graph.data;
  if (g.nodes.length === 0) return <Empty icon="graph">{T.emptyGraph}</Empty>;

  const pos = (id: number) => moved.get(id) ?? base.get(id)!;
  const visibleNodes = g.nodes.filter((n) => !hidden.includes(n.type));
  const visibleIds = new Set(visibleNodes.map((n) => n.id));
  const visibleEdges = g.edges.filter((e) => visibleIds.has(e.sourceId) && visibleIds.has(e.targetId));
  const node = g.nodes.find((x) => x.id === selected) ?? null;
  const label = (id: number) => g.nodes.find((x) => x.id === id)?.label ?? '?';
  const neighbours = new Set<number>();
  if (selected != null) {
    neighbours.add(selected);
    for (const e of g.edges) {
      if (e.sourceId === selected) neighbours.add(e.targetId);
      if (e.targetId === selected) neighbours.add(e.sourceId);
    }
  }
  const q = search.trim().toLocaleLowerCase();
  const matches = (label: string) => q.length > 1 && label.toLocaleLowerCase().includes(q);
  // Edge captions only when there is room: not on phones, not on crowded graphs.
  const captions = !narrow && g.nodes.length <= 14;
  const labelSize = narrow ? 22 : 11;
  const iconSize = narrow ? 22 : 15;
  const typesPresent = [...new Set(g.nodes.map((n) => n.type))];

  const toSvg = (dxPx: number) => {
    const rect = svgRef.current?.getBoundingClientRect();
    return rect && rect.width ? (dxPx * W) / rect.width : dxPx;
  };
  const zoom = (factor: number) => setView((v) => {
    const k = Math.min(3, Math.max(0.5, v.k * factor));
    // Keep the centre of the canvas in place.
    return { k, x: W / 2 - ((W / 2 - v.x) * k) / v.k, y: H / 2 - ((H / 2 - v.y) * k) / v.k };
  });
  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    const target = (e.target as Element).closest('[data-node-id]');
    const id = target ? Number(target.getAttribute('data-node-id')) : undefined;
    const origin = id != null ? pos(id) : { x: view.x, y: view.y };
    drag.current = { kind: id != null ? 'node' : 'pan', id, sx: e.clientX, sy: e.clientY, ox: origin.x, oy: origin.y, movedPx: 0 };
  };
  const onPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.sx;
    const dy = e.clientY - d.sy;
    const wasClick = d.movedPx < 4;
    d.movedPx = Math.max(d.movedPx, Math.hypot(dx, dy));
    if (d.movedPx < 4) return;
    // Capture only once it is a real drag, so plain clicks still reach the node.
    if (wasClick) (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    if (d.kind === 'pan') setView((v) => ({ ...v, x: d.ox + toSvg(dx), y: d.oy + toSvg(dy) }));
    else if (d.id != null) {
      const id = d.id;
      setMoved((m) => new Map(m).set(id, { x: d.ox + toSvg(dx) / view.k, y: d.oy + toSvg(dy) / view.k }));
    }
  };
  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    // A click without movement on the background clears the selection.
    if (d && d.kind === 'pan' && d.movedPx < 4) setSelected(null);
  };

  return (
    <div className="graph-layout">
      <div className="graph-toolbar">
        <span className="search-box search-sm">
          <Icon name="search" />
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={T.findOnGraph} aria-label={T.findOnGraph} />
        </span>
        <div className="segmented" role="group" aria-label={T.graphLayout}>
          <button type="button" className={mode === 'force' ? 'is-on' : ''} aria-pressed={mode === 'force'} onClick={() => setMode('force')}>
            {T.layoutForce}
          </button>
          <button type="button" className={mode === 'circle' ? 'is-on' : ''} aria-pressed={mode === 'circle'} onClick={() => setMode('circle')}>
            {T.layoutCircle}
          </button>
        </div>
        <span className="toolbar-gap" />
        <button type="button" className="icon-btn" onClick={() => zoom(1.25)} aria-label={T.zoomIn} title={T.zoomIn}>
          <Icon name="zoomIn" size={16} />
        </button>
        <button type="button" className="icon-btn" onClick={() => zoom(0.8)} aria-label={T.zoomOut} title={T.zoomOut}>
          <Icon name="zoomOut" size={16} />
        </button>
        <button type="button" className="icon-btn" onClick={() => (setView({ k: 1, x: 0, y: 0 }), setMoved(new Map()))} aria-label={T.resetView} title={T.resetView}>
          <Icon name="refresh" size={16} />
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={() => (document.fullscreenElement ? void document.exitFullscreen?.() : void wrapRef.current?.requestFullscreen?.())}
          aria-label={T.fullscreen}
          title={T.fullscreen}
        >
          <Icon name="maximize" size={16} />
        </button>
        <button type="button" className="icon-btn" onClick={() => svgRef.current && exportSvg(svgRef.current, caseData.title ?? `case-${caseData.id}`)} aria-label={T.downloadSvg} title={T.downloadSvg}>
          <Icon name="download" size={16} />
        </button>
      </div>
      <div className="graph-wrap" ref={wrapRef}>
        <div className="graph-canvas">
          <svg
            ref={svgRef}
            className="graph"
            viewBox={`0 0 ${W} ${H}`}
            role="img"
            aria-label={T.graph}
            data-testid="graph"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onWheel={(e) => {
              if (!(e.ctrlKey || e.metaKey)) return;
              e.preventDefault();
              zoom(e.deltaY < 0 ? 1.1 : 0.9);
            }}
          >
            <defs>
              <marker id="arrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M0 0 10 5 0 10z" className="arrow-head" />
              </marker>
              <marker id="arrow-active" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M0 0 10 5 0 10z" className="arrow-head is-active" />
              </marker>
            </defs>
            <g className="graph-viewport" transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
              {visibleEdges.map((e) => {
                const a = pos(e.sourceId);
                const b = pos(e.targetId);
                const dx = b.x - a.x;
                const dy = b.y - a.y;
                const len = Math.hypot(dx, dy) || 1;
                const x1 = a.x + (dx / len) * NODE_R;
                const y1 = a.y + (dy / len) * NODE_R;
                const x2 = b.x - (dx / len) * (NODE_R + 4);
                const y2 = b.y - (dy / len) * (NODE_R + 4);
                const active = selected === e.sourceId || selected === e.targetId;
                const dim = selected != null && !active;
                return (
                  <g key={e.id} className={`edge${active ? ' is-active' : ''}${dim ? ' is-dim' : ''}${e.evidenceCount === 0 ? ' is-unsupported' : ''}`} data-testid="graph-edge">
                    <line x1={x1} y1={y1} x2={x2} y2={y2} markerEnd={active ? 'url(#arrow-active)' : 'url(#arrow)'} />
                    {captions && (
                      <text x={(x1 + x2) / 2} y={(y1 + y2) / 2 - 6} textAnchor="middle">
                        {RELATIONSHIP[e.type]}
                      </text>
                    )}
                  </g>
                );
              })}
              {visibleNodes.map((n) => {
                const p = pos(n.id);
                const dim = selected != null && !neighbours.has(n.id);
                return (
                  <g
                    key={n.id}
                    data-node-id={n.id}
                    className={`node node-${n.type}${selected === n.id ? ' is-selected' : ''}${dim ? ' is-dim' : ''}${matches(n.label) ? ' is-match' : ''}`}
                    transform={`translate(${p.x} ${p.y})`}
                    onClick={() => (drag.current?.movedPx ?? 0) < 4 && setSelected(n.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelected(n.id);
                      }
                      if (e.key === 'Escape') setSelected(null);
                    }}
                    tabIndex={0}
                    role="button"
                    aria-label={`${ENTITY_TYPE[n.type]} ${n.label}`}
                    aria-pressed={selected === n.id}
                    data-testid="graph-node"
                  >
                    {n.degree >= 3 && <circle className="hub-ring" r={NODE_R + 6} />}
                    <circle r={NODE_R} />
                    <text className="node-icon" dy={narrow ? 8 : 5} textAnchor="middle" fontSize={iconSize}>
                      {ENTITY_ICON[n.type]}
                    </text>
                    <text className="node-label" dy={NODE_R + (narrow ? 24 : 14)} textAnchor="middle" fontSize={labelSize}>
                      {n.label.length > (narrow ? 14 : 22) ? `${n.label.slice(0, narrow ? 13 : 21)}…` : n.label}
                    </text>
                  </g>
                );
              })}
            </g>
          </svg>
          <div className="graph-legend" role="group" aria-label={T.legend}>
            {typesPresent.map((tp) => {
              const off = hidden.includes(tp);
              return (
                <button
                  key={tp}
                  type="button"
                  className={`legend-item node-${tp}${off ? ' is-off' : ''}`}
                  aria-pressed={!off}
                  title={off ? T.showType : T.hideType}
                  onClick={() => setHidden(off ? hidden.filter((x) => x !== tp) : [...hidden, tp])}
                >
                  <i aria-hidden="true" /> {ENTITY_TYPE[tp]}
                </button>
              );
            })}
            <span className="legend-hint muted">{T.graphHint}</span>
          </div>
        </div>
        <aside className="graph-panel" aria-live="polite">
          {node ? (
            <>
              <div className="graph-panel-head">
                <span className={`entity-icon node-${node.type}`} aria-hidden="true">
                  {ENTITY_ICON[node.type]}
                </span>
                <div>
                  <h3 className="break">{node.label}</h3>
                  <p className="muted small">{ENTITY_TYPE[node.type]}</p>
                </div>
              </div>
              <p>
                {T.degree}: <b>{node.degree}</b>
              </p>
              {node.degree >= 3 && <p className="hub-note small">{T.hubNote}</p>}
              <h4>{T.links}</h4>
              <ul className="graph-links">
                {g.edges
                  .filter((e) => e.sourceId === node.id || e.targetId === node.id)
                  .map((e) => {
                    const other = e.sourceId === node.id ? e.targetId : e.sourceId;
                    return (
                      <li key={e.id}>
                        <button type="button" className="link" onClick={() => setSelected(other)}>
                          {label(e.sourceId)} <i>{RELATIONSHIP[e.type]}</i> {label(e.targetId)}
                        </button>
                        {e.evidenceCount > 0 ? <span className="muted"> · {e.evidenceCount} док.</span> : <span className="warn-text small"> · {T.noSupportShort}</span>}
                      </li>
                    );
                  })}
              </ul>
              {goTo && (
                <button type="button" className="btn btn-ghost btn-sm btn-block" onClick={() => goTo('entities', node.id)}>
                  {T.openInEntities}
                </button>
              )}
            </>
          ) : (
            <div className="graph-panel-empty">
              <Icon name="graph" size={22} />
              <p className="muted">{T.selectNode}</p>
              <p className="muted small">
                {count(g.nodes.length, ['узел', 'узла', 'узлов'])} · {count(g.edges.length, ['связь', 'связи', 'связей'])}
              </p>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
