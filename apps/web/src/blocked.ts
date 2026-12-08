import { useQuery, useQueryClient } from "@tanstack/react-query";
import { jmap, JmapMethodError } from "./api.ts";
import { findRole, useMailboxes, useMailActions } from "./mail.ts";
import { useSession } from "./session.tsx";

const USING = ["urn:ietf:params:jmap:core", "urn:ietf:params:jmap:mail", "urn:stalwart:jmap"];

export interface BlockedSender {
  id: string;
  address: string;
}

export function normalizeBlockEntry(value: string): string | null {
  const entry = value.trim().toLowerCase();
  if (/^@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(entry)) return entry;
  if (/^[^\s@]+@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(entry)) return entry;
  if (/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(entry)) return `@${entry}`;
  return null;
}

export function matchesBlock(address: string, list: BlockedSender[]): BlockedSender | undefined {
  const lower = address.toLowerCase();
  const domain = lower.split("@")[1];
  return list.find((b) => b.address === lower || (domain && b.address === `@${domain}`));
}

function failure(result: Record<string, unknown> | undefined): string | null {
  const set = (result ?? {}) as { notCreated?: Record<string, { type?: string; description?: string }>; notDestroyed?: Record<string, { type?: string; description?: string }> };
  const error = Object.values(set.notCreated ?? {})[0] ?? Object.values(set.notDestroyed ?? {})[0];
  if (!error) return null;
  if (error.type === "alreadyExists") return null;
  if (error.type === "overQuota") return "Lista zablokowanych jest pełna (limit 1024 adresy).";
  if (error.type === "forbidden") return "Serwer nie pozwala temu kontu blokować nadawców.";
  return error.description || "Nie udało się zapisać blokady.";
}

export function useBlockedSenders() {
  const me = useSession();
  return useQuery({
    queryKey: ["blocked"],
    queryFn: async (): Promise<BlockedSender[]> => {
      const r = await jmap([["x:BlockedSender/get", { accountId: me.accountId }, "0"]], USING);
      return ((r["0"]?.list ?? []) as BlockedSender[]).sort((a, b) => a.address.localeCompare(b.address));
    },
    staleTime: 60_000,
  });
}

export function useBlockActions() {
  const me = useSession();
  const client = useQueryClient();
  const { data: mailboxes } = useMailboxes();
  const mail = useMailActions();

  const existing = async (entry: string): Promise<string[]> => {
    const junk = findRole(mailboxes, "junk")?.id;
    const trash = findRole(mailboxes, "trash")?.id;
    const r = await jmap([
      [
        "Email/query",
        {
          accountId: me.accountId,
          filter: { operator: "AND", conditions: [{ from: entry }, { inMailboxOtherThan: [junk, trash].filter(Boolean) }] },
          limit: 500,
        },
        "q",
      ],
    ]);
    return (r.q?.ids ?? []) as string[];
  };

  return {
    countExisting: existing,
    block: async (entry: string, moveExisting: boolean): Promise<number> => {
      try {
        const r = await jmap([["x:BlockedSender/set", { accountId: me.accountId, create: { b: { address: entry } } }, "0"]], USING);
        const error = failure(r["0"]);
        if (error) throw new Error(error);
      } catch (e) {
        if (e instanceof JmapMethodError) throw new Error(e.type === "forbidden" ? "Serwer nie pozwala temu kontu blokować nadawców." : e.message);
        throw e;
      } finally {
        await client.invalidateQueries({ queryKey: ["blocked"] });
      }
      if (!moveExisting) return 0;
      const ids = await existing(entry);
      if (ids.length) await mail.markSpam(ids);
      return ids.length;
    },
    unblock: async (id: string) => {
      try {
        const r = await jmap([["x:BlockedSender/set", { accountId: me.accountId, destroy: [id] }, "0"]], USING);
        const error = failure(r["0"]);
        if (error) throw new Error(error);
      } finally {
        await client.invalidateQueries({ queryKey: ["blocked"] });
      }
    },
  };
}
