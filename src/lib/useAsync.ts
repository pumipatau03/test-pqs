import { useEffect, useState } from 'react';

export type AsyncState<T> = { data?: T; error?: string; loading: boolean };

// รัน async fn + ติดตาม loading/error (แทน server components ของ Next)
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[] = []): AsyncState<T> {
  const [state, setState] = useState<AsyncState<T>>({ loading: true });
  useEffect(() => {
    let on = true;
    setState({ loading: true });
    fn()
      .then((d) => on && setState({ data: d, loading: false }))
      .catch((e) => on && setState({ error: e?.message ?? String(e), loading: false }));
    return () => {
      on = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return state;
}
