import { type FormEvent, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import type { Topic } from "../api";
import { Alert, Button, Card, Chip, Disclosure, Field, inputClass, linkClass } from "../ui";
import { MAX_CATEGORY_LENGTH, MAX_WORD_LENGTH, studio, type WordDetail } from "./api";
import CategoryForm from "./CategoryForm";
import Finder from "./Finder";
import { useAction, useLoad } from "./hooks";
import LinkEditor, { linkRowClass } from "./LinkEditor";

export default function WordPage({ id, topic }: { id: number; topic: Topic }) {
  const { data, error, reload } = useLoad(() => studio.word(id), [id]);
  if (!data) return error ? <Alert>{error}</Alert> : <p>Loading…</p>;
  return (
    <>
      <h1 className="uppercase">{data.text}</h1>
      {error && <Alert>{error}</Alert>}
      <p>{data.is_topical ? "Topical" : "Not topical"}, based on its categories.</p>
      {data.categories.length > 0 && (
        <Card className="py-1">
          <ul>
            {data.categories.map((c) => (
              <li key={c.link_id} className={linkRowClass}>
                <div className="flex min-w-0 flex-wrap items-center gap-2 py-2">
                  <Link
                    to={`/studio/categories/${c.category_id}`}
                    className={`min-w-0 wrap-anywhere uppercase ${linkClass}`}
                  >
                    {c.name}
                  </Link>
                  {c.is_topical && <Chip>Topical</Chip>}
                </div>
                <LinkEditor
                  linkId={c.link_id}
                  name={c.name}
                  fields={c}
                  inherited={c.difficulty}
                  onChange={reload}
                />
              </li>
            ))}
          </ul>
        </Card>
      )}
      <AddMeaning word={data} topic={topic} onAdded={reload} />
      <EditWord word={data} onSaved={reload} />
    </>
  );
}

type AddMeaningProps = { word: WordDetail; topic: Topic; onAdded: () => Promise<unknown> };

function AddMeaning({ word, topic, onAdded }: AddMeaningProps) {
  const [creating, setCreating] = useState<string | null>(null);
  const [message, setMessage] = useState("");

  async function add(categoryId: number, name: string) {
    await studio.createLink(word.id, categoryId);
    setCreating(null);
    await onAdded();
    return `Added to ${name.toUpperCase()}.`;
  }

  return (
    <section className="grid gap-4">
      <Finder
        label="Add to another category"
        placeholder="Type a category name"
        maxLength={MAX_CATEGORY_LENGTH}
        search={async (search) => (await studio.categories({ search })).items}
        nameOf={(c) => c.name}
        describe={(c) => <span className="uppercase">{c.words.join(", ") || "No words yet"}</span>}
        used={new Set(word.categories.map((c) => c.category_id))}
        createLabel={(name) => `Create category “${name}”…`}
        onPick={(c) => {
          setMessage("");
          return add(c.id, c.name);
        }}
        onCreate={async (name) => {
          setMessage("");
          setCreating(name);
          return "";
        }}
      />
      <p role="status">{message}</p>
      {creating !== null && (
        <Card className="grid gap-4">
          <CategoryForm
            key={creating}
            topic={topic}
            initial={{ name: creating, notes: null, difficulty: 1, is_topical: false }}
            submitLabel={`Create category and add ${word.text.toUpperCase()}`}
            onSubmit={async (fields) => {
              const { id } = await studio.createCategory(fields);
              setMessage(await add(id, fields.name));
            }}
          />
          <Button className="justify-self-start" onClick={() => setCreating(null)}>
            Cancel
          </Button>
        </Card>
      )}
    </section>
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
