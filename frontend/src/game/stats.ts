import type { Play } from "../api";

export type Stats = {
  played: number;
  winPercent: number;
  currentStreak: number;
  bestStreak: number;
  mistakes: number[]; // wins by number of mistakes, from 0
  losses: number;
};

/** Streaks count games won in a row, by game number, so a day with no game doesn't break one.
 * `latest` is the newest game's number: a streak survives until that game is lost or missed. */
export function computeStats(plays: Play[], maxMistakes: number, latest?: number): Stats {
  const won = new Set(plays.filter((p) => p.won).map((p) => p.number));
  let best = 0;
  for (const n of won) {
    if (won.has(n - 1)) continue;
    let length = 1;
    while (won.has(n + length)) length++;
    best = Math.max(best, length);
  }
  const newest = Math.max(latest ?? 0, ...plays.map((p) => p.number));
  // Today's game may not have been played yet
  let current = 0;
  let n = won.has(newest) ? newest : newest - 1;
  while (won.has(n)) {
    current++;
    n--;
  }
  const mistakes = Array.from({ length: maxMistakes }, () => 0);
  for (const play of plays) if (play.won) mistakes[play.mistakes]++;
  return {
    played: plays.length,
    winPercent: plays.length ? Math.round((100 * won.size) / plays.length) : 0,
    currentStreak: current,
    bestStreak: best,
    mistakes,
    losses: plays.length - won.size,
  };
}
