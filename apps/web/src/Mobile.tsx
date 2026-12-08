import { useEffect, useRef, useState, type FormEvent, type PointerEvent as ReactPointerEvent } from "react";
import { useAccountActions, useAccounts } from "./accounts.ts";
import { useAdminAccess } from "./adminApi.ts";
import { Avatar } from "./Avatar.tsx";
import { colorFor, listDate } from "./format.ts";
import { Icon, Logo, Star, type IconName } from "./icons.tsx";
import type { ThreadRow } from "./mail.ts";
import { navigate, type Route } from "./router.ts";
import { useSession } from "./session.tsx";
import { useFolderItems } from "./Sidebar.tsx";
import { useIdentity } from "./compose.ts";

export const SAFE_TOP = "env(safe-area-inset-top, 0px)";
export const SAFE_BOTTOM = "env(safe-area-inset-bottom, 0px)";

export function MobileAppBar({ route, onMenu }: { route: Route; onMenu: () => void }) {
  const me = useSession();
  const searching = route.view === "search";
  const [query, setQuery] = useState(searching ? route.query : "");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setQuery(route.view === "search" ? route.query : "");
  }, [route]);

  function submit(e: FormEvent) {
    e.preventDefault();
    const q = query.trim();
    if (!q) return;
    inputRef.current?.blur();
    navigate({ view: "search", query: q, thread: null });
  }

  return (
    <header style={{ padding: "8px 12px 6px", flex: "none" }}>
      <form role="search" onSubmit={submit} className="tf" style={{ height: 52, borderRadius: 9999, padding: "0 6px 0 4px", gap: 4, background: "var(--surface)" }}>
        {searching ? (
          <button type="button" className="ib" aria-label="Wróć do Odebranych" style={{ width: 44, height: 44 }} onClick={() => navigate({ view: "mailbox", mailbox: "inbox", thread: null })}>
            <Icon name="arrowleft" size={22} />
          </button>
        ) : (
          <button type="button" className="ib" aria-label="Otwórz menu folderów" style={{ width: 44, height: 44 }} onClick={onMenu}>
            <Icon name="menu" size={22} />
          </button>
        )}
        <input ref={inputRef} type="search" enterKeyHint="search" aria-label="Szukaj w poczcie" placeholder="Szukaj w poczcie" value={query} onChange={(e) => setQuery(e.target.value)} style={{ fontSize: 16 }} />
        {query ? (
          <button type="button" className="ib" aria-label="Wyczyść" style={{ width: 44, height: 44 }} onClick={() => (setQuery(""), inputRef.current?.focus())}>
            <Icon name="x" size={20} />
          </button>
        ) : (
          <button type="button" aria-label={`Konto: ${me.email}`} onClick={onMenu} style={{ border: 0, background: "transparent", padding: 4, display: "inline-flex" }}>
            <Avatar name={me.username} email={me.email} size={34} />
          </button>
        )}
      </form>
    </header>
  );
}

const SWIPE_TRIGGER = 96;
const LONG_PRESS_MS = 450;

