import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "./icons.tsx";
import { SAFE_BOTTOM, SAFE_TOP } from "./Mobile.tsx";
import type { DnsKind, DnsStatus } from "./adminApi.ts";

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  }
}

export function CopyButton({ text, label = "Kopiuj", compact = false }: { text: string; label?: string; compact?: boolean }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const id = setTimeout(() => setDone(false), 1600);
    return () => clearTimeout(id);
  }, [done]);
  const onClick = async () => setDone(await copyText(text));
  if (compact) {
    return (
      <button type="button" className="ib sm" aria-label={done ? "Skopiowano" : label} title={done ? "Skopiowano" : label} onClick={onClick}>
        <Icon name={done ? "check" : "copy"} size={15} color={done ? "var(--success-text)" : undefined} />
      </button>
    );
  }
  return (
    <button type="button" className="btn btn-o" style={{ height: 28, padding: "0 8px", fontSize: 13, color: done ? "var(--success-text)" : undefined, minWidth: 84 }} onClick={onClick}>
      <Icon name={done ? "check" : "copy"} size={14} />
      {done ? "Skopiowano" : label}
    </button>
  );
}

const KIND_LABEL: Record<DnsKind, string> = { mx: "MX", spf: "SPF", dkim: "DKIM", dmarc: "DMARC", other: "INNE" };

export function DnsChip({ kind, status }: { kind: DnsKind; status: DnsStatus | "pending" }) {
  const tone =
    status === "ok"
      ? { bg: "var(--success-soft)", fg: "var(--success-text)", icon: "check" as const }
      : status === "warn"
        ? { bg: "var(--warning-soft)", fg: "var(--warning-text)", icon: "alert" as const }
        : status === "pending"
          ? { bg: "var(--fill)", fg: "var(--text-muted)", icon: "loader" as const }
          : { bg: "var(--danger-soft)", fg: "var(--danger-text)", icon: "x" as const };
  const titles: Record<string, string> = { ok: "poprawny", warn: "działa, ale warto poprawić", pending: "sprawdzanie", missing: "brak rekordu", mismatch: "niezgodny", error: "błąd sprawdzania" };
  return (
    <span className="lbl mono" title={`${KIND_LABEL[kind]}: ${titles[status]}`} style={{ background: tone.bg, color: tone.fg, fontSize: 11, fontWeight: 600, gap: 3, padding: "1px 6px 1px 4px" }}>
      <Icon name={tone.icon} size={11} strokeWidth={2.5} />
      {KIND_LABEL[kind]}
    </span>
  );
}

export function StatusBadge({ status }: { status: DnsStatus | "pending" }) {
  const map = {
    ok: { label: "Zweryfikowano", bg: "var(--success-soft)", fg: "var(--success-text)", icon: "okc" as const },
    warn: { label: "Do poprawy", bg: "var(--warning-soft)", fg: "var(--warning-text)", icon: "alert" as const },
    missing: { label: "Nie znaleziono", bg: "var(--danger-soft)", fg: "var(--danger-text)", icon: "xc" as const },
    mismatch: { label: "Niezgodny", bg: "var(--danger-soft)", fg: "var(--danger-text)", icon: "xc" as const },
    error: { label: "Błąd sprawdzania", bg: "var(--danger-soft)", fg: "var(--danger-text)", icon: "warn" as const },
    pending: { label: "Sprawdzanie…", bg: "var(--fill)", fg: "var(--text-muted)", icon: "loader" as const },
  }[status];
  return (
    <span className="lbl" style={{ background: map.bg, color: map.fg, fontSize: 12, padding: "2px 8px 2px 6px", borderRadius: 9999 }}>
      <Icon name={map.icon} size={13} />
      {map.label}
    </span>
  );
}

export function UsageBar({ used, quota, width = 80 }: { used: number; quota: number | null | undefined; width?: number | string }) {
  const ratio = quota ? Math.min(1, used / quota) : 0;
  const color = ratio >= 0.9 ? "var(--danger)" : ratio >= 0.75 ? "var(--warning)" : "var(--accent)";
  return (
    <span style={{ width, height: 6, borderRadius: 9999, background: "var(--fill)", overflow: "hidden", display: "inline-block", flex: "none" }}>
      <span style={{ display: "block", height: "100%", width: quota ? `${Math.max(2, ratio * 100)}%` : 0, background: color, borderRadius: 9999 }} />
    </span>
  );
}

