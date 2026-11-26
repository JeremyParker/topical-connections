import { useState } from "react";
import { Link } from "react-router-dom";
import type { Topic } from "../api";
import {
  Alert,
  Button,
  Card,
  Chip,
  Disclosure,
  Field,
  inputClass,
  linkClass,
  mutedClass,
} from "../ui";
import AddMeaning from "./AddMeaning";
import Answers from "./Answers";
import { type CandidateDetail, studio } from "./api";
import { DifficultyBadge } from "./CategoryForm";
import { useAction, useLoad } from "./hooks";

const RESULTS = { correct: "correct", one_away: "one away", wrong: "wrong" };

export default function ReviewPage({ id, topic }: { id: number; topic: Topic }) {
  const { data, error, reload } = useLoad(() => studio.candidate(id), [id]);
  const { busy, error: failed, run } = useAction();

  if (!data) return error ? <Alert>{error}</Alert> : <p>Loading…</p>;
  const act = (action: () => Promise<unknown>) =>
    run(async () => {
      try {
        await action();
      } finally {
        await reload(); // it may have changed even if the action was refused
      }
    });

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <h1>Game {id}</h1>
        {data.status !== "pending" && (
          <Chip tone={data.status === "approved" ? "accent" : "alert"}>{data.status}</Chip>
        )}
      </div>
      {(failed || error) && <Alert>{failed || error}</Alert>}
      {data.answers ? (
        <Finished
          data={data}
          answers={data.answers}
          topic={topic}
          busy={busy}
          act={act}
          reload={reload}
        />
      ) : (
        <Play data={data} busy={busy} act={act} />
      )}
      <p>
        <Link to="/studio/games" className={linkClass}>
          Back to games
        </Link>
      </p>
    </>
  );
}

type Act = (action: () => Promise<unknown>) => Promise<void>;

function Play({ data, busy, act }: { data: CandidateDetail; busy: boolean; act: Act }) {
  const [selected, setSelected] = useState<number[]>([]);
  const solved = new Set(data.solved.flatMap((g) => g.words.map((w) => w.word_id)));
  const last = data.guesses.at(-1);

  function toggle(id: number) {
    setSelected((old) =>
      old.includes(id) ? old.filter((x) => x !== id) : old.length < 4 ? [...old, id] : old,
    );
  }

  function submit() {
    void act(async () => {
      const after = await studio.guess(data.id, selected);
      if (after.guesses.at(-1)?.result === "correct") setSelected([]);
    });
  }

  function giveUp() {
    if (window.confirm("Give up and see the answers?")) void act(() => studio.giveUp(data.id));
  }

  return (
    <div className="grid max-w-2xl gap-4">
      <p>Find the four groups of four. Once you finish, you can approve or reject the game.</p>
      {data.solved.map((group) => (
        <Group key={group.category_id} group={group} />
      ))}
      <div className="grid grid-cols-4 gap-1 sm:gap-2">
        {data.board
          .filter((w) => !solved.has(w.word_id))
          .map((w) => {
            const isSelected = selected.includes(w.word_id);
            return (
              <button
                key={w.word_id}
                aria-pressed={isSelected}
                disabled={busy}
                onClick={() => toggle(w.word_id)}
                className={`min-h-16 rounded-md px-1 text-xs font-semibold wrap-anywhere uppercase sm:text-sm ${
                  isSelected
                    ? "bg-accent text-white dark:bg-accent-dark dark:text-stone-950"
                    : "bg-stone-200 hover:bg-stone-300 dark:bg-stone-800 dark:hover:bg-stone-700"
                }`}
              >
                {w.text}
              </button>
            );
          })}
      </div>
      <p role="status" className="min-h-6">
        {last && <GuessText guess={last} />}
      </p>
      <p>Mistakes left: {data.max_mistakes - data.mistakes}</p>
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" disabled={busy || selected.length !== 4} onClick={submit}>
          Submit
        </Button>
        <Button disabled={busy || selected.length === 0} onClick={() => setSelected([])}>
          Deselect all
        </Button>
        <Button disabled={busy} onClick={giveUp}>
          Give up
        </Button>
      </div>
    </div>
  );
}

function Group({ group }: { group: CandidateDetail["solved"][number] }) {
  return (
    <Card className="grid gap-1">
      <div className="flex flex-wrap items-center gap-2">
        <strong className="min-w-0 wrap-anywhere uppercase">{group.name}</strong>
        <DifficultyBadge difficulty={group.difficulty} />
      </div>
      <span className="uppercase">{group.words.map((w) => w.text).join(", ")}</span>
    </Card>
  );
}

function GuessText({ guess }: { guess: CandidateDetail["guesses"][number] }) {
  return (
    <>
      <span className="uppercase">{guess.words.join(", ")}</span>: {RESULTS[guess.result]}
    </>
  );
}

