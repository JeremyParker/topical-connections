// The rules of play. They match backend/app/play.py, which rechecks every result.

export const GROUP_SIZE = 4;

export type Progress = { solved: number[]; mistakes: number; won: boolean; finished: boolean };

const same = (a: number[], b: number[]) => a.length === b.length && a.every((x) => b.includes(x));

/** Where a game stands. `solved` holds indexes of groups, in the order found. */
export function progress(groups: number[][], guesses: number[][], maxMistakes: number): Progress {
  const solved: number[] = [];
  for (const guess of guesses) {
    const found = groups.findIndex((group) => same(group, guess));
    if (found !== -1) solved.push(found);
  }
  const mistakes = guesses.length - solved.length;
  const won = solved.length === groups.length;
  return { solved, mistakes, won, finished: won || mistakes >= maxMistakes };
}

export function isOneAway(groups: number[][], guess: number[]): boolean {
  return groups.some((group) => group.filter((w) => guess.includes(w)).length === group.length - 1);
}

export function isRepeat(guesses: number[][], guess: number[]): boolean {
  return guesses.some((earlier) => same(earlier, guess));
}
