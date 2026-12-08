import { randomBytes } from "node:crypto";

function required(name: string, fallback?: () => string): string {
  const value = process.env[name];
  if (value) return value;
  if (fallback) return fallback();
  throw new Error(`Missing environment variable ${name}`);
}

const isProduction = process.env.NODE_ENV === "production";

export const config = {
  port: Number(process.env.PORT ?? 8787),
  host: process.env.HOST ?? "127.0.0.1",
  stalwartUrl: required("STALWART_URL", () => "http://127.0.0.1:8080").replace(/\/$/, ""),
  sessionSecret: Buffer.from(
    required("SESSION_SECRET", () => {
      if (isProduction) throw new Error("SESSION_SECRET is required in production");
      console.warn("SESSION_SECRET not set, using a random key: sessions will not survive a restart");
      return randomBytes(32).toString("hex");
    }),
    "hex",
  ),
  mailHost: process.env.MAIL_HOST ?? "",
  databasePath: process.env.DATABASE_PATH ?? "nyx-mail.db",
  secureCookies: process.env.SECURE_COOKIES ? process.env.SECURE_COOKIES === "true" : isProduction,
  sessionTtlDays: Number(process.env.SESSION_TTL_DAYS ?? 30),
  trustProxy: process.env.TRUST_PROXY === "true",
  debugJmap: process.env.DEBUG_JMAP === "true",
  vapidPublicKey: process.env.VAPID_PUBLIC_KEY ?? "",
  vapidPrivateKey: process.env.VAPID_PRIVATE_KEY ?? "",
  vapidSubject: process.env.VAPID_SUBJECT ?? `mailto:postmaster@${process.env.MAIL_HOST ?? "localhost"}`,
};

if (config.sessionSecret.length !== 32) {
  throw new Error("SESSION_SECRET must be 32 bytes encoded as 64 hex characters");
}
