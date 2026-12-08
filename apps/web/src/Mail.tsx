import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { HintFooter, SkeletonRows, ThreadList } from "./ThreadList.tsx";
import { ThreadView } from "./ThreadView.tsx";
import { Sidebar } from "./Sidebar.tsx";
import { Topbar } from "./Topbar.tsx";
import { Shortcuts } from "./Shortcuts.tsx";
import { Compose } from "./Compose.tsx";
import { Settings } from "./Settings.tsx";
import { setBadge } from "./push.ts";
import { MobileAppBar, MobileBottomActions, MobileDrawer, MobileFab, MobileRow, SAFE_TOP } from "./Mobile.tsx";
import { blankCompose, draftCompose, replyCompose, useIdentities, type ComposeInit, type ReplyMode } from "./compose.ts";
import { Icon } from "./icons.tsx";
import { PAGE_SIZE, fetchThreadEmails, findRole, mailboxLabel, useMailActions, useMailboxes, useThreads, type EmailFull, type ThreadRow, type View } from "./mail.ts";
import { navigate, useRoute, type Route } from "./router.ts";
import { plural } from "./format.ts";
import { useSession } from "./session.tsx";

function useWidth() {
  const [width, setWidth] = useState(window.innerWidth);
  useEffect(() => {
    const onResize = () => setWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return width;
}

function withThread(route: Route, thread: string | null): Route {
  return { ...route, thread };
}

export function Mail() {
  const me = useSession();
  const route = useRoute();
  const width = useWidth();
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const { data: mailboxes } = useMailboxes();
  const actions = useMailActions();
  const [position, setPosition] = useState(0);
  const [focused, setFocused] = useState(0);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [shortcuts, setShortcuts] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [compose, setCompose] = useState<ComposeInit | null>(null);
  const [settings, setSettings] = useState(false);
  const [drawer, setDrawer] = useState(false);

  const currentMailbox = useMemo(() => {
    if (route.view !== "mailbox" || !mailboxes) return null;
    return mailboxes.find((m) => m.id === route.mailbox) ?? findRole(mailboxes, route.mailbox) ?? null;
  }, [route, mailboxes]);

  const view: View | null = useMemo(() => {
    if (route.view === "starred") return { kind: "starred" };
    if (route.view === "search") return { kind: "search", query: route.query };
    return currentMailbox ? { kind: "mailbox", mailboxId: currentMailbox.id } : null;
  }, [route, currentMailbox]);

  const viewKey = JSON.stringify(view);
  useEffect(() => {
    setPosition(0);
    setFocused(0);
    setSelected(new Set());
  }, [viewKey]);

  const threads = useThreads(view ?? { kind: "mailbox", mailboxId: "" }, position, me.email);
  const rows = view ? (threads.data?.rows ?? []) : [];
  const total = threads.data?.total ?? 0;
  const mobile = width < 760;
  const split = Boolean(route.thread) && width >= 1180;
  const showList = !route.thread || split;
  const activeIndex = route.thread ? rows.findIndex((r) => r.threadId === route.thread) : -1;

  const flash = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast((t) => (t === message ? null : t)), 3000);
  }, []);

  const startCompose = useCallback(
    (init: ComposeInit) => {
      if (compose) {
        flash("Najpierw wyślij albo zamknij otwartą wiadomość");
        return;
      }
      setCompose(init);
    },
    [compose, flash],
  );

  const { data: identities = [] } = useIdentities();
  const reply = useCallback((email: EmailFull, mode: ReplyMode, typed?: string) => startCompose(replyCompose(email, mode, identities, me.email, typed)), [startCompose, identities, me.email]);

  const open = useCallback(
    (row: ThreadRow) => {
      if (currentMailbox?.role === "drafts") {
        void fetchThreadEmails(me.accountId, row.threadId).then((emails) => {
          const draft = [...emails].reverse().find((e) => e.keywords.$draft) ?? emails[emails.length - 1];
          if (draft) startCompose(draftCompose(draft, identities));
        });
        return;
      }
      navigate(withThread(route, row.threadId));
    },
    [route, currentMailbox, me.accountId, startCompose, identities],
  );
  const back = useCallback(() => navigate(withThread(route, null)), [route]);

  const afterThreadAction = useCallback(() => {
    const next = rows[activeIndex + 1] ?? rows[activeIndex - 1];
    navigate(withThread(route, split && next ? next.threadId : null));
  }, [rows, activeIndex, route, split]);

  const targetRows = useCallback((): ThreadRow[] => {
    if (selected.size) return rows.filter((r) => selected.has(r.threadId));
    const row = route.thread ? rows[activeIndex] : rows[focused];
    return row ? [row] : [];
  }, [selected, rows, route.thread, activeIndex, focused]);

  const trashId = findRole(mailboxes, "trash")?.id;
  const inTrash = Boolean(currentMailbox && currentMailbox.id === trashId);

  const attempt = async (task: () => Promise<unknown>, success?: string): Promise<boolean> => {
    try {
      await task();
      if (success) flash(success);
      setSelected(new Set());
      return true;
    } catch (e) {
      flash((e as Error).message || "Nie udało się wykonać akcji");
      return false;
    }
  };

  const bulk = {
    archive: async (list: ThreadRow[]) =>
      list.length > 0 && attempt(() => actions.archive(list.flatMap((r) => r.emailIds), currentMailbox?.id ?? null), list.length > 1 ? `Zarchiwizowano ${list.length} wątki` : "Zarchiwizowano wątek"),
    trash: async (list: ThreadRow[]) =>
      list.length > 0 && attempt(() => actions.trash(list.flatMap((r) => r.emailIds), inTrash), inTrash ? "Usunięto na zawsze" : list.length > 1 ? `Przeniesiono ${list.length} wątki do kosza` : "Przeniesiono do kosza"),
    seen: async (list: ThreadRow[], seen: boolean) => list.length > 0 && attempt(() => actions.setSeen(list.flatMap((r) => r.emailIds), seen)),
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.closest("input, textarea, [contenteditable=true], select, [role=dialog]")) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const go = (index: number) => {
        const clamped = Math.max(0, Math.min(rows.length - 1, index));
        setFocused(clamped);
        listRef.current?.querySelector(`[data-index="${clamped}"]`)?.scrollIntoView({ block: "nearest" });
        return clamped;
      };
      switch (e.key) {
        case "/":
          e.preventDefault();
          searchRef.current?.focus();
          break;
        case "?":
          setShortcuts((v) => !v);
          break;
        case "c":
          e.preventDefault();
          startCompose(blankCompose());
          break;
        case "Escape":
          if (shortcuts) setShortcuts(false);
          else if (selected.size) setSelected(new Set());
          else if (route.thread) back();
          break;
        case "j":
          if (route.thread) {
            const next = rows[activeIndex + 1];
            if (next) open(next);
          } else go(focused + 1);
          break;
        case "k":
          if (route.thread) {
            const prev = rows[activeIndex - 1];
            if (prev) open(prev);
          } else go(focused - 1);
          break;
        case "o":
        case "Enter": {
          const row = rows[focused];
          if (row && !route.thread) open(row);
          break;
        }
        case "u":
          if (route.thread) back();
          break;
        case "x": {
          const row = rows[focused];
          if (row) setSelected((s) => {
            const n = new Set(s);
            if (n.has(row.threadId)) n.delete(row.threadId);
            else n.add(row.threadId);
            return n;
          });
          break;
        }
        case "e":
          void bulk.archive(targetRows()).then(() => route.thread && afterThreadAction());
          break;
        case "#":
          void bulk.trash(targetRows()).then(() => route.thread && afterThreadAction());
          break;
        case "s": {
          const list = targetRows();
          const on = !list.every((r) => r.flagged);
          void actions.setFlagged(list.map((r) => r.email.id), on);
          break;
        }
        case "I":
          if (e.shiftKey) void bulk.seen(targetRows(), true);
          break;
        case "U":
          if (e.shiftKey) void bulk.seen(targetRows(), false);
          break;
        case "g":
          break;
        default:
          return;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const title = route.view === "starred" ? "Oznaczone gwiazdką" : route.view === "search" ? `Wyniki dla „${route.query}”` : currentMailbox ? mailboxLabel(currentMailbox) : "";
  useEffect(() => {
    const unread = findRole(mailboxes, "inbox")?.unreadThreads ?? 0;
    document.title = `${title ? `${title} · ` : ""}${unread ? `(${unread}) ` : ""}Nyx Mail`;
    setBadge(unread);
  }, [title, mailboxes]);

  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.threadId));
  const someSelected = selected.size > 0 && !allSelected;
  const rangeLabel = total ? `${position + 1}–${Math.min(position + PAGE_SIZE, total)} z ${total.toLocaleString("pl-PL")}` : threads.isFetching ? "Wczytywanie…" : "0 wątków";

  const list = (
    <section aria-label="Lista wątków" style={{ width: split ? 420 : undefined, flex: split ? "none" : 1, borderRight: split ? "1px solid var(--border)" : 0, display: "flex", flexDirection: "column", minHeight: 0, minWidth: 0, position: "relative" }}>
      {threads.isFetching && (
        <div style={{ height: 3, background: "var(--accent-soft)", overflow: "hidden", position: "absolute", top: 0, left: 0, right: 0, zIndex: 5 }} role="progressbar" aria-label="Wczytywanie wiadomości">
          <span className="ibar" style={{ display: "block", width: "40%", height: "100%", background: "var(--accent)" }} />
        </div>
      )}
      {selected.size > 0 && !split ? (
        <div role="toolbar" aria-label="Akcje dla zaznaczonych wątków" style={{ height: 52, flex: "none", display: "flex", alignItems: "center", gap: 4, padding: "0 12px 0 16px", borderBottom: "1px solid var(--border)", background: "var(--accent-soft)" }}>
          <input type="checkbox" className={`cb${someSelected ? " mixed" : ""}`} checked={allSelected} aria-checked={someSelected ? "mixed" : allSelected} aria-label="Zaznacz wszystkie" onChange={() => setSelected(allSelected ? new Set() : new Set(rows.map((r) => r.threadId)))} style={{ marginRight: 10 }} />
          <span role="status" style={{ fontWeight: 600, fontSize: 13, color: "var(--accent-text)", marginRight: 12 }}>
            Zaznaczono {selected.size}
          </span>
          <span style={{ width: 1, height: 24, background: "var(--border-strong)", margin: "0 6px" }} />
          <BulkButton icon="archive" label="Archiwizuj" kbd="e" onClick={() => bulk.archive(targetRows())} />
          <BulkButton icon="trash" label={inTrash ? "Usuń na zawsze" : "Usuń"} kbd="#" onClick={() => bulk.trash(targetRows())} />
          <BulkButton icon="mailopen" label="Oznacz jako przeczytane" onClick={() => bulk.seen(targetRows(), true)} />
          <BulkButton icon="mail" label="Nieprzeczytane" onClick={() => bulk.seen(targetRows(), false)} />
          <span style={{ flex: 1 }} />
          <button type="button" className="btn btn-g" style={{ height: 32, fontSize: 13 }} onClick={() => setSelected(new Set())}>
            Odznacz<span className="kbd">Esc</span>
          </button>
        </div>
      ) : (
        <div role="toolbar" aria-label="Lista wątków" style={{ height: 52, flex: "none", display: "flex", alignItems: "center", gap: 2, padding: "0 12px 0 16px", borderBottom: "1px solid var(--border)" }}>
          {!split && (
            <input type="checkbox" className="cb" checked={allSelected} aria-label="Zaznacz wszystkie wątki" disabled={!rows.length} onChange={() => setSelected(allSelected ? new Set() : new Set(rows.map((r) => r.threadId)))} style={{ marginRight: 8 }} />
          )}
          <button type="button" className="ib" aria-label="Odśwież" onClick={() => void threads.refetch()}>
            <Icon name="refresh" size={17} className={threads.isFetching ? "spin" : undefined} />
          </button>
          {!split && (
            <span className="trunc" style={{ fontSize: 13, fontWeight: 600, marginLeft: 8 }}>
              {title}
            </span>
          )}
          <span style={{ flex: 1 }} />
          <span className="num" style={{ fontSize: 12, color: "var(--text-muted)", marginRight: 8 }}>
            {rangeLabel}
          </span>
          <button type="button" className="ib" aria-label="Nowsze" disabled={position === 0} onClick={() => setPosition((p) => Math.max(0, p - PAGE_SIZE))}>
            <Icon name="cleft" size={18} />
          </button>
          <button type="button" className="ib" aria-label="Starsze" disabled={position + PAGE_SIZE >= total} onClick={() => setPosition((p) => p + PAGE_SIZE)}>
            <Icon name="cright" size={18} />
          </button>
        </div>
      )}
      <div ref={listRef} className="scroll" style={{ flex: 1, minHeight: 0 }}>
        {!threads.data && (threads.isPending || !view) ? (
          <SkeletonRows />
        ) : threads.isError ? (
          <EmptyState icon="alert" title="Nie udało się wczytać poczty" text="Sprawdź połączenie i spróbuj ponownie." />
        ) : rows.length === 0 ? (
          route.view === "search" ? (
            <EmptyState icon="search" title={`Brak wyników dla „${route.query}”`} text="Spróbuj innych słów albo sprawdź pisownię. Szukamy we wszystkich folderach poza Spamem i Koszem." />
          ) : (
            <EmptyState icon="moon" title={currentMailbox?.role === "inbox" ? "Wszystko przeczytane" : "Pusto"} text={currentMailbox?.role === "inbox" ? "Odebrane są puste. Nowe wiadomości pojawią się tutaj same." : "W tym folderze nie ma żadnych wiadomości."} />
          )
        ) : (
          <ThreadList
            rows={rows}
            labels={(mailboxes ?? []).filter((m) => !m.role && m.id !== currentMailbox?.id)}
            focused={focused}
            selected={selected}
            activeThread={route.thread}
            compact={split}
            onOpen={open}
            onFocus={setFocused}
            onToggleSelect={(row) =>
              setSelected((s) => {
                const n = new Set(s);
                if (n.has(row.threadId)) n.delete(row.threadId);
                else n.add(row.threadId);
                return n;
              })
            }
            onStar={(row) => void actions.setFlagged([row.email.id], !row.flagged)}
            onArchive={(row) => void bulk.archive([row])}
            onTrash={(row) => void bulk.trash([row])}
            onToggleSeen={(row) => void bulk.seen([row], row.unread)}
          />
        )}
      </div>
      {!split && width >= 1000 && <HintFooter />}
    </section>
  );

  const overlays = (
    <>
      {shortcuts && <Shortcuts onClose={() => setShortcuts(false)} />}
      {settings && <Settings mobile={mobile} onClose={() => setSettings(false)} />}
      {compose && (
        <Compose
          key={compose.key}
          init={compose}
          narrow={mobile}
          onClose={(result) => {
            setCompose(null);
            if (result === "sent") flash("Wysłano wiadomość");
            if (result === "saved") flash("Zapisano w Wersjach roboczych");
            if (result === "discarded") flash("Odrzucono wersję roboczą");
          }}
        />
      )}
    </>
  );

  const toastView = toast && (
    <div role="status" aria-live="polite" style={mobile ? { position: "absolute", left: 16, right: 16, bottom: "calc(env(safe-area-inset-bottom, 0px) + 88px)", zIndex: 30, display: "flex", justifyContent: "center", pointerEvents: "none" } : { position: "absolute", bottom: 20, left: 20, zIndex: 10 }}>
      <span className="btn" style={{ height: 40, borderRadius: mobile ? 9999 : 8, padding: "0 16px", background: "var(--toast-bg)", color: "var(--toast-fg)", boxShadow: "var(--e2)", fontSize: mobile ? 14 : 13, cursor: "default" }}>
        {toast}
      </span>
    </div>
  );

  if (mobile) {
    const selectMode = selected.size > 0;
    const unread = currentMailbox?.unreadThreads ?? 0;
    const toggle = (row: ThreadRow) =>
      setSelected((s) => {
        const n = new Set(s);
        if (n.has(row.threadId)) n.delete(row.threadId);
        else n.add(row.threadId);
        return n;
      });
    return (
      <div style={{ height: "100%", display: "flex", flexDirection: "column", position: "relative", background: "var(--bg)" }}>
        {route.thread ? (
          <ThreadView
            threadId={route.thread}
            narrow
            mobile
            position=""
            currentMailboxId={currentMailbox?.id ?? null}
            onBack={back}
            onPrev={activeIndex > 0 ? () => open(rows[activeIndex - 1]!) : null}
            onNext={activeIndex >= 0 && activeIndex < rows.length - 1 ? () => open(rows[activeIndex + 1]!) : null}
            onDone={back}
            onReply={reply}
            onSent={() => flash("Wysłano wiadomość")}
          />
        ) : (
          <>
            {selectMode ? (
              <header style={{ height: 64, display: "flex", alignItems: "center", gap: 4, padding: "0 8px", paddingTop: SAFE_TOP, boxSizing: "content-box", flex: "none", background: "var(--accent-soft)" }}>
                <button type="button" className="ib" aria-label="Zakończ zaznaczanie" style={{ width: 44, height: 44, color: "var(--accent-text)" }} onClick={() => setSelected(new Set())}>
                  <Icon name="x" size={22} />
                </button>
                <span role="status" style={{ flex: 1, font: "600 18px/24px var(--font-ui)", color: "var(--accent-text)" }}>
                  {selected.size} {selected.size === 1 ? "zaznaczony" : selected.size < 5 ? "zaznaczone" : "zaznaczonych"}
                </span>
                <button type="button" className="btn btn-g" style={{ height: 44, color: "var(--accent-text)" }} onClick={() => setSelected(allSelected ? new Set() : new Set(rows.map((r) => r.threadId)))}>
                  {allSelected ? "Odznacz wszystkie" : "Zaznacz wszystkie"}
                </button>
              </header>
            ) : (
              <div style={{ paddingTop: SAFE_TOP, flex: "none" }}>
                <MobileAppBar route={route} onMenu={() => setDrawer(true)} />
              </div>
            )}
            {threads.isFetching && (
              <div role="progressbar" aria-label="Wczytywanie" style={{ height: 3, background: "var(--accent-soft)", overflow: "hidden", flex: "none" }}>
                <span className="ibar" style={{ display: "block", width: "40%", height: "100%", background: "var(--accent)" }} />
              </div>
            )}
            {!selectMode && (
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "6px 16px 8px", flex: "none", gap: 12 }}>
                <span className="th trunc">{title}</span>
                {unread > 0 && route.view === "mailbox" && <span className="hint num">{unread} {plural(unread, "nieprzeczytany", "nieprzeczytane", "nieprzeczytanych")}</span>}
              </div>
            )}
            <div ref={listRef} className="scroll" role="list" aria-label="Wątki" style={{ flex: 1, minHeight: 0, borderTop: "1px solid var(--border)", paddingBottom: selectMode ? 0 : 96 }}>
              {!threads.data && (threads.isPending || !view) ? (
                <SkeletonRows />
              ) : threads.isError ? (
                <EmptyState icon="alert" title="Nie udało się wczytać poczty" text="Sprawdź połączenie i spróbuj ponownie." />
              ) : rows.length === 0 ? (
                route.view === "search" ? (
                  <EmptyState icon="search" title="Brak wyników" text={`Nic nie pasuje do „${route.query}”. Spróbuj innych słów.`} />
                ) : (
                  <EmptyState icon="moon" title={currentMailbox?.role === "inbox" ? "Wszystko przeczytane" : "Pusto"} text={currentMailbox?.role === "inbox" ? "Odebrane są puste. Nowe wiadomości pojawią się tutaj same." : "W tym folderze nie ma żadnych wiadomości."} />
                )
              ) : (
                <>
                  {rows.map((row) => (
                    <MobileRow
                      key={row.threadId}
                      row={row}
                      selectMode={selectMode}
                      selected={selected.has(row.threadId)}
                      onOpen={() => open(row)}
                      onToggle={() => toggle(row)}
                      onStar={() => void actions.setFlagged([row.email.id], !row.flagged)}
                      onArchive={() => bulk.archive([row])}
                      onTrash={() => bulk.trash([row])}
                    />
                  ))}
                  {total > PAGE_SIZE && (
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, padding: "12px 16px" }}>
                      <button type="button" className="btn btn-o" disabled={position === 0} onClick={() => (setPosition((p) => Math.max(0, p - PAGE_SIZE)), listRef.current?.scrollTo(0, 0))} style={{ height: 44 }}>
                        <Icon name="cleft" size={18} />
                        Nowsze
                      </button>
                      <span className="hint num">{rangeLabel}</span>
                      <button type="button" className="btn btn-o" disabled={position + PAGE_SIZE >= total} onClick={() => (setPosition((p) => p + PAGE_SIZE), listRef.current?.scrollTo(0, 0))} style={{ height: 44 }}>
                        Starsze
                        <Icon name="cright" size={18} />
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
            {selectMode ? (
              <MobileBottomActions
                items={[
                  { icon: "archive", label: "Archiwizuj", onClick: () => void bulk.archive(targetRows()) },
                  { icon: inTrash ? "xc" : "trash", label: "Usuń", onClick: () => void bulk.trash(targetRows()) },
                  { icon: "mailopen", label: "Przeczytane", onClick: () => void bulk.seen(targetRows(), true) },
                  { icon: "mail", label: "Nieprzecz.", onClick: () => void bulk.seen(targetRows(), false) },
                ]}
              />
            ) : (
              <MobileFab onClick={() => startCompose(blankCompose())} />
            )}
          </>
        )}
        {toastView}
        {drawer && <MobileDrawer route={route} onClose={() => setDrawer(false)} onSettings={() => setSettings(true)} />}
        {overlays}
      </div>
    );
  }

  return (
    <div style={{ display: "flex", height: "100%", minHeight: 0 }}>
      {width >= 900 && <Sidebar route={route} onCompose={() => startCompose(blankCompose())} onShortcuts={() => setShortcuts(true)} />}
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", minHeight: 0 }}>
        <Topbar route={route} searchRef={searchRef} onShortcuts={() => setShortcuts(true)} onSettings={() => setSettings(true)} />
        <main style={{ flex: 1, minHeight: 0, margin: width >= 900 ? "0 16px 16px 0" : "0 8px 8px", background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 14, display: "flex", overflow: "hidden", position: "relative" }}>
          {showList && list}
          {route.thread && (
            <section aria-label="Podgląd wątku" style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", minHeight: 0 }}>
              <ThreadView
                threadId={route.thread}
                narrow={split}
                position={activeIndex >= 0 ? `${position + activeIndex + 1} z ${total.toLocaleString("pl-PL")}` : ""}
                currentMailboxId={currentMailbox?.id ?? null}
                onBack={split ? null : back}
                onPrev={activeIndex > 0 ? () => open(rows[activeIndex - 1]!) : null}
                onNext={activeIndex >= 0 && activeIndex < rows.length - 1 ? () => open(rows[activeIndex + 1]!) : null}
                onDone={afterThreadAction}
                onReply={reply}
                onSent={() => flash("Wysłano wiadomość")}
              />
            </section>
          )}
          {toastView}
        </main>
      </div>
      {overlays}
    </div>
  );
}