export function MobileRow({
  row,
  selectMode,
  selected,
  onOpen,
  onToggle,
  onStar,
  onArchive,
  onTrash,
}: {
  row: ThreadRow;
  selectMode: boolean;
  selected: boolean;
  onOpen: () => void;
  onToggle: () => void;
  onStar: () => void;
  onArchive: () => Promise<boolean>;
  onTrash: () => Promise<boolean>;
}) {
  const [dx, setDx] = useState(0);
  const [leaving, setLeaving] = useState<"left" | "right" | null>(null);
  const start = useRef<{ x: number; y: number; id: number } | null>(null);
  const mode = useRef<"idle" | "swipe" | "scroll">("idle");
  const pressTimer = useRef<number | null>(null);
  const longPressed = useRef(false);

  const subject = row.email.subject || "(bez tematu)";
  const weight = row.unread ? 600 : 400;
  const from = row.email.from?.[0];

  function clearPress() {
    if (pressTimer.current) window.clearTimeout(pressTimer.current);
    pressTimer.current = null;
  }

  function onPointerDown(e: ReactPointerEvent) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    start.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
    mode.current = "idle";
    longPressed.current = false;
    clearPress();
    pressTimer.current = window.setTimeout(() => {
      if (mode.current !== "idle") return;
      longPressed.current = true;
      navigator.vibrate?.(15);
      onToggle();
    }, LONG_PRESS_MS);
  }

  function onPointerMove(e: ReactPointerEvent) {
    const s = start.current;
    if (!s || s.id !== e.pointerId) return;
    const mx = e.clientX - s.x;
    const my = e.clientY - s.y;
    if (mode.current === "idle") {
      if (Math.abs(my) > 10) {
        mode.current = "scroll";
        clearPress();
      } else if (Math.abs(mx) > 12 && !selectMode) {
        mode.current = "swipe";
        clearPress();
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      }
    }
    if (mode.current === "swipe") setDx(mx);
  }

  function onPointerUp() {
    clearPress();
    const swiped = mode.current === "swipe";
    start.current = null;
    mode.current = "idle";
    if (!swiped) return;
    const action = dx > SWIPE_TRIGGER ? onArchive : dx < -SWIPE_TRIGGER ? onTrash : null;
    if (!action) {
      setDx(0);
      return;
    }
    setLeaving(dx > 0 ? "right" : "left");
    window.setTimeout(() => {
      void action().then((ok) => {
        if (!ok) {
          setLeaving(null);
          setDx(0);
        }
      });
    }, 160);
  }

  function onClick() {
    if (longPressed.current) {
      longPressed.current = false;
      return;
    }
    if (Math.abs(dx) > 4) return;
    if (selectMode) onToggle();
    else onOpen();
  }

  const offset = leaving === "right" ? "100%" : leaving === "left" ? "-100%" : `${dx}px`;
  const background = selected ? "var(--accent-soft)" : row.unread ? "var(--surface)" : "var(--bg)";

  return (
    <div role="listitem" style={{ position: "relative", overflow: "hidden", borderBottom: "1px solid var(--border)" }}>
      {dx > 0 && (
        <div aria-hidden="true" style={{ position: "absolute", inset: 0, background: "var(--swipe-archive)", color: "#FFFFFF", display: "flex", alignItems: "center", gap: 8, paddingLeft: 20, font: "600 13px/16px var(--font-ui)", opacity: Math.min(1, dx / SWIPE_TRIGGER) }}>
          <Icon name="archive" size={22} />
          <span>Archiwizuj</span>
        </div>
      )}
      {dx < 0 && (
        <div aria-hidden="true" style={{ position: "absolute", inset: 0, background: "var(--swipe-delete)", color: "#FFFFFF", display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 8, paddingRight: 24, font: "600 13px/16px var(--font-ui)", opacity: Math.min(1, -dx / SWIPE_TRIGGER) }}>
          <span>Usuń</span>
          <Icon name="trash" size={22} />
        </div>
      )}
      <div
        role="button"
        tabIndex={0}
        aria-pressed={selectMode ? selected : undefined}
        aria-label={`${row.unread ? "Nieprzeczytana. " : ""}${row.participants.join(", ")}: ${subject}, ${listDate(row.email.receivedAt)}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => (clearPress(), (start.current = null), (mode.current = "idle"), setDx(0))}
        onContextMenu={(e) => e.preventDefault()}
        onClick={onClick}
        onKeyDown={(e) => e.key === "Enter" && onClick()}
        style={{
          position: "relative",
          display: "flex",
          gap: 12,
          padding: "12px 16px",
          background,
          color: "var(--text)",
          transform: `translateX(${offset})`,
          transition: start.current ? "none" : "transform .16s ease",
          touchAction: "pan-y",
          userSelect: "none",
          WebkitUserSelect: "none",
          WebkitTouchCallout: "none",
          cursor: "pointer",
          boxShadow: dx ? "0 0 16px -8px rgba(0,0,0,.25)" : undefined,
        }}
      >
        {selectMode && selected ? (
          <span aria-hidden="true" style={{ width: 40, height: 40, borderRadius: 9999, background: "var(--accent)", color: "var(--on-accent)", display: "inline-flex", alignItems: "center", justifyContent: "center", flex: "none" }}>
            <Icon name="check" size={20} strokeWidth={2.5} />
          </span>
        ) : (
          <Avatar name={from?.name} email={from?.email ?? "?"} size={40} />
        )}
        <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 1 }}>
          <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
            {row.unread && <span className="dot" style={{ background: "var(--unread)" }} aria-hidden="true" />}
            <span className="trunc" style={{ flex: 1, fontSize: 15, lineHeight: "20px", fontWeight: weight }}>
              {row.participants.join(", ")}
              {row.count > 1 && (
                <span className="num" style={{ fontWeight: 400, color: "var(--text-muted)", fontSize: 13 }}>
                  {" "}
                  {row.count}
                </span>
              )}
            </span>
            <span className="num" style={{ fontSize: 12, color: row.unread ? "var(--text)" : "var(--text-muted)", fontWeight: weight }}>
              {listDate(row.email.receivedAt)}
            </span>
          </span>
          <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span className="trunc" style={{ flex: 1, fontSize: 14, lineHeight: "20px", fontWeight: weight }}>
              {subject}
            </span>
            {row.email.hasAttachment && <Icon name="clip" size={14} color="var(--text-muted)" />}
          </span>
          <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span className="trunc" style={{ flex: 1, fontSize: 14, lineHeight: "20px", color: "var(--text-muted)" }}>
              {row.email.preview}
            </span>
            <button
              type="button"
              aria-label={row.flagged ? "Usuń gwiazdkę" : "Oznacz gwiazdką"}
              aria-pressed={row.flagged}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => (e.stopPropagation(), onStar())}
              style={{ border: 0, background: "transparent", padding: 6, margin: -6, display: "inline-flex", color: "inherit" }}
            >
              <Star on={row.flagged} size={18} />
            </button>
          </span>
        </span>
      </div>
    </div>
  );
}

export function MobileFab({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      className="btn btn-p"
      aria-label="Napisz wiadomość"
      onClick={onClick}
      style={{ position: "absolute", right: 16, bottom: `calc(${SAFE_BOTTOM} + 16px)`, height: 56, borderRadius: 18, padding: "0 20px 0 18px", gap: 10, fontSize: 15, fontWeight: 600, boxShadow: "var(--e3)", zIndex: 8 }}
    >
      <Icon name="pen" size={20} />
      Napisz
    </button>
  );
}

export function MobileBottomActions({ items }: { items: { icon: IconName; label: string; onClick: () => void; disabled?: boolean }[] }) {
  return (
    <nav aria-label="Akcje" style={{ flex: "none", background: "var(--surface)", borderTop: "1px solid var(--border)", boxShadow: "0 -4px 12px -6px rgba(0,0,0,.12)", position: "relative", zIndex: 9, paddingBottom: SAFE_BOTTOM }}>
      <div style={{ display: "flex", padding: "0 4px" }}>
        {items.map((item) => (
          <button
            key={item.label}
            type="button"
            onClick={item.onClick}
            disabled={item.disabled}
            style={{ flex: 1, border: 0, background: "transparent", color: "var(--text)", display: "flex", flexDirection: "column", alignItems: "center", gap: 4, padding: "8px 0", font: "500 11px/14px var(--font-ui)", minHeight: 56, justifyContent: "center", opacity: item.disabled ? 0.4 : 1 }}
          >
            <Icon name={item.icon} size={22} />
            {item.label}
          </button>
        ))}
      </div>
    </nav>
  );
}

export function MobileDrawer({ route, onClose, onSettings }: { route: Route; onClose: () => void; onSettings: () => void }) {
  const adminAccess = useAdminAccess();
  const me = useSession();
  const accountActions = useAccountActions();
  const { data: accounts = [] } = useAccounts();
  const [showAccounts, setShowAccounts] = useState(false);
  const { data: identity } = useIdentity();
  const { items, labels, isCurrent } = useFolderItems(route);
  const ref = useRef<HTMLElement>(null);
  const [dx, setDx] = useState(0);
  const start = useRef<number | null>(null);

  useEffect(() => {
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  function go(r: Route) {
    navigate(r);
    onClose();
  }

  const name = identity?.name || me.username;
  const link = (key: string, content: React.ReactNode, current: boolean, onClick: () => void) => (
    <a
      key={key}
      href="#"
      className="navi"
      aria-current={current ? "page" : undefined}
      onClick={(e) => (e.preventDefault(), onClick())}
      style={{ height: 48, fontSize: 15, gap: 16, padding: "0 16px", flex: "none" }}
    >
      {content}
    </a>
  );

  return (
    <>
      <div className="scrim" style={{ zIndex: 20, opacity: 1 + Math.min(0, dx) / 312 }} onClick={onClose} />
      <nav
        ref={ref}
        tabIndex={-1}
        aria-label="Foldery"
        onTouchStart={(e) => (start.current = e.touches[0]?.clientX ?? null)}
        onTouchMove={(e) => start.current !== null && setDx(Math.min(0, (e.touches[0]?.clientX ?? 0) - start.current))}
        onTouchEnd={() => {
          if (dx < -80) onClose();
          else setDx(0);
          start.current = null;
        }}
        style={{ position: "fixed", top: 0, left: 0, bottom: 0, width: "min(312px, 85vw)", zIndex: 21, background: "var(--surface)", borderRadius: "0 18px 18px 0", boxShadow: "var(--e3)", display: "flex", flexDirection: "column", overflow: "hidden", outline: "none", transform: `translateX(${dx}px)`, transition: start.current === null ? "transform .2s ease" : "none", paddingTop: SAFE_TOP, paddingBottom: SAFE_BOTTOM }}
      >
        <div style={{ padding: "8px 12px 12px 20px", display: "flex", alignItems: "center", justifyContent: "space-between", flex: "none" }}>
          <Logo size={30} />
          <button type="button" className="ib" aria-label="Zamknij menu" style={{ width: 44, height: 44 }} onClick={onClose}>
            <Icon name="x" size={22} />
          </button>
        </div>
        <button
          type="button"
          className="card"
          aria-expanded={showAccounts}
          aria-label="Przełącz konto"
          onClick={() => setShowAccounts((v) => !v)}
          style={{ margin: "0 12px 8px", padding: "10px 12px", display: "flex", alignItems: "center", gap: 12, background: "var(--surface-sunken)", flex: "none", font: "inherit", color: "var(--text)", textAlign: "left", cursor: "pointer" }}
        >
          <Avatar name={name} email={me.email} size={36} />
          <span style={{ flex: 1, display: "flex", flexDirection: "column", minWidth: 0 }}>
            <span className="trunc" style={{ fontWeight: 600 }}>
              {name}
            </span>
            <span className="hint trunc" style={{ fontSize: 13 }}>
              {me.email}
            </span>
          </span>
          {accounts.length > 1 && <span className="pill acc num">+{accounts.length - 1}</span>}
          <Icon name={showAccounts ? "cup" : "cdown"} size={18} color="var(--text-muted)" />
        </button>
        {showAccounts && (
          <div style={{ margin: "0 12px 8px", display: "flex", flexDirection: "column", gap: 2, flex: "none" }}>
            {accounts
              .filter((a) => a.email !== me.email)
              .map((a) => (
                <button key={a.email} type="button" className="mi" onClick={() => (onClose(), accountActions.switchTo(a.email))} style={{ minHeight: 48, fontSize: 15, gap: 12 }}>
                  <Avatar name={null} email={a.email} size={28} />
                  <span className="trunc">{a.email}</span>
                </button>
              ))}
            <button type="button" className="mi" onClick={() => (onClose(), accountActions.add())} style={{ minHeight: 48, fontSize: 15, gap: 12 }}>
              <span style={{ width: 28, display: "inline-flex", justifyContent: "center" }}>
                <Icon name="userplus" size={20} color="var(--text-muted)" />
              </span>
              Dodaj konto
            </button>
          </div>
        )}
        <div className="scroll" style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
          <div style={{ padding: "0 8px", display: "flex", flexDirection: "column", gap: 2 }}>
            {items.map((item) =>
              link(
                item.key,
                <>
                  <Icon name={item.icon} size={22} />
                  <span>{item.label}</span>
                  {item.count > 0 && (
                    <span className="num" style={{ marginLeft: "auto", fontSize: 13, fontWeight: item.current || item.bold ? 600 : 400 }}>
                      {item.count}
                    </span>
                  )}
                </>,
                item.current,
                () => go(item.route),
              ),
            )}
          </div>
          {labels.length > 0 && (
            <>
              <div className="th" style={{ padding: "16px 24px 6px" }}>
                Etykiety
              </div>
              <div style={{ padding: "0 8px", display: "flex", flexDirection: "column", gap: 2 }}>
                {labels.map((m) =>
                  link(
                    m.id,
                    <>
                      <span style={{ width: 22, display: "inline-flex", justifyContent: "center" }}>
                        <span className="dot" style={{ background: `var(--l${colorFor(m.name)}-dot)`, width: 10, height: 10 }} />
                      </span>
                      <span className="trunc">{m.name}</span>
                      {m.unreadThreads > 0 && (
                        <span className="num" style={{ marginLeft: "auto", fontSize: 13, fontWeight: 600 }}>
                          {m.unreadThreads}
                        </span>
                      )}
                    </>,
                    isCurrent(m),
                    () => go({ view: "mailbox", mailbox: m.id, thread: null }),
                  ),
                )}
              </div>
            </>
          )}
        </div>
        <div className="sep" style={{ margin: "0 16px" }} />
        <div style={{ padding: "4px 8px", display: "flex", flexDirection: "column", flex: "none" }}>
          {link("settings", <><Icon name="settings" size={22} /><span>Ustawienia</span></>, false, () => (onClose(), onSettings()))}
          {adminAccess.data && link("admin", <><Icon name="server" size={22} /><span>Administracja</span></>, false, () => (onClose(), (window.location.hash = "#/admin/domains")))}
          {link("logout", <><Icon name="logout" size={22} /><span>{accounts.length > 1 ? "Wyloguj to konto" : "Wyloguj się"}</span></>, false, () => void accountActions.logout())}
        </div>
      </nav>
    </>
  );
}
