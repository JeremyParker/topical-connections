import { type FormEvent, useState } from "react";
import type { Topic } from "../api";
import { Alert, Button, CATEGORY_TEXT, Chip, Field, inputClass } from "../ui";
import { type CategoryFields, DIFFICULTIES, MAX_CATEGORY_LENGTH } from "./api";
import { useAction } from "./hooks";

type Props = {
  topic: Topic;
  initial?: CategoryFields;
  submitLabel: string;
  onSubmit: (fields: CategoryFields) => Promise<unknown>;
  onCategory?: boolean; // shown on a category surface
};

export default function CategoryForm({
  topic,
  initial,
  submitLabel,
  onSubmit,
  onCategory = false,
}: Props) {
  const [name, setName] = useState(initial?.name ?? "");
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [difficulty, setDifficulty] = useState(initial?.difficulty ?? 1);
  const [isTopical, setIsTopical] = useState(initial?.is_topical ?? true);
  const { busy, error, run } = useAction();

  function submit(event: FormEvent) {
    event.preventDefault();
    void run(() => onSubmit({ name, notes: notes || null, difficulty, is_topical: isTopical }));
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      <Field label="Category name">
        <input
          required
          maxLength={MAX_CATEGORY_LENGTH}
          className={`${inputClass} uppercase`}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      <div className="flex flex-wrap items-end gap-4">
        <Field label="Difficulty">
          <DifficultySelect value={difficulty} onChange={(value) => setDifficulty(value ?? 1)} />
        </Field>
        <label className="flex items-center gap-2 py-2">
          <input
            type="checkbox"
            className="size-4 accent-accent"
            checked={isTopical}
            onChange={(e) => setIsTopical(e.target.checked)}
          />
          {topic.topical_label}
        </label>
      </div>
      <Field label="Notes for contributors">
        <textarea
          className={inputClass}
          rows={2}
          maxLength={2000}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </Field>
      {error && <Alert className={onCategory ? ALERT_ON_CATEGORY : undefined}>{error}</Alert>}
      <Button
        variant={onCategory ? "inverse" : "primary"}
        disabled={busy}
        className={`justify-self-start ${onCategory ? CATEGORY_TEXT[initial?.difficulty ?? 0] : ""}`}
      >
        {submitLabel}
      </Button>
    </form>
  );
}

type SelectProps = {
  value: number | null;
  onChange: (value: number | null) => void;
  inherited?: number; // offers "same as the category" when given
  label?: string;
};

export function DifficultySelect({ value, onChange, inherited, label }: SelectProps) {
  return (
    <select
      className={inputClass}
      aria-label={label}
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}
    >
      {inherited !== undefined && <option value="">Same ({DIFFICULTIES[inherited]})</option>}
      {DIFFICULTIES.map((text, i) => (
        <option key={text} value={i}>
          {text}
        </option>
      ))}
    </select>
  );
}

export const ALERT_ON_CATEGORY = "font-semibold text-white";

const TONES = ["plain", "accent", "warning", "alert"] as const;

export function DifficultyBadge({ difficulty }: { difficulty: number }) {
  return <Chip tone={TONES[difficulty]}>{DIFFICULTIES[difficulty]}</Chip>;
}
