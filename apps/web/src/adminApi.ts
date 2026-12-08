import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, jmap, JmapMethodError, type Invocation } from "./api.ts";
import { useSession } from "./session.tsx";

const ADMIN_USING = ["urn:ietf:params:jmap:core", "urn:stalwart:jmap"];

export interface AdminDomain {
  id: string;
  name: string;
  enable: boolean;
  catchAllAddress: string | null;
  createdAt: string;
}

export interface AdminAlias {
  name: string;
  domainId: string;
  enable?: boolean;
  description?: string | null;
}

export interface AdminAccount {
  id: string;
  "@type": "User" | "Group" | "Resource";
  name: string;
  domainId: string;
  emailAddress: string;
  description: string | null;
  quotas: { maxDiskQuota?: number } & Record<string, number>;
  usedDiskQuota: number;
  aliases: Record<string, AdminAlias>;
  roles: { "@type": string };
  createdAt: string;
}

export interface AdminList {
  id: string;
  name: string;
  domainId: string;
  emailAddress: string;
  description: string | null;
  recipients: Record<string, boolean>;
}

export interface AdminData {
  domains: AdminDomain[];
  accounts: AdminAccount[];
  lists: AdminList[];
}

export type DnsStatus = "ok" | "warn" | "mismatch" | "missing" | "error";
export type DnsKind = "mx" | "spf" | "dkim" | "dmarc" | "other";

export interface DnsRecord {
  kind: DnsKind;
  type: string;
  name: string;
  host: string;
  value: string;
  priority?: number;
  required: boolean;
  status: DnsStatus;
  found: string[];
}

export interface DnsReport {
  domain: string;
  checkedAt: string;
  records: DnsRecord[];
}

export class AdminError extends Error {}

const ERRORS: Record<string, string> = {
  forbidden: "Nie masz uprawnień do tej operacji.",
  primaryKeyViolation: "Taki adres już istnieje.",
  objectIsLinked: "Najpierw usuń skrzynki i aliasy w tej domenie.",
  invalidProperties: "Niepoprawne dane.",
  notFound: "Ten obiekt już nie istnieje.",
  overQuota: "Przekroczono limit.",
};

function describe(error: { type?: string; description?: string; properties?: string[] } | undefined): string {
  if (!error) return "Operacja nie powiodła się.";
  const text = `${error.description ?? ""}`;
  if (/password/i.test(text) && /(weak|strength|short|length)/i.test(text)) return "Hasło jest za słabe — użyj dłuższego, trudniejszego hasła.";
  if (/already (exists|in use)|duplicate/i.test(text)) return "Taki adres już istnieje.";
  const known = error.type ? ERRORS[error.type] : undefined;
  if (known && error.type !== "invalidProperties") return known;
  return text || known || "Operacja nie powiodła się.";
}

async function call(calls: Invocation[]) {
  try {
    return await jmap(calls, ADMIN_USING);
  } catch (error) {
    if (error instanceof JmapMethodError) throw new AdminError(describe({ type: error.type, description: error.description }));
    throw error;
  }
}

type SetResult = {
  created?: Record<string, { id: string }>;
  notCreated?: Record<string, { type?: string; description?: string }>;
  notUpdated?: Record<string, { type?: string; description?: string }>;
  notDestroyed?: Record<string, { type?: string; description?: string }>;
};

function check(result: Record<string, unknown> | undefined): SetResult {
  const set = (result ?? {}) as SetResult;
  const failure = Object.values(set.notCreated ?? {})[0] ?? Object.values(set.notUpdated ?? {})[0] ?? Object.values(set.notDestroyed ?? {})[0];
  if (failure) throw new AdminError(describe(failure));
  return set;
}

