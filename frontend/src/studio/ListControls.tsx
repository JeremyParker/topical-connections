import { type ReactNode, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Button, Field, inputClass, mutedClass } from "../ui";
import { useDebounced } from "./hooks";
import { normalize } from "./names";

const PAGE_SIZE = 50;

/** Search, filter and page, kept in the URL so that Back returns to them. */
export function useListParams() {
  const [params, setParams] = useSearchParams();
  const search = params.get("search") ?? "";
  const only = params.get("only") ?? "";
  const offset = Math.max(0, Number(params.get("offset")) || 0);

  function update(changes: { search?: string; only?: string; offset?: number }) {
    setParams(
      (old) => {
        const next = new URLSearchParams(old);
        next.delete("offset"); // a new search starts from the first page
        for (const [key, value] of Object.entries(changes)) {
          if (value) next.set(key, String(value));
          else next.delete(key);
        }
        return next;
      },
      { replace: changes.offset === undefined },
    );
  }
  return { search, only, offset, update };
}

type Props = ReturnType<typeof useListParams> & {
  label: string;
  placeholder: string;
  maxLength: number;
  create: (name: string) => ReactNode; // offers to create what was searched for
  filters: Record<string, string>;
  total: number | undefined;
  children: ReactNode;
};

export default function ListControls(props: Props) {
  const { search, only, offset, update, label, placeholder, maxLength, filters, total } = props;
  const [typed, setTyped] = useState(search);
  const settled = useDebounced(typed);

  useEffect(() => {
    if (settled !== search) update({ search: settled });
    // Only when typing settles. Navigation may change the URL's search too.
  }, [settled]);
  useEffect(() => setTyped(search), [search]);

  const name = normalize(typed);
  return (
    <>
      <div className="flex flex-wrap items-end gap-4">
        <Field label={label} className="min-w-0 grow basis-60">
          <input
            type="search"
            autoComplete="off"
            placeholder={placeholder}
            maxLength={maxLength}
            className={`${inputClass} uppercase placeholder:normal-case`}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
          />
        </Field>
        <Field label="Show">
          <select
            className={inputClass}
            value={only}
            onChange={(e) => update({ only: e.target.value })}
          >
            <option value="">All</option>
            {Object.entries(filters).map(([value, text]) => (
              <option key={value} value={value}>
                {text}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {name && typed === search && props.create(name)}
      {props.children}
      {total !== undefined && (
        <Pager offset={offset} total={total} onChange={(offset) => update({ offset })} />
      )}
    </>
  );
}

type PagerProps = { offset: number; total: number; onChange: (offset: number) => void };

/** Where a list stands, with Previous and Next. Pages match the server's. */
export function Pager({ offset, total, onChange }: PagerProps) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className={`grow ${mutedClass}`}>
        {total === 0
          ? "Nothing found."
          : `${Math.min(offset + 1, total)}–${Math.min(offset + PAGE_SIZE, total)} of ${total}`}
      </span>
      <Button disabled={offset === 0} onClick={() => onChange(Math.max(0, offset - PAGE_SIZE))}>
        Previous
      </Button>
      <Button disabled={offset + PAGE_SIZE >= total} onClick={() => onChange(offset + PAGE_SIZE)}>
        Next
      </Button>
    </div>
  );
}
