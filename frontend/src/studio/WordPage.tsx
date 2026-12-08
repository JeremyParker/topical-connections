import { type FormEvent, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import type { Topic } from "../api";
import { Alert, Button, Chip, Disclosure, Field, inputClass, linkClass } from "../ui";
import AddMeaning from "./AddMeaning";
import { MAX_CATEGORY_LENGTH, MAX_WORD_LENGTH, studio, type WordDetail } from "./api";
import { useAction, useLoad } from "./hooks";
import LinkList from "./LinkList";

export default function WordPage({ id, topic }: { id: number; topic: Topic }) {
  const { data, error, reload } = useLoad(() => studio.word(id), [id]);
  const [added, setAdded] = useState<{ linkId: number } | null>(null);
  if (!data) return error ? <Alert>{error}</Alert> : <p>Loading…</p>;
  return (
    <>
      <h1 className="uppercase">{data.text}</h1>
      {error && <Alert>{error}</Alert>}
      <p>{data.is_topical ? "Topical" : "Not topical"}, based on its categories.</p>
      <AddMeaning
        word={data}
        topic={topic}
        onAdded={async (linkId) => {
          await reload();
          setAdded({ linkId });
        }}
      />
      <LinkList
        added={added}
        onChange={reload}
        rows={data.categories.map((c) => ({
          linkId: c.link_id,
          name: c.name,
          fields: c,
          inherited: c.difficulty,
          rename: {
            label: "Category",
            maxLength: MAX_CATEGORY_LENGTH,
            save: (name) => studio.updateCategory(c.category_id, { name }),
          },
          title: (
            <span className="flex flex-wrap items-center gap-2">
              <Link
                to={`/studio/categories/${c.category_id}`}
                className={`min-w-0 wrap-anywhere uppercase ${linkClass}`}
              >
                {c.name}
              </Link>
              {c.is_topical && <Chip>Topical</Chip>}
            </span>
          ),
        }))}
      />
      <EditWord word={data} onSaved={reload} />
    </>
  );
}

function EditWord({ word, onSaved }: { word: WordDetail; onSaved: () => Promise<unknown> }) {
  const navigate = useNavigate();
  const [text, setText] = useState(word.text);
  const { busy, error, run } = useAction();

  function submit(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      await studio.updateWord(word.id, text);
      await onSaved();
    });
  }

  function confirmDelete() {
    if (!window.confirm(`Delete “${word.text.toUpperCase()}” from every category?`)) return;
    void run(async () => {
      await studio.deleteWord(word.id);
      navigate("/studio/words");
    });
  }

  return (
    <Disclosure label="Edit word">
      <form onSubmit={submit} className="grid gap-4">
        <Field label="Word or phrase">
          <input
            className={`${inputClass} uppercase`}
            required
            maxLength={MAX_WORD_LENGTH}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </Field>
        {error && <Alert>{error}</Alert>}
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" disabled={busy}>
            Save word
          </Button>
          <Button variant="danger" type="button" disabled={busy} onClick={confirmDelete}>
            Delete word
          </Button>
        </div>
      </form>
    </Disclosure>
  );
}
