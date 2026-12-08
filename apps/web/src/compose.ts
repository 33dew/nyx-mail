import { useQuery, useQueryClient } from "@tanstack/react-query";
import { accountHeaders, jmap } from "./api.ts";
import { findRole, useMailboxes, type Address, type EmailFull } from "./mail.ts";
import { useSession } from "./session.tsx";
import { fullDate } from "./format.ts";

export interface Attachment {
  key: string;
  name: string;
  type: string;
  size: number;
  blobId: string | null;
  progress: number;
  error?: string;
}

export interface ComposeInit {
  key: string;
  to: Address[];
  cc: Address[];
  bcc: Address[];
  subject: string;
  html: string;
  inReplyTo: string[] | null;
  references: string[] | null;
  draftId: string | null;
  attachments: Attachment[];
  replyToEmailId: string | null;
  identityId: string | null;
}

export interface Identity {
  id: string;
  name: string;
  email: string;
  mayDelete?: boolean;
  textSignature?: string;
  htmlSignature?: string;
}

export const SIGNATURE_SLOT = '<div data-signature=""></div>';

export function signatureHtml(identity: Identity | undefined): string {
  if (!identity) return "";
  const text = identity.textSignature?.trim();
  if (identity.htmlSignature?.trim()) return identity.htmlSignature;
  if (!text) return "";
  return `<br>-- <br>${escapeHtml(text).replace(/\n/g, "<br>")}`;
}

export function signatureFromText(text: string): { textSignature: string; htmlSignature: string } {
  const clean = text.replace(/\r/g, "").trim();
  return { textSignature: clean, htmlSignature: clean ? `<br>-- <br>${escapeHtml(clean).replace(/\n/g, "<br>")}` : "" };
}

let counter = 0;
export const newKey = () => `k${Date.now().toString(36)}${(counter++).toString(36)}`;

