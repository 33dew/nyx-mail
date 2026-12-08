import { useEffect, useRef, useState } from "react";
import { Icon, type IconName } from "./icons.tsx";
import { SendersPanel } from "./Senders.tsx";
import { BlockedPanel } from "./Blocked.tsx";
import { useIdentities, useIdentityActions, type Identity } from "./compose.ts";
import { setThemePreference, useThemePreference, type ThemePreference } from "./theme.ts";
import { disablePush, enablePush, pushState, type PushState } from "./push.ts";
import { api } from "./api.ts";
import { useAccountActions, useAccounts } from "./accounts.ts";
import { useSession } from "./session.tsx";
import { Avatar } from "./Avatar.tsx";
import { SAFE_BOTTOM, SAFE_TOP } from "./Mobile.tsx";

export type SettingsTab = "general" | "signature" | "senders" | "blocked" | "notifications" | "accounts";

const TABS: { id: SettingsTab; label: string; icon: IconName }[] = [
  { id: "general", label: "Ogólne", icon: "sliders" },
  { id: "signature", label: "Podpis", icon: "pen" },
  { id: "senders", label: "Adresy nadawcy", icon: "at" },
  { id: "blocked", label: "Zablokowani", icon: "shield" },
  { id: "notifications", label: "Powiadomienia", icon: "alert" },
  { id: "accounts", label: "Konta", icon: "users" },
];

export function Settings({ onClose, mobile, initialTab = "general" }: { onClose: () => void; mobile: boolean; initialTab?: SettingsTab }) {
  const [tab, setTab] = useState<SettingsTab | null>(mobile ? null : initialTab);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    ref.current?.focus();
  }, []);

  const current = TABS.find((t) => t.id === tab);
  const body = tab && (
    <>
      {tab === "general" && <GeneralPanel />}
      {tab === "signature" && <SignaturePanel />}
      {tab === "senders" && <SendersPanel />}
      {tab === "blocked" && <BlockedPanel />}
      {tab === "notifications" && <NotificationsPanel />}
      {tab === "accounts" && <AccountsPanel onDone={onClose} />}
    </>
  );

  if (mobile) {
    return (
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Ustawienia" onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), onClose())} style={{ position: "fixed", inset: 0, zIndex: 45, background: "var(--bg)", display: "flex", flexDirection: "column", outline: "none", paddingTop: SAFE_TOP }}>
        <header style={{ height: 56, display: "flex", alignItems: "center", gap: 4, padding: "0 8px 0 6px", flex: "none", borderBottom: "1px solid var(--border)" }}>
          <button type="button" className="ib" aria-label={tab ? "Wróć do ustawień" : "Zamknij ustawienia"} style={{ width: 44, height: 44 }} onClick={() => (tab ? setTab(null) : onClose())}>
            <Icon name="arrowleft" size={22} />
          </button>
          <h2 style={{ flex: 1, font: "600 18px/24px var(--font-ui)" }}>{current?.label ?? "Ustawienia"}</h2>
        </header>
        <div className="scroll" style={{ flex: 1, minHeight: 0, paddingTop: tab ? 16 : 8, paddingLeft: tab ? 16 : 0, paddingRight: tab ? 16 : 0, paddingBottom: `calc(${SAFE_BOTTOM} + 24px)` }}>
          {tab
            ? body
            : TABS.map((t) => (
                <button key={t.id} type="button" className="mi" onClick={() => setTab(t.id)} style={{ minHeight: 56, padding: "0 20px", gap: 16, borderRadius: 0, fontSize: 16, width: "100%" }}>
                  <Icon name={t.icon} size={22} color="var(--text-muted)" />
                  <span style={{ flex: 1 }}>{t.label}</span>
                  <Icon name="cright" size={18} color="var(--text-muted)" />
                </button>
              ))}
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="Ustawienia"
        className="menu"
        onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), onClose())}
        style={{ position: "absolute", top: "50%", left: "50%", transform: "translate(-50%,-50%)", width: "min(860px, calc(100% - 48px))", height: "min(640px, calc(100% - 48px))", zIndex: 50, padding: 0, borderRadius: 16, boxShadow: "var(--e3)", display: "flex", flexDirection: "row", overflow: "hidden", outline: "none" }}
      >
        <nav aria-label="Sekcje ustawień" style={{ width: 220, flex: "none", borderRight: "1px solid var(--border)", padding: "20px 10px", display: "flex", flexDirection: "column", gap: 2, background: "var(--surface-sunken)" }}>
          <h2 style={{ font: "600 18px/26px var(--font-ui)", padding: "0 12px 12px" }}>Ustawienia</h2>
          {TABS.map((t) => (
            <a
              key={t.id}
              href="#"
              className="navi"
              aria-current={tab === t.id ? "page" : undefined}
              onClick={(e) => {
                e.preventDefault();
                setTab(t.id);
              }}
            >
              <Icon name={t.icon} size={17} />
              <span>{t.label}</span>
            </a>
          ))}
        </nav>
        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "18px 20px 8px 28px" }}>
            <h3 style={{ font: "600 17px/24px var(--font-ui)" }}>{current?.label}</h3>
            <button type="button" className="ib" aria-label="Zamknij" onClick={onClose}>
              <Icon name="x" size={18} />
            </button>
          </div>
          <div className="scroll" style={{ flex: 1, minHeight: 0, padding: "8px 28px 28px" }}>
            {body}
          </div>
        </div>
      </div>
    </>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 10, paddingBottom: 24 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
        <span style={{ fontWeight: 600, fontSize: 14 }}>{title}</span>
        {hint && (
          <span className="hint" style={{ fontSize: 13, lineHeight: "19px" }}>
            {hint}
          </span>
        )}
      </div>
      {children}
    </section>
  );
}

