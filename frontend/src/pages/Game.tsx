import { useEffect, useReducer, useRef, useState } from "react";
import { api, type DailyGame, type Play, type Topic } from "../api";
import { Board, GroupBar } from "../game/Board";
import Countdown from "../game/Countdown";
import { gameReducer, shuffle } from "../game/reducer";
import { progress } from "../game/rules";
import { share, shareText } from "../game/share";
import StatsPanel from "../game/StatsPanel";
import { loadGuesses, saveGuesses } from "../game/storage";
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
  const groups = game.groups.map((g) => g.word_ids);
  const [state, dispatch] = useReducer(gameReducer, null, () => ({
    order: game.board.map((w) => w.word_id),
    selected: [],
    guesses: recorded?.guesses ?? loadGuesses(game.id),
    message: "",
  }));
  const now = progress(groups, state.guesses, game.max_mistakes);
  const [saveError, setSaveError] = useState("");
  const saving = useRef(false);

  useEffect(() => saveGuesses(game.id, state.guesses), [game.id, state.guesses]);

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

  const text = new Map(game.board.map((w) => [w.word_id, w.text]));
  const solvedWords = new Set(now.solved.flatMap((i) => groups[i]));
  const bar = (i: number, note?: string) => (
    <GroupBar
      key={i}
      name={game.groups[i].name}
      words={groups[i].map((w) => text.get(w) ?? "")}
      // Only groups the player found offer their example sentences
      examples={now.solved.includes(i) ? game.groups[i].examples : undefined}
      color={game.groups[i].color}
      note={note}
    />
  );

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
          bars={[
            ...now.solved.map((i) => bar(i)),
            ...groups.flatMap((_, i) => (now.solved.includes(i) ? [] : [bar(i, "Not found")])),
          ]}
          plays={plays}
          saveError={saveError}
        />
      ) : (
        <>
          <p>Find four groups of four words.</p>
          <div className="grid gap-1.5 sm:gap-2">
            {now.solved.map((i) => bar(i))}
            <Board
              words={state.order
                .filter((w) => !solvedWords.has(w))
                .map((w) => ({ word_id: w, text: text.get(w) ?? "" }))}
              selected={state.selected}
              onToggle={(word) => dispatch({ type: "toggle", word })}
            />
          </div>
          <p role="status" className="min-h-6 text-center font-semibold">
            {state.message}
          </p>
          <MistakesLeft left={game.max_mistakes - now.mistakes} max={game.max_mistakes} />
          <div className="flex flex-wrap justify-center gap-2">
            <Button onClick={() => dispatch({ type: "shuffle", order: shuffle(state.order) })}>
              Shuffle
            </Button>
            <Button
              disabled={state.selected.length === 0}
              onClick={() => dispatch({ type: "deselect" })}
            >
              Deselect all
            </Button>
            <Button
              variant="primary"
              disabled={state.selected.length !== 4}
              onClick={() => dispatch({ type: "submit", groups, maxMistakes: game.max_mistakes })}
            >
              Submit
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

function MistakesLeft({ left, max }: { left: number; max: number }) {
  return (
    <p className="flex items-center justify-center gap-2">
      Mistakes left:
      <span className="flex gap-1.5" aria-label={`${left} of ${max}`}>
        {Array.from({ length: max }, (_, i) => (
          <span
            key={i}
            className={`size-3.5 rounded-full ${
              i < left
                ? "bg-stone-700 dark:bg-stone-300"
                : "border border-stone-400 dark:border-stone-600"
            }`}
          />
        ))}
      </span>
    </p>
  );
}

type FinishedProps = {
  topic: Topic;
  game: DailyGame;
  guesses: number[][];
  won: boolean;
  bars: React.ReactNode[];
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
      <div className="grid gap-1.5 sm:gap-2">{bars}</div>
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
