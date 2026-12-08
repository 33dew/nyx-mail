import { useState } from "react";
import type { IconName } from "./icons.tsx";
import { Icon, Kbd, Logo } from "./icons.tsx";
import { fileSize, colorFor } from "./format.ts";
import { mailboxLabel, useMailboxes, useQuota, type Mailbox } from "./mail.ts";
import { navigate, type Route } from "./router.ts";

export const ROLE_ICONS: Record<string, IconName> = {
  inbox: "inbox",
  sent: "send",
  drafts: "file",
  junk: "spam",
  trash: "trash",
  archive: "archive",
};

const SYSTEM_ORDER = ["inbox", "starred", "sent", "drafts", "archive", "junk", "trash"];

export interface FolderItem {
  key: string;
  label: string;
  icon: IconName;
  count: number;
  bold: boolean;
  route: Route;
  current: boolean;
}

export function useFolderItems(route: Route) {
  const { data: mailboxes = [] } = useMailboxes();

  const isCurrent = (m: Mailbox) => route.view === "mailbox" && (route.mailbox === m.id || route.mailbox === m.role);

  const items: FolderItem[] = [];
  for (const key of SYSTEM_ORDER) {
    if (key === "starred") {
      items.push({ key, label: "Oznaczone gwiazdką", icon: "star", count: 0, bold: false, route: { view: "starred", thread: null }, current: route.view === "starred" });
      continue;
    }
    const m = mailboxes.find((x) => x.role === key);
    if (!m) continue;
    const count = key === "drafts" ? m.totalEmails : key === "inbox" || key === "junk" ? m.unreadThreads : 0;
    items.push({
      key,
      label: mailboxLabel(m),
      icon: ROLE_ICONS[key] ?? "folder",
      count,
      bold: key === "inbox",
      route: { view: "mailbox", mailbox: key, thread: null },
      current: isCurrent(m),
    });
  }

  const labels = mailboxes.filter((m) => !m.role || !ROLE_ICONS[m.role]).sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));

  return { items, labels, isCurrent };
}

const COLLAPSE_KEY = "nyx:sidebar-collapsed";

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(COLLAPSE_KEY) === "1";
  } catch {
    return false;
  }
}

