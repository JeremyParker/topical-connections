import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Alert, Card, Field, inputClass, linkClass } from "../ui";
import { type Candidate, type CandidateStatus, studio } from "./api";
import { useLoad } from "./hooks";
import { Pager } from "./ListControls";
import NextGame from "./NextGame";

const STATUSES: Record<CandidateStatus, string> = {
  pending: "Waiting for your review",
  approved: "Approved",
  rejected: "Rejected",
};
const ACTIONS: Record<Candidate["play"], string> = {
  not_started: "Play",
  finished: "See answers",
};

export default function Games({ isAdmin }: { isAdmin: boolean }) {
  const [params, setParams] = useSearchParams();
  const asked = params.get("status");
  // Only admins can see approved games, which may be coming up
  const shown = Object.entries(STATUSES).filter(([value]) => isAdmin || value !== "approved");
  const status = shown.some(([value]) => value === asked) ? (asked as CandidateStatus) : "pending";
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
          {shown.map(([value, text]) => (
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
      {data && <Pager offset={offset} total={data.total} onChange={setOffset} />}
    </>
  );
}
