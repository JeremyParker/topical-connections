import { useState } from "react";
import type { Topic } from "../api";
import { Button, Card } from "../ui";
import { MAX_CATEGORY_LENGTH, studio, type WordDetail } from "./api";
import CategoryForm from "./CategoryForm";
import Finder from "./Finder";

type Props = { word: WordDetail; topic: Topic; onAdded: (linkId: number) => Promise<unknown> };

export default function AddMeaning({ word, topic, onAdded }: Props) {
  const [creating, setCreating] = useState<string | null>(null);
  const [message, setMessage] = useState("");

  async function add(categoryId: number, name: string) {
    const { id } = await studio.createLink(word.id, categoryId);
    setCreating(null);
    await onAdded(id);
    return `Added to ${name.toUpperCase()}.`;
  }

  return (
    <section className="grid gap-4">
      <Finder
        label="Add to another category"
        placeholder="Type a category name"
        maxLength={MAX_CATEGORY_LENGTH}
        search={(search, offset) => studio.categories({ search, offset })}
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