type FinishedProps = {
  data: CandidateDetail;
  answers: NonNullable<CandidateDetail["answers"]>;
  topic: Topic;
  busy: boolean;
  act: Act;
  reload: () => Promise<unknown>;
};

function Finished({ data, answers, topic, busy, act, reload }: FinishedProps) {
  const [feedback, setFeedback] = useState("");
  const { problems, reviews } = answers;
  const decide = (verdict: "approve" | "reject") =>
    void act(() => studio.review(data.id, verdict, feedback));

  return (
    <>
      <p>
        {data.won ? "You solved it" : "You didn’t solve it"}, with {data.mistakes}{" "}
        {data.mistakes === 1 ? "mistake" : "mistakes"}. Score: {Math.round(answers.score)} of 100.
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        {answers.game.groups.map((group) => (
          <Group key={group.category_id} group={group} />
        ))}
      </div>
      {data.guesses.length > 0 && (
        <Disclosure label="Your guesses">
          <ul className="list-disc space-y-1 pl-5">
            {data.guesses.map((guess) => (
              <li key={guess.words.join()}>
                <GuessText guess={guess} />
              </li>
            ))}
          </ul>
        </Disclosure>
      )}
      <Disclosure label="Decoys and scores">
        <Answers game={answers.game} />
      </Disclosure>
      <AlsoFits board={data.board} topic={topic} onAdded={reload} />

      {reviews.length > 0 && (
        <section className="grid gap-2">
          <h2>Reviews</h2>
          <ul className="list-disc space-y-1 pl-5">
            {reviews.map((r) => (
              <li key={r.reviewer} className="wrap-anywhere">
                {r.reviewer}: {r.verdict === "approve" ? "approved" : "rejected"}
                {r.feedback && `. ${r.feedback}`}
              </li>
            ))}
          </ul>
        </section>
      )}
      {data.status === "pending" && (
        <Card className="grid gap-4">
          <h2>Your verdict</h2>
          {problems.length > 0 && (
            <div role="alert">
              <p>This game can’t be approved:</p>
              <ul className="list-disc space-y-1 pl-5">
                {problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </div>
          )}
          <Field label="Feedback (optional)">
            <textarea
              rows={2}
              maxLength={2000}
              className={inputClass}
              value={feedback}
              onChange={(e) => setFeedback(e.target.value)}
            />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="primary"
              disabled={busy || problems.length > 0}
              onClick={() => decide("approve")}
            >
              Approve
            </Button>
            <Button variant="danger" disabled={busy} onClick={() => decide("reject")}>
              Reject
            </Button>
          </div>
        </Card>
      )}
      {data.status === "approved" && (
        <p>
          It’s in the queue.{" "}
          <Link to="/studio/schedule" className={linkClass}>
            Go to the schedule
          </Link>
        </p>
      )}
      {data.status === "rejected" && (
        <div>
          <Button disabled={busy} onClick={() => act(() => studio.reopen(data.id))}>
            Reconsider
          </Button>
        </div>
      )}
    </>
  );
}

type AlsoFitsProps = {
  board: CandidateDetail["board"];
  topic: Topic;
  onAdded: () => Promise<unknown>;
};

function AlsoFits({ board, topic, onAdded }: AlsoFitsProps) {
  const [wordId, setWordId] = useState<number | null>(null);
  return (
    <Disclosure label="A word also fits another category…">
      <p className={mutedClass}>
        Adding a missing link helps future games. It may also reveal that this game has a second
        solution.
      </p>
      <Field label="Word" className="max-w-sm">
        <select
          className={`${inputClass} uppercase`}
          value={wordId ?? ""}
          onChange={(e) => setWordId(Number(e.target.value) || null)}
        >
          <option value="">Choose</option>
          {board.map((w) => (
            <option key={w.word_id} value={w.word_id}>
              {w.text.toUpperCase()}
            </option>
          ))}
        </select>
      </Field>
      {wordId !== null && <AlsoFitsWord key={wordId} id={wordId} topic={topic} onAdded={onAdded} />}
    </Disclosure>
  );
}

type AlsoFitsWordProps = { id: number; topic: Topic; onAdded: () => Promise<unknown> };

function AlsoFitsWord({ id, topic, onAdded }: AlsoFitsWordProps) {
  const { data, error, reload } = useLoad(() => studio.word(id), [id]);
  if (!data) return error ? <Alert>{error}</Alert> : <p>Loading…</p>;
  return (
    <>
      <p className="flex flex-wrap items-center gap-1">
        Now in:
        {data.categories.map((c) => (
          <Chip key={c.category_id} className="uppercase">
            {c.name}
          </Chip>
        ))}
      </p>
      <AddMeaning word={data} topic={topic} onAdded={() => Promise.all([reload(), onAdded()])} />
    </>
  );
}
