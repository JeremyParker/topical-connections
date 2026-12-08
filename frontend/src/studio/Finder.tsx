import { type KeyboardEvent, type ReactNode, useId, useRef, useState } from "react";
import { Alert, Field, inputClass, mutedClass } from "../ui";
import type { Page } from "./api";
import { useAction, useDebounced, useSearchPages } from "./hooks";
import { normalize } from "./names";

const LOAD_MORE_WITHIN = 100; // px from the bottom of the list

type Item = { id: number };
type Props<T extends Item> = {
  label: string;
  placeholder: string;
  maxLength: number;
  search: (text: string, offset: number) => Promise<Page<T>>; // an exact match must come first
  nameOf: (item: T) => string;
  describe: (item: T) => ReactNode;
  used: Set<number>; // ids that can't be picked again
  createLabel: (name: string) => string;
  onPick: (item: T) => Promise<string>; // these return a message
  onCreate: (name: string) => Promise<string>;
};

/** A box with a dropdown of every item, to pick one or create one. Typing
 * filters the list, and scrolling loads more.
 *
 * Enter picks the exact match or creates what was typed, checking with the
 * server first, so it doesn't depend on which results have arrived. Other
 * items are picked only with the arrow keys or a click. */
export default function Finder<T extends Item>(props: Props<T>) {
  const { label, placeholder, maxLength, search, nameOf, describe, used } = props;
  const [typed, setTyped] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState<number | null>(null); // null is the first option
  const [message, setMessage] = useState("");
  const { busy, error, run } = useAction();
  const listId = useId();
  const box = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);

  const name = normalize(typed);
  const settled = useDebounced(name);
  const results = useSearchPages((offset) => search(settled, offset), [settled]);
  // Until new results arrive, the old ones are narrowed to what's typed now.
  const found = results.items.filter((item) => normalize(nameOf(item)).includes(name));
  const exact = name ? found.find((item) => normalize(nameOf(item)) === name) : undefined;
  const similar = found.filter((item) => item !== exact);
  const pickable = similar.filter((item) => !used.has(item.id));
  const shown = open;
  const listStatus = results.loading
    ? "Loading…"
    : found.length === 0 && !name
      ? "Nothing here yet."
      : results.total !== null && results.items.length < results.total
        ? `Showing ${results.items.length} of ${results.total}. Scroll for more.`
        : "";
  const optionId = (id: number | null) => `${listId}-${id ?? "first"}`;

  function change(text: string) {
    setTyped(text);
    setActive(null);
    setOpen(true);
    setMessage("");
    if (list.current) list.current.scrollTop = 0;
  }

  function start(action: () => Promise<string>) {
    if (busy) return;
    const before = typed;
    change("");
    setOpen(false); // so the result shows; typing opens the list again
    void run(async () => {
      try {
        setMessage(await action());
        // On a phone, put the keyboard away so the result can be seen
        if (window.matchMedia("(pointer: coarse)").matches) box.current?.blur();
      } catch (e) {
        setTyped((now) => now || before);
        throw e;
      }
    });
    box.current?.focus();
  }

  const pick = (item: T) =>
    used.has(item.id)
      ? Promise.resolve(`${nameOf(item).toUpperCase()} is already here.`)
      : props.onPick(item);

  function submitTyped() {
    start(async () => {
      const { items } = await search(name, 0);
      const match = items.find((item) => normalize(nameOf(item)) === name);
      return match ? pick(match) : props.onCreate(name);
    });
  }

  function submitActive() {
    if (active === null) return submitTyped();
    const item = pickable.find((item) => item.id === active);
    if (item) start(() => pick(item));
    else setActive(null);
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter") {
      event.preventDefault();
      if (name || active !== null) submitActive();
    } else if (event.key === "Escape") {
      event.preventDefault(); // which would clear a search box
      setOpen(false);
      setActive(null);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
      // With nothing typed there's no first option, and null highlights nothing
      const ids = [null, ...pickable.map((item) => item.id)];
      const step = event.key === "ArrowDown" ? 1 : -1;
      const next = ids[(ids.indexOf(active) + step + ids.length) % ids.length];
      setActive(next);
      if (next !== null && next === ids[ids.length - 1]) results.more();
      document.getElementById(optionId(next))?.scrollIntoView({ block: "nearest" });
    }
  }

  function onScroll() {
    const el = list.current;
    if (el && el.scrollTop + el.clientHeight > el.scrollHeight - LOAD_MORE_WITHIN) results.more();
  }

  function option(id: number | null, disabled: boolean, choose: () => void, content: ReactNode) {
    const isActive = id === active;
    return (
      <li
        key={id ?? "first"}
        id={optionId(id)}
        role="option"
        aria-selected={isActive}
        aria-disabled={disabled}
        onMouseDown={(e) => e.preventDefault()} // keeps focus in the box
        onClick={disabled ? undefined : choose}
        className={`px-3 py-2 wrap-anywhere ${
          disabled
            ? "opacity-60"
            : isActive
              ? "cursor-pointer bg-teal-100 dark:bg-teal-900"
              : "cursor-pointer hover:bg-stone-100 dark:hover:bg-stone-800"
        }`}
      >
        {content}
      </li>
    );
  }

  const row = (item: T) => (
    <>
      <span className="font-medium uppercase">{nameOf(item)}</span>
      <span className={`block ${mutedClass}`}>
        {used.has(item.id) ? "Already added" : describe(item)}
      </span>
    </>
  );

  return (
    <div className="grid gap-2">
      <div className="relative">
        <Field label={label}>
          <input
            ref={box}
            role="combobox"
            aria-expanded={shown}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={
              shown && (name || active !== null) ? optionId(active) : undefined
            }
            autoComplete="off"
            maxLength={maxLength}
            placeholder={placeholder}
            className={`${inputClass} uppercase placeholder:normal-case`}
            value={typed}
            onChange={(e) => change(e.target.value)}
            onFocus={() => setOpen(true)}
            onBlur={() => setOpen(false)}
            onKeyDown={onKeyDown}
          />
        </Field>
        <ul
          ref={list}
          id={listId}
          role="listbox"
          aria-label={label}
          hidden={!shown}
          onScroll={onScroll}
          className="absolute inset-x-0 top-full z-10 mt-1 max-h-96 overflow-y-auto rounded-md border border-stone-400 bg-white shadow-lg dark:border-stone-600 dark:bg-stone-900"
        >
          {name &&
            option(
              null,
              busy,
              submitTyped,
              exact ? row(exact) : props.createLabel(name.toUpperCase()),
            )}
          {similar.map((item) =>
            option(item.id, busy || used.has(item.id), () => start(() => pick(item)), row(item)),
          )}
          {listStatus && (
            <li role="none" className={`px-3 py-2 ${mutedClass}`}>
              {listStatus}
            </li>
          )}
        </ul>
      </div>
      {(error || results.error) && <Alert>{error || results.error}</Alert>}
      <p role="status" className={`min-h-5 ${mutedClass}`}>
        {busy ? "Saving…" : message}
      </p>
    </div>
  );
}