export function Drawer({ title, subtitle, onClose, mobile, footer, children }: { title: string; subtitle?: string; onClose: () => void; mobile: boolean; footer: ReactNode; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const first = ref.current?.querySelector<HTMLElement>("input:not([type=checkbox]),select,textarea");
    (first ?? ref.current)?.focus();
  }, []);
  return (
    <>
      {!mobile && <div className="scrim" style={{ position: "fixed" }} onClick={onClose} />}
      <div
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), onClose())}
        style={{
          position: "fixed",
          zIndex: 50,
          top: 0,
          right: 0,
          bottom: 0,
          width: mobile ? "100%" : "min(460px, 100%)",
          background: "var(--surface)",
          boxShadow: mobile ? undefined : "var(--e3)",
          display: "flex",
          flexDirection: "column",
          outline: "none",
          paddingTop: mobile ? SAFE_TOP : 0,
        }}
      >
        <header style={{ display: "flex", alignItems: "flex-start", gap: 12, padding: mobile ? "10px 8px 12px 6px" : "22px 20px 18px 24px", borderBottom: "1px solid var(--border)", flex: "none" }}>
          {mobile && (
            <button type="button" className="ib" aria-label="Zamknij" style={{ width: 44, height: 44 }} onClick={onClose}>
              <Icon name="arrowleft" size={22} />
            </button>
          )}
          <div style={{ flex: 1, minWidth: 0, paddingTop: mobile ? 2 : 0 }}>
            <h2 style={{ margin: 0, font: "600 18px/24px var(--font-ui)" }}>{title}</h2>
            {subtitle && <div className="hint" style={{ fontSize: 13, marginTop: 2 }}>{subtitle}</div>}
          </div>
          {!mobile && (
            <button type="button" className="ib" aria-label="Zamknij" onClick={onClose}>
              <Icon name="x" size={18} />
            </button>
          )}
        </header>
        <div className="scroll" style={{ flex: 1, minHeight: 0, padding: mobile ? "20px 16px" : "22px 24px", display: "flex", flexDirection: "column", gap: 20 }}>
          {children}
        </div>
        <footer style={{ flex: "none", display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 8, padding: mobile ? `12px 16px calc(${SAFE_BOTTOM} + 12px)` : "14px 24px", borderTop: "1px solid var(--border)" }}>
          {footer}
        </footer>
      </div>
    </>
  );
}

export function Dialog({ title, onClose, children, footer, width = 440 }: { title: string; onClose: () => void; children: ReactNode; footer: ReactNode; width?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const first = ref.current?.querySelector<HTMLElement>("input,select,textarea");
    (first ?? ref.current)?.focus();
  }, []);
  return (
    <>
      <div className="scrim" style={{ position: "fixed", zIndex: 55 }} onClick={onClose} />
      <div
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="menu"
        onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), onClose())}
        style={{ position: "fixed", zIndex: 60, top: "50%", left: "50%", transform: "translate(-50%,-50%)", width: `min(${width}px, calc(100% - 32px))`, padding: 0, borderRadius: 14, boxShadow: "var(--e3)", outline: "none" }}
      >
        <div style={{ padding: "20px 22px 0" }}>
          <h2 style={{ margin: 0, font: "600 17px/24px var(--font-ui)" }}>{title}</h2>
        </div>
        <div style={{ padding: "12px 22px 20px", display: "flex", flexDirection: "column", gap: 14, fontSize: 14, lineHeight: "21px" }}>{children}</div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, padding: "12px 22px 18px", flexWrap: "wrap" }}>{footer}</div>
      </div>
    </>
  );
}

export function ErrorNote({ children }: { children: ReactNode }) {
  return (
    <div role="alert" style={{ display: "flex", gap: 8, alignItems: "flex-start", padding: "10px 12px", borderRadius: 8, background: "var(--danger-soft)", color: "var(--danger-text)", fontSize: 13, lineHeight: "19px" }}>
      <Icon name="warn" size={16} style={{ marginTop: 1 }} />
      <span>{children}</span>
    </div>
  );
}

export function InfoNote({ children, tone = "info" }: { children: ReactNode; tone?: "info" | "warning" | "success" }) {
  const colors = { info: ["var(--info-soft)", "var(--info-text)"], warning: ["var(--warning-soft)", "var(--warning-text)"], success: ["var(--success-soft)", "var(--success-text)"] }[tone];
  return (
    <div style={{ display: "flex", gap: 8, alignItems: "flex-start", padding: "10px 12px", borderRadius: 8, background: colors[0], color: colors[1], fontSize: 13, lineHeight: "19px" }}>
      <Icon name={tone === "success" ? "okc" : "info"} size={16} style={{ marginTop: 1 }} />
      <span>{children}</span>
    </div>
  );
}

export function AddressInput({ value, onChange, domain, invalid, autoFocus, large }: { value: string; onChange: (v: string) => void; domain: string; invalid?: boolean; autoFocus?: boolean; large?: boolean }) {
  return (
    <div className="tf" style={{ padding: 0, overflow: "hidden", borderColor: invalid ? "var(--danger)" : undefined, minHeight: large ? 44 : undefined }}>
      <input
        value={value}
        autoFocus={autoFocus}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        onChange={(e) => onChange(e.target.value.trim().toLowerCase())}
        style={{ padding: "0 12px", height: large ? 42 : 30, fontSize: large ? 16 : undefined }}
      />
      <span style={{ alignSelf: "stretch", display: "flex", alignItems: "center", padding: "0 12px", background: "var(--surface-sunken)", borderLeft: "1px solid var(--border)", color: "var(--text-muted)", whiteSpace: "nowrap", maxWidth: "55%", overflow: "hidden", textOverflow: "ellipsis" }}>
        @{domain}
      </span>
    </div>
  );
}

