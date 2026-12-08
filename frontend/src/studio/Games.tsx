import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Alert, Button, Card, Field, inputClass, linkClass, mutedClass } from "../ui";
import { type Candidate, type CandidateStatus, studio } from "./api";
import { useLoad } from "./hooks";
import NextGame from "./NextGame";

const PAGE_SIZE = 50;

const STATUSES: Record<CandidateStatus, string> = {
  pending: "Waiting for your review",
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
  const { data, error } = useLoad(() => studio.candidates(status, offset), [status, offset]);

  return (
    <>
      <h1>Games</h1>
      <p>
        Play a game without seeing its answers, then approve or reject it. Each game is made when
        you ask for it, so it never repeats a meaning that’s approved or waiting for someone else.
      </p>
      <NextGame />
      {error && <Alert>{error}</Alert>}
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
