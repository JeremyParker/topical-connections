import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import type { Topic } from "../api";
import { Alert, Button, Card, categorySurface, Chip, linkClass, WordChip } from "../ui";
import { MAX_CATEGORY_LENGTH, studio, WORDS_PER_GROUP } from "./api";
import CategoryForm, { DifficultyBadge } from "./CategoryForm";
import { useLoad } from "./hooks";
import ListControls, { useListParams } from "./ListControls";

const FILTERS = {
  needs_words: "Needs more words",
  topical: "Topical",
  not_topical: "Not topical",
};

export default function CategoryList({ topic }: { topic: Topic }) {
  const list = useListParams();
  const { search, only, offset } = list;
  const { data, error } = useLoad(
    () => studio.categories({ search, only, offset }),
    [search, only, offset],
  );

  return (
    <>
      <h1>Categories</h1>
      <ListControls
        {...list}
        label="Find or create a category"
        placeholder="Type a category name"
        maxLength={MAX_CATEGORY_LENGTH}
        filters={FILTERS}
        total={data?.total}
        create={(name) => <CreateCategory key={name} name={name} topic={topic} />}
      >
        {error && <Alert>{error}</Alert>}
        <ul className="grid grid-cols-1 gap-3">
          {data?.items.map((c) => (
            <li key={c.id}>
              <div className={`grid gap-2 rounded-lg p-4 ${categorySurface(c.difficulty)}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    to={`/studio/categories/${c.id}`}
                    className={`min-w-0 font-semibold wrap-anywhere uppercase ${linkClass}`}
                  >
                    {c.name}
                  </Link>
                  <DifficultyBadge difficulty={c.difficulty} />
                  {c.is_topical && <Chip>Topical</Chip>}
                  {c.word_count < WORDS_PER_GROUP && <Chip tone="alert">Needs more words</Chip>}
                </div>
                {c.notes && <p className="text-sm wrap-anywhere text-white/80">{c.notes}</p>}
                <div className="flex flex-wrap gap-1">
                  {c.words.map((word) => (
                    <WordChip key={word}>{word}</WordChip>
                  ))}
                  {c.words.length === 0 && (
                    <span className="text-sm text-white/80">No words yet</span>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      </ListControls>
    </>
  );
}

/** Offers to create the category, unless it exists. The list can't tell us
 * that, as its filter may be hiding it. */
function CreateCategory({ name, topic }: { name: string; topic: Topic }) {
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const { data } = useLoad(() => studio.categories({ search: name }), [name]);
  if (!data || data.items.some((c) => c.name === name)) return null;

  if (!creating) {
    return (
      <div>
        <Button variant="primary" onClick={() => setCreating(true)}>
          Create category “{name.toUpperCase()}”
        </Button>
      </div>
    );
  }
  return (
    <Card>
      <CategoryForm
        topic={topic}
        initial={{ name, notes: null, difficulty: 1, is_topical: false }}
        submitLabel="Create category"
        onSubmit={async (fields) => {
          const { id } = await studio.createCategory(fields);
          navigate(`/studio/categories/${id}`);
        }}
      />
    </Card>
  );
}