export function Sidebar({ route, onCompose, onShortcuts }: { route: Route; onCompose: () => void; onShortcuts: () => void }) {
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const toggle = () => {
    setCollapsed((c) => {
      try {
        localStorage.setItem(COLLAPSE_KEY, c ? "0" : "1");
      } catch {
        return !c;
      }
      return !c;
    });
  };
  const { items, labels, isCurrent } = useFolderItems(route);
  const { data: quota } = useQuota();
  const used = quota ? Math.min(100, Math.round((quota.used / quota.hardLimit) * 100)) : 0;

  return (
    <nav aria-label="Foldery i etykiety" style={{ width: collapsed ? 72 : 256, flex: "none", display: "flex", flexDirection: "column", padding: collapsed ? "0 12px 12px" : "0 12px 12px", gap: 2, minHeight: 0, transition: "width var(--dur-base) var(--ease)" }}>
      <div style={{ height: 64, display: "flex", alignItems: "center", gap: 8, padding: "0 4px", flex: "none" }}>
        <button type="button" className="ib" aria-label={collapsed ? "Rozwiń menu" : "Zwiń menu"} aria-expanded={!collapsed} title={collapsed ? "Rozwiń menu" : "Zwiń menu"} onClick={toggle} style={{ width: 40, height: 40, borderRadius: 9999 }}>
          <Icon name="menu" size={20} />
        </button>
        {!collapsed && <Logo size={30} />}
      </div>
      {collapsed ? (
        <button type="button" className="btn btn-p" onClick={onCompose} aria-label="Napisz (C)" title="Napisz (C)" style={{ width: 48, height: 48, padding: 0, borderRadius: 14, margin: "4px 0 14px", boxShadow: "var(--e1)" }}>
          <Icon name="pen" size={18} />
        </button>
      ) : (
        <button
          type="button"
          className="btn btn-p"
          onClick={onCompose}
          style={{ height: 48, justifyContent: "flex-start", gap: 12, padding: "0 16px 0 18px", borderRadius: 14, fontSize: 14, fontWeight: 600, margin: "4px 0 14px", boxShadow: "var(--e1)" }}
        >
          <Icon name="pen" size={18} />
          <span style={{ flex: 1, textAlign: "left" }}>Napisz</span>
          <Kbd inverted title="Skrót: C">c</Kbd>
        </button>
      )}
      <div className="scroll" style={{ display: "flex", flexDirection: "column", gap: 2, flex: 1, minHeight: 0 }}>
        {items.map((item) => (
          <a
            key={item.key}
            href="#"
            className="navi"
            aria-current={item.current ? "page" : undefined}
            aria-label={collapsed ? `${item.label}${item.count ? `, ${item.count}` : ""}` : undefined}
            title={collapsed ? item.label : undefined}
            style={collapsed ? { width: 48, padding: 0, justifyContent: "center", position: "relative" } : undefined}
            onClick={(e) => {
              e.preventDefault();
              navigate(item.route);
            }}
          >
            <Icon name={item.icon} size={18} />
            {collapsed && item.count > 0 && item.bold && <span className="dot" style={{ position: "absolute", top: 6, right: 10, width: 7, height: 7, background: "var(--accent)" }} />}
            {!collapsed && <span>{item.label}</span>}
            {!collapsed && item.count > 0 && (
              <span className="cnt" style={{ fontWeight: item.bold ? 600 : 400 }}>
                {item.count}
              </span>
            )}
          </a>
        ))}
        {!collapsed && labels.length > 0 && (
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "18px 4px 4px 12px" }}>
            <span className="th">Etykiety</span>
          </div>
        )}
        {collapsed && labels.length > 0 && <div className="sep" style={{ margin: "10px 8px" }} />}
        {labels.map((m) => (
          <a
            key={m.id}
            href="#"
            className="navi"
            aria-current={isCurrent(m) ? "page" : undefined}
            aria-label={collapsed ? m.name : undefined}
            title={collapsed ? m.name : undefined}
            style={collapsed ? { width: 48, padding: 0, justifyContent: "center" } : undefined}
            onClick={(e) => {
              e.preventDefault();
              navigate({ view: "mailbox", mailbox: m.id, thread: null });
            }}
          >
            <span style={{ width: 18, display: "inline-flex", justifyContent: "center" }}>
              <span className="dot" style={{ background: `var(--l${colorFor(m.name)}-dot)`, width: 10, height: 10 }} />
            </span>
            {!collapsed && <span className="trunc">{m.name}</span>}
            {!collapsed && m.unreadThreads > 0 && (
              <span className="cnt" style={{ fontWeight: 600 }}>
                {m.unreadThreads}
              </span>
            )}
          </a>
        ))}
      </div>
      {collapsed ? (
        <button type="button" className="ib" aria-label="Skróty klawiszowe" title="Skróty klawiszowe (?)" onClick={onShortcuts} style={{ width: 48, height: 40, marginTop: 8 }}>
          <Icon name="keyboard" size={18} />
        </button>
      ) : (
      <div style={{ padding: 12, display: "flex", flexDirection: "column", gap: 8, borderTop: "1px solid var(--border)", marginTop: 8 }}>
        {quota && (
          <>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, lineHeight: "16px", color: "var(--text-muted)" }}>
              <span>Miejsce na serwerze</span>
              <span className="num">
                {fileSize(quota.used)} z {fileSize(quota.hardLimit)}
              </span>
            </div>
            <div className="bar" role="meter" aria-label="Wykorzystane miejsce" aria-valuenow={used} aria-valuemin={0} aria-valuemax={100}>
              <span style={{ width: `${Math.max(used, 2)}%`, background: "var(--accent)" }} />
            </div>
          </>
        )}
        <button
          type="button"
          onClick={onShortcuts}
          style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, lineHeight: "16px", color: "var(--text-muted)", border: 0, background: "transparent", padding: 0, marginTop: 4, cursor: "pointer" }}
        >
          <Icon name="keyboard" size={14} />
          Skróty klawiszowe
          <span className="kbd" style={{ marginLeft: "auto" }}>
            ?
          </span>
        </button>
      </div>
      )}
    </nav>
  );
}
