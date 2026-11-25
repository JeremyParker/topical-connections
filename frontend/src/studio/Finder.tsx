import { type KeyboardEvent, type ReactNode, useId, useRef, useState } from "react";
import { Alert, Field, inputClass, mutedClass } from "../ui";
import { useAction, useDebounced, useLoad } from "./hooks";
import { normalize } from "./names";

const MAX_SHOWN = 8;

type Item = { id: number };
type Props<T extends Item> = {
  label: string;
  placeholder: string;
  maxLength: number;
  search: (text: string) => Promise<T[]>; // an exact match must come first
  nameOf: (item: T) => string;
  describe: (item: T) => ReactNode;
  used: Set<number>; // ids that can't be picked again
  createLabel: (name: string) => string;
  onPick: (item: T) => Promise<string>; // these return a message
  onCreate: (name: string) => Promise<string>;
};

/** A box that filters a dropdown while typing, to pick an item or create one.
 *
 * Enter picks the exact match or creates what was typed, checking with the
 * server first, so it doesn't depend on which results have arrived. Similar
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

  const name = normalize(typed);
  const settled = useDebounced(name);
  const { data, error: searchError } = useLoad(
    async () => (settled ? await search(settled) : []),
    [settled],
  );
  // Until new results arrive, the old ones are narrowed to what's typed now.
  const found = (data ?? []).filter((item) => normalize(nameOf(item)).includes(name));
  const exact = found.find((item) => normalize(nameOf(item)) === name);
  const similar = found.filter((item) => item !== exact).slice(0, MAX_SHOWN);
  const pickable = similar.filter((item) => !used.has(item.id));
  const shown = open && name !== "";
  const optionId = (id: number | null) => `${listId}-${id ?? "first"}`;

  function change(text: string) {
    setTyped(text);
    setActive(null);
    setOpen(true);
    setMessage("");
  }

  function start(action: () => Promise<string>) {
    if (busy) return;
    const before = typed;
    change("");
    void run(async () => {
      try {
        setMessage(await action());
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
      const match = (await search(name)).find((item) => normalize(nameOf(item)) === name);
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
      if (name) submitActive();
    } else if (event.key === "Escape") {
      event.preventDefault(); // which would clear a search box
      setOpen(false);
      setActive(null);
    } else if (name && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      event.preventDefault();
      setOpen(true);
      const ids = [null, ...pickable.map((item) => item.id)];
      const step = event.key === "ArrowDown" ? 1 : -1;
      const next = ids[(ids.indexOf(active) + step + ids.length) % ids.length];
      setActive(next);
      document.getElementById(optionId(next))?.scrollIntoView({ block: "nearest" });
    }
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
            aria-activedescendant={shown ? optionId(active) : undefined}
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
          id={listId}
          role="listbox"
          aria-label={label}
          hidden={!shown}
          className="absolute inset-x-0 top-full z-10 mt-1 max-h-80 overflow-y-auto rounded-md border border-stone-400 bg-white shadow-lg dark:border-stone-600 dark:bg-stone-900"
        >
          {option(
            null,
            busy,
            submitTyped,
            exact ? row(exact) : props.createLabel(name.toUpperCase()),
          )}
          {similar.map((item) =>
            option(item.id, busy || used.has(item.id), () => start(() => pick(item)), row(item)),
          )}
        </ul>
      </div>
      {(error || searchError) && <Alert>{error || searchError}</Alert>}
      <p role="status" className={`min-h-5 ${mutedClass}`}>
        {busy ? "Saving…" : message}
      </p>
    </div>
  );
}