export function useAdminAccess() {
  const me = useSession();
  return useQuery({
    queryKey: ["admin", "access"],
    queryFn: async () => {
      try {
        await jmap([["x:Domain/query", { accountId: me.accountId, limit: 1 }, "0"]], ADMIN_USING);
        return true;
      } catch {
        return false;
      }
    },
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
}

export function useServerName(): string {
  const health = useQuery({
    queryKey: ["health"],
    queryFn: async () => (await (await fetch("/api/health")).json()) as { server?: string },
    staleTime: Infinity,
  });
  return health.data?.server ?? "serwer";
}

export function useAdminData() {
  const me = useSession();
  return useQuery({
    queryKey: ["admin", "data"],
    queryFn: async (): Promise<AdminData> => {
      const accountId = me.accountId;
      const r = await call([
        ["x:Domain/get", { accountId, properties: ["id", "name", "enable", "catchAllAddress", "createdAt"] }, "d"],
        ["x:Account/query", { accountId }, "aq"],
        [
          "x:Account/get",
          {
            accountId,
            "#ids": { resultOf: "aq", name: "x:Account/query", path: "/ids" },
            properties: ["id", "name", "domainId", "emailAddress", "description", "quotas", "usedDiskQuota", "aliases", "roles", "createdAt"],
          },
          "a",
        ],
        ["x:MailingList/get", { accountId }, "l"],
      ]);
      const domains = ((r.d?.list ?? []) as AdminDomain[]).sort((a, b) => a.name.localeCompare(b.name));
      const accounts = ((r.a?.list ?? []) as AdminAccount[]).sort((a, b) => a.emailAddress.localeCompare(b.emailAddress));
      const lists = ((r.l?.list ?? []) as AdminList[]).sort((a, b) => a.emailAddress.localeCompare(b.emailAddress));
      return { domains, accounts, lists };
    },
    staleTime: 30 * 1000,
  });
}

export function useDnsReport(domain: string | undefined) {
  return useQuery({
    queryKey: ["admin", "dns", domain],
    queryFn: () => api.adminDns<DnsReport>(domain!),
    enabled: !!domain,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
}

export function useRefreshDns() {
  const client = useQueryClient();
  return async (domain: string) => {
    const report = await api.adminDns<DnsReport>(domain, true);
    client.setQueryData(["admin", "dns", domain], report);
    return report;
  };
}

export interface MailboxInput {
  name: string;
  domainId: string;
  description: string;
  password?: string;
  quota: number | null;
  aliases: AdminAlias[];
  admin?: boolean;
}

function aliasMap(aliases: AdminAlias[]): Record<string, AdminAlias> {
  return Object.fromEntries(aliases.map((a, i) => [String(i), { name: a.name, domainId: a.domainId, enable: a.enable ?? true, description: a.description ?? null }]));
}

export interface AliasInput {
  name: string;
  domainId: string;
  recipients: string[];
}

export type AliasRef = { kind: "account"; accountId: string; index: string } | { kind: "list"; listId: string };

export function useAdminActions() {
  const me = useSession();
  const client = useQueryClient();
  const accountId = me.accountId;
  const data = () => client.getQueryData<AdminData>(["admin", "data"]);
  const refresh = () => client.invalidateQueries({ queryKey: ["admin", "data"] });

  const run = async (calls: Invocation[]) => {
    try {
      const result = await call(calls);
      for (const value of Object.values(result)) check(value);
      return result;
    } finally {
      await refresh();
    }
  };

  const removeAliasCalls = (ref: AliasRef): Invocation[] => {
    if (ref.kind === "list") return [["x:MailingList/set", { accountId, destroy: [ref.listId] }, `rm-${ref.listId}`]];
    const account = data()?.accounts.find((a) => a.id === ref.accountId);
    if (!account) return [];
    const remaining = Object.entries(account.aliases)
      .filter(([key]) => key !== ref.index)
      .map(([, alias]) => alias);
    return [["x:Account/set", { accountId, update: { [account.id]: { aliases: aliasMap(remaining) } } }, `rm-${account.id}`]];
  };

  const createAliasCalls = (input: AliasInput, excluding?: AliasRef): Invocation[] => {
    const accounts = data()?.accounts ?? [];
    const target = input.recipients.length === 1 ? accounts.find((a) => a.emailAddress.toLowerCase() === input.recipients[0]!.toLowerCase() && a["@type"] === "User") : undefined;
    if (target) {
      let existing = Object.entries(target.aliases);
      if (excluding?.kind === "account" && excluding.accountId === target.id) existing = existing.filter(([key]) => key !== excluding.index);
      const aliases = [...existing.map(([, a]) => a), { name: input.name, domainId: input.domainId }];
      return [["x:Account/set", { accountId, update: { [target.id]: { aliases: aliasMap(aliases) } } }, "add"]];
    }
    return [
      [
        "x:MailingList/set",
        { accountId, create: { n: { name: input.name, domainId: input.domainId, recipients: Object.fromEntries(input.recipients.map((r) => [r.toLowerCase(), true])) } } },
        "add",
      ],
    ];
  };

  return {
    createDomain: async (name: string) => {
      const result = await run([["x:Domain/set", { accountId, create: { n: { name } } }, "0"]]);
      return (result["0"] as SetResult).created?.n?.id ?? "";
    },
    setCatchAll: (domainId: string, address: string | null) => run([["x:Domain/set", { accountId, update: { [domainId]: { catchAllAddress: address } } }, "0"]]),
    deleteDomain: async (domainId: string) => {
      const r = await call([["x:DkimSignature/query", { accountId, filter: { domainId } }, "q"]]);
      const keys = (r.q?.ids ?? []) as string[];
      const calls: Invocation[] = [];
      if (keys.length) calls.push(["x:DkimSignature/set", { accountId, destroy: keys }, "k"]);
      calls.push(["x:Domain/set", { accountId, destroy: [domainId] }, "d"]);
      return run(calls);
    },
    createMailbox: (input: MailboxInput) =>
      run([
        [
          "x:Account/set",
          {
            accountId,
            create: {
              n: {
                "@type": "User",
                name: input.name,
                domainId: input.domainId,
                description: input.description || null,
                locale: "pl-PL",
                credentials: { "0": { "@type": "Password", secret: input.password } },
                quotas: input.quota ? { maxDiskQuota: input.quota } : {},
                aliases: aliasMap(input.aliases),
                roles: { "@type": input.admin ? "Admin" : "User" },
              },
            },
          },
          "0",
        ],
      ]),
    updateMailbox: (id: string, input: Omit<MailboxInput, "name" | "domainId" | "password">) => {
      const current = data()?.accounts.find((a) => a.id === id);
      const quotas: Record<string, number> = { ...(current?.quotas ?? {}) };
      if (input.quota) quotas.maxDiskQuota = input.quota;
      else delete quotas.maxDiskQuota;
      const patch: Record<string, unknown> = { description: input.description || null, quotas, aliases: aliasMap(input.aliases) };
      if (input.admin !== undefined) patch.roles = { "@type": input.admin ? "Admin" : "User" };
      return run([["x:Account/set", { accountId, update: { [id]: patch } }, "0"]]);
    },
    resetPassword: async (id: string, password: string) => {
      const r = await call([["x:Account/get", { accountId, ids: [id], properties: ["credentials"] }, "g"]]);
      const credentials = ((r.g?.list as { credentials?: Record<string, { "@type": string }> }[] | undefined)?.[0]?.credentials ?? {}) as Record<string, { "@type": string }>;
      const key = Object.entries(credentials).find(([, c]) => c["@type"] === "Password")?.[0];
      const patch = key
        ? { [`credentials/${key}/secret`]: password }
        : { [`credentials/${Math.max(-1, ...Object.keys(credentials).map(Number)) + 1}`]: { "@type": "Password", secret: password } };
      return run([["x:Account/set", { accountId, update: { [id]: patch } }, "0"]]);
    },
    deleteMailbox: (id: string) => run([["x:Account/set", { accountId, destroy: [id] }, "0"]]),
    createAlias: (input: AliasInput) => run(createAliasCalls(input)),
    updateAlias: (ref: AliasRef, input: AliasInput) => {
      const accounts = data()?.accounts ?? [];
      const sameAccount =
        ref.kind === "account" && input.recipients.length === 1 && accounts.find((a) => a.id === ref.accountId)?.emailAddress.toLowerCase() === input.recipients[0]!.toLowerCase();
      if (sameAccount) {
        const account = accounts.find((a) => a.id === ref.accountId)!;
        const aliases = Object.entries(account.aliases).map(([key, a]) => (key === ref.index ? { ...a, name: input.name, domainId: input.domainId } : a));
        return run([["x:Account/set", { accountId, update: { [account.id]: { aliases: aliasMap(aliases) } } }, "0"]]);
      }
      const singleLocal = input.recipients.length === 1 && accounts.some((a) => a.emailAddress.toLowerCase() === input.recipients[0]!.toLowerCase() && a["@type"] === "User");
      if (ref.kind === "list" && !singleLocal) {
        return run([
          [
            "x:MailingList/set",
            { accountId, update: { [ref.listId]: { name: input.name, domainId: input.domainId, recipients: Object.fromEntries(input.recipients.map((r) => [r.toLowerCase(), true])) } } },
            "0",
          ],
        ]);
      }
      return run([...removeAliasCalls(ref), ...createAliasCalls(input, ref)]);
    },
    deleteAlias: (ref: AliasRef) => run(removeAliasCalls(ref)),
  };
}

const WORDS = [
  "Kwiat", "Lampa", "Rzeka", "Most", "Sowa", "Chmura", "Kamien", "Brzoza", "Wiatr", "Fala", "Gora", "Kotwica", "Latarnia", "Mapa", "Orzech", "Pianino",
  "Rower", "Slonce", "Tulipan", "Wydma", "Zegar", "Jesion", "Koral", "Lis", "Malina", "Nuta", "Okno", "Pszczola", "Sosna", "Trawa", "Wanilia", "Zatoka",
  "Burza", "Cytryna", "Dzwon", "Echo", "Figa", "Grusza", "Herbata", "Iskra", "Jagoda", "Kompas", "Lawenda", "Mewa", "Nektar", "Oliwka", "Perla", "Rakieta",
  "Sezam", "Tygrys", "Wiolonczela", "Zebra", "Bursztyn", "Czapla", "Dolina", "Fiord", "Granat", "Imbir", "Kasztan", "Lodka", "Mieta", "Pasat", "Szafir", "Wilga",
];

function randomInt(max: number): number {
  const buffer = new Uint32Array(1);
  crypto.getRandomValues(buffer);
  return buffer[0]! % max;
}

export function generatePassword(): string {
  const words = Array.from({ length: 4 }, () => WORDS[randomInt(WORDS.length)]!);
  words.splice(randomInt(5), 0, String(10 + randomInt(90)));
  return words.join("-");
}

export const QUOTA_OPTIONS: { label: string; value: number | null }[] = [
  { label: "Bez limitu", value: null },
  { label: "1 GB", value: 1024 ** 3 },
  { label: "2 GB", value: 2 * 1024 ** 3 },
  { label: "5 GB", value: 5 * 1024 ** 3 },
  { label: "10 GB", value: 10 * 1024 ** 3 },
  { label: "25 GB", value: 25 * 1024 ** 3 },
  { label: "50 GB", value: 50 * 1024 ** 3 },
  { label: "100 GB", value: 100 * 1024 ** 3 },
];

export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(0, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(bytes < 10 * 1024 ** 2 ? 1 : 0).replace(".", ",")} MB`;
  return `${(bytes / 1024 ** 3).toFixed(1).replace(".", ",").replace(",0", "")} GB`;
}

export function isValidLocalPart(value: string): boolean {
  return /^[a-z0-9](?:[a-z0-9._+-]{0,62}[a-z0-9])?$/i.test(value) && !value.includes("..");
}

export function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export function isValidDomainName(value: string): boolean {
  return /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(value);
}

export function addressTaken(data: AdminData | undefined, address: string): boolean {
  if (!data) return false;
  const lower = address.toLowerCase();
  const domainName = (id: string) => data.domains.find((d) => d.id === id)?.name;
  if (data.accounts.some((a) => a.emailAddress.toLowerCase() === lower)) return true;
  if (data.lists.some((l) => l.emailAddress.toLowerCase() === lower)) return true;
  return data.accounts.some((a) => Object.values(a.aliases).some((alias) => `${alias.name}@${domainName(alias.domainId)}`.toLowerCase() === lower));
}

export function useNow(interval = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), interval);
    return () => clearInterval(id);
  }, [interval]);
  return now;
}

export function relativeTime(iso: string | number, now: number): string {
  const diff = Math.max(0, now - new Date(iso).getTime());
  if (diff < 60_000) return "teraz";
  const minutes = Math.round(diff / 60_000);
  if (minutes < 60) return `${minutes} min temu`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} godz. temu`;
  return new Date(iso).toLocaleDateString("pl-PL", { day: "numeric", month: "short" });
}

export function dnsSummary(report: DnsReport | undefined): { kind: DnsKind; status: DnsStatus | "pending" }[] {
  const kinds: DnsKind[] = ["mx", "spf", "dkim", "dmarc"];
  return kinds.map((kind) => {
    if (!report) return { kind, status: "pending" as const };
    const records = report.records.filter((r) => r.kind === kind);
    if (!records.length) return { kind, status: "ok" as const };
    const rank: DnsStatus[] = ["error", "missing", "mismatch", "warn", "ok"];
    const worst = records.map((r) => r.status).sort((a, b) => rank.indexOf(a) - rank.indexOf(b))[0]!;
    return { kind, status: worst };
  });
}
