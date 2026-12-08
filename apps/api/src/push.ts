import webpush from "web-push";
import { config } from "./config.ts";
import { db, sessionById } from "./sessions.ts";
import { StalwartAuthError, fetchJmapSession, jmapRequest, type JmapSession } from "./stalwart.ts";

db.exec(`
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS push_subscriptions (
    endpoint TEXT NOT NULL,
    email TEXT NOT NULL,
    session_id TEXT NOT NULL,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (endpoint, email)
  );
  CREATE INDEX IF NOT EXISTS push_subscriptions_email ON push_subscriptions (email);
`);

function setting(key: string): string | null {
  const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value: string } | undefined;
  return row?.value ?? null;
}

function vapidKeys(): { publicKey: string; privateKey: string } {
  if (config.vapidPublicKey && config.vapidPrivateKey) return { publicKey: config.vapidPublicKey, privateKey: config.vapidPrivateKey };
  const stored = setting("vapid");
  if (stored) return JSON.parse(stored) as { publicKey: string; privateKey: string };
  const keys = webpush.generateVAPIDKeys();
  db.prepare("INSERT INTO settings (key, value) VALUES ('vapid', ?)").run(JSON.stringify(keys));
  return keys;
}

const keys = vapidKeys();
webpush.setVapidDetails(config.vapidSubject, keys.publicKey, keys.privateKey);

export const vapidPublicKey = keys.publicKey;

interface SubscriptionRow {
  endpoint: string;
  email: string;
  session_id: string;
  p256dh: string;
  auth: string;
}

export interface PushSubscriptionInput {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export function isValidSubscription(input: unknown): input is PushSubscriptionInput {
  const s = input as PushSubscriptionInput;
  return Boolean(s && typeof s.endpoint === "string" && /^https:\/\//.test(s.endpoint) && s.endpoint.length < 2048 && typeof s.keys?.p256dh === "string" && typeof s.keys?.auth === "string");
}

export function subscribe(sessionId: string, email: string, sub: PushSubscriptionInput): void {
  db.prepare(
    `INSERT INTO push_subscriptions (endpoint, email, session_id, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (endpoint, email) DO UPDATE SET session_id = excluded.session_id, p256dh = excluded.p256dh, auth = excluded.auth`,
  ).run(sub.endpoint, email, sessionId, sub.keys.p256dh, sub.keys.auth, Date.now());
  ensureWatcher(email);
}

export function unsubscribe(email: string, endpoint: string): void {
  db.prepare("DELETE FROM push_subscriptions WHERE endpoint = ? AND email = ?").run(endpoint, email);
  if (!subscriptionsFor(email).length) stopWatcher(email);
}

export function isSubscribed(email: string, endpoint: string): boolean {
  return Boolean(db.prepare("SELECT 1 FROM push_subscriptions WHERE endpoint = ? AND email = ?").get(endpoint, email));
}

export function onSessionRemoved(sessionId: string): void {
  const emails = db.prepare("SELECT DISTINCT email FROM push_subscriptions WHERE session_id = ?").all(sessionId) as { email: string }[];
  db.prepare("DELETE FROM push_subscriptions WHERE session_id = ?").run(sessionId);
  for (const { email } of emails) if (!subscriptionsFor(email).length) stopWatcher(email);
}

function subscriptionsFor(email: string): SubscriptionRow[] {
  return db.prepare("SELECT endpoint, email, session_id, p256dh, auth FROM push_subscriptions WHERE email = ?").all(email) as unknown as SubscriptionRow[];
}

export interface PushPayload {
  title: string;
  body: string;
  tag: string;
  url: string;
  account: string;
}

async function deliver(email: string, payload: PushPayload): Promise<void> {
  const body = JSON.stringify(payload);
  await Promise.all(
    subscriptionsFor(email).map(async (row) => {
      try {
        await webpush.sendNotification({ endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } }, body, { TTL: 6 * 60 * 60, urgency: "high" });
      } catch (error) {
        const status = (error as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) unsubscribe(email, row.endpoint);
        else console.warn(`Push delivery to ${new URL(row.endpoint).host} failed: ${status ?? (error as Error).message} ${String((error as { body?: string }).body ?? "").slice(0, 200)}`);
      }
    }),
  );
}

interface Credentials {
  email: string;
  password: string;
}

function credentialsFor(email: string): Credentials | null {
  for (const row of subscriptionsFor(email)) {
    const session = sessionById(row.session_id);
    if (session) return { email: session.email, password: session.password };
    db.prepare("DELETE FROM push_subscriptions WHERE session_id = ?").run(row.session_id);
  }
  return null;
}

async function call(jmap: JmapSession, creds: Credentials, calls: unknown[]): Promise<Record<string, Record<string, unknown>>> {
  const response = await jmapRequest(jmap, creds.email, creds.password, JSON.stringify({ using: ["urn:ietf:params:jmap:core", "urn:ietf:params:jmap:mail"], methodCalls: calls }));
  if (response.status === 401) throw new StalwartAuthError("Invalid credentials");
  if (!response.ok) throw new Error(`JMAP request failed with ${response.status}`);
  const body = (await response.json()) as { methodResponses: [string, Record<string, unknown>, string][] };
  const out: Record<string, Record<string, unknown>> = {};
  for (const [name, args, id] of body.methodResponses) {
    if (name === "error") throw Object.assign(new Error(String(args.type)), { type: args.type });
    out[id] = args;
  }
  return out;
}

class Watcher {
  private controller = new AbortController();
  private stopped = false;
  private state: string | null = null;
  private inboxId: string | null = null;
  private busy: Promise<void> = Promise.resolve();
  private failures = 0;
  private email: string;

