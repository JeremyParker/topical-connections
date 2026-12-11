import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";
import {
  Alert,
  Button,
  CheckIcon,
  connectionSurface,
  Field,
  inputClass,
  PencilIcon,
  XIcon,
} from "../ui";
import { DIFFICULTIES, type LinkFields, studio } from "./api";
import { DifficultyBadge, DifficultySelect } from "./CategoryForm";
import { normalize } from "./names";

type LinkRow = {
  linkId: number;
  name: string; // the word or category the row is about
  title: ReactNode;
  fields: LinkFields;
  inherited: number; // the category's difficulty
  rename: {
    label: string; // e.g. "Word"
    maxLength: number;
    save: (name: string) => Promise<unknown>;
  };
};

type Props = {
  rows: LinkRow[];
  added: { linkId: number } | null; // a new object for each add, even of the same link
  onChange: () => Promise<unknown>;
};

type Draft = LinkFields & { name: string };

const rowClass = "grid items-start gap-2 rounded-lg p-4";

/** Connections, read-only except for the one being edited. Edits are a draft
 * until Done, and opening another row, or adding one, saves them first. The
 * row just added goes at the top, open. Each row has the color it would have
 * in a game, and an edited row previews its new difficulty. */
export default function LinkList({ rows, added, onChange }: Props) {
  const [editing, setEditing] = useState<number | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null); // null: unchanged
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const rowEls = useRef(new Map<number, HTMLLIElement>());
  const pencils = useRef(new Map<number, HTMLButtonElement>());
  const focusNext = useRef<{ linkId: number; on: "pencil" | "field" } | null>(null);

  const current = rows.find((r) => r.linkId === editing);
  const values: Draft | undefined = draft ?? (current && { ...current.fields, name: current.name });
  const renamed = !!current && !!draft && normalize(draft.name) !== normalize(current.name);

  function changes(): Partial<LinkFields> {
    if (!current || !draft) return {};
    const out: Partial<LinkFields> = {};
    if (draft.difficulty_override !== current.fields.difficulty_override) {
      out.difficulty_override = draft.difficulty_override;
    }
    const example = draft.example_sentence?.trim() || null;
    if (example !== (current.fields.example_sentence ?? null)) out.example_sentence = example;
    return out;
  }

  /** Saves the open row if it changed, and says whether it's safe to move on. */
  async function saveOpen(): Promise<boolean> {
    const fields = changes();
    if (editing === null || !current || (!renamed && Object.keys(fields).length === 0)) {
      return true;
    }
    if (renamed && !normalize(draft!.name)) {
      setError(`Please enter a name, or Cancel.`);
      return false;
    }
    setBusy(true);
    setError("");
    try {
      if (renamed) await current.rename.save(draft!.name);
      if (Object.keys(fields).length > 0) await studio.updateLink(editing, fields);
      await onChange();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function open(linkId: number, focus: boolean) {
    if (busy || linkId === editing || !(await saveOpen())) return;
    setEditing(linkId);
    setDraft(null);
    setError("");
    if (focus) focusNext.current = { linkId, on: "field" };
  }

  function close() {
    if (editing !== null) focusNext.current = { linkId: editing, on: "pencil" };
    setEditing(null);
    setDraft(null);
    setError("");
  }

  async function done() {
    if (await saveOpen()) close();
  }

  async function remove() {
    if (editing === null) return;
    setBusy(true);
    setError("");
    try {
      await studio.deleteLink(editing);
      setEditing(null);
      setDraft(null);
      await onChange();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!added) return;
    void open(added.linkId, false);
    rowEls.current.get(added.linkId)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    // Only for a new add. open() uses this render's rows, which include it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [added]);

  useEffect(() => {
    const target = focusNext.current;
    if (!target) return;
    focusNext.current = null;
    if (target.on === "pencil") pencils.current.get(target.linkId)?.focus();
    else rowEls.current.get(target.linkId)?.querySelector("input")?.focus();
  });

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      close();
    }
  }

  function onEnter(event: KeyboardEvent) {
    if (event.key === "Enter" && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void done();
    }
  }

  const first = added && rows.find((r) => r.linkId === added.linkId);
  const ordered = first ? [first, ...rows.filter((r) => r !== first)] : rows;
  if (ordered.length === 0) return null;

  return (
    <div className="grid gap-2">
      <ul className="grid gap-2">
        {ordered.map((row) => {
          const isOpen = row.linkId === editing && values;
          const difficulty = (isOpen ? values : row.fields).difficulty_override ?? row.inherited;
          return (
            <li
              key={row.linkId}
              ref={(el) => {
                if (el) rowEls.current.set(row.linkId, el);
                else rowEls.current.delete(row.linkId);
              }}
              className={`${rowClass} ${connectionSurface(difficulty)} ${
                row === first ? "ring-2 ring-accent ring-offset-2 dark:ring-accent-dark" : ""
              }`}
            >
              {isOpen ? (
                <div className="grid gap-3" onKeyDown={onKeyDown}>
                  <Field label={row.rename.label}>
                    <input
                      className={`${inputClass} uppercase`}
                      maxLength={row.rename.maxLength}
                      autoComplete="off"
                      value={values.name}
                      onChange={(e) => setDraft({ ...values, name: e.target.value })}
                      onKeyDown={onEnter}
                    />
                  </Field>
                  {renamed && (
                    <p className="text-sm text-stone-800">
                      This renames {row.name.toUpperCase()} everywhere it's used.
                    </p>
                  )}
                  <div className="grid gap-2 sm:grid-cols-[12rem_1fr]">
                    <DifficultySelect
                      label={`Difficulty of ${row.name}`}
                      value={values.difficulty_override}
                      inherited={row.inherited}
                      onChange={(value) => setDraft({ ...values, difficulty_override: value })}
                    />
                    <input
                      className={inputClass}
                      aria-label={`Example sentence for ${row.name}`}
                      placeholder="Example sentence (optional)"
                      maxLength={2000}
                      value={values.example_sentence ?? ""}
                      onChange={(e) => setDraft({ ...values, example_sentence: e.target.value })}
                      onKeyDown={onEnter}
                    />
                  </div>
                  {error && <Alert className="font-semibold text-red-900">{error}</Alert>}
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="onColor"
                      className="flex items-center gap-1"
                      disabled={busy}
                      onClick={() => void done()}
                    >
                      <CheckIcon /> Done
                    </Button>
                    <Button
                      variant="onColor"
                      className="flex items-center gap-1"
                      disabled={busy}
                      onClick={close}
                    >
                      <XIcon /> Cancel
                    </Button>
                    <Button
                      variant="onColorDanger"
                      className="ml-auto"
                      disabled={busy}
                      aria-label={`Remove ${row.name}`}
                      onClick={() => void remove()}
                    >
                      Remove
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-[1fr_auto] items-start gap-2">
                  <div className="grid min-w-0 gap-1 wrap-anywhere">
                    {row.title}
                    <Difficulty fields={row.fields} inherited={row.inherited} />
                    {row.fields.example_sentence && (
                      <p className="line-clamp-2 italic">“{row.fields.example_sentence}”</p>
                    )}
                  </div>
                  <Button
                    ref={(el) => {
                      if (el) pencils.current.set(row.linkId, el);
                      else pencils.current.delete(row.linkId);
                    }}
                    variant="onColor"
                    className="flex size-10.5 items-center justify-center p-0"
                    aria-label={`Edit ${row.name}`}
                    disabled={busy}
                    onClick={() => void open(row.linkId, true)}
                  >
                    <PencilIcon />
                  </Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {editing === null && error && <Alert>{error}</Alert>}
    </div>
  );
}

function Difficulty({ fields, inherited }: { fields: LinkFields; inherited: number }) {
  if (fields.difficulty_override === null) {
    return (
      <span className="text-sm text-stone-800">Category default ({DIFFICULTIES[inherited]})</span>
    );
  }
  return (
    <span className="flex flex-wrap items-center gap-2">
      <DifficultyBadge difficulty={fields.difficulty_override} />
      <span className="text-sm text-stone-800">overridden</span>
    </span>
  );
}
