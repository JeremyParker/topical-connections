import { useEffect, useRef, useState } from "react";
import { Alert, Button, Card, Disclosure, mutedClass } from "../ui";
import { type Candidate, DIFFICULTIES, type Game, studio } from "./api";
import { useAction, useLoad } from "./hooks";

const PAGE_SIZE = 50;
const BATCH = 10;
const SCORE_LABELS: Record<string, string> = {
  decoys: "Decoys",
  red_herrings: "Red herrings",
  difficulty: "Difficulty spread",
  topical_mix: "Topical mix",
  freshness: "Freshness",
};

export default function Games() {
  const [offset, setOffset] = useState(0);
  const { data, error, reload } = useLoad(() => studio.candidates({ offset }), [offset]);
  const [message, setMessage] = useState("");
  const { busy, error: failed, run } = useAction();
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  function generate() {
    void run(async () => {
      setMessage("");
      let job = await studio.generate(BATCH);
      while (job.status === "queued" || job.status === "running") {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        if (!mounted.current) return;
        job = await studio.job(job.id);
      }
      if (job.status === "failed") throw new Error(job.error ?? "Something went wrong.");
      const created = job.result?.created ?? 0;
      setMessage(job.result?.problem ?? `${created} new ${created === 1 ? "game" : "games"}.`);
      await reload();
    });
  }

  return (
    <>
      <h1>Games</h1>
      <p>Generated games waiting for review, best score first. Answers stay hidden until opened.</p>
      <div>
        <Button variant="primary" disabled={busy} onClick={generate}>
          {busy ? "Generating…" : `Generate ${BATCH} games`}
        </Button>
      </div>
      <p role="status">{message}</p>
      {(failed || error) && <Alert>{failed || error}</Alert>}
      {data?.items.map((c) => (
        <CandidateCard key={c.id} candidate={c} />
      ))}
      {data && (
        <div className="flex flex-wrap items-center gap-2">
          <span className={`grow ${mutedClass}`}>
            {data.total === 0 ? "No games yet." : `${data.total} games`}
          </span>
          <Button
            disabled={offset === 0}
            onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
          >
            Previous
          </Button>
          <Button
            disabled={offset + PAGE_SIZE >= data.total}
            onClick={() => setOffset(offset + PAGE_SIZE)}
          >
            Next
          </Button>
        </div>
      )}
    </>
  );
}

function CandidateCard({ candidate }: { candidate: Candidate }) {
  const { game } = candidate;
  return (
    <Card className="grid gap-3">
      <h2>
        Game {candidate.id}: {Math.round(candidate.score)} points
      </h2>
      <ul className="board grid grid-cols-4 gap-1 sm:gap-2">
        {boardOrder(game).map((word) => (
          <li
            key={word.word_id}
            className="grid place-items-center rounded bg-stone-200 px-1 py-3 text-center text-xs font-semibold wrap-anywhere uppercase sm:text-sm dark:bg-stone-800"
          >
            {word.text}
          </li>
        ))}
      </ul>
      <Disclosure label="Show answers">
        <Answers game={game} />
      </Disclosure>
    </Card>
  );
}

/** A fixed order that doesn't give the groups away, as ids follow entry order. */
function boardOrder(game: Game) {
  const key = (id: number) => Math.imul(id, 2654435761) >>> 0;
  return game.groups
    .flatMap((group) => group.words)
    .sort((a, b) => key(a.word_id) - key(b.word_id));
}

function Answers({ game }: { game: Game }) {
  return (
    <ul className="list-disc space-y-1 pl-5">
      {game.groups.map((group) => (
        <li key={group.category_id}>
          <strong className="uppercase">{group.name}</strong> ({DIFFICULTIES[group.difficulty]}
          {group.is_topical && ", topical"}):{" "}
          <span className="uppercase">{group.words.map((w) => w.text).join(", ")}</span>
        </li>
      ))}
      {game.decoys.map((d) => (
        <li key={d.word}>
          Decoy: <span className="uppercase">{d.word}</span> also fits{" "}
          <span className="uppercase">{d.also_fits.join(", ")}</span>
        </li>
      ))}
      {game.red_herrings.map((h) => (
        <li key={h.name}>
          Red herring: <span className="uppercase">{h.words.join(", ")}</span> all fit{" "}
          <span className="uppercase">{h.name}</span>
        </li>
      ))}
      <li>
        {Object.entries(game.scores)
          .map(([name, points]) => `${SCORE_LABELS[name] ?? name} ${points}`)
          .join(", ")}
      </li>
    </ul>
  );
}
