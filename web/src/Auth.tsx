import { useState, type FormEvent } from "react";
import { login, register, type User } from "./api";

interface Props {
  onSignedIn: (user: User) => void;
}

export function Auth({ onSignedIn }: Props) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);

    try {
      const user =
        mode === "login"
          ? await login(email, password)
          : await register(email, password, inviteCode.trim() || undefined);
      onSignedIn(user);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-card panel">
      <h2>{mode === "login" ? "Sign in to Relay" : "Create an account"}</h2>

      <form onSubmit={(e) => void submit(e)}>
        <label htmlFor="email">Email</label>
        <input
          id="email"
          type="email"
          value={email}
          autoComplete="username"
          onChange={(e) => setEmail(e.target.value)}
          required
        />

        <label htmlFor="password">Password</label>
        <input
          id="password"
          type="password"
          value={password}
          autoComplete={mode === "login" ? "current-password" : "new-password"}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
        {mode === "register" && (
          <>
            <p className="muted" style={{ marginTop: 8 }}>
              Use at least 12 characters.
            </p>
            <label htmlFor="invite-code">Invite code, if required</label>
            <input
              id="invite-code"
              type="password"
              autoComplete="off"
              value={inviteCode}
              maxLength={256}
              onChange={(event) => setInviteCode(event.target.value)}
            />
          </>
        )}

        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}

        <button className="primary full" type="submit" disabled={busy}>
          {busy ? "Working…" : mode === "login" ? "Sign in" : "Create account"}
        </button>
      </form>

      <p className="switch">
        {mode === "login" ? "No account? " : "Already have one? "}
        <button
          type="button"
          onClick={() => {
            setMode(mode === "login" ? "register" : "login");
            setError(null);
          }}
        >
          {mode === "login" ? "Create one" : "Sign in"}
        </button>
      </p>
    </div>
  );
}
