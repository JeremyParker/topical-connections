import { lazy, Suspense, useEffect, useState } from "react";
import { Link, Route, Routes } from "react-router-dom";
import { api, type Topic, type User } from "./api";
import Home from "./pages/Home";
import SignIn from "./pages/SignIn";
import { Alert, Button, linkClass } from "./ui";

// Loaded only when needed, so players don't download it.
const Studio = lazy(() => import("./studio/Studio"));

export default function App() {
  const [topic, setTopic] = useState<Topic | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    Promise.all([api.topic(), api.me()])
      .then(([topic, user]) => {
        document.title = topic.name;
        setTopic(topic);
        setUser(user);
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  async function signOut() {
    try {
      await api.logout();
      setUser(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  if (!topic) {
    return <main className="p-4">{error ? <Alert>{error}</Alert> : <p>Loading…</p>}</main>;
  }

  const canEdit = user !== null && user.role !== "player";
  return (
    <>
      <header className="border-b border-stone-300 dark:border-stone-700">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-x-6 gap-y-2 p-4">
          <Link to="/" className="text-xl font-bold">
            {topic.name}
          </Link>
          <nav className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {canEdit && (
              <Link to="/studio" className={linkClass}>
                Studio
              </Link>
            )}
            {user ? (
              <>
                <span className="text-sm wrap-anywhere">{user.email}</span>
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
            <Route path="/" element={<Home topic={topic} />} />
            <Route path="/sign-in" element={<SignIn onSignedIn={setUser} />} />
            <Route
              path="/studio/*"
              element={canEdit ? <Studio topic={topic} /> : <NoAccess user={user} />}
            />
            <Route path="*" element={<p>Page not found.</p>} />
          </Routes>
        </Suspense>
      </main>
    </>
  );
}

function NoAccess({ user }: { user: User | null }) {
  if (!user) {
    return (
      <p>
        The studio is for contributors. Please{" "}
        <Link to="/sign-in" className={linkClass}>
          sign in
        </Link>
        .
      </p>
    );
  }
  return <p>You’re signed in as {user.email}, which isn’t a contributor account.</p>;
}
