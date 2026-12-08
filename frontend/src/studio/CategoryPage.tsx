import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import type { Topic } from "../api";
import { Alert, Button, Card, Chip, Disclosure, linkClass, mutedClass } from "../ui";
import AddWords from "./AddWords";
import { MAX_WORD_LENGTH, studio, WORDS_PER_GROUP } from "./api";
import CategoryForm, { DifficultyBadge } from "./CategoryForm";
import Finder from "./Finder";
import { useAction, useLoad } from "./hooks";
import LinkEditor, { linkRowClass } from "./LinkEditor";

export default function CategoryPage({ id, topic }: { id: number; topic: Topic }) {
  const navigate = useNavigate();
  const { data, error, reload } = useLoad(() => studio.category(id), [id]);
  const [saved, setSaved] = useState(false);
  const remove = useAction();

  if (!data) return error ? <Alert>{error}</Alert> : <p>Loading…</p>;

  function confirmDelete() {
    if (
      !window.confirm(`Delete the category “${data!.name.toUpperCase()}”? Its words will be kept.`)
    )
      return;
    void remove.run(async () => {
      await studio.deleteCategory(id);
      navigate("/studio/categories");
    });
  }

  async function addWord(text: string) {
    const result = await studio.addWords(id, [text]);
    const shown = text.toUpperCase();
    if (result.invalid.length > 0) throw new Error(`“${shown}” is too long or invalid.`);
    await reload();
    return result.already_there.length > 0 ? `${shown} is already here.` : `Added ${shown}.`;
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="min-w-0 uppercase">{data.name}</h1>
        <DifficultyBadge difficulty={data.difficulty} />
        {data.is_topical && <Chip>Topical</Chip>}
      </div>
      {error && <Alert>{error}</Alert>}
      {data.notes && <p className={`wrap-anywhere ${mutedClass}`}>{data.notes}</p>}
      <p>
        {data.word_count} {data.word_count === 1 ? "word" : "words"}.
        {data.word_count < WORDS_PER_GROUP && " A category needs at least 4 to be used in a game."}
        {data.word_count === WORDS_PER_GROUP && " One more would let games vary."}
      </p>
      <Finder
        label="Add a word"
        placeholder="Type a word or phrase, then Enter"
        maxLength={MAX_WORD_LENGTH}
        search={async (search) => (await studio.words({ search })).items}
        nameOf={(w) => w.text}
        describe={(w) => (
          <span className="uppercase">
            {w.categories.map((c) => c.name).join(", ") || "In no categories"}
          </span>
        )}
        used={new Set(data.words.map((w) => w.word_id))}
        createLabel={(name) => `Create “${name}” and add it`}
        onPick={(w) => addWord(w.text)}
        onCreate={addWord}
      />
      <Disclosure label="Paste many words">
        <AddWords categoryId={id} existing={data.words.map((w) => w.text)} onAdded={reload} />
      </Disclosure>
      {data.words.length > 0 && (
        <Card className="py-1">
          <ul>
            {data.words.map((w) => (
              <li key={w.link_id} className={linkRowClass}>
                <div className="min-w-0 py-2 wrap-anywhere">
                  <Link to={`/studio/words/${w.word_id}`} className={`uppercase ${linkClass}`}>
                    {w.text}
                  </Link>
                  <span className={`block ${mutedClass}`}>
                    {w.meanings} {w.meanings === 1 ? "meaning" : "meanings"}
                  </span>
                </div>
                <LinkEditor
                  linkId={w.link_id}
                  name={w.text}
                  fields={w}
                  inherited={data.difficulty}
                  onChange={reload}
                />
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Disclosure label="Edit category">
        <CategoryForm
          topic={topic}
          initial={data}
          submitLabel="Save category"
          onSubmit={async (fields) => {
            setSaved(false);
            await studio.updateCategory(id, fields);
            await reload();
            setSaved(true);
          }}
        />
        <p role="status">{saved && "Saved."}</p>
        {remove.error && <Alert>{remove.error}</Alert>}
        <Button
          variant="danger"
          className="justify-self-start"
          disabled={remove.busy}
          onClick={confirmDelete}
        >
          Delete category
        </Button>
      </Disclosure>
    </>
  );
}
