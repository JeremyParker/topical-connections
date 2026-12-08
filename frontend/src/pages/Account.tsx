import { type FormEvent, useState } from "react";
import { api, type User } from "../api";
import { Alert, Button, Field, inputClass, mutedClass } from "../ui";

export default function Account({ user, onUser }: { user: User; onUser: (user: User) => void }) {
  const [name, setName] = useState(user.display_name ?? "");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const updated = await api.updateMe(name);
      onUser(updated);
      setName(updated.display_name ?? "");
      setMessage("Saved");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mx-auto grid w-full max-w-sm gap-4">
      <h1>Your account</h1>
      <p className="wrap-anywhere">Signed in as {user.email}.</p>
      <Field label="Display name">
        <input
          className={inputClass}
          maxLength={50}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      <p className={mutedClass}>
        Shown to players in the credits of games you helped make. Leave it empty to be counted
        without your name.
      </p>
      {error && <Alert>{error}</Alert>}
      <div className="flex items-center gap-3">
        <Button variant="primary" disabled={busy}>
          Save
        </Button>
        <span role="status">{message}</span>
      </div>
    </form>
  );
}
