import { blobUrl } from "./api.ts";
import { fileSize } from "./format.ts";
import { htmlOf, textOf } from "./MessageBody.tsx";
import type { Address, EmailFull } from "./mail.ts";

function escape(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function addresses(list: Address[] | null | undefined): string {
  return (list ?? []).map((a) => (a.name ? `${escape(a.name)} &lt;${escape(a.email)}&gt;` : escape(a.email))).join(", ");
}

function bodyOf(email: EmailFull): string {
  const html = htmlOf(email);
  if (!html) return `<pre class="text">${escape(textOf(email) || email.preview)}</pre>`;
  let body = /<body[^>]*>([\s\S]*)<\/body>/i.exec(html)?.[1] ?? html;
  body = body
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<(iframe|object|embed|form)[\s\S]*?<\/\1>/gi, "")
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  for (const part of [...email.attachments, ...email.htmlBody].filter((p) => p.cid && p.blobId)) {
    const cid = part.cid!.replace(/^<|>$/g, "");
    body = body.split(`cid:${cid}`).join(new URL(blobUrl(part.blobId!, part.name ?? "image", part.type, true), window.location.origin).toString());
  }
  return body;
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString("pl-PL", { weekday: "short", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function printThread(emails: EmailFull[], account: string): void {
  const subject = emails[0]?.subject || "(bez tematu)";
  const messages = emails
    .map((email) => {
      const files = email.attachments.filter((a) => a.disposition !== "inline" || !a.cid);
      return `<article>
  <table class="meta">
    <tr><th>Od</th><td><strong>${addresses(email.from)}</strong></td><td class="date">${escape(formatDate(email.receivedAt))}</td></tr>
    ${email.to?.length ? `<tr><th>Do</th><td colspan="2">${addresses(email.to)}</td></tr>` : ""}
    ${email.cc?.length ? `<tr><th>DW</th><td colspan="2">${addresses(email.cc)}</td></tr>` : ""}
  </table>
  <div class="body">${bodyOf(email)}</div>
  ${files.length ? `<div class="files">Załączniki: ${files.map((f) => `${escape(f.name ?? "plik")} (${fileSize(f.size ?? 0)})`).join(", ")}</div>` : ""}
</article>`;
    })
    .join("");
  const origin = window.location.origin;
  const doc = `<!doctype html><html lang="pl"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data: ${origin}">
<title>${escape(subject)}</title>
<style>
@page{margin:16mm 14mm}
*{box-sizing:border-box}
body{margin:0;font:11pt/1.5 -apple-system,"Segoe UI",Inter,Arial,sans-serif;color:#111}
header{display:flex;justify-content:space-between;align-items:baseline;border-bottom:2px solid #111;padding-bottom:6px;margin-bottom:14px;font-size:9pt;color:#555}
header b{color:#111;font-size:10pt}
h1{font-size:17pt;line-height:1.25;margin:0 0 4px}
.count{font-size:9pt;color:#555;margin-bottom:14px}
article{border-top:1px solid #ccc;padding:12px 0 16px;break-inside:auto}
.meta{width:100%;border-collapse:collapse;font-size:9.5pt;margin-bottom:10px}
.meta th{text-align:left;font-weight:normal;color:#666;width:34px;padding:1px 8px 1px 0;vertical-align:top}
.meta td{padding:1px 0;vertical-align:top;overflow-wrap:anywhere}
.meta .date{text-align:right;white-space:nowrap;color:#555;padding-left:12px}
.body{overflow-wrap:anywhere}
.body img{max-width:100%;height:auto}
.body table{max-width:100%}
.body blockquote{margin:0 0 0 6px;padding-left:10px;border-left:2px solid #ccc;color:#555}
.body a{color:#111}
.text{white-space:pre-wrap;font:inherit;margin:0}
.files{margin-top:10px;font-size:9pt;color:#555}
</style></head><body>
<header><b>Nyx Mail</b><span>${escape(account)}</span></header>
<h1>${escape(subject)}</h1>
<div class="count">${emails.length} ${emails.length === 1 ? "wiadomość" : "wiadomości"}</div>
${messages}
</body></html>`;

  document.querySelector("iframe[data-nyx-print]")?.remove();
  const frame = document.createElement("iframe");
  frame.dataset.nyxPrint = "";
  frame.setAttribute("sandbox", "allow-same-origin allow-modals");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
  frame.srcdoc = doc;
  frame.onload = () => {
    const win = frame.contentWindow;
    if (!win) return;
    const images = [...(frame.contentDocument?.images ?? [])].filter((img) => !img.complete);
    let printed = false;
    const go = () => {
      if (printed) return;
      printed = true;
      win.focus();
      win.print();
    };
    if (!images.length) return go();
    let left = images.length;
    const done = () => {
      left -= 1;
      if (left <= 0) go();
    };
    for (const img of images) {
      img.addEventListener("load", done, { once: true });
      img.addEventListener("error", done, { once: true });
    }
    setTimeout(go, 3000);
  };
  document.body.appendChild(frame);
}