function GeneralPanel() {
  const pref = useThemePreference();
  const options: { value: ThemePreference; label: string; icon: IconName }[] = [
    { value: "system", label: "Systemowy", icon: "monitor" },
    { value: "light", label: "Jasny", icon: "sun" },
    { value: "dark", label: "Ciemny", icon: "moon" },
  ];
  return (
    <Section title="Motyw" hint="Systemowy dopasowuje się do ustawień telefonu lub komputera. Wybór jest zapamiętywany na tym urządzeniu.">
      <div role="radiogroup" aria-label="Motyw" style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8, maxWidth: 420 }}>
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={pref === o.value}
            onClick={() => setThemePreference(o.value)}
            className="card"
            style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8, padding: "14px 8px", font: "inherit", fontSize: 13, fontWeight: 500, color: pref === o.value ? "var(--accent-text)" : "var(--text)", background: pref === o.value ? "var(--accent-soft)" : "var(--surface)", borderColor: pref === o.value ? "var(--accent)" : undefined, cursor: "pointer" }}
          >
            <Icon name={o.icon} size={22} />
            {o.label}
          </button>
        ))}
      </div>
    </Section>
  );
}

function SignaturePanel() {
  const { data: identities = [] } = useIdentities();
  const [id, setId] = useState<string | null>(null);
  const identity = identities.find((i) => i.id === id) ?? identities[0];
  return (
    <Section title="Podpis" hint="Dodawany automatycznie na końcu nowych wiadomości i odpowiedzi. Każdy adres nadawcy może mieć własny podpis.">
      {identities.length > 1 && (
        <div className="fl" style={{ maxWidth: 420 }}>
          <label htmlFor="sig-identity">Adres</label>
          <div className="tf" style={{ height: 40 }}>
            <select id="sig-identity" className="bare" value={identity?.id ?? ""} onChange={(e) => setId(e.target.value)} style={{ fontSize: 14, appearance: "auto", height: 38 }}>
              {identities.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.email}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}
      {identity && <SignatureEditor key={identity.id} identity={identity} />}
    </Section>
  );
}

function SignatureEditor({ identity }: { identity: Identity }) {
  const actions = useIdentityActions();
  const initial = identity.textSignature ?? "";
  const [text, setText] = useState(initial);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setStatus("saving");
    setError(null);
    try {
      await actions.setSignature(identity.id, text);
      setStatus("saved");
      window.setTimeout(() => setStatus("idle"), 2000);
    } catch (e) {
      setStatus("error");
      setError((e as Error).message);
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10, maxWidth: 560 }}>
      <label htmlFor="sig-text" className="sr-only">
        Treść podpisu
      </label>
      <textarea
        id="sig-text"
        rows={5}
        value={text}
        placeholder={"np.\nMichał Romanowski\nmromanowski.eu"}
        onChange={(e) => setText(e.target.value)}
        className="tf"
        style={{ padding: "10px 12px", fontSize: 15, lineHeight: "22px", resize: "vertical", fontFamily: "var(--font-ui)", minHeight: 120 }}
      />
      {error && (
        <div role="alert" className="hint" style={{ color: "var(--danger-text)" }}>
          {error}
        </div>
      )}
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <button type="button" className="btn btn-p" disabled={status === "saving" || text.trim() === initial.trim()} onClick={() => void save()}>
          {status === "saving" ? "Zapisywanie…" : "Zapisz podpis"}
        </button>
        {status === "saved" && (
          <span className="hint" role="status" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <Icon name="check" size={14} />
            Zapisano
          </span>
        )}
      </div>
    </div>
  );
}

