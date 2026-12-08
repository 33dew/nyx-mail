import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { jmap } from "./api.ts";
import { useSession } from "./session.tsx";

export interface Mailbox {
  id: string;
  name: string;
  role: string | null;
  parentId: string | null;
  sortOrder: number;
  totalEmails: number;
  unreadEmails: number;
  totalThreads: number;
  unreadThreads: number;
}

export interface Address {
  name: string | null;
  email: string;
}

export interface EmailSummary {
  id: string;
  threadId: string;
  mailboxIds: Record<string, boolean>;
  keywords: Record<string, boolean>;
  from: Address[] | null;
  to: Address[] | null;
  subject: string | null;
  preview: string;
  receivedAt: string;
  hasAttachment: boolean;
}

export interface BodyPart {
  partId: string | null;
  blobId: string | null;
  size: number;
  name: string | null;
  type: string;
  disposition: string | null;
  cid: string | null;
}

export interface EmailFull extends EmailSummary {
  cc: Address[] | null;
  bcc: Address[] | null;
  replyTo: Address[] | null;
  sentAt: string | null;
  messageId: string[] | null;
  references: string[] | null;
  htmlBody: BodyPart[];
  textBody: BodyPart[];
  attachments: BodyPart[];
  bodyValues: Record<string, { value: string; isTruncated: boolean }>;
}

export interface ThreadRow {
  threadId: string;
  email: EmailSummary;
  count: number;
  unread: boolean;
  flagged: boolean;
  participants: string[];
  emailIds: string[];
}

export type View =
  | { kind: "mailbox"; mailboxId: string }
  | { kind: "starred" }
  | { kind: "search"; query: string };

export const ROLE_ORDER = ["inbox", "flagged", "sent", "drafts", "junk", "trash", "archive"];

export const ROLE_LABELS: Record<string, string> = {
  inbox: "Odebrane",
  sent: "Wysłane",
  drafts: "Wersje robocze",
  junk: "Spam",
  trash: "Kosz",
  archive: "Archiwum",
};

export function mailboxLabel(mailbox: Mailbox): string {
  return (mailbox.role && ROLE_LABELS[mailbox.role]) || mailbox.name;
}

const SUMMARY_PROPERTIES = ["threadId", "mailboxIds", "keywords", "from", "to", "subject", "preview", "receivedAt", "hasAttachment"];

export function useMailboxes() {
  const { accountId } = useSession();
  return useQuery({
    queryKey: ["mailboxes", accountId],
    queryFn: async () => {
      const r = await jmap([["Mailbox/get", { accountId, ids: null }, "m"]]);
      return (r.m?.list as Mailbox[]) ?? [];
    },
    refetchInterval: 30_000,
  });
}

export function findRole(mailboxes: Mailbox[] | undefined, role: string): Mailbox | undefined {
  return mailboxes?.find((m) => m.role === role);
}

function filterFor(view: View, mailboxes: Mailbox[]): Record<string, unknown> {
  if (view.kind === "mailbox") return { inMailbox: view.mailboxId };
  const excluded = ["trash", "junk"].map((r) => findRole(mailboxes, r)?.id).filter(Boolean);
  if (view.kind === "starred") return { hasKeyword: "$flagged", inMailboxOtherThan: excluded };
  return { text: view.query, inMailboxOtherThan: excluded };
}

export const PAGE_SIZE = 50;

export function useThreads(view: View, position: number, selfEmail: string) {
  const { accountId } = useSession();
  const { data: mailboxes } = useMailboxes();
  return useQuery({
    queryKey: ["threads", accountId, view, position],
    enabled: Boolean(mailboxes),
    placeholderData: (previous) => previous,
    refetchInterval: 30_000,
    queryFn: async () => {
      const r = await jmap([
        [
          "Email/query",
          {
            accountId,
            filter: filterFor(view, mailboxes ?? []),
            sort: [{ property: "receivedAt", isAscending: false }],
            collapseThreads: true,
            position,
            limit: PAGE_SIZE,
            calculateTotal: true,
          },
          "q",
        ],
        [
          "Email/get",
          { accountId, "#ids": { resultOf: "q", name: "Email/query", path: "/ids" }, properties: SUMMARY_PROPERTIES },
          "g",
        ],
        ["Thread/get", { accountId, "#ids": { resultOf: "g", name: "Email/get", path: "/list/*/threadId" } }, "t"],
        [
          "Email/get",
          {
            accountId,
            "#ids": { resultOf: "t", name: "Thread/get", path: "/list/*/emailIds" },
            properties: ["threadId", "from", "keywords", "mailboxIds"],
          },
          "a",
        ],
      ]);
      const emails = (r.g?.list as EmailSummary[]) ?? [];
      const threads = new Map(((r.t?.list as { id: string; emailIds: string[] }[]) ?? []).map((t) => [t.id, t.emailIds]));
      const trashId = findRole(mailboxes, "trash")?.id;
      const all = ((r.a?.list as Pick<EmailSummary, "id" | "threadId" | "from" | "keywords" | "mailboxIds">[]) ?? []).filter(
        (e) => view.kind === "mailbox" && view.mailboxId === trashId ? true : !(trashId && e.mailboxIds[trashId]),
      );
      const byThread = new Map<string, typeof all>();
      for (const e of all) byThread.set(e.threadId, [...(byThread.get(e.threadId) ?? []), e]);
      const rows: ThreadRow[] = emails.map((email) => {
        const members = byThread.get(email.threadId) ?? [];
        const names: string[] = [];
        for (const m of members) {
          const from = m.from?.[0];
          if (!from) continue;
          const label = from.email.toLowerCase() === selfEmail.toLowerCase() ? "ja" : from.name || from.email;
          if (!names.includes(label)) names.push(label);
        }
        return {
          threadId: email.threadId,
          email,
          count: members.length || 1,
          unread: members.length ? members.some((m) => !m.keywords.$seen) : !email.keywords.$seen,
          flagged: members.length ? members.some((m) => m.keywords.$flagged) : Boolean(email.keywords.$flagged),
          participants: names.length ? names : [email.from?.[0]?.name || email.from?.[0]?.email || "(brak nadawcy)"],
          emailIds: threads.get(email.threadId) ?? [email.id],
        };
      });
      return { rows, total: (r.q?.total as number) ?? rows.length };
    },
  });
}

