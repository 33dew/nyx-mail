import { useEffect, useMemo, useRef, useState } from "react";
import { blobUrl } from "./api.ts";
import { isDarkTheme } from "./theme.ts";
import { Icon } from "./icons.tsx";
import type { EmailFull } from "./mail.ts";

const REMOTE = /(\bsrc|\bbackground|\bposter)\s*=\s*["']?\s*(https?:)?\/\/|url\(\s*["']?\s*(https?:)?\/\//i;

function linkify(text: string): (string | { href: string })[] {
  const out: (string | { href: string })[] = [];
  const re = /https?:\/\/[^\s<>"')\]]+/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    out.push({ href: m[0] });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function htmlOf(email: EmailFull): string | null {
  const parts = email.htmlBody.filter((p) => p.type === "text/html" && p.partId);
  if (!parts.length) return null;
  return parts.map((p) => email.bodyValues[p.partId!]?.value ?? "").join("\n");
}

export function textOf(email: EmailFull): string {
  return email.textBody
    .filter((p) => p.partId && p.type.startsWith("text/"))
    .map((p) => email.bodyValues[p.partId!]?.value ?? "")
    .join("\n")
    .trim();
}

export function MessageBody({ email, flush = false }: { email: EmailFull; flush?: boolean }) {
  const html = useMemo(() => htmlOf(email), [email]);
  const [allowRemote, setAllowRemote] = useState(false);
  const hasRemote = html ? REMOTE.test(html) : false;

  if (!html) {
    const text = textOf(email) || email.preview;
    return (
      <p className="msg-text">
        {linkify(text).map((chunk, i) =>
          typeof chunk === "string" ? (
            chunk
          ) : (
            <a key={i} href={chunk.href} target="_blank" rel="noopener noreferrer">
              {chunk.href}
            </a>
          ),
        )}
      </p>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {hasRemote && !allowRemote && (
        <div className="pill neu" style={{ borderRadius: 8, padding: "8px 12px", fontSize: 13, lineHeight: "20px", whiteSpace: "normal", gap: 10, justifyContent: "space-between" }}>
          <span style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <Icon name="image" size={16} />
            Obrazy z zewnętrznych serwerów są ukryte, żeby nadawca nie wiedział, że otworzyłeś wiadomość.
          </span>
          <button type="button" className="btn btn-o" style={{ height: 28, fontSize: 13 }} onClick={() => setAllowRemote(true)}>
            Pokaż obrazy
          </button>
        </div>
      )}
      <HtmlFrame email={email} html={html} allowRemote={allowRemote} flush={flush} />
    </div>
  );
}

function HtmlFrame({ email, html, allowRemote, flush }: { email: EmailFull; html: string; allowRemote: boolean; flush: boolean }) {
  const bare = flush && !isDarkTheme();
  const ref = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(120);

  const doc = useMemo(() => {
    let body = html.replace(/<script[\s\S]*?<\/script>/gi, "");
    const inline = [...email.attachments, ...email.htmlBody].filter((p) => p.cid && p.blobId);
    for (const part of inline) {
      const cid = part.cid!.replace(/^<|>$/g, "");
      const url = new URL(blobUrl(part.blobId!, part.name ?? "image", part.type, true), window.location.origin).toString();
      body = body.split(`cid:${cid}`).join(url);
    }
    const origin = window.location.origin;
    const img = allowRemote ? `data: ${origin} https: http:` : `data: ${origin}`;
    const csp = `default-src 'none'; style-src 'unsafe-inline' ${allowRemote ? "https:" : ""}; img-src ${img}; font-src data: ${allowRemote ? "https:" : ""}; media-src 'none'; frame-src 'none'; form-action 'none'`;
    return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><base target="_blank"><style>html,body{margin:0;padding:0;background:#FFFFFF}body{font:14px/22px Inter,system-ui,-apple-system,"Segoe UI",sans-serif;color:#1B1F24;word-wrap:break-word;overflow-wrap:anywhere;padding:${bare ? "0" : "16px"}${flush ? ";font-size:15px;line-height:23px" : ""}}img{max-width:100%;height:auto}table{max-width:100%}blockquote{margin:0 0 0 8px;padding-left:12px;border-left:2px solid #DDE1E6;color:#5D6570}a{color:#4531B0}pre{white-space:pre-wrap}</style></head><body>${body}</body></html>`;
  }, [email, html, allowRemote, bare, flush]);

  useEffect(() => {
    const frame = ref.current;
    if (!frame) return;
    let observer: ResizeObserver | null = null;
    const measure = () => {
      const d = frame.contentDocument;
      if (d?.documentElement) setHeight(Math.max(40, d.documentElement.scrollHeight));
    };
    const onLoad = () => {
      measure();
      const d = frame.contentDocument;
      if (d?.body) {
        observer = new ResizeObserver(measure);
        observer.observe(d.body);
      }
    };
    frame.addEventListener("load", onLoad);
    return () => {
      frame.removeEventListener("load", onLoad);
      observer?.disconnect();
    };
  }, [doc]);

  return (
    <iframe
      ref={ref}
      className="msg-frame"
      title={`Treść wiadomości: ${email.subject ?? ""}`}
      sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
      srcDoc={doc}
      style={{ height, borderRadius: 8, border: bare ? 0 : "1px solid var(--border)" }}
    />
  );
}
