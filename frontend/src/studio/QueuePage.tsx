import { Link } from "react-router-dom";
import { Alert, Button, Card, Disclosure, linkClass } from "../ui";
import Answers from "./Answers";
import { type QueuedGame, studio } from "./api";
import { useAction, useLoad } from "./hooks";

export default function QueuePage() {
  const { data, error, reload } = useLoad(studio.queue, []);
  const { busy, error: failed, run } = useAction();
  if (!data) return error ? <Alert>{error}</Alert> : <p>Loading…</p>;

  function reject(game: QueuedGame) {
    if (!window.confirm("Reject this game? It won’t be served.")) return;
    void run(async () => {
      try {
        await studio.rejectQueued(game.id);
      } finally {
        await reload();
      }
    });
  }

  return (
    <>
      <h1>Queue</h1>
      <p>
        Approved games are served in this order. The first request each day (from midnight UTC)
        serves the next one.
      </p>
      {(failed || error) && <Alert>{failed || error}</Alert>}
      {data.length === 0 && (
        <p>
          No approved games are waiting.{" "}
          <Link to="/studio/games" className={linkClass}>
            Review some
          </Link>
        </p>
      )}
      <ol className="grid gap-2">
        {data.map((game) => {
          const label = `game ${game.candidate_id ?? game.id}`;
          return (
            <li key={game.id}>
              <Card className="grid gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {game.candidate_id === null ? (
                    <span>Game</span>
                  ) : (
                    <Link to={`/studio/games/${game.candidate_id}`} className={linkClass}>
                      Game {game.candidate_id}
                    </Link>
                  )}
                  <Button
                    variant="danger"
                    disabled={busy}
                    aria-label={`Reject ${label}`}
                    onClick={() => reject(game)}
                  >
                    Reject
                  </Button>
                </div>
                <Disclosure label="Show answers">
                  <Answers game={game.game} />
                </Disclosure>
              </Card>
            </li>
          );
        })}
      </ol>
    </>
  );
}
