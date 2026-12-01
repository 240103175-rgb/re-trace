import { createContext, useContext, useEffect, useMemo, type ReactNode } from 'react';
import { useStoredState } from './storage';

export type ThemeChoice = 'system' | 'dark' | 'light';
export type Density = 'comfortable' | 'compact';

interface Prefs {
  theme: ThemeChoice;
  /** The theme actually shown after resolving "system". */
  resolvedTheme: 'dark' | 'light';
  setTheme(theme: ThemeChoice): void;
  cycleTheme(): void;
  density: Density;
  setDensity(density: Density): void;
}

const PrefsContext = createContext<Prefs | null>(null);

const systemTheme = (): 'dark' | 'light' =>
  typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';

export function PrefsProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useStoredState<ThemeChoice>('retrace_theme', 'system');
  const [density, setDensity] = useStoredState<Density>('retrace_density', 'comfortable');
  const resolvedTheme = theme === 'system' ? systemTheme() : theme;

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = resolvedTheme;
    root.dataset.density = density;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', resolvedTheme === 'light' ? '#f6f8fc' : '#0b1220');
  }, [resolvedTheme, density]);

  // Follow the OS while the choice is "system".
  useEffect(() => {
    if (theme !== 'system' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const on = () => (document.documentElement.dataset.theme = mq.matches ? 'light' : 'dark');
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, [theme]);

  const value = useMemo<Prefs>(
    () => ({
      theme,
      resolvedTheme,
      setTheme,
      cycleTheme: () => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark'),
      density,
      setDensity,
    }),
    [theme, resolvedTheme, setTheme, density, setDensity],
  );
  return <PrefsContext.Provider value={value}>{children}</PrefsContext.Provider>;
}

export function usePrefs(): Prefs {
  const value = useContext(PrefsContext);
  if (!value) throw new Error('usePrefs outside PrefsProvider');
  return value;
}