export async function fetchThreadEmails(accountId: string, threadId: string): Promise<EmailFull[]> {
  const r = await jmap([
    ["Thread/get", { accountId, ids: [threadId] }, "t"],
    [
      "Email/get",
      {
        accountId,
        "#ids": { resultOf: "t", name: "Thread/get", path: "/list/*/emailIds" },
        properties: [
          ...SUMMARY_PROPERTIES,
          "cc",
          "bcc",
          "replyTo",
          "sentAt",
          "messageId",
          "references",
          "htmlBody",
          "textBody",
          "attachments",
          "bodyValues",
        ],
        bodyProperties: ["partId", "blobId", "size", "name", "type", "disposition", "cid"],
        fetchHTMLBodyValues: true,
        fetchTextBodyValues: true,
        maxBodyValueBytes: 2_000_000,
      },
      "e",
    ],
  ]);
  return ((r.e?.list as EmailFull[]) ?? []).sort((a, b) => a.receivedAt.localeCompare(b.receivedAt));
}

export function useThread(threadId: string | null) {
  const { accountId } = useSession();
  return useQuery({
    queryKey: ["thread", accountId, threadId],
    enabled: Boolean(threadId),
    queryFn: () => fetchThreadEmails(accountId, threadId!),
  });
}

export function useQuota() {
  const { accountId, capabilities } = useSession();
  return useQuery({
    queryKey: ["quota", accountId],
    enabled: capabilities.includes("urn:ietf:params:jmap:quota"),
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const r = await jmap([["Quota/get", { accountId, ids: null }, "q"]]);
      const list = (r.q?.list as { used: number; hardLimit: number; resourceType: string }[]) ?? [];
      return list.find((q) => q.resourceType === "octets") ?? null;
    },
  });
}

type EmailPatch = Record<string, unknown>;

export function useMailActions() {
  const { accountId } = useSession();
  const client = useQueryClient();
  const { data: mailboxes } = useMailboxes();

  const refresh = () => {
    void client.invalidateQueries({ queryKey: ["threads"] });
    void client.invalidateQueries({ queryKey: ["mailboxes"] });
    void client.invalidateQueries({ queryKey: ["thread"] });
  };

  const update = useMutation({
    mutationFn: async (patches: Record<string, EmailPatch>) => {
      if (!Object.keys(patches).length) return;
      const r = await jmap([["Email/set", { accountId, update: patches }, "s"]]);
      const notUpdated = r.s?.notUpdated as Record<string, { type: string }> | undefined;
      if (notUpdated && Object.keys(notUpdated).length) throw new Error("Nie udało się zaktualizować wiadomości");
    },
    onSettled: refresh,
  });

  const destroy = useMutation({
    mutationFn: async (ids: string[]) => {
      await jmap([["Email/set", { accountId, destroy: ids }, "d"]]);
    },
    onSettled: refresh,
  });

  async function ensureArchive(): Promise<string> {
    const existing = findRole(mailboxes, "archive");
    if (existing) return existing.id;
    const r = await jmap([["Mailbox/set", { accountId, create: { a: { name: "Archive", role: "archive" } } }, "c"]]);
    const created = (r.c?.created as Record<string, { id: string }> | undefined)?.a;
    if (!created) throw new Error("Nie udało się utworzyć Archiwum");
    void client.invalidateQueries({ queryKey: ["mailboxes"] });
    return created.id;
  }

  const each = (ids: string[], patch: EmailPatch) => Object.fromEntries(ids.map((id) => [id, patch]));

  return {
    setSeen: (ids: string[], seen: boolean) => update.mutateAsync(each(ids, { "keywords/$seen": seen ? true : null })),
    setFlagged: (ids: string[], flagged: boolean) =>
      update.mutateAsync(each(ids, { "keywords/$flagged": flagged ? true : null })),
    archive: async (ids: string[], fromMailboxId: string | null) => {
      const archiveId = await ensureArchive();
      const patch: EmailPatch = { [`mailboxIds/${archiveId}`]: true };
      const inboxId = findRole(mailboxes, "inbox")?.id;
      const source = fromMailboxId ?? inboxId;
      if (source && source !== archiveId) patch[`mailboxIds/${source}`] = null;
      return update.mutateAsync(each(ids, patch));
    },
    trash: async (ids: string[], inTrash: boolean) => {
      const trashId = findRole(mailboxes, "trash")?.id;
      if (inTrash || !trashId) return destroy.mutateAsync(ids);
      return update.mutateAsync(each(ids, { mailboxIds: { [trashId]: true } }));
    },
    markSpam: async (ids: string[]) => {
      const junkId = findRole(mailboxes, "junk")?.id;
      if (!junkId) return;
      return update.mutateAsync(each(ids, { mailboxIds: { [junkId]: true }, "keywords/$junk": true, "keywords/$notjunk": null }));
    },
    pending: update.isPending || destroy.isPending,
  };
}