  constructor(email: string) {
    this.email = email;
    void this.loop();
  }

  stop() {
    this.stopped = true;
    this.controller.abort();
  }

  private async loop() {
    while (!this.stopped) {
      const creds = credentialsFor(this.email);
      if (!creds) {
        stopWatcher(this.email);
        return;
      }
      try {
        const jmap = await fetchJmapSession(creds.email, creds.password);
        await this.prime(jmap, creds);
        await this.listen(jmap, creds);
        this.failures = 0;
      } catch (error) {
        if (this.stopped) return;
        if (error instanceof StalwartAuthError) {
          console.warn(`Push watcher for ${this.email}: credentials rejected, dropping subscriptions`);
          db.prepare("DELETE FROM push_subscriptions WHERE email = ?").run(this.email);
          stopWatcher(this.email);
          return;
        }
        this.failures += 1;
        if (this.failures > 2) console.warn(`Push watcher for ${this.email}: ${(error as Error).message}`);
      }
      if (this.stopped) return;
      const delay = Math.min(60_000, 2_000 * 2 ** Math.min(this.failures, 5));
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }

  private async prime(jmap: JmapSession, creds: Credentials) {
    const r = await call(jmap, creds, [
      ["Mailbox/query", { accountId: jmap.accountId, filter: { role: "inbox" } }, "m"],
      ["Email/get", { accountId: jmap.accountId, ids: [] }, "e"],
    ]);
    this.inboxId = (r.m?.ids as string[] | undefined)?.[0] ?? null;
    if (!this.state) this.state = (r.e?.state as string | undefined) ?? null;
  }

  private async listen(jmap: JmapSession, creds: Credentials) {
    const url = jmap.eventSourceUrl.replace("{types}", "Email").replace("{closeafter}", "no").replace("{ping}", "60");
    this.controller = new AbortController();
    const response = await fetch(url, {
      headers: { Authorization: `Basic ${Buffer.from(`${creds.email}:${creds.password}`).toString("base64")}`, Accept: "text/event-stream" },
      signal: this.controller.signal,
    });
    if (response.status === 401) throw new StalwartAuthError("Invalid credentials");
    if (!response.ok || !response.body) throw new Error(`Event source failed with ${response.status}`);
    const decoder = new TextDecoder();
    let buffer = "";
    let watchdog = setTimeout(() => this.controller.abort(), 150_000);
    try {
      for await (const chunk of response.body) {
        clearTimeout(watchdog);
        watchdog = setTimeout(() => this.controller.abort(), 150_000);
        buffer += decoder.decode(chunk, { stream: true });
        let index;
        while ((index = buffer.indexOf("\n\n")) >= 0) {
          const raw = buffer.slice(0, index);
          buffer = buffer.slice(index + 2);
          const event = /^event:\s*(.*)$/m.exec(raw)?.[1]?.trim() ?? "message";
          const data = raw
            .split("\n")
            .filter((l) => l.startsWith("data:"))
            .map((l) => l.slice(5).trimStart())
            .join("\n");
          if (event === "state" && data) {
            const change = JSON.parse(data) as { changed?: Record<string, Record<string, string>> };
            const next = change.changed?.[jmap.accountId]?.Email;
            if (next && next !== this.state) this.busy = this.busy.then(() => this.process(jmap, creds)).catch((e: Error) => console.warn(`Push processing for ${this.email}: ${e.message}`));
          }
        }
      }
    } finally {
      clearTimeout(watchdog);
    }
    if (!this.stopped) throw new Error("Event source closed");
  }

  private async process(jmap: JmapSession, creds: Credentials) {
    if (!this.state) {
      await this.prime(jmap, creds);
      return;
    }
    let r: Record<string, Record<string, unknown>>;
    try {
      r = await call(jmap, creds, [
        ["Email/changes", { accountId: jmap.accountId, sinceState: this.state, maxChanges: 100 }, "c"],
        [
          "Email/get",
          {
            accountId: jmap.accountId,
            "#ids": { resultOf: "c", name: "Email/changes", path: "/created" },
            properties: ["threadId", "from", "subject", "preview", "mailboxIds", "keywords", "receivedAt"],
          },
          "g",
        ],
      ]);
    } catch (error) {
      if ((error as { type?: string }).type === "cannotCalculateChanges") {
        this.state = null;
        await this.prime(jmap, creds);
        return;
      }
      throw error;
    }
    this.state = (r.c?.newState as string | undefined) ?? this.state;
    const list = (r.g?.list as { threadId: string; from: { name: string | null; email: string }[] | null; subject: string | null; preview: string; mailboxIds: Record<string, boolean>; keywords: Record<string, boolean>; receivedAt: string }[]) ?? [];
    const fresh = list.filter((e) => this.inboxId && e.mailboxIds[this.inboxId] && !e.keywords.$seen && !e.keywords.$draft && Date.now() - Date.parse(e.receivedAt) < 30 * 60 * 1000);
    for (const email of fresh.slice(0, 5)) {
      const from = email.from?.[0];
      await deliver(this.email, {
        title: from?.name || from?.email || "Nowa wiadomość",
        body: [email.subject || "(bez tematu)", email.preview].filter(Boolean).join("\n").slice(0, 240),
        tag: email.threadId,
        url: `/#/m/inbox/t/${encodeURIComponent(email.threadId)}`,
        account: this.email,
      });
    }
    if (fresh.length > 5) {
      await deliver(this.email, { title: "Nyx Mail", body: `${fresh.length - 5} kolejnych nowych wiadomości`, tag: "more", url: "/#/m/inbox", account: this.email });
    }
    if (r.c?.hasMoreChanges) await this.process(jmap, creds);
  }
}

const watchers = new Map<string, Watcher>();

function ensureWatcher(email: string) {
  if (!watchers.has(email)) watchers.set(email, new Watcher(email));
}

function stopWatcher(email: string) {
  watchers.get(email)?.stop();
  watchers.delete(email);
}

export function startPushWatchers(): void {
  const emails = db.prepare("SELECT DISTINCT email FROM push_subscriptions").all() as { email: string }[];
  for (const { email } of emails) ensureWatcher(email);
}

export async function sendTest(email: string): Promise<number> {
  const count = subscriptionsFor(email).length;
  await deliver(email, { title: "Nyx Mail", body: "Powiadomienia działają. Tak będą wyglądać nowe wiadomości.", tag: "test", url: "/#/m/inbox", account: email });
  return count;
}
