import { printThread } from "./print.ts";
import { BlockSenderDialog, useSenderBlock } from "./Blocked.tsx";
import { useBlockActions } from "./blocked.ts";
import { useEffect, useMemo, useRef, useState } from "react";
import { blobUrl } from "./api.ts";
import { Avatar, Label } from "./Avatar.tsx";
import { colorFor, fileSize, fullDate, messageDate, plural } from "./format.ts";
import { Icon, Kbd, Star, type IconName } from "./icons.tsx";
import { mailboxLabel, useMailActions, useMailboxes, useThread, type Address, type BodyPart, type EmailFull } from "./mail.ts";
import { MessageBody } from "./MessageBody.tsx";
import { SIGNATURE_SLOT, replyCompose, signatureHtml, useComposeActions, useIdentities, type ReplyMode } from "./compose.ts";
import { useSession } from "./session.tsx";
import { MobileBottomActions, SAFE_TOP } from "./Mobile.tsx";

interface Props {
  threadId: string;
  narrow: boolean;
  position: string;
  currentMailboxId: string | null;
  onBack: (() => void) | null;
  onPrev: (() => void) | null;
  onNext: (() => void) | null;
  onDone: () => void;
  onReply: (email: EmailFull, mode: ReplyMode, typed?: string) => void;
  onSent: () => void;
  mobile?: boolean;
}

function who(a: Address | undefined, self: string) {
  if (!a) return "(brak nadawcy)";
  if (a.email.toLowerCase() === self.toLowerCase()) return "ja";
  return a.name || a.email;
}

function recipients(email: EmailFull, self: string): string {
  const list = [...(email.to ?? []), ...(email.cc ?? [])];
  if (!list.length) return "brak odbiorców";
  return "do " + list.map((a) => (a.email.toLowerCase() === self.toLowerCase() ? "mnie" : a.name || a.email)).join(", ");
}

