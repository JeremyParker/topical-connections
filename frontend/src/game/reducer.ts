import { GROUP_SIZE, isOneAway, isRepeat, progress } from "./rules";

export type GameState = {
  order: number[]; // word ids, as laid out on the board
  selected: number[];
  guesses: number[][];
  message: string;
  gaveUp: boolean; // only reviewers can give up
};

export type GameAction =
  | { type: "toggle"; word: number }
  | { type: "deselect" }
  | { type: "shuffle"; order: number[] } // shuffled outside, so the reducer stays pure
  | { type: "submit"; groups: number[][]; maxMistakes: number }
  | { type: "give_up" };

export function gameReducer(state: GameState, action: GameAction): GameState {
  switch (action.type) {
    case "toggle": {
      const { selected } = state;
      if (selected.includes(action.word)) {
        return { ...state, selected: selected.filter((w) => w !== action.word), message: "" };
      }
      if (selected.length === GROUP_SIZE) return state;
      return { ...state, selected: [...selected, action.word], message: "" };
    }
    case "deselect":
      return { ...state, selected: [], message: "" };
    case "shuffle":
      return { ...state, order: action.order };
    case "give_up":
      return { ...state, selected: [], message: "", gaveUp: true };
    case "submit": {
      const { groups, maxMistakes } = action;
      const guess = state.selected;
      if (state.gaveUp) return state;
      if (guess.length !== GROUP_SIZE || progress(groups, state.guesses, maxMistakes).finished) {
        return state;
      }
      if (isRepeat(state.guesses, guess)) return { ...state, message: "Already guessed" };
      const guesses = [...state.guesses, guess];
      const after = progress(groups, guesses, maxMistakes);
      const correct =
        after.solved.length > progress(groups, state.guesses, maxMistakes).solved.length;
      let message = "";
      if (!correct && !after.finished && isOneAway(groups, guess)) message = "One away…";
      return { ...state, guesses, selected: correct || after.finished ? [] : guess, message };
    }
  }
}

export function shuffle<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
