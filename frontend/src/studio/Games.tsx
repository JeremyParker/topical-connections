import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Alert, Button, Card, Field, inputClass, linkClass, mutedClass } from "../ui";
import { type Candidate, type CandidateStatus, studio } from "./api";
import { useAction, useLoad } from "./hooks";

const PAGE_SIZE = 50;
const BATCH = 10;

const STATUSES: Record<CandidateStatus, string> = {
  pending: "Waiting for review",
  approved: "Approved",
  rejected: "Rejected",
};
const ACTIONS: Record<Candidate["play"], string> = {
  not_started: "Play",
  playing: "Continue playing",
  finished: "See answers",
};

export default function Games() {
  const [params, setParams] = useSearchParams();
  const asked = params.get("status");
  const status = asked && asked in STATUSES ? (asked as CandidateStatus) : "pending";
  const [offset, setOffset] = useState(0);
  const { data, error, reload } = useLoad(
    () => studio.candidates(status, offset),
    [status, offset],
  );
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
      <p>Play a game without seeing its answers, then approve or reject it. The best come first.</p>
      <div>
        <Button variant="primary" disabled={busy} onClick={generate}>
          {busy ? "Generating…" : `Generate ${BATCH} games`}
        </Button>
      </div>
      <p role="status">{message}</p>
      {(failed || error) && <Alert>{failed || error}</Alert>}
      <Field label="Show" className="max-w-60">
        <select
          className={inputClass}
          value={status}
          onChange={(e) => {
            setOffset(0);
            setParams({ status: e.target.value });
          }}
        >
          {Object.entries(STATUSES).map(([value, text]) => (
            <option key={value} value={value}>
              {text}
            </option>
          ))}
        </select>
      </Field>
      <ul className="grid gap-2">
        {data?.items.map((c) => (
          <li key={c.id}>
            <Card className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold">Game {c.id}</span>
              <Link
                to={`/studio/games/${c.id}`}
                className={linkClass}
                aria-label={`${ACTIONS[c.play]}: game ${c.id}`}
              >
                {ACTIONS[c.play]}
              </Link>
            </Card>
          </li>
        ))}
      </ul>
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
