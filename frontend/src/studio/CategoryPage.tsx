import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import type { Topic } from "../api";
import { Alert, Button, categorySurface, Chip, Disclosure, linkClass } from "../ui";
import { MAX_WORD_LENGTH, studio, WORDS_PER_GROUP } from "./api";
import CategoryForm, { ALERT_ON_CATEGORY, DifficultyBadge } from "./CategoryForm";
import Finder from "./Finder";
import { useAction, useLoad } from "./hooks";
import LinkList from "./LinkList";

export default function CategoryPage({ id, topic }: { id: number; topic: Topic }) {
  const navigate = useNavigate();
  const { data, error, reload } = useLoad(() => studio.category(id), [id]);
  const [saved, setSaved] = useState(false);
  const [added, setAdded] = useState<{ linkId: number } | null>(null);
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
    const { id: wordId, result } = await studio.addWord(id, text);
    const shown = text.toUpperCase();
    const fresh = await reload();
    const link = fresh?.words.find((w) => w.word_id === wordId);
    if (link) setAdded({ linkId: link.link_id });
    return result === "already_there" ? `${shown} is already here.` : `Added ${shown}.`;
  }

  return (
    <>
      <section className={`grid gap-3 rounded-lg p-4 ${categorySurface(data.difficulty)}`}>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="min-w-0 uppercase">{data.name}</h1>
          <DifficultyBadge difficulty={data.difficulty} />
          {data.is_topical && <Chip>Topical</Chip>}
        </div>
        {data.notes && <p className="text-sm wrap-anywhere text-white/80">{data.notes}</p>}
        <p>
          {data.word_count} {data.word_count === 1 ? "word" : "words"}.
          {data.word_count < WORDS_PER_GROUP &&
            " A category needs at least 4 to be used in a game."}
          {data.word_count === WORDS_PER_GROUP && " One more would let games vary."}
        </p>
        <Disclosure label="Edit category" summaryClass="text-white underline underline-offset-2">
          <CategoryForm
            topic={topic}
            initial={data}
            submitLabel="Save category"
            onCategory
            onSubmit={async (fields) => {
              setSaved(false);
              await studio.updateCategory(id, fields);
              await reload();
              setSaved(true);
            }}
          />
          <p role="status">{saved && "Saved."}</p>
          {remove.error && <Alert className={ALERT_ON_CATEGORY}>{remove.error}</Alert>}
          <Button
            variant="inverseDanger"
            className="justify-self-start"
            disabled={remove.busy}
            onClick={confirmDelete}
          >
            Delete category
          </Button>
        </Disclosure>
      </section>
      {error && <Alert>{error}</Alert>}
      <Finder
        label="Add a word"
        placeholder="Type a word or phrase, then Enter"
        maxLength={MAX_WORD_LENGTH}
        search={(search, offset) => studio.words({ search, offset })}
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
      <LinkList
        added={added}
        onChange={reload}
        rows={data.words.map((w) => ({
          linkId: w.link_id,
          name: w.text,
          fields: w,
          inherited: data.difficulty,
          rename: {
            label: "Word",
            maxLength: MAX_WORD_LENGTH,
            save: (text) => studio.updateWord(w.word_id, text),
          },
          title: (
            <span>
              <Link to={`/studio/words/${w.word_id}`} className={`uppercase ${linkClass}`}>
                {w.text}
              </Link>
              <span className="ml-2 text-sm text-stone-800">
                {w.meanings} {w.meanings === 1 ? "meaning" : "meanings"}
              </span>
            </span>
          ),
        }))}
      />
    </>
  );
}
