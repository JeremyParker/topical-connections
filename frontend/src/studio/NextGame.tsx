import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Alert, Button } from "../ui";
import { studio } from "./api";
import { useAction } from "./hooks";

/** Opens the reviewer's next game. The server makes one if none is waiting for
 * them, avoiding every meaning already approved or waiting for someone else. */
export default function NextGame() {
  const navigate = useNavigate();
  const { busy, error, run } = useAction();
  const [problem, setProblem] = useState("");

  function next() {
    void run(async () => {
      setProblem("");
      const { candidate_id, problem } = await studio.nextGame();
      if (candidate_id === null) setProblem(problem ?? "No game could be made.");
      else navigate(`/studio/games/${candidate_id}`);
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
