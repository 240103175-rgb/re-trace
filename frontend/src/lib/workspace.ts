// Per-user, per-browser conveniences: pinned cases, recently opened cases, private case notes.
// Stored only in this browser (localStorage); never sent to the server.
import { useCallback } from 'react';
import { useAuth } from './auth';
import { readStored, useStoredState, writeStored } from './storage';

export interface RecentCase {
  id: number;
  title: string;
  at: number;
}

const k = (userId: number | undefined, what: string) => `retrace_${what}_${userId ?? 'anon'}`;

export function usePins() {
  const { user } = useAuth();
  const [pins, setPins] = useStoredState<number[]>(k(user?.id, 'pins'), []);
  const toggle = useCallback((id: number) => setPins((p) => (p.includes(id) ? p.filter((x) => x !== id) : [id, ...p])), [setPins]);
  return { pins, isPinned: (id: number) => pins.includes(id), toggle };
}

export function useRecent() {
  const { user } = useAuth();
  const [recent, setRecent] = useStoredState<RecentCase[]>(k(user?.id, 'recent'), []);
  const remember = useCallback(
    (c: { id: number; title: string }) =>
      setRecent((list) => [{ id: c.id, title: c.title, at: Date.now() }, ...list.filter((x) => x.id !== c.id)].slice(0, 8)),
    [setRecent],
  );
  return { recent, remember };
}

export function useCaseNote(caseId: number) {
  const { user } = useAuth();
  return useStoredState<string>(k(user?.id, `note_${caseId}`), '');
}

/** Unsent form drafts survive a reload (e.g. a long evidence text). */
export const drafts = {
  read: <T,>(key: string): T | null => readStored<T | null>(`retrace_draft_${key}`, null),
  write: (key: string, value: unknown) => writeStored(`retrace_draft_${key}`, value),
  clear: (key: string) => writeStored(`retrace_draft_${key}`, null),
};