export function blankCompose(): ComposeInit {
  return { key: newKey(), to: [], cc: [], bcc: [], subject: "", inReplyTo: null, references: null, draftId: null, attachments: [], replyToEmailId: null, identityId: null, html: `<p><br></p>${SIGNATURE_SLOT}` };
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function addressLine(a: Address): string {
  return a.name ? `${a.name} <${a.email}>` : a.email;
}

function quotedBody(email: EmailFull): string {
  const html = email.htmlBody.filter((p) => p.type === "text/html" && p.partId).map((p) => email.bodyValues[p.partId!]?.value ?? "").join("");
  if (html) {
    const doc = new DOMParser().parseFromString(html, "text/html");
    doc.querySelectorAll("script,style,meta,link,title").forEach((n) => n.remove());
    return doc.body.innerHTML;
  }
  const text = email.textBody.filter((p) => p.partId).map((p) => email.bodyValues[p.partId!]?.value ?? "").join("\n");
  return escapeHtml(text).replace(/\n/g, "<br>");
}

function prefixed(subject: string | null, prefix: "Re" | "Fwd"): string {
  const s = subject ?? "";
  const re = prefix === "Re" ? /^(re|odp):/i : /^(fwd?|pd):/i;
  return re.test(s.trim()) ? s : `${prefix}: ${s}`;
}

export type ReplyMode = "reply" | "replyAll" | "forward";

export function identityFor(email: EmailFull, identities: Identity[]): Identity | undefined {
  const addresses = [...(email.to ?? []), ...(email.cc ?? []), ...(email.bcc ?? []), ...(email.from ?? [])].map((a) => a.email.toLowerCase());
  return identities.find((i) => addresses.includes(i.email.toLowerCase()));
}

export function replyCompose(email: EmailFull, mode: ReplyMode, identities: Identity[], selfEmail: string, typed = ""): ComposeInit {
  const own = new Set([selfEmail, ...identities.map((i) => i.email)].map((e) => e.toLowerCase()));
  const from = email.from?.[0];
  const isMine = from ? own.has(from.email.toLowerCase()) : false;
  const notSelf = (a: Address) => !own.has(a.email.toLowerCase());
  let to: Address[] = [];
  let cc: Address[] = [];
  if (mode === "reply") to = isMine ? (email.to ?? []) : (email.replyTo ?? email.from ?? []);
  if (mode === "replyAll") {
    to = isMine ? (email.to ?? []) : (email.replyTo ?? email.from ?? []);
    const seen = new Set(to.map((a) => a.email.toLowerCase()));
    cc = [...(email.to ?? []), ...(email.cc ?? [])].filter((a) => notSelf(a) && !seen.has(a.email.toLowerCase()));
  }
  const header =
    mode === "forward"
      ? `<p>---------- Przekazana wiadomość ----------<br>Od: ${escapeHtml(from ? addressLine(from) : "")}<br>Data: ${escapeHtml(fullDate(email.sentAt ?? email.receivedAt))}<br>Temat: ${escapeHtml(email.subject ?? "")}<br>Do: ${escapeHtml((email.to ?? []).map(addressLine).join(", "))}</p>`
      : `<p>W dniu ${escapeHtml(fullDate(email.sentAt ?? email.receivedAt))} ${escapeHtml(from ? addressLine(from) : "")} napisał(a):</p>`;
  const lead = typed ? `<p>${escapeHtml(typed).replace(/\n/g, "<br>")}</p>` : "<p><br></p>";
  const html = `${lead}${SIGNATURE_SLOT}<br>${header}<blockquote style="margin:0 0 0 8px;padding-left:12px;border-left:2px solid #DDE1E6">${quotedBody(email)}</blockquote>`;
  const refs = [...(email.references ?? []), ...(email.messageId ?? [])];
  return {
    key: newKey(),
    to: mode === "forward" ? [] : to,
    cc,
    bcc: [],
    subject: prefixed(email.subject, mode === "forward" ? "Fwd" : "Re"),
    html,
    inReplyTo: mode === "forward" ? null : email.messageId,
    references: mode === "forward" ? null : refs.length ? refs : null,
    draftId: null,
    attachments:
      mode === "forward"
        ? email.attachments.filter((a) => a.blobId).map((a) => ({ key: newKey(), name: a.name ?? "załącznik", type: a.type, size: a.size, blobId: a.blobId, progress: 1 }))
        : [],
    replyToEmailId: mode === "forward" ? null : email.id,
    identityId: identityFor(email, identities)?.id ?? null,
  };
}

export function draftCompose(email: EmailFull, identities: Identity[]): ComposeInit {
  const html = email.htmlBody.filter((p) => p.type === "text/html" && p.partId).map((p) => email.bodyValues[p.partId!]?.value ?? "").join("");
  const text = email.textBody.filter((p) => p.partId).map((p) => email.bodyValues[p.partId!]?.value ?? "").join("\n");
  return {
    key: newKey(),
    to: email.to ?? [],
    cc: email.cc ?? [],
    bcc: email.bcc ?? [],
    subject: email.subject ?? "",
    html: html || escapeHtml(text).replace(/\n/g, "<br>"),
    inReplyTo: null,
    references: email.references,
    draftId: email.id,
    attachments: email.attachments.filter((a) => a.blobId).map((a) => ({ key: newKey(), name: a.name ?? "załącznik", type: a.type, size: a.size, blobId: a.blobId, progress: 1 })),
    replyToEmailId: null,
    identityId: identities.find((i) => i.email.toLowerCase() === email.from?.[0]?.email.toLowerCase())?.id ?? null,
  };
}

export function useIdentities() {
  const { accountId, email, username } = useSession();
  return useQuery({
    queryKey: ["identities", accountId],
    staleTime: Infinity,
    queryFn: async (): Promise<Identity[]> => {
      const r = await jmap([["Identity/get", { accountId, ids: null, properties: ["id", "name", "email", "mayDelete", "textSignature", "htmlSignature"] }, "i"]]);
      let list = (r.i?.list as Identity[]) ?? [];
      if (!list.length) {
        const c = await jmap([["Identity/set", { accountId, create: { n: { name: username, email } } }, "c"]]);
        const created = (c.c?.created as Record<string, { id: string }> | undefined)?.n;
        if (!created) throw new Error("Nie udało się utworzyć tożsamości nadawcy");
        list = [{ id: created.id, name: username, email, mayDelete: true }];
      }
      const primary = email.toLowerCase();
      return [...list].sort((a, b) => Number(b.email.toLowerCase() === primary) - Number(a.email.toLowerCase() === primary) || a.email.localeCompare(b.email));
    },
  });
}

export function useIdentity() {
  const query = useIdentities();
  return { ...query, data: query.data?.[0] };
}

function setError(r: Record<string, Record<string, unknown>>, kind: "notCreated" | "notUpdated" | "notDestroyed", key: string): string | null {
  const e = (r.s?.[kind] as Record<string, { type: string; description?: string }> | undefined)?.[key];
  if (!e) return null;
  if (e.type === "forbiddenFrom") return "Ten adres nie należy do Twojego konta. Poproś administratora o dodanie aliasu.";
  return e.description ?? e.type;
}

export function useIdentityActions() {
  const { accountId } = useSession();
  const client = useQueryClient();
  const refresh = () => client.invalidateQueries({ queryKey: ["identities", accountId] });
  return {
    async create(name: string, email: string) {
      const r = await jmap([["Identity/set", { accountId, create: { n: { name, email } } }, "s"]]);
      const err = setError(r, "notCreated", "n");
      if (err) throw new Error(err);
      await refresh();
    },
    async rename(id: string, name: string) {
      const r = await jmap([["Identity/set", { accountId, update: { [id]: { name } } }, "s"]]);
      const err = setError(r, "notUpdated", id);
      if (err) throw new Error(err);
      await refresh();
    },
    async setSignature(id: string, text: string) {
      const r = await jmap([["Identity/set", { accountId, update: { [id]: signatureFromText(text) } }, "s"]]);
      const err = setError(r, "notUpdated", id);
      if (err) throw new Error(err);
      await refresh();
    },
    async remove(id: string) {
      const r = await jmap([["Identity/set", { accountId, destroy: [id] }, "s"]]);
      const err = setError(r, "notDestroyed", id);
      if (err) throw new Error(err);
      await refresh();
    },
  };
}

export function useRecentContacts() {
  const { accountId, email: self } = useSession();
  return useQuery({
    queryKey: ["contacts", accountId],
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const r = await jmap([
        ["Email/query", { accountId, sort: [{ property: "receivedAt", isAscending: false }], limit: 300 }, "q"],
        ["Email/get", { accountId, "#ids": { resultOf: "q", name: "Email/query", path: "/ids" }, properties: ["from", "to", "cc"] }, "g"],
      ]);
      const counts = new Map<string, { address: Address; count: number }>();
      for (const e of (r.g?.list as { from: Address[] | null; to: Address[] | null; cc: Address[] | null }[]) ?? []) {
        for (const a of [...(e.from ?? []), ...(e.to ?? []), ...(e.cc ?? [])]) {
          const key = a.email.toLowerCase();
          if (key === self.toLowerCase()) continue;
          const entry = counts.get(key);
          if (entry) {
            entry.count += 1;
            if (!entry.address.name && a.name) entry.address = a;
          } else counts.set(key, { address: a, count: 1 });
        }
      }
      return [...counts.values()].sort((a, b) => b.count - a.count).map((x) => x.address);
    },
  });
}

