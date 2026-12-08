import { config } from "./config.ts";

export interface JmapSession {
  accountId: string;
  username: string;
  apiUrl: string;
  downloadUrl: string;
  uploadUrl: string;
  eventSourceUrl: string;
  capabilities: Record<string, unknown>;
}

export class StalwartAuthError extends Error {}

function authHeaders(email: string, password: string, clientIp?: string): Record<string, string> {
  const headers: Record<string, string> = {
    Authorization: `Basic ${Buffer.from(`${email}:${password}`).toString("base64")}`,
  };
  if (clientIp) headers["X-Forwarded-For"] = clientIp;
  return headers;
}

function toInternal(url: string): string {
  return url.replace(/^https?:\/\/[^/]+/, new URL(config.stalwartUrl).origin);
}

const sessionCache = new Map<string, { session: JmapSession; fetchedAt: number }>();

export async function fetchJmapSession(email: string, password: string, clientIp?: string): Promise<JmapSession> {
  const response = await fetch(`${config.stalwartUrl}/jmap/session`, {
    headers: authHeaders(email, password, clientIp),
  });
  if (response.status === 401 || response.status === 403) throw new StalwartAuthError("Invalid credentials");
  if (!response.ok) throw new Error(`Stalwart session request failed with ${response.status}`);
  const body = (await response.json()) as {
    username: string;
    apiUrl: string;
    downloadUrl: string;
    uploadUrl: string;
    eventSourceUrl: string;
    capabilities: Record<string, unknown>;
    primaryAccounts: Record<string, string>;
  };
  const accountId = body.primaryAccounts["urn:ietf:params:jmap:mail"];
  if (!accountId) throw new Error("Account has no mail capability");
  return {
    accountId,
    username: body.username,
    apiUrl: toInternal(body.apiUrl),
    downloadUrl: toInternal(body.downloadUrl),
    uploadUrl: toInternal(body.uploadUrl),
    eventSourceUrl: toInternal(body.eventSourceUrl),
    capabilities: body.capabilities,
  };
}

export async function getJmapSession(sessionId: string, email: string, password: string, clientIp?: string) {
  const cached = sessionCache.get(sessionId);
  if (cached && Date.now() - cached.fetchedAt < 10 * 60 * 1000) return cached.session;
  const session = await fetchJmapSession(email, password, clientIp);
  sessionCache.set(sessionId, { session, fetchedAt: Date.now() });
  return session;
}

export function forgetJmapSession(sessionId: string): void {
  sessionCache.delete(sessionId);
}

export async function jmapRequest(
  session: JmapSession,
  email: string,
  password: string,
  body: string,
  clientIp?: string,
): Promise<Response> {
  return fetch(session.apiUrl, {
    method: "POST",
    headers: { ...authHeaders(email, password, clientIp), "Content-Type": "application/json" },
    body,
  });
}

export async function downloadBlob(
  session: JmapSession,
  email: string,
  password: string,
  blobId: string,
  name: string,
  type: string,
  clientIp?: string,
): Promise<Response> {
  const url = session.downloadUrl
    .replace("{accountId}", encodeURIComponent(session.accountId))
    .replace("{blobId}", encodeURIComponent(blobId))
    .replace("{name}", encodeURIComponent(name))
    .replace("{type}", encodeURIComponent(type));
  return fetch(url, { headers: authHeaders(email, password, clientIp) });
}

export async function uploadBlob(
  session: JmapSession,
  email: string,
  password: string,
  body: ReadableStream<Uint8Array> | ArrayBuffer,
  type: string,
  clientIp?: string,
): Promise<Response> {
  const url = session.uploadUrl.replace("{accountId}", encodeURIComponent(session.accountId));
  return fetch(url, {
    method: "POST",
    headers: { ...authHeaders(email, password, clientIp), "Content-Type": type },
    body,
    duplex: "half",
  } as RequestInit);
}
