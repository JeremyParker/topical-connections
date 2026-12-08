const BASE = import.meta.env.VITE_API_BASE ?? "";
const TOPIC = import.meta.env.VITE_TOPIC; // vite.config.ts makes sure it's set

export type Topic = { name: string; topical_label: string };
export type User = {
  email: string | null; // empty for anonymous players, who are known by a cookie
  display_name: string | null;
  role: "player" | "contributor" | "admin";
};

export type DailyGame = {
  id: number;
  number: number;
  date: string;
  board: { word_id: number; text: string }[];
  // Easiest first. Examples are example sentences, one for each word or null.
  groups: { name: string; color: number; word_ids: number[]; examples: (string | null)[] }[];
  max_mistakes: number;
  credits: { names: string[]; others: number };
};

export type Play = {
  game_id: number;
  number: number;
  date: string;
  guesses: number[][];
  won: boolean;
  mistakes: number;
};

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function call<T>(
  method: string,
  path: string,
  body?: unknown,
  credentials: RequestCredentials = "include",
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${BASE}/api/${TOPIC}${path}`, {
      method,
      credentials,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "We couldn't reach the server. Please try again.");
  }
  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    // Validation errors have a list here rather than a message.
    const detail = data?.detail;
    throw new ApiError(
      response.status,
      typeof detail === "string" ? detail : "Something went wrong. Please check what you entered.",
    );
  }
  return data as T;
}

export const api = {
  topic: () => call<Topic>("GET", "/topic"),
  me: () =>
    call<User>("GET", "/auth/me").catch((e) => {
      if (e instanceof ApiError && e.status === 401) return null;
      throw e;
    }),
  requestCode: (email: string) => call<{ challenge: string }>("POST", "/auth/code", { email }),
  verifyCode: (challenge: string, code: string) =>
    call<User>("POST", "/auth/verify", { challenge, code }),
  logout: () => call<void>("POST", "/auth/logout"),
  updateMe: (display_name: string) => call<User>("PATCH", "/auth/me", { display_name }),
  // Without cookies, because the CDN gives everyone the same copy.
  today: () =>
    call<DailyGame>("GET", "/games/today", undefined, "omit").catch((e) => {
      if (e instanceof ApiError && e.status === 404) return null;
      throw e;
    }),
  plays: () => call<Play[]>("GET", "/plays"),
  recordPlay: (game_id: number, guesses: number[][]) =>
    call<Play[]>("POST", "/plays", { game_id, guesses }),
};
