import { serve } from "@hono/node-server";
import { getConnInfo } from "@hono/node-server/conninfo";
import { Hono, type Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { bodyLimit } from "hono/body-limit";
import { secureHeaders } from "hono/secure-headers";
import { config } from "./config.ts";
import { checkDns, type DnsReport } from "./dns.ts";
import { isSubscribed, isValidSubscription, onSessionRemoved, sendTest, startPushWatchers, subscribe, unsubscribe, vapidPublicKey } from "./push.ts";
import { createSession, deleteSession, deleteSessionById, findSession, purgeExpired, type Session } from "./sessions.ts";
import {
  StalwartAuthError,
  downloadBlob,
  fetchJmapSession,
  forgetJmapSession,
  getJmapSession,
  jmapRequest,
  uploadBlob,
} from "./stalwart.ts";

const COOKIE = "nyx_sid";
const MAX_ACCOUNTS = 5;

type Env = { Variables: { session: Session; token: string; tokens: string[] } };

function readTokens(c: Context): string[] {
  const raw = getCookie(c, COOKIE) ?? "";
  return raw.split(".").filter((t) => /^[A-Za-z0-9_-]{20,}$/.test(t)).slice(0, MAX_ACCOUNTS);
}

function writeTokens(c: Context, tokens: string[]) {
  if (!tokens.length) {
    deleteCookie(c, COOKIE, { path: "/" });
    return;
  }
  setCookie(c, COOKIE, tokens.join("."), {
    httpOnly: true,
    secure: config.secureCookies,
    sameSite: "Lax",
    path: "/",
    maxAge: config.sessionTtlDays * 24 * 60 * 60,
  });
}

function requestedAccount(c: Context): string | undefined {
  return (c.req.header("x-nyx-account") ?? c.req.query("account"))?.trim().toLowerCase() || undefined;
}

const app = new Hono<Env>();

app.use(secureHeaders({ crossOriginResourcePolicy: "same-origin" }));

function clientIp(c: Context): string | undefined {
  if (config.trustProxy) {
    const forwarded = c.req.header("x-forwarded-for")?.split(",")[0]?.trim();
    if (forwarded) return forwarded;
  }
  try {
    return getConnInfo(c).remote.address;
  } catch {
    return undefined;
  }
}

const loginAttempts = new Map<string, { count: number; resetAt: number }>();

function tooManyAttempts(key: string): boolean {
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry || entry.resetAt < now) {
    loginAttempts.set(key, { count: 1, resetAt: now + 15 * 60 * 1000 });
    return false;
  }
  entry.count += 1;
  return entry.count > 10;
}

app.use("/api/*", async (c, next) => {
  if (c.req.method !== "GET" && c.req.method !== "HEAD") {
    const origin = c.req.header("origin");
    const host = c.req.header("x-forwarded-host") ?? c.req.header("host");
    if (origin && host && new URL(origin).host !== host) {
      return c.json({ error: "forbidden_origin" }, 403);
    }
  }
  await next();
});

app.get("/api/health", (c) => c.json({ ok: true, server: config.mailHost || new URL(config.stalwartUrl).hostname }));

app.post("/api/auth/login", bodyLimit({ maxSize: 4 * 1024 }), async (c) => {
  const ip = clientIp(c) ?? "unknown";
  if (tooManyAttempts(ip)) return c.json({ error: "too_many_attempts" }, 429);
  const body = await c.req.json<{ email?: string; password?: string }>().catch(() => ({}) as { email?: string; password?: string });
  const existing = readTokens(c)
    .map((token) => ({ token, session: findSession(token) }))
    .filter((x): x is { token: string; session: Session } => x.session !== null);
  const email = body.email?.trim().toLowerCase();
  const password = body.password;
  if (!email || !password) return c.json({ error: "missing_credentials" }, 400);
  try {
    const jmap = await fetchJmapSession(email, password, ip);
    const others = existing.filter((x) => x.session.email !== email);
    if (others.length >= MAX_ACCOUNTS) return c.json({ error: "too_many_accounts" }, 400);
    for (const x of existing) {
      if (x.session.email === email) {
        deleteSession(x.token);
        forgetJmapSession(x.session.id);
      }
    }
    const token = createSession(email, password);
    writeTokens(c, [...others.map((x) => x.token), token]);
    loginAttempts.delete(ip);
    return c.json({ email, username: jmap.username, accountId: jmap.accountId });
  } catch (error) {
    if (error instanceof StalwartAuthError) return c.json({ error: "invalid_credentials" }, 401);
    console.error(error);
    return c.json({ error: "server_unavailable" }, 502);
  }
});

