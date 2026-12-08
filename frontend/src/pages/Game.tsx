import { useEffect, useRef, useState } from "react";
import { api, type DailyGame, type Play, type Topic } from "../api";
import Countdown from "../game/Countdown";
import { GroupBars, PlayArea, usePlay } from "../game/Playing";
import { share, shareText } from "../game/share";
import StatsPanel from "../game/StatsPanel";
import { Alert, Button, mutedClass } from "../ui";

type Props = {
  topic: Topic;
  game: DailyGame | null | undefined; // null when there's no game today
  plays: Play[] | null;
  onPlays: (plays: Play[]) => void;
};

export default function Game({ topic, game, plays, onPlays }: Props) {
  if (game === null) {
    return (
      <>
        <h1>{topic.name}</h1>
        <p>There’s no game today. Please come back later.</p>
      </>
    );
  }
  if (!game || !plays) return <p>Loading…</p>;
  return <Playing key={game.id} topic={topic} game={game} plays={plays} onPlays={onPlays} />;
}

type PlayingProps = Props & { game: DailyGame; plays: Play[] };

function Playing({ topic, game, plays, onPlays }: PlayingProps) {
  const recorded = plays.find((p) => p.game_id === game.id);
  const play = usePlay(game, "game", recorded?.guesses);
  const { state, now } = play;
  const [saveError, setSaveError] = useState("");
  const saving = useRef(false);

  // Also retries a result that couldn't be saved on an earlier visit.
  useEffect(() => {
    if (!now.finished || recorded || saving.current) return;
    saving.current = true;
    setSaveError("");
    api
      .recordPlay(game.id, state.guesses)
      .then(onPlays)
      .catch(() =>
        setSaveError("We couldn’t save your result. We’ll try again next time you visit."),
      )
      .finally(() => (saving.current = false));
  }, [now.finished, recorded, game.id, state.guesses, onPlays]);

  return (
    <div className="mx-auto grid w-full max-w-xl gap-4">
      <div>
        <h1>{topic.name}</h1>
        <p className={mutedClass}>
          #{game.number} ·{" "}
          {new Date(`${game.date}T00:00:00Z`).toLocaleDateString(undefined, {
            dateStyle: "long",
            timeZone: "UTC",
          })}
        </p>
      </div>
      {now.finished ? (
        <Finished
          topic={topic}
          game={game}
          guesses={state.guesses}
          won={now.won}
          bars={<GroupBars game={game} solved={now.solved} />}
          plays={plays}
          saveError={saveError}
        />
      ) : (
        <>
          <p>Find four groups of four words.</p>
          <PlayArea game={game} play={play} />
        </>
      )}
    </div>
  );
}

type FinishedProps = {
  topic: Topic;
  game: DailyGame;
  guesses: number[][];
  won: boolean;
  bars: React.ReactNode;
  plays: Play[];
  saveError: string;
};

function Finished({ topic, game, guesses, won, bars, plays, saveError }: FinishedProps) {
  const [shared, setShared] = useState("");
  const { names, others } = game.credits;
  const credits = [...names, ...(others ? [`${others} ${others === 1 ? "other" : "others"}`] : [])];

  return (
    <>
      <p className="text-lg font-semibold">{won ? "Well done!" : "Better luck tomorrow."}</p>
      {bars}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="primary"
          onClick={async () => setShared(await share(shareText(topic.name, game, guesses)))}
        >
          Share
        </Button>
        <span role="status">{shared}</span>
      </div>
      {saveError && <Alert>{saveError}</Alert>}
      {credits.length > 0 && (
        <p>
          Today’s groups were made by{" "}
          {credits.length === 1
            ? credits[0]
            : `${credits.slice(0, -1).join(", ")} and ${credits.at(-1)}`}
          .
        </p>
      )}
      <Countdown />
      <section className="grid gap-2">
        <h2>Your stats</h2>
        <StatsPanel plays={plays} maxMistakes={game.max_mistakes} latest={game.number} />
      </section>
    </>
  );
}
