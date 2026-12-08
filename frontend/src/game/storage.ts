// Remembers a game in progress, so a reload resumes it. Finished results are
// kept on the server. Storage can be blocked or cleared, so every access is
// guarded and the game works without it.

const key = (gameId: number) => `${import.meta.env.VITE_TOPIC}:game:${gameId}`;

export function loadGuesses(gameId: number): number[][] {
  try {
    const saved = JSON.parse(localStorage.getItem(key(gameId)) ?? "[]");
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

export function saveGuesses(gameId: number, guesses: number[][]): void {
  try {
    localStorage.setItem(key(gameId), JSON.stringify(guesses));
  } catch {
    // The game goes on; it just won't survive a reload.
  }
}
