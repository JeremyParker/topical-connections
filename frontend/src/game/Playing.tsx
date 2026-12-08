// Playing a game, shared by the public game and the studio's review page. The
// answers are in the page, so guesses are checked here; each page records the
// result itself, and adds its own controls and finished screen.

import { type ReactNode, useEffect, useReducer } from "react";
import type { DailyGame } from "../api";
import { Button } from "../ui";
import { Board, GroupBar } from "./Board";
import { gameReducer, shuffle } from "./reducer";
import { progress } from "./rules";
import { loadGuesses, type PlayKind, saveGuesses } from "./storage";

export type Playable = Pick<DailyGame, "id" | "board" | "groups" | "max_mistakes">;

/** A game's state, resumed from storage unless `recorded` guesses are given. */
export function usePlay(game: Playable, kind: PlayKind, recorded?: number[][]) {
  const groups = game.groups.map((g) => g.word_ids);
  const [state, dispatch] = useReducer(gameReducer, null, () => ({
    order: game.board.map((w) => w.word_id),
    selected: [],
    guesses: recorded ?? loadGuesses(kind, game.id),
    message: "",
    gaveUp: false,
  }));

  useEffect(() => saveGuesses(kind, game.id, state.guesses), [kind, game.id, state.guesses]);

  const now = progress(groups, state.guesses, game.max_mistakes);
  return { state, dispatch, groups, now: { ...now, finished: now.finished || state.gaveUp } };
}

export type Play = ReturnType<typeof usePlay>;

function bar(game: Playable, i: number, withExamples: boolean, note?: string) {
  const text = new Map(game.board.map((w) => [w.word_id, w.text]));
  const group = game.groups[i];
  return (
    <GroupBar
      key={i}
      name={group.name}
      words={group.word_ids.map((w) => text.get(w) ?? "")}
      examples={withExamples ? group.examples : undefined}
      color={group.color}
      note={note}
    />
  );
}

/** The board while playing, with any extra buttons as children. */
export function PlayArea({
  game,
  play,
  children,
}: {
  game: Playable;
  play: Play;
  children?: ReactNode;
}) {
  const { state, dispatch, groups, now } = play;
  const text = new Map(game.board.map((w) => [w.word_id, w.text]));
  const solvedWords = new Set(now.solved.flatMap((i) => groups[i]));
  return (
    <>
      <div className="grid gap-1.5 sm:gap-2">
        {now.solved.map((i) => bar(game, i, true))}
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
        {children}
      </div>
    </>
  );
}

/** Every group once the game is over: those found first, then the rest.
 * Players only see the sentences of groups they found; reviewers see all. */
export function GroupBars({
  game,
  solved,
  allExamples = false,
}: {
  game: Playable;
  solved: number[];
  allExamples?: boolean;
}) {
  const missed = game.groups.map((_, i) => i).filter((i) => !solved.includes(i));
  return (
    <div className="grid gap-1.5 sm:gap-2">
      {solved.map((i) => bar(game, i, true))}
      {missed.map((i) => bar(game, i, allExamples, "Not found"))}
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