export function ChipsInput({
  values,
  onChange,
  placeholder,
  suggestions = [],
  validate,
  format,
  large,
}: {
  values: string[];
  onChange: (v: string[]) => void;
  placeholder: string;
  suggestions?: { value: string; hint?: string }[];
  validate: (v: string) => boolean;
  format?: (v: string) => string;
  large?: boolean;
}) {
  const [draft, setDraft] = useState("");
  const [focus, setFocus] = useState(false);
  const [active, setActive] = useState(0);
  const query = draft.trim().toLowerCase();
  const matches = suggestions.filter((s) => !values.includes(s.value) && (!query || s.value.toLowerCase().includes(query) || s.hint?.toLowerCase().includes(query))).slice(0, 6);
  const commit = (raw: string) => {
    const value = raw.trim().toLowerCase().replace(/,$/, "");
    if (!value) return true;
    if (!validate(value)) return false;
    if (!values.includes(value)) onChange([...values, value]);
    setDraft("");
    setActive(0);
    return true;
  };
  const invalid = !!query && !validate(query) && !matches.length;
  return (
    <div style={{ position: "relative" }}>
      <div className={`tf${focus ? " ff" : ""}`} style={{ flexWrap: "wrap", padding: "4px 6px", gap: 6, minHeight: large ? 44 : 36, borderColor: invalid && !focus ? "var(--danger)" : undefined }}>
        {values.map((v) => (
          <span key={v} className="chip" style={{ paddingLeft: 10 }}>
            <span className="mono" style={{ fontSize: 12 }}>{format ? format(v) : v}</span>
            <button type="button" className="ib" aria-label={`Usuń ${v}`} onClick={() => onChange(values.filter((x) => x !== v))}>
              <Icon name="x" size={12} />
            </button>
          </span>
        ))}
        <input
          value={draft}
          placeholder={values.length ? "" : placeholder}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          onFocus={() => setFocus(true)}
          onBlur={() => {
            setFocus(false);
            commit(draft);
          }}
          onChange={(e) => {
            const next = e.target.value;
            if (/[,\s;]$/.test(next)) {
              if (!commit(next.slice(0, -1))) setDraft(next.slice(0, -1));
            } else {
              setDraft(next);
              setActive(0);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (focus && matches[active] && (!query || !validate(query))) {
                commit(matches[active]!.value);
              } else commit(draft);
            } else if (e.key === "Backspace" && !draft && values.length) {
              onChange(values.slice(0, -1));
            } else if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => Math.min(a + 1, matches.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            }
          }}
          style={{ flex: 1, minWidth: 120, height: large ? 34 : 26, fontSize: large ? 16 : undefined, padding: "0 4px" }}
        />
      </div>
      {focus && matches.length > 0 && (
        <div className="menu" style={{ position: "absolute", top: "calc(100% + 4px)", left: 0, right: 0, zIndex: 5, maxHeight: 240, overflow: "auto" }}>
          {matches.map((m, i) => (
            <button
              key={m.value}
              type="button"
              className={`mi${i === active ? " act" : ""}`}
              onMouseDown={(e) => {
                e.preventDefault();
                commit(m.value);
              }}
            >
              <span className="trunc" style={{ flex: 1 }}>{m.value}</span>
              {m.hint && <span className="hint trunc" style={{ maxWidth: "45%" }}>{m.hint}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function RowMenu({ items, label = "Więcej" }: { items: { label: string; onClick: () => void; danger?: boolean; disabled?: boolean }[]; label?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  return (
    <div ref={ref} style={{ position: "relative", display: "inline-flex" }}>
      <button
        type="button"
        className="ib sm"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((o) => !o);
        }}
      >
        <Icon name="more" size={16} />
      </button>
      {open && (
        <div className="menu" role="menu" style={{ position: "absolute", right: 0, top: "calc(100% + 4px)", zIndex: 20, minWidth: 200 }} onKeyDown={(e) => e.key === "Escape" && setOpen(false)}>
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              className="mi"
              disabled={item.disabled}
              style={{ color: item.danger ? "var(--danger-text)" : undefined, opacity: item.disabled ? 0.5 : 1 }}
              onClick={(e) => {
                e.stopPropagation();
                setOpen(false);
                item.onClick();
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function Field({ label, hint, children, error }: { label: string; hint?: ReactNode; children: ReactNode; error?: string | null }) {
  return (
    <div className="fl">
      <span className="flab">{label}</span>
      {children}
      {error ? (
        <span className="hint" style={{ color: "var(--danger-text)", display: "flex", gap: 4, alignItems: "center" }}>
          <Icon name="xc" size={12} />
          {error}
        </span>
      ) : (
        hint && <span className="hint">{hint}</span>
      )}
    </div>
  );
}