export function htmlToText(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("br").forEach((br) => br.replaceWith("\n"));
  doc.querySelectorAll("p,div,li,blockquote,h1,h2,h3").forEach((el) => el.append("\n"));
  doc.querySelectorAll("blockquote").forEach((q) => {
    q.textContent = (q.textContent ?? "")
      .split("\n")
      .map((l) => `> ${l}`)
      .join("\n");
  });
  return (doc.body.textContent ?? "").replace(/\n{3,}/g, "\n\n").trim();
}

export interface OutgoingMessage {
  to: Address[];
  cc: Address[];
  bcc: Address[];
  subject: string;
  html: string;
  attachments: Attachment[];
  inReplyTo: string[] | null;
  references: string[] | null;
  identityId: string | null;
}

function addressList(list: Address[]) {
  return list.map((a) => (a.name ? { name: a.name, email: a.email } : { email: a.email }));
}

function emailObject(msg: OutgoingMessage, identity: Identity, mailboxId: string, draft: boolean) {
  const wrapped = `<!doctype html><html><head><meta charset="utf-8"></head><body style="font-family:Inter,Arial,sans-serif;font-size:14px;line-height:1.55">${msg.html}</body></html>`;
  const email: Record<string, unknown> = {
    from: addressList([{ name: identity.name, email: identity.email }]),
    subject: msg.subject,
    keywords: draft ? { $draft: true, $seen: true } : { $seen: true },
    mailboxIds: { [mailboxId]: true },
    textBody: [{ partId: "text", type: "text/plain" }],
    htmlBody: [{ partId: "html", type: "text/html" }],
    bodyValues: { text: { value: htmlToText(msg.html) }, html: { value: wrapped } },
  };
  if (msg.to.length) email.to = addressList(msg.to);
  if (msg.cc.length) email.cc = addressList(msg.cc);
  if (msg.bcc.length) email.bcc = addressList(msg.bcc);
  if (msg.inReplyTo?.length) email.inReplyTo = msg.inReplyTo;
  if (msg.references?.length) email.references = msg.references;
  const files = msg.attachments.filter((a) => a.blobId).map((a) => ({ blobId: a.blobId, type: a.type, name: a.name, disposition: "attachment" }));
  if (files.length) email.attachments = files;
  return email;
}

