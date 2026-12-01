import { useEffect } from 'react';

/** Sets the browser tab title: "<page> · Re:Trace". */
export function useTitle(title: string | null | undefined): void {
  useEffect(() => {
    document.title = title ? `${title} · Re:Trace` : 'Re:Trace';
  }, [title]);
}
