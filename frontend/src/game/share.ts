import type { DailyGame } from "../api";

// Easiest first, matching the group colors.
export const SQUARES = ["🟩", "🟦", "🟧", "🟥"];

export function shareText(siteName: string, game: DailyGame, guesses: number[][]): string {
  const color = new Map(game.groups.flatMap((g) => g.word_ids.map((w) => [w, g.color])));
  const rows = guesses.map((guess) => guess.map((w) => SQUARES[color.get(w) ?? 0]).join(""));
  return [`${siteName} #${game.number}`, ...rows, window.location.origin].join("\n");
}

/** Opens the share sheet where there is one, or copies. Says what happened. */
export async function share(text: string): Promise<string> {
  if (navigator.share && matchMedia("(pointer: coarse)").matches) {
    try {
      await navigator.share({ text });
      return "";
    } catch (e) {
      if ((e as Error).name === "AbortError") return "";
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    return "Copied your results";
  } catch {
    return "Couldn’t copy. Your browser may not allow it.";
  }
}
