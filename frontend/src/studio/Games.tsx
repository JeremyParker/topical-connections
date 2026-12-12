import type { Topic } from "../api";
import { Alert } from "../ui";
import { studio } from "./api";
import { useLoad } from "./hooks";
import NextGame from "./NextGame";
import ReviewPage from "./ReviewPage";

/** The game waiting for the reviewer's verdict, or a button to make one.
 * There's at most one waiting for each reviewer. */
export default function Games({ topic }: { topic: Topic }) {
  const { data, error, reload } = useLoad(studio.waiting, []);
  if (!data) return error ? <Alert>{error}</Alert> : <p>Loading…</p>;

  const id = data.candidate_id;
  // Stays on a game once it's decided, until the next one is made
  if (id !== null) return <ReviewPage key={id} id={id} topic={topic} onNext={reload} />;
  return (
    <>
      <h1>Games</h1>
      <p>
        Play a game without seeing its answers, then approve or reject it. Each game is made when
        you ask for it, so it never repeats a meaning that’s approved or waiting for someone else.
      </p>
      <NextGame onMade={reload} />
    </>
  );
}
