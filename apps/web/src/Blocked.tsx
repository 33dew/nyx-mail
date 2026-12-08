import { useEffect, useState } from "react";
import { Icon } from "./icons.tsx";
import { Dialog, ErrorNote } from "./AdminUi.tsx";
import { matchesBlock, normalizeBlockEntry, useBlockActions, useBlockedSenders } from "./blocked.ts";

const FREE_MAIL = new Set(["gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "live.com", "yahoo.com", "icloud.com", "me.com", "wp.pl", "o2.pl", "onet.pl", "op.pl", "interia.pl", "poczta.fm", "gazeta.pl", "tlen.pl", "proton.me", "protonmail.com", "gmx.com", "gmx.net"]);

export function BlockSenderDialog({ name, email, onClose, onBlocked }: { name: string | null; email: string; onClose: () => void; onBlocked: (moved: number) => void }) {
  const actions = useBlockActions();
  const domain = email.toLowerCase().split("@")[1] ?? "";
  const freeMail = FREE_MAIL.has(domain);
  const [scope, setScope] = useState<"address" | "domain">("address");
  const [move, setMove] = useState(true);
  const [count, setCount] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const entry = scope === "domain" ? `@${domain}` : email.toLowerCase();

  useEffect(() => {
    let alive = true;
    setCount(null);
    actions
      .countExisting(entry)
      .then((ids) => alive && setCount(ids.length))
      .catch(() => alive && setCount(0));
    return () => {
      alive = false;
    };
  }, [entry]);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const moved = await actions.block(entry, move);
      onBlocked(moved);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Nie udało się zablokować nadawcy.");
      setBusy(false);
    }
  };

  return (
    <Dialog
      title="Zablokować nadawcę?"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-g" onClick={onClose}>
            Anuluj
          </button>
          <button type="button" className="btn btn-d" disabled={busy} onClick={submit}>
            {busy ? "Blokowanie…" : "Zablokuj"}
          </button>
        </>
      }
    >
      <p style={{ margin: 0 }}>
        Nowe wiadomości od {name ? <strong>{name}</strong> : null} {name ? `(${email})` : <strong>{email}</strong>} będą od razu trafiać do Spamu, a nie do Odebranych.
      </p>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <label style={{ display: "flex", gap: 10, alignItems: "center", cursor: "pointer" }}>
          <input type="radio" className="rd" name="block-scope" checked={scope === "address"} onChange={() => setScope("address")} />
          <span>
            Tylko ten adres <span className="mono hint">{email.toLowerCase()}</span>
          </span>
        </label>
        <label style={{ display: "flex", gap: 10, alignItems: "flex-start", cursor: freeMail ? "default" : "pointer", opacity: freeMail ? 0.55 : 1 }}>
          <input type="radio" className="rd" name="block-scope" disabled={freeMail} checked={scope === "domain"} onChange={() => setScope("domain")} style={{ marginTop: 2 }} />
          <span>
            Całą domenę <span className="mono hint">@{domain}</span>
            {freeMail && <span className="hint" style={{ display: "block" }}>Niedostępne dla publicznych skrzynek, zablokowałoby wszystkich użytkowników {domain}.</span>}
          </span>
        </label>
      </div>
      <label style={{ display: "flex", gap: 10, alignItems: "flex-start", cursor: "pointer", paddingTop: 4 }}>
        <input type="checkbox" className="cb" checked={move} onChange={(e) => setMove(e.target.checked)} style={{ marginTop: 2 }} />
        <span>
          Przenieś też dotychczasowe wiadomości do Spamu
          <span className="hint" style={{ display: "block" }}>{count === null ? "Liczenie…" : count === 0 ? "Brak innych wiadomości od tego nadawcy." : `${count} ${count === 1 ? "wiadomość" : "wiadomości"} w skrzynce.`}</span>
        </span>
      </label>
      {error && <ErrorNote>{error}</ErrorNote>}
    </Dialog>
  );
}

export function useSenderBlock(email: string | undefined) {
  const { data: list = [] } = useBlockedSenders();
  return email ? matchesBlock(email, list) : undefined;
}

export function BlockedPanel() {
  const { data: list = [], isPending, isError } = useBlockedSenders();
  const actions = useBlockActions();
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const entry = normalizeBlockEntry(draft);

  const add = async () => {
    if (!entry) return;
    setBusy("add");
    setError(null);
    try {
      await actions.block(entry, true);
      setDraft("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Nie udało się zablokować.");
    } finally {
      setBusy(null);
    }
  };

  const remove = async (id: string) => {
    setBusy(id);
    setError(null);
    try {
      await actions.unblock(id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Nie udało się odblokować.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <p className="hint" style={{ margin: 0, fontSize: 13, lineHeight: "19px" }}>
        Poczta od zablokowanych adresów i domen trafia od razu do Spamu. Blokadę ustawisz też w otwartej wiadomości przyciskiem „Zablokuj nadawcę”.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
        style={{ display: "flex", gap: 8 }}
      >
        <div className="tf" style={{ flex: 1, borderColor: draft && !entry ? "var(--danger)" : undefined }}>
          <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="adres@domena.pl lub @domena.pl" autoCapitalize="none" autoCorrect="off" spellCheck={false} style={{ fontSize: 16 }} />
        </div>
        <button type="submit" className="btn btn-p" disabled={!entry || busy === "add"}>
          Zablokuj
        </button>
      </form>
      {error && <ErrorNote>{error}</ErrorNote>}
      {isError && <ErrorNote>Nie udało się wczytać listy zablokowanych.</ErrorNote>}
      {!isPending && !isError && list.length === 0 && <span className="hint">Nikogo jeszcze nie zablokowano.</span>}
      {list.length > 0 && (
        <div className="card" style={{ overflow: "hidden" }}>
          {list.map((b) => (
            <div key={b.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "8px 8px 8px 14px", borderBottom: "1px solid var(--border)" }}>
              <Icon name={b.address.startsWith("@") ? "globe" : "mail"} size={16} color="var(--text-muted)" />
              <span className="mono trunc" style={{ flex: 1, fontSize: 13 }}>
                {b.address}
              </span>
              {b.address.startsWith("@") && <span className="hint">cała domena</span>}
              <button type="button" className="btn btn-g" style={{ height: 30, fontSize: 13 }} disabled={busy === b.id} onClick={() => void remove(b.id)}>
                Odblokuj
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
