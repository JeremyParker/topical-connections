import { useCallback, useEffect, useRef, useState } from "react";

/** Loads data, and again whenever deps change. Ignores responses that arrive
 * after a newer request has started. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const latest = useRef(0);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  // Returns what was loaded, or undefined if it failed or a newer request started
  const reload = useCallback(async (): Promise<T | undefined> => {
    const request = ++latest.current;
    try {
      const result = await load();
      if (request !== latest.current) return;
      setData(result);
      setError("");
      return result;
    } catch (e) {
      if (request === latest.current) setError((e as Error).message);
    }
  }, deps);

  useEffect(() => {
    void reload();
    return () => {
      latest.current++;
    };
  }, [reload]);

  return { data, error, reload };
}

/** Runs one action at a time, tracking whether it's busy and how it failed. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run(action: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, run };
}

/** Loads a list a page at a time: the first page whenever deps change, and the
 * next whenever more() is called. Until a new first page arrives, the old items
 * stay, and responses from before the latest change are ignored. */
export function useSearchPages<T>(
  load: (offset: number) => Promise<{ total: number; items: T[] }>,
  deps: unknown[],
) {
  const [items, setItems] = useState<T[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const state = useRef({ generation: 0, loading: false, loaded: 0, total: Infinity });

  async function fetchPage(offset: number) {
    const { generation } = state.current;
    state.current.loading = true;
    setLoading(true);
    try {
      const page = await load(offset);
      if (generation !== state.current.generation) return;
      state.current.loaded = offset + page.items.length;
      // An empty page means the list shrank, so stop asking for more
      state.current.total = page.items.length ? page.total : state.current.loaded;
      setItems((old) => (offset === 0 ? page.items : [...old, ...page.items]));
      setTotal(page.total);
      setError("");
    } catch (e) {
      if (generation === state.current.generation) setError((e as Error).message);
    } finally {
      if (generation === state.current.generation) {
        state.current.loading = false;
        setLoading(false);
      }
    }
  }

  useEffect(() => {
    state.current = {
      generation: state.current.generation + 1,
      loading: false,
      loaded: 0,
      total: Infinity,
    };
    void fetchPage(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  function more() {
    const { loading, loaded, total } = state.current;
    if (!loading && loaded < total) void fetchPage(loaded);
  }

  return { items, total, loading, error, more };
}

export function useDebounced<T>(value: T, ms = 200): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}
