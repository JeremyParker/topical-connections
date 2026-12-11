import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Link, Route, Routes } from "react-router-dom";
import { api, type DailyGame, type Play, type Topic, type User } from "./api";
import StatsPanel from "./game/StatsPanel";
import Account from "./pages/Account";
import Game from "./pages/Game";
import SignIn from "./pages/SignIn";
import { Alert, Button, linkClass } from "./ui";

// Loaded only when needed, so players don't download it.
const Studio = lazy(() => import("./studio/Studio"));

export default function App() {
  const [topic, setTopic] = useState<Topic | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [game, setGame] = useState<DailyGame | null>();
  const [plays, setPlays] = useState<Play[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    Promise.all([api.topic(), api.me(), api.today(), api.plays()])
      .then(([topic, user, game, plays]) => {
        document.title = topic.name;
        setTopic(topic);
        setUser(user);
        setGame(game);
        setPlays(plays);
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  // Signing in or out changes whose plays they are.
  function changeUser(user: User | null) {
    setUser(user);
    setPlays(null);
    api
      .plays()
      .then(setPlays)
      .catch((e: Error) => setError(e.message));
  }

  async function signOut() {
    try {
      await api.logout();
      changeUser(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  if (!topic) {
    return <main className="p-4">{error ? <Alert>{error}</Alert> : <p>Loading…</p>}</main>;
  }

  const canEdit = user !== null && user.role !== "player";
  const account = user?.email ? user : null; // anonymous players have only a cookie
  return (
    <>
      <header className="border-b border-stone-300 dark:border-stone-700">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-x-6 gap-y-2 p-4">
          <Link to="/" className="text-xl font-bold">
            {topic.name}
          </Link>
          <nav className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {plays && <StatsButton plays={plays} game={game} />}
            {canEdit && (
              <Link to="/studio" className={linkClass}>
                Studio
              </Link>
            )}
            {account ? (
              <>
                <Link to="/account" className={`text-sm wrap-anywhere ${linkClass}`}>
                  {account.email}
                </Link>
                <Button onClick={signOut}>Sign out</Button>
              </>
            ) : (
              <Link to="/sign-in" className={linkClass}>
                Sign in
              </Link>
            )}
          </nav>
        </div>
      </header>
      <main className="mx-auto grid max-w-4xl grid-cols-1 gap-4 p-4">
        {error && <Alert>{error}</Alert>}
        <Suspense fallback={<p>Loading…</p>}>
          <Routes>
            <Route
              path="/"
              element={<Game topic={topic} game={game} plays={plays} onPlays={setPlays} />}
            />
            <Route
              path="/account"
              element={
                account ? <Account user={account} onUser={setUser} /> : <NoAccess user={null} />
              }
            />
            <Route path="/sign-in" element={<SignIn onSignedIn={changeUser} />} />
            <Route
              path="/studio/*"
              element={
                canEdit ? (
                  <Studio topic={topic} isAdmin={user.role === "admin"} />
                ) : (
                  <NoAccess user={account} />
                )
              }
            />
            <Route path="*" element={<p>Page not found.</p>} />
          </Routes>
        </Suspense>
      </main>
    </>
  );
}

function StatsButton({ plays, game }: { plays: Play[]; game: DailyGame | null | undefined }) {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <Button onClick={() => dialog.current?.showModal()}>Stats</Button>
      <dialog
        ref={dialog}
        aria-labelledby="stats-title"
        className="m-auto w-[min(28rem,calc(100%-2rem))] rounded-lg bg-stone-50 p-4 text-stone-900 backdrop:bg-stone-950/60 dark:bg-stone-900 dark:text-stone-100"
        onClick={(e) => e.target === dialog.current && dialog.current.close()}
      >
        <div className="grid gap-4">
          <div className="flex items-center justify-between gap-2">
            <h2 id="stats-title">Your stats</h2>
            <Button onClick={() => dialog.current?.close()}>Close</Button>
          </div>
          <StatsPanel plays={plays} maxMistakes={game?.max_mistakes ?? 4} latest={game?.number} />
        </div>
      </dialog>
    </>
  );
}

function NoAccess({ user }: { user: User | null }) {
  if (!user) {
    return (
      <p>
        This page is for contributors. Please{" "}
        <Link to="/sign-in" className={linkClass}>
          sign in
        </Link>
        .
      </p>
    );
  }
  return <p>You’re signed in as {user.email}, which isn’t a contributor account.</p>;
}