function BulkButton({ icon, label, kbd, onClick }: { icon: "archive" | "trash" | "mailopen" | "mail"; label: string; kbd?: string; onClick: () => void }) {
  return (
    <button type="button" className="btn btn-g" onClick={onClick} style={{ height: 32, padding: "0 10px", fontSize: 13 }}>
      <Icon name={icon} size={16} />
      {label}
      {kbd && <span className="kbd">{kbd}</span>}
    </button>
  );
}

function EmptyState({ icon, title, text }: { icon: "moon" | "search" | "alert"; title: string; text: string }) {
  return (
    <div role="status" style={{ height: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 12, padding: 40, textAlign: "center" }}>
      <div style={{ width: 96, height: 96, borderRadius: 9999, background: icon === "moon" ? "var(--accent-soft)" : "var(--fill)", display: "flex", alignItems: "center", justifyContent: "center", color: icon === "moon" ? "var(--accent-text)" : "var(--text-muted)", marginBottom: 8 }}>
        <Icon name={icon} size={44} strokeWidth={1.75} />
      </div>
      <h1 style={{ font: "600 20px/28px var(--font-ui)" }}>{title}</h1>
      <p style={{ color: "var(--text-muted)", maxWidth: 440 }}>{text}</p>
    </div>
  );
}
