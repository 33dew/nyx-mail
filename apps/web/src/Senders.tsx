import { useEffect, useRef, useState, type FormEvent } from "react";
import { Icon } from "./icons.tsx";
import { useIdentities, useIdentityActions, type Identity } from "./compose.ts";
import { useSession } from "./session.tsx";

export function Senders({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="Adresy nadawcy"
        className="menu"
        onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), onClose())}
        style={{ position: "absolute", top: "50%", left: "50%", transform: "translate(-50%,-50%)", width: "min(560px, calc(100% - 32px))", maxHeight: "calc(100% - 32px)", overflow: "auto", zIndex: 50, padding: 24, borderRadius: 14, boxShadow: "var(--e3)", gap: 16 }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <h2 style={{ font: "600 18px/26px var(--font-ui)" }}>Adresy nadawcy</h2>
          <button type="button" className="ib" aria-label="Zamknij" onClick={onClose}>
            <Icon name="x" size={18} />
          </button>
        </div>
        <SendersPanel />
      </div>
    </>
  );
}

export function SendersPanel() {
  const me = useSession();
  const { data: identities = [], isLoading } = useIdentities();
  const actions = useIdentityActions();
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const domain = me.email.split("@")[1] ?? "";
  const [newName, setNewName] = useState("");
  const [newLocal, setNewLocal] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!newName && identities[0]?.name) setNewName(identities[0].name);
  }, [identities, newName]);

  async function run(task: () => Promise<void>) {
    setError(null);
    setBusy(true);
    try {
      await task();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function add(e: FormEvent) {
    e.preventDefault();
    const local = newLocal.trim().toLowerCase();
    if (!local) return;
    const email = local.includes("@") ? local : `${local}@${domain}`;
    if (identities.some((i) => i.email.toLowerCase() === email)) {
      setError("Ten adres jest już na liście.");
      return;
    }
    if (await run(() => actions.create(newName.trim(), email))) {
      setNewLocal("");
      setAdding(false);
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <p className="hint" style={{ fontSize: 13, lineHeight: "19px" }}>
          Nazwa widoczna u odbiorcy i adresy, z których możesz wysyłać. Odpowiedź wychodzi automatycznie z adresu, na który przyszła wiadomość.
        </p>
        {error && (
          <div role="alert" className="err" style={{ display: "flex", gap: 8, alignItems: "flex-start", padding: "10px 12px", borderRadius: 8, fontSize: 13, lineHeight: "18px" }}>
            <Icon name="xc" size={16} />
            <span style={{ flex: 1 }}>{error}</span>
          </div>
        )}
        <div style={{ display: "flex", flexDirection: "column", border: "1px solid var(--border)", borderRadius: 10 }}>
          {isLoading && <div className="hint" style={{ padding: 16 }}>Wczytywanie…</div>}
          {identities.map((identity, index) => (
            <SenderRow
              key={identity.id}
              identity={identity}
              primary={index === 0}
              busy={busy}
              onRename={(name) => run(() => actions.rename(identity.id, name))}
              onRemove={() => {
                if (window.confirm(`Usunąć adres nadawcy ${identity.email}?`)) void run(() => actions.remove(identity.id));
              }}
            />
          ))}
        </div>
        {adding ? (
          <form onSubmit={add} style={{ display: "flex", flexDirection: "column", gap: 12, padding: 16, border: "1px solid var(--border)", borderRadius: 10 }}>
            <div className="fl">
              <label htmlFor="sender-name">Nazwa</label>
              <div className="tf" style={{ height: 40 }}>
                <input id="sender-name" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="np. Michał Romanowski" />
              </div>
            </div>
            <div className="fl">
              <label htmlFor="sender-email">Adres</label>
              <div className="tf" style={{ height: 40 }}>
                <input id="sender-email" autoFocus value={newLocal} onChange={(e) => setNewLocal(e.target.value)} placeholder="np. kontakt" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
                {!newLocal.includes("@") && <span className="hint">@{domain}</span>}
              </div>
              <span className="hint" style={{ fontSize: 12 }}>
                Adres musi być aliasem Twojego konta na serwerze.
              </span>
            </div>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button type="button" className="btn btn-g" onClick={() => (setAdding(false), setError(null))}>
                Anuluj
              </button>
              <button type="submit" className="btn btn-p" disabled={busy || !newLocal.trim()}>
                Dodaj
              </button>
            </div>
          </form>
        ) : (
          <button type="button" className="btn btn-s" style={{ alignSelf: "flex-start" }} onClick={() => setAdding(true)}>
            <Icon name="plus" size={16} />
            Dodaj adres
          </button>
        )}
    </div>
  );
}

function SenderRow({ identity, primary, busy, onRename, onRemove }: { identity: Identity; primary: boolean; busy: boolean; onRename: (name: string) => Promise<boolean>; onRemove: () => void }) {
  const [name, setName] = useState(identity.name);
  const [saved, setSaved] = useState(false);
  useEffect(() => setName(identity.name), [identity.name]);
  const changed = name.trim() !== identity.name;

  async function save() {
    if (!changed) return;
    if (await onRename(name.trim())) {
      setSaved(true);
      window.setTimeout(() => setSaved(false), 1600);
    }
  }

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 14px", borderTop: primary ? 0 : "1px solid var(--border)", flexWrap: "wrap" }}>
      <div style={{ flex: "1 1 220px", minWidth: 0, display: "flex", flexDirection: "column", gap: 4 }}>
        <span style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14, fontWeight: 500 }}>
          <span className="trunc">{identity.email}</span>
          {primary && <span className="pill neu" style={{ fontSize: 11 }}>główny</span>}
        </span>
        <div className="tf" style={{ height: 34 }}>
          <label htmlFor={`name-${identity.id}`} className="sr-only">
            Nazwa dla {identity.email}
          </label>
          <input
            id={`name-${identity.id}`}
            value={name}
            placeholder="Dodaj nazwę, np. Michał Romanowski"
            onChange={(e) => setName(e.target.value)}
            onBlur={() => void save()}
            onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), void save())}
          />
          {saved && <Icon name="check" size={15} color="var(--success, var(--accent))" />}
        </div>
      </div>
      {!primary && identity.mayDelete !== false && (
        <button type="button" className="ib" aria-label={`Usuń ${identity.email}`} title="Usuń adres" disabled={busy} onClick={onRemove}>
          <Icon name="trash" size={16} />
        </button>
      )}
    </div>
  );
}
