import { Link } from "react-router-dom";
import { Alert, Card, linkClass } from "../ui";
import { studio } from "./api";
import { useLoad } from "./hooks";

export default function Overview() {
  const { data, error } = useLoad(studio.summary, []);
  const { data: suggestions } = useLoad(studio.suggestions, []);
  if (!data) return error ? <Alert>{error}</Alert> : <p>Loading…</p>;
  return (
    <>
      <h1>Studio</h1>
      <p>
        {data.words} words, {data.categories} categories and {data.links} links between them.
      </p>
      <ul className="list-disc space-y-1 pl-5">
        <li>{data.usable_categories} categories have at least 4 words, so games can use them.</li>
        <li>
          <Link className={linkClass} to="/studio/categories?only=needs_words">
            {data.categories_needing_words} categories need more words
          </Link>
        </li>
        <li>
          <Link className={linkClass} to="/studio/words?only=one_meaning">
            {data.words_with_one_meaning} words have only one meaning
          </Link>
        </li>
      </ul>
      <Suggested
        title="Categories that only need one more word"
        categories={suggestions?.almost_usable ?? []}
      />
      <Suggested
        title="Usable, but sharing no words with other usable categories"
        categories={suggestions?.isolated ?? []}
      />
      {data.categories === 0 && (
        <p>
          To begin,{" "}
          <Link className={linkClass} to="/studio/categories">
            create a category
          </Link>{" "}
          and add some words to it.
        </p>
      )}
    </>
  );
}

type SuggestedProps = { title: string; categories: { id: number; name: string }[] };

function Suggested({ title, categories }: SuggestedProps) {
  if (categories.length === 0) return null;
  return (
    <Card className="grid gap-2">
      <h2>{title}</h2>
      <ul className="list-disc space-y-1 pl-5">
        {categories.map((c) => (
          <li key={c.id}>
            <Link className={`${linkClass} uppercase`} to={`/studio/categories/${c.id}`}>
              {c.name}
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}
