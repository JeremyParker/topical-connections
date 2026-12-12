import { useState } from "react";
import { Alert, Button } from "../ui";
import { studio } from "./api";
import { useAction } from "./hooks";

/** Makes the reviewer's next game, avoiding every meaning already approved or
 * waiting for someone else, then calls onMade to show it. */
export default function NextGame({ onMade }: { onMade: () => unknown }) {
  const { busy, error, run } = useAction();
  const [problem, setProblem] = useState("");

  function next() {
    void run(async () => {
      setProblem("");
      const { candidate_id, problem } = await studio.nextGame();
      if (candidate_id === null) setProblem(problem ?? "No game could be made.");
      else await onMade();
    });
  }

  return (
    <div className="grid gap-2">
      <div>
        <Button variant="primary" disabled={busy} onClick={next}>
          {busy ? "Making a game…" : "Next game"}
        </Button>
      </div>
      {problem && <p role="status">{problem}</p>}
      {error && <Alert>{error}</Alert>}
    </div>
  );
}
