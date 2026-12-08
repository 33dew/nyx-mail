import { useEffect, useState, type ReactNode } from "react";
import { Icon, Logo, type IconName } from "./icons.tsx";
import { useAdminAccess, useAdminData, useServerName } from "./adminApi.ts";
import { DomainDns, DomainsPage, NewDomain } from "./AdminDomains.tsx";
import { Directory } from "./AdminDirectory.tsx";
import { SAFE_TOP } from "./Mobile.tsx";
import { useSession } from "./session.tsx";

export type AdminRoute =
  | { page: "domains" }
  | { page: "new-domain" }
  | { page: "dns"; domain: string; setup: false | "dns" | "mailboxes" | "done" }
  | { page: "directory"; tab: "mailboxes" | "aliases"; domain: string | null };

export function parseAdminRoute(hash: string): AdminRoute {
  const parts = hash.replace(/^#\/?admin\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
  if (parts[0] === "domains" && parts[1] === "new") return { page: "new-domain" };
  if (parts[0] === "domains" && parts[1]) {
    const step = parts[2] === "setup" ? ((parts[3] as "mailboxes" | "done" | undefined) ?? "dns") : false;
    return { page: "dns", domain: parts[1], setup: step === "mailboxes" || step === "done" || step === "dns" ? step : false };
  }
  if (parts[0] === "mailboxes" || parts[0] === "aliases") return { page: "directory", tab: parts[0], domain: parts[1] ?? null };
  return { page: "domains" };
}

export function adminHash(route: AdminRoute): string {
  switch (route.page) {
    case "domains":
      return "#/admin/domains";
    case "new-domain":
      return "#/admin/domains/new";
    case "dns":
      return `#/admin/domains/${encodeURIComponent(route.domain)}${route.setup ? `/setup${route.setup === "dns" ? "" : `/${route.setup}`}` : ""}`;
    case "directory":
      return `#/admin/${route.tab}${route.domain ? `/${encodeURIComponent(route.domain)}` : ""}`;
  }
}

export function goAdmin(route: AdminRoute) {
  window.location.hash = adminHash(route);
}

export function isAdminHash(hash: string): boolean {
  return /^#\/?admin(\/|$)/.test(hash);
}

function useAdminRoute(): AdminRoute {
  const [route, setRoute] = useState(() => parseAdminRoute(window.location.hash));
  useEffect(() => {
    const onChange = () => setRoute(parseAdminRoute(window.location.hash));
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return route;
}

function useWidth() {
  const [width, setWidth] = useState(() => window.innerWidth);
  useEffect(() => {
    const onResize = () => setWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return width;
}

const NAV: { id: "domains" | "mailboxes" | "aliases"; label: string; icon: IconName }[] = [
  { id: "domains", label: "Domeny", icon: "globe" },
  { id: "mailboxes", label: "Skrzynki", icon: "inbox" },
  { id: "aliases", label: "Aliasy", icon: "at" },
];

function navSection(route: AdminRoute): "domains" | "mailboxes" | "aliases" {
  return route.page === "directory" ? route.tab : "domains";
}

function exitAdmin() {
  window.location.hash = "#/m/inbox";
}

export function Admin() {
  const route = useAdminRoute();
  const width = useWidth();
  const mobile = width < 760;
  const access = useAdminAccess();
  const me = useSession();
  const data = useAdminData();
  const server = useServerName();
  const section = navSection(route);

  useEffect(() => {
    document.title = "Administracja · Nyx Mail";
    return () => {
      document.title = "Nyx Mail";
    };
  }, []);

  let content: ReactNode;
  if (access.isPending) {
    content = <div aria-busy="true" style={{ flex: 1 }} />;
  } else if (!access.data) {
    content = (
      <div style={{ flex: 1, display: "grid", placeItems: "center", padding: 24 }}>
        <div style={{ textAlign: "center", maxWidth: 360, display: "flex", flexDirection: "column", gap: 12, alignItems: "center" }}>
          <Icon name="lock" size={32} color="var(--text-muted)" />
          <h1 style={{ margin: 0, font: "600 20px/28px var(--font-ui)" }}>Brak dostępu</h1>
          <p className="hint" style={{ margin: 0, fontSize: 14, lineHeight: "21px" }}>
            Konto {me.email} nie ma uprawnień administratora serwera.
          </p>
          <button type="button" className="btn btn-p" onClick={exitAdmin}>
            Wróć do poczty
          </button>
        </div>
      </div>
    );
  } else if (route.page === "domains") {
    content = <DomainsPage mobile={mobile} server={server} />;
  } else if (route.page === "new-domain") {
    content = <NewDomain mobile={mobile} server={server} />;
  } else if (route.page === "dns") {
    content = <DomainDns mobile={mobile} domain={route.domain} setup={route.setup} />;
  } else {
    content = <Directory mobile={mobile} tab={route.tab} domainName={route.domain} />;
  }

  const crumb = route.page === "directory" ? (route.tab === "mailboxes" ? "Skrzynki" : "Aliasy") : "Domeny";

  if (mobile) {
    const sub = route.page === "new-domain" || route.page === "dns";
    return (
      <div style={{ position: "fixed", inset: 0, display: "flex", flexDirection: "column", background: "var(--bg)", paddingTop: SAFE_TOP }}>
        <header style={{ height: 56, display: "flex", alignItems: "center", gap: 4, padding: "0 12px 0 6px", flex: "none" }}>
          <button
            type="button"
            className="ib"
            aria-label={sub ? "Wróć do domen" : "Wróć do poczty"}
            style={{ width: 44, height: 44 }}
            onClick={() => (sub ? goAdmin({ page: "domains" }) : exitAdmin())}
          >
            <Icon name="arrowleft" size={22} />
          </button>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ font: "600 18px/24px var(--font-ui)" }}>Administracja</div>
            <div className="hint trunc">{server}</div>
          </div>
        </header>
        {access.data && !sub && (
          <nav aria-label="Sekcje administracji" style={{ display: "flex", borderBottom: "1px solid var(--border)", flex: "none" }}>
            {NAV.map((item) => (
              <a
                key={item.id}
                href={item.id === "domains" ? adminHash({ page: "domains" }) : adminHash({ page: "directory", tab: item.id, domain: route.page === "directory" ? route.domain : null })}
                aria-current={section === item.id ? "page" : undefined}
                style={{
                  flex: 1,
                  textAlign: "center",
                  padding: "12px 0",
                  fontSize: 14,
                  fontWeight: 600,
                  textDecoration: "none",
                  color: section === item.id ? "var(--accent-text)" : "var(--text-muted)",
                  borderBottom: `2px solid ${section === item.id ? "var(--accent)" : "transparent"}`,
                }}
              >
                {item.label}
              </a>
            ))}
          </nav>
        )}
        <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>{content}</div>
      </div>
    );
  }

  const counts = data.data && { domains: data.data.domains.length, mailboxes: data.data.accounts.filter((a) => a["@type"] === "User").length };

  return (
    <div style={{ position: "fixed", inset: 0, display: "flex", background: "var(--app-bg, var(--bg))" }}>
      <aside style={{ width: 256, flex: "none", display: "flex", flexDirection: "column", padding: "16px 12px 16px 12px", gap: 16 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "0 8px", height: 32 }}>
          <Logo size={30} />
          <span style={{ font: "500 12px/16px var(--font-ui)", color: "var(--accent-text)" }}>Admin</span>
        </div>
        <div className="card" style={{ padding: "12px 12px", display: "flex", flexDirection: "column", gap: 2 }}>
          <span className="hint">Serwer</span>
          <span style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 500 }}>
            <span className="dot" style={{ background: "var(--success)" }} />
            <span className="trunc">{server}</span>
          </span>
          {counts && (
            <span className="hint">
              Działa · {counts.domains} {plural(counts.domains, "domena", "domeny", "domen")} · {counts.mailboxes} {plural(counts.mailboxes, "skrzynka", "skrzynki", "skrzynek")}
            </span>
          )}
        </div>
        <nav aria-label="Sekcje administracji" style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          {NAV.map((item) => (
            <a
              key={item.id}
              className="navi"
              style={{ borderRadius: 8, height: 34 }}
              href={item.id === "domains" ? adminHash({ page: "domains" }) : adminHash({ page: "directory", tab: item.id, domain: route.page === "directory" ? route.domain : route.page === "dns" ? route.domain : null })}
              aria-current={section === item.id ? "page" : undefined}
            >
              <Icon name={item.icon} size={17} />
              <span>{item.label}</span>
            </a>
          ))}
        </nav>
        <div style={{ flex: 1 }} />
        <a href="#/m/inbox" className="navi" style={{ borderRadius: 8, height: 34 }}>
          <Icon name="arrowleft" size={17} />
          <span>Wróć do poczty</span>
        </a>
      </aside>
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", padding: "0 12px 12px 0" }}>
        <header style={{ height: 64, display: "flex", alignItems: "center", gap: 8, padding: "0 4px", flex: "none" }}>
          <nav aria-label="Ścieżka" style={{ fontSize: 14, color: "var(--text-muted)", display: "flex", gap: 6, alignItems: "center", flex: 1, minWidth: 0 }}>
            <a href="#/admin/domains" style={{ color: "inherit", textDecoration: "none" }}>
              Administracja
            </a>
            <span>/</span>
            <span style={{ color: "var(--text)" }}>{crumb}</span>
          </nav>
          <span className="hint trunc" style={{ maxWidth: 260 }}>{me.email}</span>
        </header>
        <main className="card scroll" style={{ flex: 1, minHeight: 0, borderRadius: 16, display: "flex", flexDirection: "column" }}>
          {content}
        </main>
      </div>
    </div>
  );
}

export function plural(n: number, one: string, few: string, many: string): string {
  if (n === 1) return one;
  const mod10 = n % 10;
  const mod100 = n % 100;
  return mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14) ? few : many;
}