const PUSH_TEXT: Record<PushState, string> = {
  unsupported: "Ta przeglądarka nie obsługuje powiadomień push.",
  "needs-install": "Na iPhonie powiadomienia działają tylko w zainstalowanej aplikacji. W Safari wybierz „Udostępnij” → „Do ekranu początkowego”, otwórz Nyx Mail z ikony i wróć tutaj.",
  denied: "Powiadomienia są zablokowane w ustawieniach przeglądarki lub telefonu. Odblokuj je dla poczta.mromanowski.eu i wróć tutaj.",
  off: "Powiadomienia są wyłączone na tym urządzeniu.",
  on: "Dostajesz powiadomienie o każdej nowej wiadomości w Odebranych, także gdy aplikacja jest zamknięta.",
};

function NotificationsPanel() {
  const me = useSession();
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    pushState()
      .then(setState)
      .catch(() => setState("off"));
  }, []);

  async function run(task: () => Promise<PushState | void>) {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const next = await task();
      if (next) setState(next);
    } catch (e) {
      setError((e as Error).message || "Coś poszło nie tak.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section title={`Powiadomienia dla ${me.email}`} hint="Ustawienie dotyczy tego urządzenia i tego konta. Na każdym telefonie i komputerze włączasz je osobno.">
      {state === null ? (
        <span className="hint">Sprawdzanie…</span>
      ) : (
        <>
          <div className="card" style={{ display: "flex", alignItems: "flex-start", gap: 12, padding: 16, maxWidth: 560, background: state === "on" ? "var(--accent-soft)" : "var(--surface)" }}>
            <Icon name={state === "on" ? "check" : state === "denied" || state === "unsupported" ? "alert" : "info"} size={20} color={state === "on" ? "var(--accent-text)" : "var(--text-muted)"} />
            <span style={{ flex: 1, fontSize: 14, lineHeight: "21px" }}>{PUSH_TEXT[state]}</span>
          </div>
          {error && (
            <div role="alert" className="hint" style={{ color: "var(--danger-text)" }}>
              {error}
            </div>
          )}
          {info && (
            <div role="status" className="hint">
              {info}
            </div>
          )}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {state === "off" && (
              <button type="button" className="btn btn-p" disabled={busy} onClick={() => void run(enablePush)}>
                Włącz powiadomienia
              </button>
            )}
            {state === "on" && (
              <>
                <button
                  type="button"
                  className="btn btn-o"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      const { sent } = await api.pushTest();
                      setInfo(sent ? "Wysłano testowe powiadomienie. Powinno pojawić się za chwilę." : "Brak zapisanych urządzeń.");
                    })
                  }
                >
                  Wyślij testowe
                </button>
                <button type="button" className="btn btn-g" disabled={busy} onClick={() => void run(disablePush)}>
                  Wyłącz
                </button>
              </>
            )}
          </div>
        </>
      )}
    </Section>
  );
}

function AccountsPanel({ onDone }: { onDone: () => void }) {
  const me = useSession();
  const { data: accounts = [] } = useAccounts();
  const actions = useAccountActions();
  return (
    <Section title="Zalogowane konta" hint="Możesz być zalogowany na kilku skrzynkach naraz i przełączać się między nimi bez podawania hasła.">
      <div style={{ display: "flex", flexDirection: "column", border: "1px solid var(--border)", borderRadius: 10, maxWidth: 560 }}>
        {accounts.map((a, i) => (
          <div key={a.email} style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 14px", borderTop: i ? "1px solid var(--border)" : 0 }}>
            <Avatar name={null} email={a.email} size={36} />
            <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
              <span className="trunc" style={{ fontWeight: 500 }}>
                {a.email}
              </span>
              {a.email === me.email && <span className="hint">aktywne</span>}
            </span>
            {a.email !== me.email && (
              <button type="button" className="btn btn-o" onClick={() => (onDone(), actions.switchTo(a.email))}>
                Przełącz
              </button>
            )}
          </div>
        ))}
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button type="button" className="btn btn-s" onClick={() => (onDone(), actions.add())}>
          <Icon name="userplus" size={16} />
          Dodaj konto
        </button>
        <button type="button" className="btn btn-g" onClick={() => void actions.logout()}>
          <Icon name="logout" size={16} />
          Wyloguj {me.email}
        </button>
        {accounts.length > 1 && (
          <button type="button" className="btn btn-g" onClick={() => void actions.logout(true)}>
            Wyloguj ze wszystkich
          </button>
        )}
      </div>
    </Section>
  );
}
