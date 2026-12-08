import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { Avatar } from "./Avatar.tsx";
import { fileSize } from "./format.ts";
import { Icon, type IconName } from "./icons.tsx";
import { newKey, signatureHtml, uploadFile, useComposeActions, useIdentities, useRecentContacts, type Attachment, type ComposeInit, type OutgoingMessage } from "./compose.ts";
import type { Address } from "./mail.ts";

type Mode = "float" | "full" | "min";

interface Props {
  init: ComposeInit;
  narrow: boolean;
  onClose: (result: "sent" | "saved" | "discarded" | "empty") => void;
}

const EMAIL_RE = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/;
const MAX_TOTAL = 25 * 1024 * 1024;

function parseAddresses(input: string): Address[] {
  return input
    .split(/[,;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const m = s.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
      if (m) return { name: m[1]!.trim() || null, email: m[2]!.trim() };
      return { name: null, email: s };
    });
}

function time(d: Date) {
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function Compose({ init, narrow, onClose }: Props) {
  const actions = useComposeActions();
  const { data: identities = [] } = useIdentities();
  const [identityId, setIdentityId] = useState<string | null>(init.identityId);
  const selectedIdentity = identities.find((i) => i.id === identityId) ?? identities[0];
  const [mode, setMode] = useState<Mode>(narrow ? "full" : "float");
  const [to, setTo] = useState<Address[]>(init.to);
  const [cc, setCc] = useState<Address[]>(init.cc);
  const [bcc, setBcc] = useState<Address[]>(init.bcc);
  const [showCc, setShowCc] = useState(init.cc.length > 0);
  const [showBcc, setShowBcc] = useState(init.bcc.length > 0);
  const [subject, setSubject] = useState(init.subject);
  const [attachments, setAttachments] = useState<Attachment[]>(init.attachments);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [dragging, setDragging] = useState(false);
  const [version, setVersion] = useState(0);
  const editorRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const draftId = useRef<string | null>(init.draftId);
  const saving = useRef<Promise<void> | null>(null);
  const dirty = useRef(false);
  const closed = useRef(false);

  useEffect(() => {
    if (editorRef.current) editorRef.current.innerHTML = init.html;
    const el = editorRef.current;
    if (!el) return;
    if (init.to.length) {
      el.focus();
      const range = document.createRange();
      range.setStart(el, 0);
      range.collapse(true);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
    }
  }, [init]);

  useEffect(() => {
    const slot = editorRef.current?.querySelector("[data-signature]");
    if (slot && selectedIdentity) slot.innerHTML = signatureHtml(selectedIdentity);
  }, [selectedIdentity]);

  const touch = useCallback(() => {
    dirty.current = true;
    setVersion((v) => v + 1);
  }, []);

  const message = useCallback(
    (): OutgoingMessage => ({
      to,
      cc,
      bcc,
      subject,
      html: editorRef.current?.innerHTML ?? "",
      attachments,
      inReplyTo: init.inReplyTo,
      references: init.references,
      identityId: selectedIdentity?.id ?? null,
    }),
    [to, cc, bcc, subject, attachments, init, selectedIdentity],
  );

  const isEmpty = useCallback(() => {
    const text = editorRef.current?.innerText.trim() ?? "";
    return !to.length && !cc.length && !bcc.length && !subject.trim() && !text && !attachments.length;
  }, [to, cc, bcc, subject, attachments]);

  const save = useCallback(async () => {
    if (!actions.ready || closed.current || !dirty.current || isEmpty()) return;
    if (attachments.some((a) => !a.blobId && !a.error)) return;
    if (saving.current) await saving.current;
    dirty.current = false;
    const task = actions
      .saveDraft(message(), draftId.current)
      .then((id) => {
        draftId.current = id;
        setSavedAt(new Date());
      })
      .catch(() => {
        dirty.current = true;
      })
      .finally(() => {
        saving.current = null;
      });
    saving.current = task;
    await task;
  }, [actions, isEmpty, attachments, message]);

  useEffect(() => {
    if (!version) return;
    const t = window.setTimeout(() => void save(), 2500);
    return () => window.clearTimeout(t);
  }, [version, save]);

  async function close() {
    if (isEmpty()) {
      closed.current = true;
      if (saving.current) await saving.current;
      await actions.discard(draftId.current).catch(() => undefined);
      onClose("empty");
      return;
    }
    if (dirty.current || !draftId.current) {
      dirty.current = true;
      await save();
    }
    closed.current = true;
    onClose("saved");
  }

  async function discard() {
    closed.current = true;
    if (saving.current) await saving.current;
    await actions.discard(draftId.current).catch(() => undefined);
    onClose("discarded");
  }

  async function send() {
    const all = [...to, ...cc, ...bcc];
    if (!all.length) {
      setError("Dodaj co najmniej jednego odbiorcę.");
      return;
    }
    const invalid = all.filter((a) => !EMAIL_RE.test(a.email));
    if (invalid.length) {
      setError(`Nieprawidłowy adres: ${invalid.map((a) => a.email).join(", ")}`);
      return;
    }
    if (attachments.some((a) => !a.blobId && !a.error)) {
      setError("Poczekaj, aż wszystkie pliki się prześlą.");
      return;
    }
    if (!subject.trim() && !window.confirm("Wysłać wiadomość bez tematu?")) return;
    setSending(true);
    setError(null);
    closed.current = true;
    if (saving.current) await saving.current;
    try {
      await actions.send(message(), draftId.current, init.replyToEmailId, (id) => {
        draftId.current = id;
      });
      onClose("sent");
    } catch (e) {
      closed.current = false;
      setSending(false);
      setError(`Nie udało się wysłać wiadomości. ${(e as Error).message}`);
    }
  }

  function addFiles(files: FileList | File[]) {
    const list = [...files];
    const total = attachments.reduce((s, a) => s + a.size, 0) + list.reduce((s, f) => s + f.size, 0);
    if (total > MAX_TOTAL) {
      setError(`Załączniki przekraczają limit ${fileSize(MAX_TOTAL)}.`);
      return;
    }
    for (const file of list) {
      const key = newKey();
      setAttachments((a) => [...a, { key, name: file.name, type: file.type || "application/octet-stream", size: file.size, blobId: null, progress: 0 }]);
      uploadFile(file, (p) => setAttachments((a) => a.map((x) => (x.key === key ? { ...x, progress: p } : x))))
        .then((r) => {
          setAttachments((a) => a.map((x) => (x.key === key ? { ...x, blobId: r.blobId, progress: 1 } : x)));
          touch();
        })
        .catch((e: Error) => setAttachments((a) => a.map((x) => (x.key === key ? { ...x, error: e.message } : x))));
    }
  }

  function onKeyDown(e: ReactKeyboardEvent) {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      void send();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      void close();
    } else if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "d") {
      e.preventDefault();
      void discard();
    }
  }

  function exec(command: string, value?: string) {
    editorRef.current?.focus();
    document.execCommand(command, false, value);
    touch();
  }

  function insertLink() {
    const url = window.prompt("Adres linku", "https://");
    if (url && /^(https?:|mailto:)/i.test(url)) exec("createLink", url);
  }

  const title = subject.trim() || "Nowa wiadomość";
  const uploading = attachments.some((a) => !a.blobId && !a.error);

  const header = narrow ? (
    <div style={{ height: 56, flex: "none", display: "flex", alignItems: "center", gap: 4, padding: "0 8px 0 6px", paddingTop: "env(safe-area-inset-top, 0px)", boxSizing: "content-box", borderBottom: "1px solid var(--border)", background: "var(--surface)" }}>
      <button type="button" className="ib" aria-label="Zamknij i zapisz wersję roboczą" style={{ width: 44, height: 44 }} onClick={() => void close()}>
        <Icon name="x" size={22} />
      </button>
      <h2 className="trunc" style={{ flex: 1, font: "600 17px/24px var(--font-ui)" }}>
        {error ? "Niewysłana" : title}
      </h2>
      <button type="button" className="ib" aria-label="Dołącz pliki" style={{ width: 44, height: 44 }} onClick={() => fileRef.current?.click()}>
        <Icon name="clip" size={21} />
      </button>
      <button type="button" className="btn btn-p" onClick={() => void send()} disabled={sending || uploading || !actions.ready} style={{ height: 40, borderRadius: 9999, padding: "0 16px", fontWeight: 600 }}>
        {sending ? <Icon name="loader" size={16} className="spin" /> : <Icon name="send" size={16} />}
        {sending ? "Wysyłanie" : "Wyślij"}
      </button>
    </div>
  ) : (
    <div
      style={{ height: 42, flex: "none", display: "flex", alignItems: "center", gap: 4, padding: "0 8px 0 16px", background: "var(--surface-sunken)", borderBottom: mode === "min" ? 0 : "1px solid var(--border)", borderRadius: "12px 12px 0 0", cursor: mode === "min" ? "pointer" : undefined }}
      onClick={() => mode === "min" && setMode("float")}
    >
      <h2 style={{ flex: 1, font: "600 13px/20px var(--font-ui)" }} className="trunc">
        {title}
      </h2>
      {!narrow && (
        <>
          <button type="button" className="ib sm" aria-label={mode === "min" ? "Rozwiń" : "Minimalizuj"} onClick={(e) => (e.stopPropagation(), setMode(mode === "min" ? "float" : "min"))}>
            <Icon name={mode === "min" ? "cup" : "minus"} size={16} />
          </button>
          <button type="button" className="ib sm" aria-label={mode === "full" ? "Zamknij pełny ekran" : "Pełny ekran"} onClick={(e) => (e.stopPropagation(), setMode(mode === "full" ? "float" : "full"))}>
            <Icon name={mode === "full" ? "min2" : "max"} size={14} />
          </button>
        </>
      )}
      <button type="button" className="ib sm" aria-label="Zapisz i zamknij (Esc)" onClick={(e) => (e.stopPropagation(), void close())}>
        <Icon name="x" size={16} />
      </button>
    </div>
  );

  const frameStyle =
    mode === "full"
      ? narrow
        ? { position: "fixed" as const, inset: 0, zIndex: 41, borderRadius: 0 }
        : { position: "absolute" as const, left: 120, right: 120, top: 40, bottom: 40, zIndex: 41, borderRadius: 12 }
      : mode === "min"
        ? { position: "absolute" as const, right: 32, bottom: 0, width: 300, height: 44, zIndex: 41, borderRadius: "12px 12px 0 0", borderBottom: 0 }
        : { position: "absolute" as const, right: 32, bottom: 0, width: 600, height: "min(640px, calc(100% - 24px))", zIndex: 41, borderRadius: "12px 12px 0 0", borderBottom: 0 };

  return (
    <>
      {mode === "full" && !narrow && <div className="scrim" onClick={() => setMode("float")} />}
      <div
        role="dialog"
        aria-label={title}
        aria-modal={mode === "full"}
        onKeyDown={onKeyDown}
        onDragEnter={(e: DragEvent) => {
          if (e.dataTransfer.types.includes("Files")) {
            e.preventDefault();
            setDragging(true);
          }
        }}
        style={{ ...frameStyle, background: "var(--surface)", border: narrow ? 0 : "1px solid var(--border-strong)", boxShadow: "var(--e3)", display: "flex", flexDirection: "column" }}
      >
        {header}
        {mode !== "min" && (
          <>
            {error && (
              <div role="alert" style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "10px 16px", background: "var(--danger-soft)", color: "var(--danger-text)", borderBottom: "1px solid var(--border)", fontSize: 13, lineHeight: "18px" }}>
                <Icon name="xc" size={18} />
                <span style={{ flex: 1 }}>{error}</span>
                <button type="button" className="ib sm" aria-label="Zamknij komunikat" onClick={() => setError(null)} style={{ color: "inherit" }}>
                  <Icon name="x" size={14} />
                </button>
              </div>
            )}
            {identities.length > 1 && (
              <div style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 40, padding: "0 16px", borderBottom: "1px solid var(--border)", flex: "none" }}>
                <label htmlFor={`from-${init.key}`} style={{ width: 32, color: "var(--text-muted)", fontSize: 13, flex: "none" }}>
                  Od
                </label>
                <select
                  id={`from-${init.key}`}
                  className="bare"
                  value={selectedIdentity?.id ?? ""}
                  onChange={(e) => (setIdentityId(e.target.value), touch())}
                  style={{ fontSize: narrow ? 16 : 14, cursor: "pointer", appearance: "auto", height: 38 }}
                >
                  {identities.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.name && !narrow ? `${i.name} <${i.email}>` : i.email}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <RecipientField
              large={narrow}
              label="Do"
              value={to}
              onChange={(v) => (setTo(v), touch())}
              autoFocus={!init.to.length}
              extra={
                <span style={{ fontSize: 13, display: "flex", gap: 10 }}>
                  {!showCc && (
                    <button type="button" onClick={() => setShowCc(true)} style={linkStyle}>
                      DW
                    </button>
                  )}
                  {!showBcc && (
                    <button type="button" onClick={() => setShowBcc(true)} style={linkStyle}>
                      UDW
                    </button>
                  )}
                </span>
              }
            />
            {showCc && <RecipientField large={narrow} label="DW" value={cc} onChange={(v) => (setCc(v), touch())} />}
            {showBcc && <RecipientField large={narrow} label="UDW" value={bcc} onChange={(v) => (setBcc(v), touch())} />}
            <div style={{ display: "flex", alignItems: "center", gap: 8, height: narrow ? 52 : 40, padding: "0 16px", borderBottom: "1px solid var(--border)", flex: "none" }}>
              <label htmlFor={`subj-${init.key}`} className="sr-only">
                Temat
              </label>
              <input id={`subj-${init.key}`} className="bare" placeholder="Temat" value={subject} onChange={(e) => (setSubject(e.target.value), touch())} style={{ fontSize: narrow ? 16 : 14, fontWeight: 500 }} />
            </div>
            {!narrow && <div role="toolbar" aria-label="Formatowanie" style={{ display: "flex", alignItems: "center", gap: 1, padding: "4px 10px", borderBottom: "1px solid var(--border)", flex: "none", flexWrap: "wrap" }}>
              <ToolButton icon="undo" label="Cofnij (Ctrl+Z)" onClick={() => exec("undo")} />
              <ToolButton icon="redo" label="Ponów (Ctrl+Y)" onClick={() => exec("redo")} />
              <Sep />
              <ToolButton icon="bold" label="Pogrubienie (Ctrl+B)" onClick={() => exec("bold")} />
              <ToolButton icon="italic" label="Kursywa (Ctrl+I)" onClick={() => exec("italic")} />
              <ToolButton icon="underline" label="Podkreślenie (Ctrl+U)" onClick={() => exec("underline")} />
              <Sep />
              <ToolButton icon="olist" label="Lista numerowana" onClick={() => exec("insertOrderedList")} />
              <ToolButton icon="list" label="Lista punktowana" onClick={() => exec("insertUnorderedList")} />
              <Sep />
              <ToolButton icon="link" label="Wstaw link (Ctrl+K)" onClick={insertLink} />
              <ToolButton icon="eraser" label="Usuń formatowanie" onClick={() => exec("removeFormat")} />
            </div>}
            <div style={{ flex: 1, minHeight: 0, position: "relative", display: "flex", flexDirection: "column" }}>
              <div
                ref={editorRef}
                role="textbox"
                aria-multiline="true"
                aria-label="Treść wiadomości"
                contentEditable
                suppressContentEditableWarning
                className="scroll"
                onInput={touch}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
                    e.preventDefault();
                    insertLink();
                  }
                }}
                onPaste={(e) => {
                  if (e.clipboardData.files.length) {
                    e.preventDefault();
                    addFiles(e.clipboardData.files);
                  }
                }}
                style={{ flex: 1, minHeight: 80, padding: "14px 16px", fontSize: narrow ? 16 : 14, lineHeight: narrow ? "24px" : "22px", outline: "none", overflowWrap: "anywhere" }}
              />
              {attachments.length > 0 && (
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", padding: "8px 16px 12px", flex: "none" }}>
                  {attachments.map((a) => (
                    <span key={a.key} className="chip" title={a.error ?? a.name} style={{ height: 32, borderRadius: 8, padding: "0 4px 0 10px", background: "var(--surface)", position: "relative", overflow: "hidden", borderColor: a.error ? "var(--danger)" : undefined }}>
                      <Icon name={a.type.startsWith("image/") ? "image" : "file"} size={15} color={a.error ? "var(--danger)" : "var(--text-muted)"} />
                      <span className="trunc" style={{ fontWeight: 500, maxWidth: 180 }}>
                        {a.name}
                      </span>
                      <span className="hint num">{a.error ? "błąd" : a.blobId ? fileSize(a.size) : `${Math.round(a.progress * 100)}%`}</span>
                      <button type="button" className="ib" aria-label={`Usuń załącznik ${a.name}`} onClick={() => (setAttachments((list) => list.filter((x) => x.key !== a.key)), touch())}>
                        <Icon name="x" size={12} />
                      </button>
                      {!a.blobId && !a.error && <span role="progressbar" aria-label={`Przesyłanie ${a.name}`} aria-valuenow={Math.round(a.progress * 100)} style={{ position: "absolute", left: 0, bottom: 0, height: 2, width: `${a.progress * 100}%`, background: "var(--accent)" }} />}
                    </span>
                  ))}
                </div>
              )}
              {dragging && (
                <div
                  onDragOver={(e) => e.preventDefault()}
                  onDragLeave={() => setDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragging(false);
                    addFiles(e.dataTransfer.files);
                  }}
                  style={{ position: "absolute", inset: 8, border: "2px dashed var(--accent)", borderRadius: 10, background: "var(--accent-soft)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 8, color: "var(--accent-text)", zIndex: 4 }}
                >
                  <span style={{ width: 56, height: 56, borderRadius: 9999, background: "var(--surface)", display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "var(--e1)", pointerEvents: "none" }}>
                    <Icon name="upload" size={26} />
                  </span>
                  <span style={{ font: "600 15px/22px var(--font-ui)", pointerEvents: "none" }}>Upuść pliki, aby je załączyć</span>
                  <span style={{ fontSize: 13, pointerEvents: "none" }}>limit wiadomości {fileSize(MAX_TOTAL)}</span>
                </div>
              )}
            </div>
            {narrow ? (
              <div role="toolbar" aria-label="Formatowanie" style={{ flex: "none", display: "flex", alignItems: "center", padding: "2px 6px", paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 2px)", borderTop: "1px solid var(--border)", background: "var(--surface)" }}>
                {([["bold", "Pogrubienie", "bold"], ["italic", "Kursywa", "italic"], ["underline", "Podkreślenie", "underline"], ["list", "Lista", "insertUnorderedList"]] as const).map(([icon, label, cmd]) => (
                  <button key={icon} type="button" className="ib" aria-label={label} style={{ width: 44, height: 44 }} onMouseDown={(e) => e.preventDefault()} onClick={() => exec(cmd)}>
                    <Icon name={icon} size={20} />
                  </button>
                ))}
                <button type="button" className="ib" aria-label="Wstaw link" style={{ width: 44, height: 44 }} onMouseDown={(e) => e.preventDefault()} onClick={insertLink}>
                  <Icon name="link" size={20} />
                </button>
                <button type="button" className="ib" aria-label="Odrzuć wersję roboczą" style={{ width: 44, height: 44 }} onClick={() => void discard()}>
                  <Icon name="trash" size={20} />
                </button>
                {savedAt && (
                  <span className="hint" role="status" style={{ fontSize: 12, display: "flex", gap: 4, alignItems: "center", marginLeft: "auto", paddingRight: 8 }}>
                    <Icon name="check" size={12} />
                    Zapisano
                  </span>
                )}
                <input ref={fileRef} type="file" multiple hidden onChange={(e) => (e.target.files && addFiles(e.target.files), (e.target.value = ""))} />
              </div>
            ) : (
            <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "10px 16px", borderTop: "1px solid var(--border)", flex: "none" }}>
              <button type="button" className="btn btn-p" onClick={() => void send()} disabled={sending || uploading || !actions.ready} style={{ borderRadius: 9999, height: 36, padding: "0 16px 0 18px", fontWeight: 600 }}>
                {sending && <Icon name="loader" size={16} className="spin" />}
                {sending ? "Wysyłanie…" : error ? "Ponów wysyłkę" : "Wyślij"}
                {!sending && <span className="kbd inv">Ctrl ↵</span>}
              </button>
              <button type="button" className="ib" aria-label="Dołącz pliki" onClick={() => fileRef.current?.click()}>
                <Icon name="clip" size={18} />
              </button>
              <input ref={fileRef} type="file" multiple hidden onChange={(e) => (e.target.files && addFiles(e.target.files), (e.target.value = ""))} />
              <button type="button" className="ib" aria-label="Wstaw link" onClick={insertLink}>
                <Icon name="link" size={18} />
              </button>
              <span style={{ flex: 1 }} />
              {savedAt && (
                <span className="hint" role="status" style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
                  <Icon name="check" size={14} />
                  {narrow ? "Zapisano" : `Zapisano wersję roboczą · ${time(savedAt)}`}
                </span>
              )}
              <button type="button" className="ib" aria-label="Odrzuć wersję roboczą (Ctrl+Shift+D)" title="Odrzuć wersję roboczą" onClick={() => void discard()}>
                <Icon name="trash" size={18} />
              </button>
            </div>
            )}
          </>
        )}
      </div>
    </>
  );
}

