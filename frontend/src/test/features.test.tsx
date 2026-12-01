// UX features: entity extraction, formatting, graph layout, exports, theme, command palette, confirm dialogs.
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { forceLayout } from '../components/GraphTab';
import { toCsv } from '../lib/download';
import { extractCandidates, guessAmount, guessEvidenceType, maskCard, newCandidates } from '../lib/extract';
import { count, relative } from '../lib/format';
import { casesCsv } from '../pages/CasesPage';
import { passwordStrength } from '../pages/LoginPage';
import { reportMarkdown } from '../pages/ReportPage';
import { createMockService, DEMO_PASSWORD } from '../services/mockService';
import type { CaseSummary, Report } from '../services/types';

beforeEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.theme;
});

describe('entity extraction', () => {
  it('finds phones, cards (masked), handles and links', () => {
    const found = extractCandidates('Пишите @hr_manager_astana или +7 (700) 123-45-67, оплата на 4400 4301 2345 1207, анкета http://hr-kaspi-job.top/anketa.');
    expect(found.map((c) => `${c.type}:${c.label}`)).toEqual([
      'card:4400 43** **** 1207',
      'phone:+7 700 123 45 67',
      'account:@hr_manager_astana',
      'link:http://hr-kaspi-job.top/anketa',
    ]);
  });

  it('never suggests what already exists, including links to the same site', () => {
    const texts = [{ id: 1, text: 'Звонили с 8 701 555 12 34, ссылка https://olx-kz.delivery-secure.com/pay/1' }];
    const existing = [
      { type: 'phone' as const, label: '+7 701 555 12 34' },
      { type: 'link' as const, label: 'olx-kz.delivery-secure.com' },
    ];
    expect(newCandidates(texts, existing)).toEqual([]);
  });

  it('masks full card numbers and guesses type and amount', () => {
    expect(maskCard('4400430123451207')).toBe('4400 43** **** 1207');
    expect(guessEvidenceType('http://bit.ly/x')).toBe('link');
    expect(guessEvidenceType('Перевёл 15 000 ₸ на карту')).toBe('payment');
    expect(guessEvidenceType('Здравствуйте')).toBeNull();
    expect(guessAmount('Перевёл 15 000 ₸')).toBe(15000);
  });
});

describe('formatting', () => {
  it('uses Russian plural forms', () => {
    const forms: [string, string, string] = ['дело', 'дела', 'дел'];
    expect([1, 2, 5, 11, 21, 22].map((n) => count(n, forms))).toEqual(['1 дело', '2 дела', '5 дел', '11 дел', '21 дело', '22 дела']);
  });

  it('shows recent times relatively', () => {
    const now = Date.parse('2026-12-01T12:00:00Z');
    expect(relative('2026-12-01T11:59:50Z', now)).toBe('только что');
    expect(relative('2026-12-01T11:30:00Z', now)).toBe('30 мин назад');
    expect(relative('2026-12-01T09:00:00Z', now)).toBe('3 часа назад');
    expect(relative('2026-11-30T09:00:00Z', now)).toBe('вчера');
    expect(relative('2026-10-01T09:00:00Z', now)).toBe('01.10.2026');
  });

  it('rates passwords', () => {
    expect(passwordStrength('')).toBe(0);
    expect(passwordStrength('short')).toBe(0);
    expect(passwordStrength('longenough')).toBe(1);
    expect(passwordStrength('Longer-Passw0rd!')).toBe(4);
  });
});

describe('graph force layout', () => {
  const graph = {
    nodes: Array.from({ length: 12 }, (_, i) => ({ id: i + 1, type: 'account' as const, label: `n${i}`, degree: 0 })),
    edges: Array.from({ length: 11 }, (_, i) => ({ id: i + 1, sourceId: 1, targetId: i + 2, type: 'contacted' as const, evidenceCount: 0 })),
  };
  it('is deterministic and stays inside the canvas', () => {
    const a = forceLayout(graph);
    const b = forceLayout(graph);
    expect([...a.values()]).toEqual([...b.values()]);
    for (const p of a.values()) {
      expect(p.x).toBeGreaterThan(0);
      expect(p.x).toBeLessThan(640);
      expect(p.y).toBeGreaterThan(0);
      expect(p.y).toBeLessThan(440);
    }
  });
  it('pulls the hub towards the centre', () => {
    const hub = forceLayout(graph).get(1)!;
    expect(Math.hypot(hub.x - 320, hub.y - 220)).toBeLessThan(80);
  });
});