app.use("/api/*", async (c, next) => {
  if (c.req.path === "/api/auth/login" || c.req.path === "/api/health") return next();
  const tokens = readTokens(c);
  const valid: { token: string; session: Session }[] = [];
  for (const token of tokens) {
    const session = findSession(token);
    if (session) valid.push({ token, session });
  }
  if (valid.length !== tokens.length) writeTokens(c, valid.map((x) => x.token));
  const wanted = requestedAccount(c);
  const current = (wanted && valid.find((x) => x.session.email === wanted)) || valid[0];
  if (!current) return c.json({ error: "unauthorized" }, 401);
  c.set("session", current.session);
  c.set("token", current.token);
  c.set("tokens", valid.map((x) => x.token));
  await next();
});

async function withJmap(c: Context<Env>) {
  const session = c.get("session");
  try {
    return await getJmapSession(session.id, session.email, session.password, clientIp(c));
  } catch (error) {
    if (error instanceof StalwartAuthError) {
      deleteSessionById(session.id);
      forgetJmapSession(session.id);
      writeTokens(c, c.get("tokens").filter((t) => t !== c.get("token")));
      return null;
    }
    throw error;
  }
}

app.post("/api/auth/logout", async (c) => {
  const body = await c.req.json<{ all?: boolean }>().catch(() => ({}) as { all?: boolean });
  const targets = body.all ? c.get("tokens") : [c.get("token")];
  for (const token of targets) {
    const session = findSession(token);
    if (session) {
      forgetJmapSession(session.id);
      onSessionRemoved(session.id);
    }
    deleteSession(token);
  }
  const remaining = c.get("tokens").filter((t) => !targets.includes(t));
  writeTokens(c, remaining);
  return c.json({ ok: true, remaining: remaining.length });
});

app.get("/api/accounts", (c) => {
  const current = c.get("session").email;
  const accounts = c.get("tokens").flatMap((token) => {
    const session = findSession(token);
    return session ? [{ email: session.email, current: session.email === current }] : [];
  });
  return c.json({ accounts });
});

app.get("/api/me", async (c) => {
  const jmap = await withJmap(c);
  if (!jmap) return c.json({ error: "unauthorized" }, 401);
  return c.json({
    email: c.get("session").email,
    username: jmap.username,
    accountId: jmap.accountId,
    capabilities: Object.keys(jmap.capabilities),
  });
});

app.get("/api/push/key", (c) => c.json({ publicKey: vapidPublicKey }));

app.post("/api/push/subscribe", bodyLimit({ maxSize: 8 * 1024 }), async (c) => {
  const body = await c.req.json().catch(() => null);
  if (!isValidSubscription(body)) return c.json({ error: "invalid_subscription" }, 400);
  const session = c.get("session");
  subscribe(session.id, session.email, body);
  return c.json({ ok: true });
});

app.post("/api/push/unsubscribe", bodyLimit({ maxSize: 8 * 1024 }), async (c) => {
  const body = await c.req.json<{ endpoint?: string }>().catch(() => ({}) as { endpoint?: string });
  if (body.endpoint) unsubscribe(c.get("session").email, body.endpoint);
  return c.json({ ok: true });
});

app.post("/api/push/status", bodyLimit({ maxSize: 8 * 1024 }), async (c) => {
  const body = await c.req.json<{ endpoint?: string }>().catch(() => ({}) as { endpoint?: string });
  return c.json({ subscribed: body.endpoint ? isSubscribed(c.get("session").email, body.endpoint) : false });
});

app.post("/api/push/test", async (c) => c.json({ sent: await sendTest(c.get("session").email) }));

