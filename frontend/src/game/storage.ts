// Remembers a game in progress, so a reload resumes it. Finished results are
// kept on the server. Storage can be blocked or cleared, so every access is
// guarded and the game works without it.

// Public games and reviewed candidates are numbered separately
export type PlayKind = "game" | "review";

const key = (kind: PlayKind, id: number) => `${import.meta.env.VITE_TOPIC}:${kind}:${id}`;

export function loadGuesses(kind: PlayKind, id: number): number[][] {
  try {
    const saved = JSON.parse(localStorage.getItem(key(kind, id)) ?? "[]");
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

export function saveGuesses(kind: PlayKind, id: number, guesses: number[][]): void {
  try {
    localStorage.setItem(key(kind, id), JSON.stringify(guesses));
  } catch {
    // The game goes on; it just won't survive a reload.
  }
}