describe('exports', () => {
  it('writes Excel-friendly CSV', () => {
    expect(toCsv([['a', 'b,c', 'say "hi"']])).toBe('﻿a,"b,c","say ""hi"""\r\n');
    const c = { id: 1, title: 'Дело', status: 'open', riskScore: 45, riskLevel: 'medium', evidenceCount: 3, entityCount: 2, relationshipCount: 1, ownerName: 'А', createdAt: 'x', updatedAt: 'y' } as CaseSummary;
    expect(casesCsv([c])).toContain('1,Дело,Открыто,45,Средний,3,2,1,А,x,y');
  });

  it('renders a report as Markdown with the limitations and fingerprint', () => {
    const report = {
      id: 7,
      caseId: 1,
      createdAt: '2026-10-20T09:14:00Z',
      createdBy: 1,
      createdByName: 'Айгерим',
      snapshot: {
        case: { title: 'Фейковая вакансия', description: 'Описание', status: 'open', ownerName: 'Айгерим' },
        evidence: [{ id: 1, type: 'link', content: 'http://x.top', observedOn: '2026-10-14', amount: null, verification: 'confirmed', source: null }],
        entities: [],
        relationships: [],
        risk: { score: 20, level: 'low', basedOnlyOnUnverified: false, rules: [{ id: 'suspicious_link', weight: 20, refs: [{ kind: 'evidence', id: 1, label: 'http://x.top', detail: 'not_https' }] }] },
      },
    } as unknown as Report;
    const md = reportMarkdown(report, 'abc123');
    expect(md).toMatch(/^# Фейковая вакансия/);
    expect(md).toContain('## 1. Риск: 20/100 — Низкий');
    expect(md).toContain('Подозрительная ссылка (+20): http://x.top — нет HTTPS');
    expect(md).toContain('Это индикатор риска, а не доказательство мошенничества.');
    expect(md).toContain('SHA-256): abc123');
  });
});

describe('workspace UX', () => {
  async function signedIn(path = '/login?next=/cases') {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={[path]}>
        <App api={createMockService({ latency: 0 })} mock router={false} />
      </MemoryRouter>,
    );
    await user.type(await screen.findByLabelText('Email'), 'aigerim@retrace.test');
    await user.type(screen.getByLabelText('Пароль'), DEMO_PASSWORD);
    await user.click(screen.getByRole('button', { name: 'Войти' }));
    await screen.findAllByTestId('case-row');
    return user;
  }

  it('switches the theme and remembers it', async () => {
    const user = await signedIn();
    const before = document.documentElement.dataset.theme;
    await user.click(screen.getByRole('button', { name: before === 'light' ? 'Тёмная тема' : 'Светлая тема' }));
    expect(document.documentElement.dataset.theme).toBe(before === 'light' ? 'dark' : 'light');
    expect(localStorage.getItem('retrace_theme')).toBe(JSON.stringify(document.documentElement.dataset.theme));
  });

  it('opens a case from the command palette', async () => {
    const user = await signedIn();
    await user.keyboard('{Control>}k{/Control}');
    const dialog = await screen.findByRole('dialog', { name: 'Быстрый поиск и команды' });
    await user.type(within(dialog).getByRole('combobox'), 'OLX');
    await within(dialog).findByRole('option', { name: /OLX/ });
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('heading', { name: /Продажа iPhone на OLX/ })).toBeInTheDocument();
  });

  it('pins a case to the top of the list', async () => {
    const user = await signedIn();
    const rows = screen.getAllByTestId('case-row');
    const last = rows[rows.length - 1]!.textContent!;
    const pins = screen.getAllByRole('button', { name: /^Закрепить:/ });
    await user.click(pins[pins.length - 1]!);
    await waitFor(() => expect(screen.getAllByTestId('case-row')[0]!.textContent).toBe(last));
    expect(screen.getAllByRole('button', { name: /^Открепить:/ })).toHaveLength(1);
  });

  it('suggests entities found in new evidence and creates them in one click', async () => {
    const user = await signedIn();
    await user.click(screen.getByText(/OLX/));
    await user.click(await screen.findByRole('tab', { name: /Доказательства/ }));
    await user.click(await screen.findByRole('button', { name: /Добавить/ }));
    await user.type(screen.getByLabelText('Содержание'), 'Перезвонили с номера +7 701 555 12 34');
    await user.click(screen.getByRole('button', { name: 'Сохранить' }));
    const chip = await screen.findByRole('button', { name: 'Создать сущность: Телефон +7 701 555 12 34' });
    await user.click(chip);
    expect(await screen.findByText(/Сущность создана/)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Создать сущность: Телефон +7 701 555 12 34' })).not.toBeInTheDocument());
  });

  it('asks before deleting evidence', async () => {
    const user = await signedIn();
    await user.click(screen.getByText(/OLX/));
    await user.click(await screen.findByRole('tab', { name: /Доказательства/ }));
    const rows = await screen.findAllByTestId('evidence-row');
    await user.click(within(rows[0]!).getByRole('button', { name: 'Удалить' }));
    const dialog = await screen.findByRole('dialog', { name: 'Удалить доказательство?' });
    await user.click(within(dialog).getByRole('button', { name: 'Отмена' }));
    expect(screen.getAllByTestId('evidence-row')).toHaveLength(rows.length);
    await user.click(within(screen.getAllByTestId('evidence-row')[0]!).getByRole('button', { name: 'Удалить' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Удалить' }));
    await waitFor(() => expect(screen.getAllByTestId('evidence-row')).toHaveLength(rows.length - 1));
  });
});