app.post("/api/jmap", bodyLimit({ maxSize: 10 * 1024 * 1024 }), async (c) => {
  const jmap = await withJmap(c);
  if (!jmap) return c.json({ error: "unauthorized" }, 401);
  const session = c.get("session");
  const requestBody = await c.req.text();
  const upstream = await jmapRequest(jmap, session.email, session.password, requestBody, clientIp(c));
  if (upstream.status === 401) {
    forgetJmapSession(session.id);
    return c.json({ error: "unauthorized" }, 401);
  }
  if (config.debugJmap) {
    const text = await upstream.text();
    if (/"(notCreated|notUpdated|notDestroyed)":\{"|\["error"/.test(text)) console.warn("JMAP failure\n>>", requestBody, "\n<<", text);
    return new Response(text, { status: upstream.status, headers: { "Content-Type": upstream.headers.get("content-type") ?? "application/json" } });
  }
  return new Response(upstream.body, {
    status: upstream.status,
    headers: { "Content-Type": upstream.headers.get("content-type") ?? "application/json" },
  });
});

const dnsCache = new Map<string, { report: DnsReport; at: number }>();

app.post("/api/admin/dns", bodyLimit({ maxSize: 1024 }), async (c) => {
  const body = await c.req.json<{ domain?: string; fresh?: boolean }>().catch(() => ({}) as { domain?: string; fresh?: boolean });
  const domain = body.domain?.trim().toLowerCase();
  if (!domain || !/^[a-z0-9.-]{1,253}$/.test(domain)) return c.json({ error: "invalid_domain" }, 400);
  const jmap = await withJmap(c);
  if (!jmap) return c.json({ error: "unauthorized" }, 401);
  const session = c.get("session");
  const upstream = await jmapRequest(
    jmap,
    session.email,
    session.password,
    JSON.stringify({
      using: ["urn:ietf:params:jmap:core", "urn:stalwart:jmap"],
      methodCalls: [
        ["x:Domain/query", { accountId: jmap.accountId, filter: { name: domain } }, "q"],
        ["x:Domain/get", { accountId: jmap.accountId, "#ids": { resultOf: "q", name: "x:Domain/query", path: "/ids" }, properties: ["name", "dnsZoneFile"] }, "g"],
      ],
    }),
    clientIp(c),
  );
  if (!upstream.ok) return c.json({ error: "upstream" }, 502);
  const result = (await upstream.json()) as { methodResponses: [string, { list?: { name: string; dnsZoneFile?: string }[] }, string][] };
  const got = result.methodResponses.find((r) => r[2] === "g");
  if (!got || got[0] === "error") return c.json({ error: "forbidden" }, 403);
  const zone = got[1].list?.find((d) => d.name === domain)?.dnsZoneFile;
  if (zone === undefined) return c.json({ error: "not_found" }, 404);
  const cached = dnsCache.get(domain);
  if (cached && !body.fresh && Date.now() - cached.at < 60_000) return c.json(cached.report);
  if (cached && Date.now() - cached.at < 5_000) return c.json(cached.report);
  const report = await checkDns(domain, zone, config.mailHost || new URL(config.stalwartUrl).hostname);
  dnsCache.set(domain, { report, at: Date.now() });
  return c.json(report);
});

app.get("/api/blob/:blobId", async (c) => {
  const jmap = await withJmap(c);
  if (!jmap) return c.json({ error: "unauthorized" }, 401);
  const session = c.get("session");
  const name = c.req.query("name") ?? "attachment";
  const type = c.req.query("type") ?? "application/octet-stream";
  const upstream = await downloadBlob(jmap, session.email, session.password, c.req.param("blobId"), name, type, clientIp(c));
  if (!upstream.ok) return c.json({ error: "not_found" }, upstream.status === 404 ? 404 : 502);
  const inline = c.req.query("inline") === "1" && /^(image\/(png|jpe?g|gif|webp)|application\/pdf)$/.test(type);
  return new Response(upstream.body, {
    headers: {
      "Content-Type": inline ? type : "application/octet-stream",
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(name)}`,
      "Cache-Control": "private, max-age=86400",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox",
    },
  });
});

app.post("/api/upload", bodyLimit({ maxSize: 50 * 1024 * 1024 }), async (c) => {
  const jmap = await withJmap(c);
  if (!jmap) return c.json({ error: "unauthorized" }, 401);
  const session = c.get("session");
  const type = c.req.header("content-type") ?? "application/octet-stream";
  const upstream = await uploadBlob(jmap, session.email, session.password, await c.req.arrayBuffer(), type, clientIp(c));
  return new Response(upstream.body, {
    status: upstream.status,
    headers: { "Content-Type": upstream.headers.get("content-type") ?? "application/json" },
  });
});

setInterval(purgeExpired, 60 * 60 * 1000).unref();
startPushWatchers();

serve({ fetch: app.fetch, port: config.port, hostname: config.host }, (info) => {
  console.log(`Nyx Mail API on http://${info.address}:${info.port} -> ${config.stalwartUrl}`);
});
