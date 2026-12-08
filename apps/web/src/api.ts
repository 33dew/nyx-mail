export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
  ) {
    super(code);
  }
}

const ACCOUNT_KEY = "nyx:account";

export function activeAccount(): string | null {
  try {
    return localStorage.getItem(ACCOUNT_KEY);
  } catch {
    return null;
  }
}

export function setActiveAccount(email: string | null): void {
  try {
    if (email) localStorage.setItem(ACCOUNT_KEY, email);
    else localStorage.removeItem(ACCOUNT_KEY);
  } catch {
    return;
  }
}

export function accountHeaders(): Record<string, string> {
  const account = activeAccount();
  return account ? { "X-Nyx-Account": account } : {};
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    credentials: "same-origin",
    ...init,
    headers: { "Content-Type": "application/json", ...accountHeaders(), ...init?.headers },
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    if (response.status === 401) window.dispatchEvent(new Event("nyx:unauthorized"));
    throw new ApiError(response.status, body.error ?? "request_failed");
  }
  return response.json() as Promise<T>;
}

export interface Me {
  email: string;
  username: string;
  accountId: string;
  capabilities: string[];
}

export const api = {
  me: () => request<Me>("/api/me"),
  login: (email: string, password: string) =>
    request<Me>("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password }) }),
  logout: (all = false) => request<{ ok: true; remaining: number }>("/api/auth/logout", { method: "POST", body: JSON.stringify({ all }) }),
  accounts: () => request<{ accounts: { email: string; current: boolean }[] }>("/api/accounts"),
  pushKey: () => request<{ publicKey: string }>("/api/push/key"),
  pushSubscribe: (subscription: PushSubscriptionJSON) => request<{ ok: true }>("/api/push/subscribe", { method: "POST", body: JSON.stringify(subscription) }),
  pushUnsubscribe: (endpoint: string) => request<{ ok: true }>("/api/push/unsubscribe", { method: "POST", body: JSON.stringify({ endpoint }) }),
  pushStatus: (endpoint: string) => request<{ subscribed: boolean }>("/api/push/status", { method: "POST", body: JSON.stringify({ endpoint }) }),
  pushTest: () => request<{ sent: number }>("/api/push/test", { method: "POST" }),
  adminDns: <T>(domain: string, fresh = false) => request<T>("/api/admin/dns", { method: "POST", body: JSON.stringify({ domain, fresh }) }),
};

export type Invocation = [string, Record<string, unknown>, string];

export class JmapMethodError extends Error {
  constructor(
    public type: string,
    public description?: string,
  ) {
    super(description ?? type);
  }
}

const USING = ["urn:ietf:params:jmap:core", "urn:ietf:params:jmap:mail", "urn:ietf:params:jmap:submission"];

export async function jmap(calls: Invocation[], using: string[] = USING): Promise<Record<string, Record<string, unknown>>> {
  const body = await request<{ methodResponses: Invocation[] }>("/api/jmap", {
    method: "POST",
    body: JSON.stringify({ using, methodCalls: calls }),
  });
  const results: Record<string, Record<string, unknown>> = {};
  for (const [name, args, id] of body.methodResponses) {
    if (name === "error") throw new JmapMethodError(String(args.type), args.description as string | undefined);
    results[id] = args;
  }
  return results;
}

export function blobUrl(blobId: string, name: string, type: string, inline = false): string {
  const params = new URLSearchParams({ name, type });
  if (inline) params.set("inline", "1");
  const account = activeAccount();
  if (account) params.set("account", account);
  return `/api/blob/${encodeURIComponent(blobId)}?${params}`;
}
