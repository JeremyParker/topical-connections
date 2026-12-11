import { Link, useNavigate } from "react-router-dom";
import { Alert, Button, CategoryChip, Chip, linkClass, wordSurface } from "../ui";
import { MAX_WORD_LENGTH, studio } from "./api";
import { useAction, useLoad } from "./hooks";
import ListControls, { useListParams } from "./ListControls";

export default function WordList() {
  const list = useListParams();
  const { search, only, offset } = list;
  const { data, error } = useLoad(
    () => studio.words({ search, only, offset }),
    [search, only, offset],
  );

  return (
    <>
      <h1>Words</h1>
      <ListControls
        {...list}
        label="Find or create a word"
        placeholder="Type a word or phrase"
        maxLength={MAX_WORD_LENGTH}
        filters={{ one_meaning: "Only one meaning" }}
        total={data?.total}
        create={(name) => <CreateWord key={name} name={name} />}
      >
        {error && <Alert>{error}</Alert>}
        <ul className="grid gap-2 sm:grid-cols-2">
          {data?.items.map((w) => (
            <li key={w.id} className="min-w-0">
              <div
                className={`flex h-full flex-wrap content-start items-center gap-2 rounded-lg p-4 ${wordSurface}`}
              >
                <Link
                  to={`/studio/words/${w.id}`}
                  className={`min-w-0 font-semibold wrap-anywhere uppercase ${linkClass}`}
                >
                  {w.text}
                </Link>
                {w.categories.map((c) => (
                  <CategoryChip key={c.id} difficulty={c.difficulty}>
                    {c.name}
                  </CategoryChip>
                ))}
                {w.categories.length === 0 && <Chip tone="alert">In no categories</Chip>}
              </div>
            </li>
          ))}
        </ul>
      </ListControls>
    </>
  );
}

/** Offers to create the word, unless it exists. */
function CreateWord({ name }: { name: string }) {
  const navigate = useNavigate();
  const { data } = useLoad(() => studio.words({ search: name }), [name]);
  const { busy, error, run } = useAction();
  if (!data || data.items.some((w) => w.text === name)) return null;

  return (
    <div>
      {error && <Alert>{error}</Alert>}
      <Button
        variant="primary"
        disabled={busy}
        onClick={() =>
          run(async () => {
            const { id } = await studio.createWord(name);
            navigate(`/studio/words/${id}`);
          })
        }
      >
        Create word “{name.toUpperCase()}”
      </Button>
    </div>
  );
}
