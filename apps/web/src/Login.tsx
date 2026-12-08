import { useEffect, useState, type FormEvent } from "react";
import { ApiError, api } from "./api.ts";
import { Icon, Logo } from "./icons.tsx";

const ERRORS: Record<string, string> = {
  invalid_credentials: "Nieprawidłowy adres e-mail lub hasło.",
  too_many_attempts: "Zbyt wiele prób logowania. Spróbuj ponownie za kilkanaście minut.",
  server_unavailable: "Serwer poczty nie odpowiada. Spróbuj ponownie za chwilę.",
  too_many_accounts: "Możesz być zalogowany najwyżej na 5 kontach naraz.",
};

export function Login({ onLoggedIn, onCancel }: { onLoggedIn: (email: string) => void; onCancel?: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [server, setServer] = useState(window.location.hostname);

  useEffect(() => {
    fetch("/api/health")
      .then((r) => r.json() as Promise<{ server?: string }>)
      .then((r) => r.server && setServer(r.server))
      .catch(() => undefined);
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const me = await api.login(email, password);
      onLoggedIn(me.email);
    } catch (e) {
      setError((e instanceof ApiError && ERRORS[e.code]) || "Nie udało się zalogować.");
      setBusy(false);
    }
  }

  return (
    <div style={{ height: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 28, padding: "40px 16px", background: "var(--bg)", position: onCancel ? "absolute" : undefined, inset: 0, zIndex: 60, overflowY: "auto" }}>
      {onCancel && (
        <button type="button" className="btn btn-g" onClick={onCancel} style={{ position: "absolute", top: "calc(env(safe-area-inset-top, 0px) + 12px)", left: 12 }}>
          <Icon name="arrowleft" size={18} />
          Wróć do poczty
        </button>
      )}
      <Logo size={40} wordSize={22} />
      <form
        className="card"
        onSubmit={submit}
        aria-label="Logowanie"
        style={{ width: "100%", maxWidth: 420, padding: 32, display: "flex", flexDirection: "column", gap: 20, borderRadius: 16, boxShadow: "var(--e1)" }}
      >
        <h1 style={{ font: "600 22px/30px var(--font-ui)", letterSpacing: "-0.01em" }}>{onCancel ? "Dodaj konto" : "Zaloguj się"}</h1>
        <p className="hint" style={{ fontSize: 14, lineHeight: "20px", marginTop: -12 }}>
          do poczty na serwerze {server}
        </p>
        {error && (
          <div role="alert" className="pill err" style={{ borderRadius: 8, padding: "8px 12px", fontSize: 13, lineHeight: "20px", whiteSpace: "normal" }}>
            <Icon name="alert" size={16} />
            {error}
          </div>
        )}
        <div className="fl">
          <label htmlFor="lg-e">Adres e-mail</label>
          <div className="tf" style={{ height: 40 }}>
            <input id="lg-e" type="email" autoComplete="username" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
        </div>
        <div className="fl">
          <label htmlFor="lg-p">Hasło</label>
          <div className="tf" style={{ height: 40, paddingRight: 4 }}>
            <input
              id="lg-p"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <button type="button" className="ib" aria-label={showPassword ? "Ukryj hasło" : "Pokaż hasło"} aria-pressed={showPassword} onClick={() => setShowPassword((v) => !v)}>
              <Icon name="eye" size={16} />
            </button>
          </div>
        </div>
        <button type="submit" className="btn btn-p" disabled={busy} style={{ height: 44, width: "100%", fontSize: 15, fontWeight: 600 }}>
          {busy ? <Icon name="loader" size={16} className="spin" /> : null}
          {busy ? "Logowanie…" : "Dalej"}
          {!busy && <Icon name="cright" size={16} />}
        </button>
        <p className="hint" style={{ textAlign: "center", fontSize: 12 }}>
          Hasło resetuje administrator Twojej domeny.
        </p>
      </form>
      <div className="hint" style={{ display: "flex", gap: 16, alignItems: "center", fontSize: 12 }}>
        <span style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <Icon name="lock" size={13} />
          Połączenie szyfrowane
        </span>
      </div>
    </div>
  );
}