const linkStyle = { border: 0, background: "transparent", padding: 0, color: "var(--text-muted)", textDecoration: "underline", cursor: "pointer", font: "inherit" } as const;

function Sep() {
  return <span style={{ width: 1, height: 18, background: "var(--border)", margin: "0 4px", flex: "none" }} />;
}

function ToolButton({ icon, label, onClick }: { icon: IconName; label: string; onClick: () => void }) {
  return (
    <button type="button" className="ib sm" aria-label={label} title={label} onMouseDown={(e) => e.preventDefault()} onClick={onClick}>
      <Icon name={icon} size={16} />
    </button>
  );
}

function RecipientField({ label, value, onChange, autoFocus, extra, large = false }: { label: string; value: Address[]; onChange: (v: Address[]) => void; autoFocus?: boolean; extra?: React.ReactNode; large?: boolean }) {
  const [text, setText] = useState("");
  const [active, setActive] = useState(0);
  const [focused, setFocused] = useState(false);
  const { data: contacts = [] } = useRecentContacts();
  const id = useMemo(() => `r-${newKey()}`, []);

  const suggestions = useMemo(() => {
    const q = text.trim().toLowerCase();
    if (!q) return [];
    const taken = new Set(value.map((a) => a.email.toLowerCase()));
    return contacts.filter((c) => !taken.has(c.email.toLowerCase()) && (c.email.toLowerCase().includes(q) || c.name?.toLowerCase().includes(q))).slice(0, 5);
  }, [text, contacts, value]);

  function commit(raw = text) {
    const parsed = parseAddresses(raw);
    if (!parsed.length) return;
    const taken = new Set(value.map((a) => a.email.toLowerCase()));
    onChange([...value, ...parsed.filter((a) => !taken.has(a.email.toLowerCase()))]);
    setText("");
    setActive(0);
  }

  function pick(a: Address) {
    onChange([...value, a]);
    setText("");
    setActive(0);
  }

  const open = focused && suggestions.length > 0;

  return (
    <div style={{ position: "relative", display: "flex", alignItems: "center", gap: 8, minHeight: large ? 52 : 40, padding: "4px 16px", fontSize: large ? 16 : undefined, borderBottom: "1px solid var(--border)", flexWrap: "wrap", flex: "none" }}>
      <label htmlFor={id} style={{ width: 32, color: "var(--text-muted)", fontSize: large ? 15 : 13 }}>
        {label}
      </label>
      {value.map((a) => {
        const invalid = !EMAIL_RE.test(a.email);
        return (
          <span key={a.email} className="chip" title={a.email} style={invalid ? { borderColor: "var(--danger)", color: "var(--danger-text)" } : undefined}>
            <Avatar name={a.name} email={a.email} size={20} />
            {a.name || a.email}
            <button type="button" className="ib" aria-label={`Usuń odbiorcę ${a.name || a.email}`} onClick={() => onChange(value.filter((x) => x !== a))}>
              <Icon name="x" size={12} />
            </button>
          </span>
        );
      })}
      <input
        id={id}
        className="bare"
        autoFocus={autoFocus}
        value={text}
        aria-autocomplete="list"
        aria-expanded={open}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          commit();
        }}
        onChange={(e) => {
          const v = e.target.value;
          if (/[,;]$/.test(v)) commit(v.slice(0, -1));
          else setText(v);
        }}
        onPaste={(e) => {
          const pasted = e.clipboardData.getData("text");
          if (/[,;\n]/.test(pasted)) {
            e.preventDefault();
            commit(pasted);
          }
        }}
        onKeyDown={(e) => {
          if (open && e.key === "ArrowDown") {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, suggestions.length - 1));
          } else if (open && e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if ((e.key === "Enter" || e.key === "Tab") && (open || text.trim())) {
            if (open && suggestions[active]) {
              e.preventDefault();
              pick(suggestions[active]);
            } else if (e.key === "Enter") {
              e.preventDefault();
              commit();
            } else commit();
          } else if (e.key === "Backspace" && !text && value.length) {
            onChange(value.slice(0, -1));
          } else if (e.key === "Escape" && open) {
            e.stopPropagation();
            setText("");
          }
        }}
        style={{ fontSize: large ? 16 : 13, minWidth: 120 }}
      />
      {extra}
      {open && (
        <div className="menu" role="listbox" aria-label="Podpowiedzi kontaktów" style={{ position: "absolute", top: 38, left: 52, width: 340, zIndex: 5 }}>
          {suggestions.map((s, i) => (
            <div key={s.email} role="option" aria-selected={i === active} className={`mi${i === active ? " act" : ""}`} style={{ padding: "8px 12px", cursor: "pointer" }} onMouseDown={(e) => (e.preventDefault(), pick(s))} onMouseEnter={() => setActive(i)}>
              <Avatar name={s.name} email={s.email} size={32} />
              <span style={{ display: "flex", flexDirection: "column", minWidth: 0, flex: 1 }}>
                <span className="trunc">{s.name || s.email}</span>
                {s.name && <span className="hint trunc">{s.email}</span>}
              </span>
              {i === active && <span className="kbd">↵</span>}
            </div>
          ))}
          <div className="hint" style={{ padding: "6px 12px 4px", borderTop: "1px solid var(--border)", marginTop: 4, display: "flex", gap: 10 }}>
            <span>↑ ↓ wybierz</span>
            <span>↵ lub Tab dodaj</span>
            <span>Esc zamknij</span>
          </div>
        </div>
      )}
    </div>
  );
}
