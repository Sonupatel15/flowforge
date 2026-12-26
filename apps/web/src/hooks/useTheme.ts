import { useEffect, useState } from 'react';

import { useUiStore } from '@/store/uiStore';

export type ResolvedTheme = 'light' | 'dark';

const DARK_QUERY = '(prefers-color-scheme: dark)';

/** Applies the theme preference (respecting the system setting) and returns the resolved theme. */
export function useResolvedTheme(): ResolvedTheme {
  const preference = useUiStore((state) => state.theme);
  const [systemPrefersDark, setSystemPrefersDark] = useState(
    () => window.matchMedia(DARK_QUERY).matches,
  );

  useEffect(() => {
    const query = window.matchMedia(DARK_QUERY);
    function handleChange(event: MediaQueryListEvent): void {
      setSystemPrefersDark(event.matches);
    }
    query.addEventListener('change', handleChange);
    return () => query.removeEventListener('change', handleChange);
  }, []);

  let resolved: ResolvedTheme;
  if (preference === 'system') {
    resolved = systemPrefersDark ? 'dark' : 'light';
  } else {
    resolved = preference;
  }

  useEffect(() => {
    document.documentElement.classList.toggle('dark', resolved === 'dark');
  }, [resolved]);

  return resolved;
}