function created(r: Record<string, Record<string, unknown>>, call: string, key: string): string | null {
  const c = r[call]?.created as Record<string, { id: string }> | undefined;
  return c?.[key]?.id ?? null;
}

function notCreatedReason(r: Record<string, Record<string, unknown>>, call: string, key: string): string | null {
  const n = r[call]?.notCreated as Record<string, { type: string; description?: string; properties?: string[] }> | undefined;
  const e = n?.[key];
  if (!e) return null;
  const props = e.properties?.length ? ` (${e.properties.join(", ")})` : "";
  return `${e.description ?? e.type}${props}`;
}

export function useComposeActions() {
  const { accountId } = useSession();
  const { data: mailboxes } = useMailboxes();
  const { data: identities } = useIdentities();
  const client = useQueryClient();
  const pick = (msg: OutgoingMessage) => identities?.find((i) => i.id === msg.identityId) ?? identities?.[0];

  const refresh = () => {
    void client.invalidateQueries({ queryKey: ["threads"] });
    void client.invalidateQueries({ queryKey: ["mailboxes"] });
    void client.invalidateQueries({ queryKey: ["thread"] });
  };

  async function saveDraft(msg: OutgoingMessage, previousDraftId: string | null): Promise<string> {
    const drafts = findRole(mailboxes, "drafts");
    const identity = pick(msg);
    if (!drafts || !identity) throw new Error("Brak folderu Wersje robocze");
    const r = await jmap([
      ["Email/set", { accountId, create: { d: emailObject(msg, identity, drafts.id, true) }, destroy: previousDraftId ? [previousDraftId] : undefined }, "s"],
    ]);
    const id = created(r, "s", "d");
    if (!id) throw new Error(notCreatedReason(r, "s", "d") ?? "Nie udało się zapisać wersji roboczej");
    void client.invalidateQueries({ queryKey: ["mailboxes"] });
    return id;
  }

  async function send(msg: OutgoingMessage, previousDraftId: string | null, replyToEmailId: string | null, onSaved: (id: string) => void): Promise<void> {
    const drafts = findRole(mailboxes, "drafts");
    const sent = findRole(mailboxes, "sent");
    const identity = pick(msg);
    if (!drafts || !sent || !identity) throw new Error("Brak folderów Wysłane lub Wersje robocze");
    const emailId = await saveDraft(msg, previousDraftId);
    onSaved(emailId);
    const calls: [string, Record<string, unknown>, string][] = [
      ["EmailSubmission/set", { accountId, create: { s: { identityId: identity.id, emailId } } }, "x"],
    ];
    if (replyToEmailId) calls.push(["Email/set", { accountId, update: { [replyToEmailId]: { "keywords/$answered": true } } }, "a"]);
    const r = await jmap(calls);
    const submissionFail = notCreatedReason(r, "x", "s");
    if (submissionFail) throw new Error(`Serwer odrzucił wysyłkę: ${submissionFail}`);
    await jmap([
      ["Email/set", { accountId, update: { [emailId]: { [`mailboxIds/${drafts.id}`]: null, [`mailboxIds/${sent.id}`]: true, "keywords/$draft": null } } }, "m"],
    ]).catch(() => undefined);
    refresh();
  }

  async function discard(draftId: string | null) {
    if (!draftId) return;
    await jmap([["Email/set", { accountId, destroy: [draftId] }, "d"]]);
    refresh();
  }

  return { saveDraft, send, discard, ready: Boolean(identities?.length && mailboxes) };
}

export async function uploadFile(file: File, onProgress: (p: number) => void): Promise<{ blobId: string; type: string; size: number }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/upload");
    xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");
    for (const [k, v] of Object.entries(accountHeaders())) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        const body = JSON.parse(xhr.responseText) as { blobId: string; type: string; size: number };
        resolve(body);
      } else reject(new Error(xhr.status === 413 ? "Plik jest za duży" : "Nie udało się przesłać pliku"));
    };
    xhr.onerror = () => reject(new Error("Brak połączenia"));
    xhr.send(file);
  });
}