export function ThreadView({ threadId, narrow, position, currentMailboxId, onBack, onPrev, onNext, onDone, onReply, onSent, mobile = false }: Props) {
  const [moreOpen, setMoreOpen] = useState(false);
  const me = useSession();
  const { data: emails, isPending, isError } = useThread(threadId);
  const { data: mailboxes = [] } = useMailboxes();
  const actions = useMailActions();
  const composeActions = useComposeActions();
  const [quick, setQuick] = useState("");
  const quickDraft = useRef<string | null>(null);
  const { data: identities = [] } = useIdentities();
  const [quickBusy, setQuickBusy] = useState(false);
  const [quickError, setQuickError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [showOlder, setShowOlder] = useState(false);

  useEffect(() => {
    setShowOlder(false);
    setExpanded(new Set());
    setQuick("");
    setQuickError(null);
  }, [threadId]);

  useEffect(() => {
    if (!emails?.length) return;
    const unread = emails.filter((e) => !e.keywords.$seen).map((e) => e.id);
    setExpanded(new Set([...unread, emails[emails.length - 1]!.id]));
    if (unread.length) void actions.setSeen(unread, true);
  }, [emails?.map((e) => e.id).join(",")]);

  const ids = useMemo(() => emails?.map((e) => e.id) ?? [], [emails]);
  const last = emails?.[emails.length - 1];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (!last || e.metaKey || e.ctrlKey || e.altKey || target.closest("input, textarea, [contenteditable=true], [role=dialog]")) return;
      const mode = ({ r: "reply", a: "replyAll", f: "forward" } as const)[e.key as "r" | "a" | "f"];
      if (mode) {
        e.preventDefault();
        onReply(last, mode);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [last, onReply]);

  async function sendQuick() {
    if (!last || !quick.trim()) return;
    setQuickBusy(true);
    setQuickError(null);
    try {
      const draft = replyCompose(last, "reply", identities, me.email, quick.trim());
      await composeActions.send(
        { to: draft.to, cc: draft.cc, bcc: [], subject: draft.subject, html: draft.html.replace(SIGNATURE_SLOT, `<div data-signature="">${signatureHtml(identities.find((i) => i.id === draft.identityId) ?? identities[0])}</div>`), attachments: [], inReplyTo: draft.inReplyTo, references: draft.references, identityId: draft.identityId },
        quickDraft.current,
        last.id,
        (id) => {
          quickDraft.current = id;
        },
      );
      quickDraft.current = null;
      setQuick("");
      onSent();
    } catch (err) {
      setQuickError((err as Error).message);
    } finally {
      setQuickBusy(false);
    }
  }
  const trashId = mailboxes.find((m) => m.role === "trash")?.id;
  const inTrash = Boolean(trashId && currentMailboxId === trashId);
  const threadMailboxes = useMemo(() => {
    const set = new Set<string>();
    emails?.forEach((e) => Object.keys(e.mailboxIds).forEach((id) => set.add(id)));
    return mailboxes.filter((m) => set.has(m.id));
  }, [emails, mailboxes]);
  const people = useMemo(() => new Set(emails?.map((e) => e.from?.[0]?.email ?? "")).size, [emails]);
  const flagged = Boolean(emails?.some((e) => e.keywords.$flagged));
  const sender = useMemo(() => [...(emails ?? [])].reverse().map((e) => e.from?.[0]).find((a) => a && a.email.toLowerCase() !== me.email.toLowerCase()), [emails, me.email]);
  const block = useSenderBlock(sender?.email);
  const blockActions = useBlockActions();
  const [blockOpen, setBlockOpen] = useState(false);
  const [unblocking, setUnblocking] = useState(false);
  const unblock = async () => {
    if (!block) return;
    setUnblocking(true);
    try {
      await blockActions.unblock(block.id);
    } finally {
      setUnblocking(false);
    }
  };

  const toolbarButton = (icon: IconName, label: string, onClick: () => void, disabled = false) => (
    <button type="button" className="ib" aria-label={label} title={label} onClick={onClick} disabled={disabled}>
      <Icon name={icon} size={18} />
    </button>
  );
  const divider = <span style={{ width: 1, height: 20, background: "var(--border)", margin: "0 6px" }} />;

  const collapsedBefore = emails && emails.length > 3 && !showOlder ? emails.slice(1, -1).filter((e) => !expanded.has(e.id)) : [];
  const hidden = new Set(collapsedBefore.map((e) => e.id));

  const mobileButton = (icon: IconName, label: string, onClick: () => void, disabled = false) => (
    <button type="button" className="ib" aria-label={label} onClick={onClick} disabled={disabled} style={{ width: 44, height: 44 }}>
      <Icon name={icon} size={21} />
    </button>
  );

  return (
    <>
      {mobile ? (
        <div role="toolbar" aria-label="Akcje wątku" style={{ height: 56, flex: "none", display: "flex", alignItems: "center", gap: 2, padding: "0 6px", paddingTop: SAFE_TOP, boxSizing: "content-box", position: "relative" }}>
          {onBack && mobileButton("arrowleft", "Wróć do listy", onBack)}
          <span style={{ flex: 1 }} />
          {mobileButton("archive", "Archiwizuj", () => actions.archive(ids, currentMailboxId).then(onDone), !emails)}
          {mobileButton(inTrash ? "xc" : "trash", inTrash ? "Usuń na zawsze" : "Usuń", () => actions.trash(ids, inTrash).then(onDone), !emails)}
          {mobileButton("mail", "Oznacz jako nieprzeczytane", () => actions.setSeen(ids, false).then(onDone), !emails)}
          {mobileButton("more", "Więcej", () => setMoreOpen((v) => !v), !emails)}
          {moreOpen && (
            <>
              <div style={{ position: "fixed", inset: 0, zIndex: 14 }} onClick={() => setMoreOpen(false)} />
              <div className="menu" role="menu" style={{ position: "absolute", right: 8, top: "calc(100% - 4px)", zIndex: 15, minWidth: 220, padding: 6, borderRadius: 12, boxShadow: "var(--e3)" }}>
                <button type="button" role="menuitem" className="mi" style={{ minHeight: 48, fontSize: 15 }} onClick={() => (setMoreOpen(false), void actions.markSpam(ids).then(onDone))}>
                  <Icon name="spam" size={18} color="var(--text-muted)" />
                  Zgłoś spam
                </button>
                {sender && (
                  <button type="button" role="menuitem" className="mi" style={{ minHeight: 48, fontSize: 15 }} onClick={() => (setMoreOpen(false), block ? void unblock() : setBlockOpen(true))}>
                    <Icon name="shield" size={18} color="var(--text-muted)" />
                    {block ? "Odblokuj nadawcę" : "Zablokuj nadawcę"}
                  </button>
                )}
                <button type="button" role="menuitem" className="mi" style={{ minHeight: 48, fontSize: 15 }} onClick={() => (setMoreOpen(false), emails && printThread(emails, me.email))}>
                  <Icon name="printer" size={18} color="var(--text-muted)" />
                  Drukuj
                </button>
                {onNext && (
                  <button type="button" role="menuitem" className="mi" style={{ minHeight: 48, fontSize: 15 }} onClick={() => (setMoreOpen(false), onNext())}>
                    <Icon name="cright" size={18} color="var(--text-muted)" />
                    Następny wątek
                  </button>
                )}
                {onPrev && (
                  <button type="button" role="menuitem" className="mi" style={{ minHeight: 48, fontSize: 15 }} onClick={() => (setMoreOpen(false), onPrev())}>
                    <Icon name="cleft" size={18} color="var(--text-muted)" />
                    Poprzedni wątek
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      ) : (
      <div role="toolbar" aria-label="Akcje wątku" style={{ height: 52, flex: "none", display: "flex", alignItems: "center", gap: 2, padding: "0 12px", borderBottom: "1px solid var(--border)" }}>
        {onBack && (
          <>
            {toolbarButton("arrowleft", "Wróć do listy (u)", onBack)}
            {divider}
          </>
        )}
        {toolbarButton("archive", "Archiwizuj (e)", () => actions.archive(ids, currentMailboxId).then(onDone), !emails)}
        {toolbarButton("spam", "Zgłoś spam (!)", () => actions.markSpam(ids).then(onDone), !emails)}
        {sender && toolbarButton("shield", block ? "Odblokuj nadawcę" : "Zablokuj nadawcę", () => (block ? void unblock() : setBlockOpen(true)), unblocking)}
        {toolbarButton(inTrash ? "xc" : "trash", inTrash ? "Usuń na zawsze (#)" : "Usuń (#)", () => actions.trash(ids, inTrash).then(onDone), !emails)}
        {divider}
        {toolbarButton("mail", "Oznacz jako nieprzeczytane (Shift+U)", () => actions.setSeen(ids, false).then(onDone), !emails)}
        <button type="button" className="ib" aria-label={flagged ? "Usuń gwiazdkę (s)" : "Oznacz gwiazdką (s)"} aria-pressed={flagged} onClick={() => actions.setFlagged(last ? [last.id] : [], !flagged)} disabled={!emails}>
          <Star on={flagged} size={18} />
        </button>
        <span style={{ flex: 1 }} />
        <span className="num" style={{ fontSize: 12, color: "var(--text-muted)", marginRight: 6 }}>
          {position}
        </span>
        {toolbarButton("cleft", "Nowszy wątek (k)", () => onPrev?.(), !onPrev)}
        {toolbarButton("cright", "Starszy wątek (j)", () => onNext?.(), !onNext)}
      </div>
      )}
      <div className="scroll" style={{ flex: 1, minHeight: 0, padding: mobile ? "4px 16px 0" : narrow ? "20px 24px 24px" : "24px 40px" }}>
        {isPending && <ThreadSkeleton />}
        {isError && <p className="hint">Nie udało się wczytać wątku.</p>}
        {emails && emails.length > 0 && (
          <>
            <div style={{ display: "flex", alignItems: "flex-start", gap: 12, paddingBottom: mobile ? 12 : 16 }}>
              <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}>
                <h1 style={{ font: `600 ${narrow ? 20 : 22}px/28px var(--font-ui)`, letterSpacing: "-0.01em", overflowWrap: "anywhere" }}>{emails[0]!.subject || "(bez tematu)"}</h1>
                <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                  {threadMailboxes.map((m) =>
                    m.role ? (
                      <span key={m.id} className="lbl" style={{ background: "var(--neutral-soft)", color: "var(--neutral-text)" }}>
                        {mailboxLabel(m)}
                      </span>
                    ) : (
                      <Label key={m.id} name={m.name} color={colorFor(m.name)} />
                    ),
                  )}
                  <span className="hint" style={{ marginLeft: 6 }}>
                    {emails.length} {plural(emails.length, "wiadomość", "wiadomości", "wiadomości")} · {people} {plural(people, "osoba", "osoby", "osób")}
                  </span>
                </div>
              </div>
              {mobile ? (
                <button type="button" className="ib" aria-label={flagged ? "Usuń gwiazdkę" : "Oznacz gwiazdką"} aria-pressed={flagged} onClick={() => actions.setFlagged(last ? [last.id] : [], !flagged)} style={{ width: 44, height: 44, marginTop: -6 }}>
                  <Star on={flagged} size={22} />
                </button>
              ) : (
                <button type="button" className="ib" aria-label="Drukuj wątek" onClick={() => emails && printThread(emails, me.email)}>
                  <Icon name="printer" size={18} />
                </button>
              )}
            </div>
            {block && sender && (
              <div role="status" style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 8px 8px 12px", marginBottom: 12, borderRadius: 8, background: "var(--warning-soft)", color: "var(--text)", fontSize: 13 }}>
                <Icon name="shield" size={16} color="var(--text-muted)" />
                <span style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>
                  {block.address.startsWith("@") ? `Domena ${block.address} jest zablokowana.` : `Nadawca ${block.address} jest zablokowany.`} Nowe wiadomości trafiają do Spamu.
                </span>
                <button type="button" className="btn btn-g" style={{ height: 30, fontSize: 13, flex: "none" }} disabled={unblocking} onClick={() => void unblock()}>
                  Odblokuj
                </button>
              </div>
            )}
            <div className="card" style={mobile ? { display: "flex", flexDirection: "column", borderRadius: 0, margin: "0 -16px", borderLeft: 0, borderRight: 0, borderBottom: 0, ["--msg-p" as string]: "16px" } : { display: "flex", flexDirection: "column", borderRadius: 12 }}>
              {emails.map((email, i) => {
                if (hidden.has(email.id)) {
                  if (email.id !== collapsedBefore[0]!.id) return null;
                  return (
                    <div key="older" style={{ position: "relative", height: 28, borderBottom: "1px solid var(--border)" }}>
                      <button
                        type="button"
                        className="btn btn-o"
                        onClick={() => setShowOlder(true)}
                        aria-label={`Pokaż ${collapsedBefore.length} starsze wiadomości`}
                        style={{ position: "absolute", left: "calc(var(--msg-p) - 2px)", top: -1, height: 30, minWidth: 36, padding: "0 8px", borderRadius: 9999, fontSize: 12, fontWeight: 600, background: "var(--surface)" }}
                      >
                        {collapsedBefore.length}
                      </button>
                      <span style={{ position: "absolute", left: 62, top: 4, fontSize: 12, color: "var(--text-muted)" }}>starsze wiadomości</span>
                    </div>
                  );
                }
                const isLast = i === emails.length - 1;
                return expanded.has(email.id) ? (
                  <Message key={email.id} email={email} self={me.email} isLast={isLast} narrow={narrow || mobile} mobile={mobile} onReply={(mode) => onReply(email, mode)} onCollapse={isLast ? null : () => setExpanded((s) => new Set([...s].filter((x) => x !== email.id)))} onStar={(on) => actions.setFlagged([email.id], on)} />
                ) : (
                  <button
                    key={email.id}
                    type="button"
                    onClick={() => setExpanded((s) => new Set([...s, email.id]))}
                    aria-label={`Rozwiń wiadomość od ${who(email.from?.[0], me.email)}`}
                    style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px var(--msg-p)", border: 0, borderBottom: "1px solid var(--border)", background: "transparent", color: "var(--text)", textAlign: "left", cursor: "pointer", width: "100%" }}
                  >
                    <Avatar name={email.from?.[0]?.name} email={email.from?.[0]?.email ?? "?"} size={32} />
                    <span className="trunc" style={{ width: narrow ? 120 : 170, flex: "none", fontWeight: 600, fontSize: 13 }}>
                      {who(email.from?.[0], me.email)}
                    </span>
                    <span className="trunc" style={{ flex: 1, color: "var(--text-muted)", fontSize: 13 }}>
                      {email.preview}
                    </span>
                    <span className="num" style={{ fontSize: 12, color: "var(--text-muted)", flex: "none" }}>
                      {messageDate(email.receivedAt)}
                    </span>
                  </button>
                );
              })}
            </div>
          </>
        )}
      </div>
      {last && mobile && (
        <MobileBottomActions
          items={[
            { icon: "reply", label: "Odpowiedz", onClick: () => onReply(last, "reply") },
            { icon: "replyall", label: "Odp. wszystkim", onClick: () => onReply(last, "replyAll") },
            { icon: "forward", label: "Przekaż", onClick: () => onReply(last, "forward") },
          ]}
        />
      )}
      {last && !mobile && (
        <div style={{ flex: "none", borderTop: "1px solid var(--border)", padding: narrow ? "12px 24px 14px" : "12px 40px 14px", background: "var(--surface)" }}>
          {quickError && (
            <div role="alert" className="hint" style={{ color: "var(--danger-text)", marginBottom: 6 }}>
              Nie udało się wysłać: {quickError}
            </div>
          )}
          <div className="tf" style={{ alignItems: "flex-end", padding: "10px 8px 8px 14px", borderRadius: 12, gap: 10 }}>
            <span style={{ flex: 1, display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
              <span className="hint trunc" style={{ display: "flex", gap: 4, alignItems: "center" }}>
                <Icon name="reply" size={13} />
                Do: {(replyCompose(last, "reply", identities, me.email).to).map((a) => a.name || a.email).join(", ")}
              </span>
              <textarea
                rows={quick.includes("\n") ? 4 : 1}
                aria-label="Szybka odpowiedź"
                placeholder="Napisz szybką odpowiedź…"
                value={quick}
                onChange={(e) => setQuick(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                    e.preventDefault();
                    void sendQuick();
                  }
                }}
                style={{ resize: "none", fontSize: 14, lineHeight: "22px", border: 0, outline: "none", background: "transparent", color: "inherit", font: "inherit", padding: 0 }}
              />
            </span>
            <button type="button" className="ib" aria-label="Otwórz pełny edytor" onClick={() => (onReply(last, "reply", quick), setQuick(""))}>
              <Icon name="max" size={16} />
            </button>
            <button type="button" className="btn btn-p" style={{ borderRadius: 9999 }} disabled={!quick.trim() || quickBusy} onClick={() => void sendQuick()}>
              {quickBusy ? <Icon name="loader" size={15} className="spin" /> : <Icon name="send" size={15} />}
              Wyślij<span className="kbd inv">Ctrl ↵</span>
            </button>
          </div>
        </div>
      )}
      {blockOpen && sender && (
        <BlockSenderDialog
          name={sender.name ?? null}
          email={sender.email}
          onClose={() => setBlockOpen(false)}
          onBlocked={(moved) => {
            setBlockOpen(false);
            if (moved) onDone();
          }}
        />
      )}
    </>
  );
}

function Message({ email, self, isLast, narrow, mobile = false, onCollapse, onStar, onReply }: { email: EmailFull; self: string; isLast: boolean; narrow: boolean; mobile?: boolean; onCollapse: (() => void) | null; onStar: (on: boolean) => void; onReply: (mode: ReplyMode) => void }) {
  const [details, setDetails] = useState(false);
  const from = email.from?.[0];
  const attachments = email.attachments.filter((a) => a.disposition !== "inline" || !a.cid);
  const total = attachments.reduce((s, a) => s + a.size, 0);
  const indent = narrow ? 0 : 52;
  return (
    <article style={{ padding: "16px var(--msg-p) 20px", display: "flex", flexDirection: "column", gap: 16, position: "relative", borderBottom: isLast ? 0 : "1px solid var(--border)" }} aria-label={`Wiadomość od ${who(from, self)}`}>
      <header style={{ display: "flex", alignItems: "flex-start", gap: 12, cursor: onCollapse ? "pointer" : undefined }} onClick={(e) => onCollapse && e.target === e.currentTarget && onCollapse()}>
        <Avatar name={from?.name} email={from?.email ?? "?"} size={40} />
        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
            <span style={{ fontWeight: 600 }}>{from ? from.name || from.email : "(brak nadawcy)"}</span>
            {from?.name && !mobile && (
              <span className="hint" style={{ fontSize: 12 }}>
                &lt;{from.email}&gt;
              </span>
            )}
          </div>
          <button
            type="button"
            aria-expanded={details}
            onClick={() => setDetails((v) => !v)}
            style={{ border: 0, background: "transparent", padding: 0, font: "400 12px/18px var(--font-ui)", color: "var(--text-muted)", display: "inline-flex", alignItems: "center", gap: 2, alignSelf: "flex-start", cursor: "pointer", textAlign: "left" }}
          >
            <span className="trunc">{recipients(email, self)}</span>
            <Icon name={details ? "cup" : "cdown"} size={14} />
          </button>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 2, flex: "none" }}>
          {email.hasAttachment && <Icon name="clip" size={15} color="var(--text-muted)" />}
          <span className="num" style={{ fontSize: mobile ? 13 : 12, color: "var(--text-muted)", margin: mobile ? "0 0 0 6px" : "0 8px 0 6px" }}>
            {messageDate(email.receivedAt)}
          </span>
          {!mobile && (
          <>
          <button type="button" className="ib" aria-label={email.keywords.$flagged ? "Usuń gwiazdkę" : "Oznacz gwiazdką"} onClick={() => onStar(!email.keywords.$flagged)}>
            <Star on={Boolean(email.keywords.$flagged)} size={17} />
          </button>
          <button type="button" className="ib" aria-label="Odpowiedz" onClick={() => onReply("reply")}>
            <Icon name="reply" size={18} />
          </button>
          </>
          )}
        </div>
      </header>
      {details && (
        <div className="menu" role="dialog" aria-label="Szczegóły wiadomości" style={{ position: "absolute", top: 58, left: narrow ? 52 : 64, zIndex: 15, padding: "14px 16px", display: "grid", gridTemplateColumns: "auto 1fr", columnGap: 14, rowGap: 6, fontSize: 12, lineHeight: "18px", maxWidth: 520 }}>
          <DetailRow k="od:" v={from ? `${from.name ?? ""} <${from.email}>` : "—"} />
          <DetailRow k="do:" v={(email.to ?? []).map((a) => (a.name ? `${a.name} <${a.email}>` : a.email)).join(", ") || "—"} />
          {email.cc?.length ? <DetailRow k="dw:" v={email.cc.map((a) => (a.name ? `${a.name} <${a.email}>` : a.email)).join(", ")} /> : null}
          <DetailRow k="data:" v={fullDate(email.sentAt ?? email.receivedAt)} />
          <DetailRow k="temat:" v={email.subject ?? "(bez tematu)"} />
        </div>
      )}
      <div style={{ paddingLeft: indent, maxWidth: 760 + indent }}>
        <MessageBody email={email} flush={mobile} />
      </div>
      {attachments.length > 0 && (
        <div style={{ paddingLeft: indent, display: "flex", flexDirection: "column", gap: 10, borderTop: "1px solid var(--border)", paddingTop: 14 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
            <span style={{ fontWeight: 600 }}>
              {attachments.length} {plural(attachments.length, "załącznik", "załączniki", "załączników")}
            </span>
            <span className="hint">· {fileSize(total)}</span>
          </div>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
            {attachments.map((a, i) => (
              <Attachment key={a.blobId ?? i} part={a} width={narrow ? 184 : 208} />
            ))}
          </div>
        </div>
      )}
      {isLast && !mobile && (
        <div style={{ paddingLeft: indent, display: "flex", gap: 8, flexWrap: "wrap", marginTop: 4 }}>
          <button type="button" className="btn btn-o" onClick={() => onReply("reply")} style={{ borderRadius: 9999 }}>
            <Icon name="reply" size={16} />
            Odpowiedz<Kbd>r</Kbd>
          </button>
          <button type="button" className="btn btn-o" onClick={() => onReply("replyAll")} style={{ borderRadius: 9999 }}>
            <Icon name="replyall" size={16} />
            Odpowiedz wszystkim<Kbd>a</Kbd>
          </button>
          <button type="button" className="btn btn-o" onClick={() => onReply("forward")} style={{ borderRadius: 9999 }}>
            <Icon name="forward" size={16} />
            Przekaż<Kbd>f</Kbd>
          </button>
        </div>
      )}
    </article>
  );
}

function DetailRow({ k, v }: { k: string; v: string }) {
  return (
    <>
      <span style={{ color: "var(--text-muted)", textAlign: "right" }}>{k}</span>
      <span style={{ overflowWrap: "anywhere" }}>{v}</span>
    </>
  );
}

function Attachment({ part, width }: { part: BodyPart; width: number }) {
  const name = part.name ?? "załącznik";
  const isImage = /^image\/(png|jpe?g|gif|webp)$/.test(part.type);
  const isPdf = part.type === "application/pdf";
  if (!part.blobId) return null;
  return (
    <a
      href={blobUrl(part.blobId, name, part.type)}
      className="card"
      download={name}
      style={{ width, flex: "none", overflow: "hidden", textDecoration: "none", color: "var(--text)", display: "flex", flexDirection: "column" }}
      aria-label={`Pobierz ${name}, ${fileSize(part.size)}`}
    >
      <div style={{ height: 118, background: "var(--surface-sunken)", display: "flex", alignItems: "center", justifyContent: "center", borderBottom: "1px solid var(--border)", position: "relative", overflow: "hidden" }}>
        {isImage ? (
          <img src={blobUrl(part.blobId, name, part.type, true)} alt="" loading="lazy" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
        ) : (
          <Icon name={isPdf ? "filetext" : "file"} size={40} color="var(--text-faint)" strokeWidth={1.5} />
        )}
        {isPdf && (
          <span className="pill" style={{ position: "absolute", left: 8, bottom: 8, background: "#C8312B", color: "#FFFFFF", fontWeight: 600, fontSize: 10, padding: "0 6px" }}>
            PDF
          </span>
        )}
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 10px" }}>
        <Icon name={isImage ? "image" : isPdf ? "filetext" : "file"} size={16} color={isImage || isPdf ? "var(--danger)" : "var(--text-muted)"} />
        <span style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
          <span className="trunc" style={{ fontSize: 12, fontWeight: 500 }}>
            {name}
          </span>
          <span className="hint">{fileSize(part.size)}</span>
        </span>
      </div>
    </a>
  );
}

function ThreadSkeleton() {
  return (
    <div aria-busy="true" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <span className="skel" style={{ width: "50%", height: 22 }} />
      <span className="skel" style={{ width: 160, height: 12 }} />
      <div className="card" style={{ padding: 20, display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
          <span className="skel" style={{ width: 40, height: 40, borderRadius: 9999 }} />
          <span className="skel" style={{ width: 200, height: 12 }} />
        </div>
        {[90, 80, 85, 60].map((w) => (
          <span key={w} className="skel" style={{ width: `${w}%`, height: 10 }} />
        ))}
      </div>
    </div>
  );
}
