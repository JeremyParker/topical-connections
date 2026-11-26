import { useState } from "react";
import { Link } from "react-router-dom";
import { Alert, Button, Card, Chip, Disclosure, inputClass, linkClass, mutedClass } from "../ui";
import Answers from "./Answers";
import { type Schedule, type ScheduledGame, studio } from "./api";
import { useAction, useLoad } from "./hooks";

const MIN_DAYS_SHOWN = 14;
const DAY = 24 * 60 * 60 * 1000;

const addDays = (day: string, days: number) =>
  new Date(Date.parse(day) + days * DAY).toISOString().slice(0, 10);
const describe = (day: string) =>
  new Date(day).toLocaleDateString(undefined, {
    timeZone: "UTC", // the date has no time, so don't shift it
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });

/** Every day from the first game served recently to the last one scheduled. */
function daysOf({ today, games }: Schedule): string[] {
  const dates = games.flatMap((g) => g.serve_date ?? []);
  const end = [addDays(today, MIN_DAYS_SHOWN - 1), ...dates].sort().at(-1)!;
  const days = [];
  for (let day = [today, ...dates].sort()[0]; day <= end; day = addDays(day, 1)) days.push(day);
  return days;
}

export default function SchedulePage() {
  const { data, error, reload } = useLoad(studio.schedule, []);
  const { busy, error: failed, run } = useAction();
  if (!data) return error ? <Alert>{error}</Alert> : <p>Loading…</p>;

  const act = (action: () => Promise<unknown>) =>
    run(async () => {
      try {
        await action();
      } finally {
        await reload();
      }
    });
  const queue = data.games.filter((g) => g.serve_date === null);
  const byDate = new Map(data.games.map((g) => [g.serve_date, g]));
  const row = (game: ScheduledGame) => (
    <GameRow key={game.id} game={game} today={data.today} busy={busy} act={act} />
  );

  return (
    <>
      <h1>Schedule</h1>
      <p>One game is served each day. Days change at midnight UTC.</p>
      {(failed || error) && <Alert>{failed || error}</Alert>}
      <h2>Not scheduled yet</h2>
      {queue.length === 0 && (
        <p>
          No approved games are waiting.{" "}
          <Link to="/studio/games" className={linkClass}>
            Review some
          </Link>
        </p>
      )}
      <ul className="grid gap-2">
        {queue.map((game) => (
          <li key={game.id}>
            <Card>{row(game)}</Card>
          </li>
        ))}
      </ul>
      <h2>Days</h2>
      <ul className="grid gap-2">
        {daysOf(data).map((day) => {
          const game = byDate.get(day);
          return (
            <li key={day}>
              <Card className="grid gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{describe(day)}</span>
                  {day === data.today && <Chip tone="accent">Today</Chip>}
                  {!game && day >= data.today && <Chip tone="alert">No game</Chip>}
                  {!game && day < data.today && <span className={mutedClass}>No game</span>}
                </div>
                {game && row(game)}
              </Card>
            </li>
          );
        })}
      </ul>
    </>
  );
}

type RowProps = {
  game: ScheduledGame;
  today: string;
  busy: boolean;
  act: (action: () => Promise<unknown>) => Promise<void>;
};

function GameRow({ game, today, busy, act }: RowProps) {
  const [date, setDate] = useState(game.serve_date ?? "");
  const label = `game ${game.candidate_id ?? game.id}`;

  function save() {
    const warning = "Schedule this for today? It’s served at once, and can’t be changed.";
    if (date === today && !window.confirm(warning)) return;
    void act(() => studio.setDate(game.id, date));
  }

  function withdraw() {
    if (!window.confirm("Withdraw this game? It will need to be reviewed again.")) return;
    void act(() => studio.withdraw(game.id));
  }

  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {game.candidate_id === null ? (
          <span>Game</span>
        ) : (
          <Link to={`/studio/games/${game.candidate_id}`} className={linkClass}>
            Game {game.candidate_id}
          </Link>
        )}
        {game.can_change ? (
          <>
            <input
              type="date"
              aria-label={`Date of ${label}`}
              className={`${inputClass} max-w-44`}
              min={today}
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
            <Button
              disabled={busy || !date || date === game.serve_date}
              aria-label={`Set date of ${label}`}
              onClick={save}
            >
              Set date
            </Button>
            {game.serve_date === null ? (
              <Button
                variant="primary"
                disabled={busy}
                aria-label={`Next free day for ${label}`}
                onClick={() => act(() => studio.setNextDate(game.id))}
              >
                Next free day
              </Button>
            ) : (
              <Button
                disabled={busy}
                aria-label={`Unschedule ${label}`}
                onClick={() => act(() => studio.setDate(game.id, null))}
              >
                Unschedule
              </Button>
            )}
            <Button
              variant="danger"
              disabled={busy}
              aria-label={`Withdraw ${label}`}
              onClick={withdraw}
            >
              Withdraw
            </Button>
          </>
        ) : (
          <span className={mutedClass}>Served</span>
        )}
      </div>
      <Disclosure label="Show answers">
        <Answers game={game.game} />
      </Disclosure>
    </div>
  );
}
