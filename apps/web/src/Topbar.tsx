import { useEffect, useRef, useState, type FormEvent } from "react";
import { useAccountActions, useAccounts } from "./accounts.ts";
import { useIdentity } from "./compose.ts";
import { Avatar } from "./Avatar.tsx";
import { Icon } from "./icons.tsx";
import { navigate, type Route } from "./router.ts";
import { useSession } from "./session.tsx";
import { useAdminAccess } from "./adminApi.ts";

export function Topbar({ route, searchRef, onShortcuts, onSettings }: { route: Route; searchRef: React.RefObject<HTMLInputElement | null>; onShortcuts: () => void; onSettings: () => void }) {
  const me = useSession();
  const adminAccess = useAdminAccess();
  const accountActions = useAccountActions();
  const { data: accounts = [] } = useAccounts();
  const { data: identity } = useIdentity();
  const displayName = identity?.name || me.username;
  const [query, setQuery] = useState(route.view === "search" ? route.query : "");
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setQuery(route.view === "search" ? route.query : "");
  }, [route]);

  useEffect(() => {
    if (!menuOpen) return;
    const onClick = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenuOpen(false);
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  function submit(e: FormEvent) {
    e.preventDefault();
    const q = query.trim();
    if (q) navigate({ view: "search", query: q, thread: null });
    searchRef.current?.blur();
  }


  return (
    <header style={{ height: 64, flex: "none", display: "flex", alignItems: "center", gap: 12, padding: "0 16px 0 4px", position: "relative", zIndex: 20 }}>
      <form role="search" onSubmit={submit} style={{ flex: 1, maxWidth: 760, position: "relative" }}>
        <div className="tf" style={{ height: 48, borderRadius: 12, padding: "0 6px 0 16px", gap: 12, borderColor: "var(--border-control)", background: "var(--surface)" }}>
          <Icon name="search" size={18} color="var(--text-muted)" />
          <input
            ref={searchRef}
            type="search"
            aria-label="Szukaj w poczcie"
            placeholder="Szukaj w poczcie"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setQuery("");
                e.currentTarget.blur();
              }
            }}
            style={{ fontSize: 15 }}
          />
          {query ? (
            <button
              type="button"
              className="ib sm"
              aria-label="Wyczyść wyszukiwanie"
              onClick={() => {
                setQuery("");
                if (route.view === "search") navigate({ view: "mailbox", mailbox: "inbox", thread: null });
              }}
            >
              <Icon name="x" size={16} />
            </button>
          ) : (
            <span className="kbd" aria-hidden="true">
              /
            </span>
          )}
        </div>
      </form>
      <span style={{ flex: 1 }} />
      <button type="button" className="ib" aria-label="Skróty klawiszowe (?)" onClick={onShortcuts} style={{ width: 40, height: 40, borderRadius: 9999 }}>
        <Icon name="keyboard" size={20} />
      </button>
      <div ref={menuRef} style={{ position: "relative", display: "inline-flex" }}>
        <button
          type="button"
          aria-label={`Konto: ${me.email}`}
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((v) => !v)}
          style={{
            border: 0,
            background: "transparent",
            padding: 0,
            borderRadius: 9999,
            marginLeft: 4,
            cursor: "pointer",
            display: "inline-flex",
            boxShadow: menuOpen ? "0 0 0 2px var(--app-bg),0 0 0 4px var(--accent)" : undefined,
          }}
        >
          <Avatar name={displayName} email={me.email} size={36} />
        </button>
        {menuOpen && (
          <div className="menu" role="dialog" aria-label="Konto" style={{ position: "absolute", top: 48, right: 0, width: 320, zIndex: 30, padding: 8, borderRadius: 14, boxShadow: "var(--e3)" }}>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6, padding: "16px 12px 14px", textAlign: "center" }}>
              <Avatar name={displayName} email={me.email} size={64} />
              <span style={{ font: "600 16px/24px var(--font-ui)", marginTop: 6 }}>{displayName}</span>
              <span className="hint" style={{ fontSize: 13 }}>
                {me.email}
              </span>
            </div>
            <button type="button" className="mi" onClick={() => (setMenuOpen(false), onSettings())}>
              <Icon name="settings" size={16} color="var(--text-muted)" />
              Ustawienia
            </button>
            {adminAccess.data && (
              <a className="mi" href="#/admin/domains" onClick={() => setMenuOpen(false)}>
                <Icon name="server" size={16} color="var(--text-muted)" />
                Administracja
              </a>
            )}
            <div className="sep" />
            {accounts
              .filter((a) => a.email !== me.email)
              .map((a) => (
                <button key={a.email} type="button" className="mi" onClick={() => (setMenuOpen(false), accountActions.switchTo(a.email))}>
                  <Avatar name={null} email={a.email} size={24} />
                  <span className="trunc">{a.email}</span>
                </button>
              ))}
            <button type="button" className="mi" onClick={() => (setMenuOpen(false), accountActions.add())}>
              <Icon name="userplus" size={16} color="var(--text-muted)" />
              Dodaj konto
            </button>
            <div className="sep" />
            <button type="button" className="mi" onClick={() => void accountActions.logout()}>
              <Icon name="logout" size={16} color="var(--text-muted)" />
              {accounts.length > 1 ? `Wyloguj ${me.email}` : "Wyloguj się"}
            </button>
            <div className="hint" style={{ padding: "8px 12px 4px", display: "flex", gap: 6, alignItems: "center" }}>
              <Icon name="server" size={14} />
              {window.location.hostname} · połączenie szyfrowane
            </div>
          </div>
        )}
      </div>
    </header>
  );
}
