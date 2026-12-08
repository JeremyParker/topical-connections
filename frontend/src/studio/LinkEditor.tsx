import { useState } from "react";
import { Alert, Button, inputClass } from "../ui";
import { type LinkFields, studio } from "./api";
import { DifficultySelect } from "./CategoryForm";
import { useAction } from "./hooks";

type Props = {
  linkId: number;
  name: string; // what the link leads to, for screen readers
  fields: LinkFields;
  inherited: number;
  onChange: () => Promise<unknown>;
};

/** The controls of a list row, for editing one word's membership of one category. */
export default function LinkEditor({ linkId, name, fields, inherited, onChange }: Props) {
  const saved = fields.example_sentence ?? "";
  const [example, setExample] = useState(saved);
  const { busy, error, run } = useAction();

  const save = (action: Promise<unknown>) => run(() => action.then(onChange));

  return (
    <>
      <div>
        <DifficultySelect
          label={`Difficulty of ${name}`}
          value={fields.difficulty_override}
          inherited={inherited}
          onChange={(value) => save(studio.updateLink(linkId, { difficulty_override: value }))}
        />
      </div>
      <div>
        <input
          className={inputClass}
          aria-label={`Example sentence for ${name}`}
          placeholder="Example sentence (optional)"
          maxLength={2000}
          value={example}
          onChange={(e) => setExample(e.target.value)}
          onBlur={() => {
            if (example !== saved) {
              void save(studio.updateLink(linkId, { example_sentence: example || null }));
            }
          }}
        />
        {error && <Alert>{error}</Alert>}
      </div>
      <div>
        <Button
          disabled={busy}
          aria-label={`Remove ${name}`}
          onClick={() => save(studio.deleteLink(linkId))}
        >
          Remove
        </Button>
      </div>
    </>
  );
}

export const linkRowClass =
  "grid items-start gap-2 border-t border-stone-300 py-3 first:border-t-0 sm:grid-cols-[1fr_10rem_1fr_auto] sm:gap-4 dark:border-stone-700";
