import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { Topic } from "../api";
import { GroupBars, PlayArea, usePlay } from "../game/Playing";
import { isOneAway, progress } from "../game/rules";
import {
  Alert,
  Button,
  Card,
  CategoryChip,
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
import { useAction, useLoad } from "./hooks";
import NextGame from "./NextGame";

type Played = NonNullable<CandidateDetail["play"]>;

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
      {data.answers && data.play ? (
        <Finished
          data={data}
          played={data.play}
          answers={data.answers}
          topic={topic}
          busy={busy}
          act={act}
          reload={reload}
        />
      ) : (
        <Play data={data} onRecorded={reload} />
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

/** Plays the game as players do, then records the result, which shows the answers. */
function Play({ data, onRecorded }: { data: CandidateDetail; onRecorded: () => Promise<unknown> }) {
  const play = usePlay(data, "review");
  const { state, dispatch, now } = play;
  const { busy, error, run } = useAction();

  function record() {
    void run(async () => {
      await studio.recordReview(data.id, state.guesses, state.gaveUp);
      await onRecorded();
    });
  }

  // Records as soon as it's over. Sending it twice is harmless: the first result stands.
  useEffect(() => {
    if (now.finished) record();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now.finished]);

  if (now.finished) {
    return (
      <div className="grid justify-items-start gap-2">
        <p role="status">{busy ? "Saving your result…" : ""}</p>
        {error && (
          <>
            <Alert>{error}</Alert>
            <Button onClick={record}>Try again</Button>
          </>
        )}
      </div>
    );
  }
  return (
    <div className="grid max-w-xl gap-4">
      <p>Find the four groups of four. Once you finish, you can approve or reject the game.</p>
      <PlayArea game={data} play={play}>
        <Button
          onClick={() => {
            if (window.confirm("Give up and see the answers?")) dispatch({ type: "give_up" });
          }}
        >
          Give up
        </Button>
      </PlayArea>
    </div>
  );
}

const RESULTS = { correct: "correct", one_away: "one away", wrong: "wrong" };

type FinishedProps = {
  data: CandidateDetail;
  played: Played;
  answers: NonNullable<CandidateDetail["answers"]>;
  topic: Topic;
  busy: boolean;
  act: Act;
  reload: () => Promise<unknown>;
};

function Finished({ data, played, answers, topic, busy, act, reload }: FinishedProps) {
  const [feedback, setFeedback] = useState("");
  const { problems, reviews } = answers;
  const decide = (verdict: "approve" | "reject") =>
    void act(() => studio.review(data.id, verdict, feedback));
  const groups = data.groups.map((g) => g.word_ids);
  const result = progress(groups, played.guesses, data.max_mistakes);
  const text = new Map(data.board.map((w) => [w.word_id, w.text]));
  const verdictOf = (guess: number[]) =>
    progress(groups, [guess], data.max_mistakes).solved.length > 0
      ? RESULTS.correct
      : isOneAway(groups, guess)
        ? RESULTS.one_away
        : RESULTS.wrong;

  return (
    <>
      <p>
        {result.won ? "You solved it" : played.gave_up ? "You gave up" : "You didn’t solve it"},
        with {result.mistakes} {result.mistakes === 1 ? "mistake" : "mistakes"}. Score:{" "}
        {Math.round(answers.score)} of 100.
      </p>
      <GroupBars game={data} solved={result.solved} allExamples />
      {played.guesses.length > 0 && (
        <Disclosure label="Your guesses">
          <ul className="list-disc space-y-1 pl-5">
            {played.guesses.map((guess) => (
              <li key={guess.join()}>
                <span className="uppercase">{guess.map((w) => text.get(w)).join(", ")}</span>:{" "}
                {verdictOf(guess)}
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
      {data.status !== "pending" && <NextGame />}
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
          <CategoryChip key={c.category_id} difficulty={c.difficulty}>
            {c.name}
          </CategoryChip>
        ))}
      </p>
      <AddMeaning word={data} topic={topic} onAdded={() => Promise.all([reload(), onAdded()])} />
    </>
  );
}
