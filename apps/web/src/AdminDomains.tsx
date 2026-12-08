import { useState, type ReactNode } from "react";
import { useQueries } from "@tanstack/react-query";
import { Icon } from "./icons.tsx";
import { api } from "./api.ts";
import {
  dnsSummary,
  formatBytes,
  isValidDomainName,
  relativeTime,
  useAdminActions,
  useAdminData,
  useDnsReport,
  useNow,
  useRefreshDns,
  AdminError,
  type AdminData,
  type AdminDomain,
  type DnsRecord,
  type DnsReport,
} from "./adminApi.ts";
import { CopyButton, Dialog, DnsChip, ErrorNote, Field, InfoNote, RowMenu, StatusBadge, UsageBar } from "./AdminUi.tsx";
import { adminHash, goAdmin, plural } from "./Admin.tsx";
import { MailboxDrawer, PasswordNotice } from "./AdminDirectory.tsx";
import { Avatar } from "./Avatar.tsx";
import { SAFE_BOTTOM } from "./Mobile.tsx";

function domainStats(data: AdminData, domain: AdminDomain) {
  const accounts = data.accounts.filter((a) => a.domainId === domain.id && a["@type"] === "User");
  const aliasCount =
    data.accounts.reduce((n, a) => n + Object.values(a.aliases).filter((alias) => alias.domainId === domain.id).length, 0) + data.lists.filter((l) => l.domainId === domain.id).length;
  const used = accounts.reduce((n, a) => n + (a.usedDiskQuota ?? 0), 0);
  const quotas = accounts.map((a) => a.quotas?.maxDiskQuota ?? 0);
  const quota = quotas.length && quotas.every((q) => q > 0) ? quotas.reduce((a, b) => a + b, 0) : null;
  return { mailboxes: accounts.length, aliases: aliasCount, used, quota };
}

function useDnsReports(domains: AdminDomain[]) {
  return useQueries({
    queries: domains.map((d) => ({
      queryKey: ["admin", "dns", d.name],
      queryFn: () => api.adminDns<DnsReport>(d.name),
      staleTime: 5 * 60 * 1000,
      retry: false,
    })),
  });
}

function problems(report: DnsReport | undefined): { failing: DnsRecord[]; warnings: DnsRecord[] } {
  const required = report?.records.filter((r) => r.required) ?? [];
  return {
    failing: required.filter((r) => r.status === "missing" || r.status === "mismatch" || r.status === "error"),
    warnings: required.filter((r) => r.status === "warn"),
  };
}

const KIND_NAMES = { mx: "MX", spf: "SPF", dkim: "DKIM", dmarc: "DMARC", other: "" } as const;

function problemSentence(report: DnsReport): string {
  const { failing, warnings } = problems(report);
  const parts: string[] = [];
  const missing = [...new Set(failing.filter((r) => r.status === "missing").map((r) => KIND_NAMES[r.kind]))];
  const wrong = [...new Set(failing.filter((r) => r.status !== "missing").map((r) => KIND_NAMES[r.kind]))];
  if (missing.length) parts.push(`brakuje ${missing.length > 1 ? "rekordów" : "rekordu"} ${missing.join(", ")}`);
  if (wrong.length) parts.push(`${wrong.join(", ")} ${wrong.length > 1 ? "mają" : "ma"} niepoprawną wartość`);
  if (!parts.length && warnings.length) parts.push(`${[...new Set(warnings.map((r) => KIND_NAMES[r.kind]))].join(", ")} warto poprawić`);
  return parts.join(", a ");
}

export function DomainsPage({ mobile, server }: { mobile: boolean; server: string }) {
  const data = useAdminData();
  const domains = data.data?.domains ?? [];
  const reports = useDnsReports(domains);
  const refresh = useRefreshDns();
  const now = useNow();
  const [checking, setChecking] = useState(false);
  const [deleting, setDeleting] = useState<AdminDomain | null>(null);

  const checkAll = async () => {
    setChecking(true);
    await Promise.allSettled(domains.map((d) => refresh(d.name)));
    setChecking(false);
  };

  const flagged = domains.flatMap((d, i) => {
    const report = reports[i]?.data;
    return report && problems(report).failing.length ? [{ domain: d, report }] : [];
  });

  if (data.isPending) return <div aria-busy="true" style={{ flex: 1 }} />;
  if (data.isError) return <PageError error={data.error} onRetry={() => data.refetch()} />;

  const banner = flagged.slice(0, 2).map(({ domain, report }) => (
    <div key={domain.id} role="alert" style={{ display: "flex", alignItems: mobile ? "flex-start" : "center", gap: 12, padding: "12px 16px", borderRadius: 10, background: "var(--danger-soft)", color: "var(--danger-text)", fontSize: 13, lineHeight: "19px", flexDirection: mobile ? "column" : "row" }}>
      <span style={{ display: "flex", gap: 10, flex: 1 }}>
        <Icon name="warn" size={18} style={{ marginTop: mobile ? 0 : 0 }} />
        <span>
          <strong>{domain.name}:</strong> {problemSentence(report)}. Poczta z tej domeny może trafiać do spamu lub nie dochodzić.
        </span>
      </span>
      <a className="btn btn-o" style={{ height: 30, fontSize: 13 }} href={adminHash({ page: "dns", domain: domain.name, setup: false })}>
        Pokaż rekordy
      </a>
    </div>
  ));

  if (mobile) {
    return (
      <div className="scroll" style={{ flex: 1, padding: `12px 12px calc(${SAFE_BOTTOM} + 96px)`, display: "flex", flexDirection: "column", gap: 10 }}>
        {banner}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "4px 4px 0" }}>
          <span className="hint" style={{ fontSize: 13 }}>
            {domains.length} {plural(domains.length, "domena", "domeny", "domen")} na {server}
          </span>
          <button type="button" className="btn btn-g" style={{ height: 32, fontSize: 13 }} disabled={checking} onClick={checkAll}>
            <Icon name="refresh" size={15} className={checking ? "spin" : undefined} />
            Sprawdź DNS
          </button>
        </div>
        {domains.map((d, i) => {
          const stats = domainStats(data.data!, d);
          const report = reports[i]?.data;
          return (
            <a key={d.id} href={adminHash({ page: "dns", domain: d.name, setup: false })} className="card" style={{ display: "flex", flexDirection: "column", gap: 10, padding: 14, textDecoration: "none", color: "inherit" }}>
              <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <Icon name="globe" size={18} color="var(--text-muted)" />
                <span style={{ fontWeight: 600, fontSize: 16, flex: 1 }} className="trunc">
                  {d.name}
                </span>
                <Icon name="cright" size={18} color="var(--text-muted)" />
              </span>
              <span style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {dnsSummary(reports[i]?.isError ? undefined : report).map((s) => (
                  <DnsChip key={s.kind} kind={s.kind} status={reports[i]?.isError ? "error" : s.status} />
                ))}
              </span>
              <span className="hint" style={{ fontSize: 13 }}>
                {stats.mailboxes} {plural(stats.mailboxes, "skrzynka", "skrzynki", "skrzynek")} · {stats.aliases} {plural(stats.aliases, "alias", "aliasy", "aliasów")} · {formatBytes(stats.used)}
                {stats.quota ? ` / ${formatBytes(stats.quota)}` : ""}
              </span>
            </a>
          );
        })}
        <a href={adminHash({ page: "new-domain" })} className="btn btn-p" style={{ position: "fixed", right: 16, bottom: `calc(${SAFE_BOTTOM} + 16px)`, height: 56, borderRadius: 18, padding: "0 20px", fontSize: 16, boxShadow: "var(--e3)", zIndex: 10 }}>
          <Icon name="plus" size={20} />
          Dodaj domenę
        </a>
      </div>
    );
  }

  return (
    <div style={{ padding: "28px 28px 32px", display: "flex", flexDirection: "column", gap: 20 }}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
        <div style={{ flex: 1 }}>
          <h1 style={{ margin: 0, font: "600 22px/30px var(--font-ui)" }}>Domeny</h1>
          <div className="hint" style={{ fontSize: 14 }}>
            {domains.length} {plural(domains.length, "domena obsługiwana", "domeny obsługiwane", "domen obsługiwanych")} przez {server}
          </div>
        </div>
        <button type="button" className="btn btn-o" disabled={checking} onClick={checkAll}>
          <Icon name="refresh" size={16} className={checking ? "spin" : undefined} />
          Sprawdź wszystkie DNS
        </button>
        <a className="btn btn-p" href={adminHash({ page: "new-domain" })}>
          <Icon name="plus" size={16} />
          Dodaj domenę
        </a>
      </div>
      {banner}
      <div className="card" style={{ overflow: "visible" }}>
        <table className="tbl">
          <thead>
            <tr>
              <th style={{ borderTopLeftRadius: 10 }}>Domena</th>
              <th>Rekordy DNS</th>
              <th>Skrzynki</th>
              <th>Aliasy</th>
              <th>Miejsce</th>
              <th>Sprawdzono</th>
              <th style={{ width: 44, borderTopRightRadius: 10 }} aria-label="Akcje" />
            </tr>
          </thead>
          <tbody>
            {domains.map((d, i) => {
              const stats = domainStats(data.data!, d);
              const query = reports[i];
              const report = query?.data;
              const issues = problems(report);
              return (
                <tr key={d.id} style={{ cursor: "pointer" }} onClick={() => goAdmin({ page: "dns", domain: d.name, setup: false })}>
                  <td>
                    <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <Icon name="globe" size={16} color="var(--text-muted)" />
                      <a href={adminHash({ page: "dns", domain: d.name, setup: false })} onClick={(e) => e.stopPropagation()} style={{ fontWeight: 600, color: "var(--text)", textDecoration: "none" }}>
                        {d.name}
                      </a>
                      {issues.failing.length > 0 && (
                        <span className="lbl" style={{ background: "var(--danger-soft)", color: "var(--danger-text)", fontSize: 12 }}>
                          <Icon name="alert" size={12} />
                          Wymaga uwagi
                        </span>
                      )}
                      {!issues.failing.length && issues.warnings.length > 0 && (
                        <span className="lbl" style={{ background: "var(--warning-soft)", color: "var(--warning-text)", fontSize: 12 }}>
                          Do poprawy
                        </span>
                      )}
                    </span>
                  </td>
                  <td>
                    <span style={{ display: "flex", gap: 4 }}>
                      {dnsSummary(query?.isError ? undefined : report).map((s) => (
                        <DnsChip key={s.kind} kind={s.kind} status={query?.isError ? "error" : s.status} />
                      ))}
                    </span>
                  </td>
                  <td className="num">{stats.mailboxes}</td>
                  <td className="num">{stats.aliases}</td>
                  <td>
                    <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      {stats.quota ? <UsageBar used={stats.used} quota={stats.quota} /> : null}
                      <span className="hint num" style={{ fontSize: 13 }}>
                        {stats.mailboxes ? `${formatBytes(stats.used)}${stats.quota ? ` / ${formatBytes(stats.quota)}` : ""}` : "—"}
                      </span>
                    </span>
                  </td>
                  <td className="hint" style={{ fontSize: 13 }}>
                    {query?.isFetching ? "sprawdzanie…" : report ? relativeTime(report.checkedAt, now) : "—"}
                  </td>
                  <td onClick={(e) => e.stopPropagation()}>
                    <RowMenu
                      items={[
                        { label: "Rekordy DNS", onClick: () => goAdmin({ page: "dns", domain: d.name, setup: false }) },
                        { label: "Skrzynki", onClick: () => goAdmin({ page: "directory", tab: "mailboxes", domain: d.name }) },
                        { label: "Aliasy i catch-all", onClick: () => goAdmin({ page: "directory", tab: "aliases", domain: d.name }) },
                        { label: "Usuń domenę", danger: true, onClick: () => setDeleting(d) },
                      ]}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div style={{ display: "flex", gap: 20, alignItems: "center", flexWrap: "wrap" }} className="hint">
        <span style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <DnsChip kind="mx" status="ok" /> rekord poprawny
        </span>
        <span style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <DnsChip kind="dmarc" status="warn" /> działa, warto poprawić
        </span>
        <span style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <DnsChip kind="dkim" status="missing" /> brak lub błąd
        </span>
        <span style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <DnsChip kind="spf" status="pending" /> trwa sprawdzanie
        </span>
      </div>
      {deleting && <DeleteDomainDialog domain={deleting} onClose={() => setDeleting(null)} />}
    </div>
  );
}

export function PageError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <div style={{ padding: 28, display: "flex", flexDirection: "column", gap: 12, alignItems: "flex-start" }}>
      <ErrorNote>{error instanceof Error ? error.message : "Nie udało się wczytać danych."}</ErrorNote>
      <button type="button" className="btn btn-o" onClick={onRetry}>
        Spróbuj ponownie
      </button>
    </div>
  );
}

function DeleteDomainDialog({ domain, onClose }: { domain: AdminDomain; onClose: () => void }) {
  const actions = useAdminActions();
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const onDelete = async () => {
    setBusy(true);
    setError(null);
    try {
      await actions.deleteDomain(domain.id);
      onClose();
      goAdmin({ page: "domains" });
    } catch (e) {
      setError(e instanceof AdminError ? e.message : "Nie udało się usunąć domeny.");
      setBusy(false);
    }
  };
  return (
    <Dialog
      title={`Usunąć domenę ${domain.name}?`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-g" onClick={onClose}>
            Anuluj
          </button>
          <button type="button" className="btn btn-d" disabled={typed !== domain.name || busy} onClick={onDelete}>
            Usuń domenę
          </button>
        </>
      }
    >
      <p style={{ margin: 0 }}>Serwer przestanie przyjmować pocztę dla tej domeny i usunie jej klucze DKIM. Domenę można usunąć dopiero, gdy nie ma w niej skrzynek ani aliasów.</p>
      <Field label={`Wpisz „${domain.name}”, aby potwierdzić`}>
        <div className="tf">
          <input value={typed} onChange={(e) => setTyped(e.target.value.trim())} autoCapitalize="none" spellCheck={false} />
        </div>
      </Field>
      {error && <ErrorNote>{error}</ErrorNote>}
    </Dialog>
  );
}

const STEPS = ["Domena", "Rekordy DNS", "Skrzynki", "Gotowe"];

function Stepper({ step, mobile }: { step: number; mobile: boolean }) {
  if (mobile) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <span className="hint" style={{ fontSize: 13 }}>
          Krok {step + 1} z {STEPS.length} · <strong style={{ color: "var(--text)" }}>{STEPS[step]}</strong>
        </span>
        <span style={{ display: "flex", gap: 4 }}>
          {STEPS.map((s, i) => (
            <span key={s} style={{ flex: 1, height: 4, borderRadius: 9999, background: i <= step ? "var(--accent)" : "var(--fill)" }} />
          ))}
        </span>
      </div>
    );
  }
  return (
    <ol style={{ display: "flex", alignItems: "center", gap: 14, listStyle: "none", margin: 0, padding: 0 }}>
      {STEPS.map((s, i) => (
        <li key={s} style={{ display: "flex", alignItems: "center", gap: 10, flex: i < STEPS.length - 1 ? 1 : "none" }} aria-current={i === step ? "step" : undefined}>
          <span
            style={{
              width: 28,
              height: 28,
              borderRadius: 9999,
              display: "grid",
              placeItems: "center",
              flex: "none",
              fontSize: 13,
              fontWeight: 600,
              background: i < step ? "var(--success)" : i === step ? "var(--accent)" : "var(--surface)",
              color: i <= step ? "#FFFFFF" : "var(--text-muted)",
              border: i > step ? "1.5px solid var(--border-strong)" : "none",
            }}
          >
            {i < step ? <Icon name="check" size={15} strokeWidth={3} /> : i + 1}
          </span>
          <span style={{ fontWeight: i === step ? 600 : 400, color: i > step ? "var(--text-muted)" : "var(--text)", whiteSpace: "nowrap" }}>{s}</span>
          {i < STEPS.length - 1 && <span style={{ flex: 1, height: 1.5, background: "var(--border)", minWidth: 24 }} />}
        </li>
      ))}
    </ol>
  );
}

function Page({ mobile, title, subtitle, header, children, footer }: { mobile: boolean; title: ReactNode; subtitle?: ReactNode; header?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
      <div className="scroll" style={{ flex: 1, minHeight: 0, padding: mobile ? "8px 16px 24px" : "28px 28px 32px", display: "flex", flexDirection: "column", gap: mobile ? 16 : 22 }}>
        <div style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h1 style={{ margin: 0, font: `600 ${mobile ? 20 : 22}px/30px var(--font-ui)`, overflowWrap: "anywhere" }}>{title}</h1>
            {subtitle && <div className="hint" style={{ fontSize: 14 }}>{subtitle}</div>}
          </div>
          {header}
        </div>
        {children}
      </div>
      {footer && (
        <footer style={{ flex: "none", display: "flex", alignItems: "center", gap: 8, padding: mobile ? `12px 16px calc(${SAFE_BOTTOM} + 12px)` : "14px 28px", borderTop: "1px solid var(--border)", flexWrap: "wrap" }}>
          {footer}
        </footer>
      )}
    </div>
  );
}

export function NewDomain({ mobile, server }: { mobile: boolean; server: string }) {
  const actions = useAdminActions();
  const data = useAdminData();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const clean = name.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/\.$/, "");
  const exists = data.data?.domains.some((d) => d.name === clean);
  const valid = isValidDomainName(clean) && !exists;

  const submit = async () => {
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    try {
      await actions.createDomain(clean);
      goAdmin({ page: "dns", domain: clean, setup: "dns" });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Nie udało się dodać domeny.");
      setBusy(false);
    }
  };

  return (
    <Page
      mobile={mobile}
      title="Dodaj domenę"
      subtitle={`Serwer ${server} zacznie przyjmować pocztę dla nowej domeny.`}
      footer={
        <>
          <a className="btn btn-g" href={adminHash({ page: "domains" })}>
            <Icon name="cleft" size={16} />
            Anuluj
          </a>
          <span style={{ flex: 1 }} />
          <button type="button" className="btn btn-p" disabled={!valid || busy} onClick={submit} style={mobile ? { height: 44, flex: 1 } : undefined}>
            {busy ? "Dodawanie…" : "Dalej: rekordy DNS"}
            <Icon name="cright" size={16} />
          </button>
        </>
      }
    >
      <Stepper step={0} mobile={mobile} />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        style={{ display: "flex", flexDirection: "column", gap: 16, maxWidth: 520 }}
      >
        <Field label="Nazwa domeny" error={exists ? "Ta domena jest już na serwerze." : name && !isValidDomainName(clean) ? "Wpisz samą domenę, np. firma.pl" : null} hint="Bez „www” i bez „https://”. Subdomeny też działają, np. poczta.firma.pl.">
          <div className="tf" style={{ minHeight: mobile ? 44 : 40 }}>
            <Icon name="globe" size={16} color="var(--text-muted)" />
            <input value={name} autoFocus placeholder="firma.pl" autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={(e) => setName(e.target.value)} style={{ fontSize: mobile ? 16 : 15 }} />
          </div>
        </Field>
        <InfoNote>
          Po dodaniu zobaczysz rekordy DNS do wpisania u rejestratora domeny. Klucze DKIM serwer wygeneruje sam. Domenę można dodać od razu, a rekordy uzupełnić później.
        </InfoNote>
        {error && <ErrorNote>{error}</ErrorNote>}
      </form>
    </Page>
  );
}

const CARD_TITLES: Record<string, string> = {
  mx: "Poczta przychodząca",
  spf: "SPF — kto może wysyłać",
  dkim: "DKIM — podpis wiadomości",
  dmarc: "DMARC — polityka domeny",
};

function recordNote(record: DnsRecord): string | null {
  const found = record.found.join(" | ");
  switch (record.status) {
    case "ok":
      return null;
    case "error":
      return "Nie udało się sprawdzić rekordu. Spróbuj ponownie za chwilę.";
    case "missing":
      return `Brak rekordu ${record.type} pod nazwą ${record.name}. Jeśli panel DNS sam dopisuje domenę, wpisz tylko „${record.host}”.`;
    case "warn":
      if (record.kind === "mx") {
        const others = record.found.map((f) => f.split(" ")[1]).filter((h) => h !== record.value.replace(/\.$/, ""));
        return `Domena ma też inne rekordy MX (${others.join(", ")}). Usuń je, żeby cała poczta trafiała na ten serwer.`;
      }
      if (record.kind === "spf") {
        return record.found.filter((f) => /^v=spf1/i.test(f)).length > 1
          ? "Domena ma kilka rekordów SPF — może być tylko jeden. Usuń pozostałe."
          : `Obecny rekord (${found}) dopuszcza ten serwer, ale zawiera też inne wpisy. Jeśli z nich nie korzystasz, zastąp go zalecanym.`;
      }
      if (record.kind === "dmarc") return `Znaleziono: ${found}. Polityka „none” nie chroni przed podszywaniem się. Zmień na p=quarantine lub p=reject.`;
      return `Znaleziono: ${found}.`;
    case "mismatch":
      if (record.kind === "spf" && record.found.filter((f) => /^v=spf1/i.test(f)).length > 1) return "Domena ma kilka rekordów SPF — może być tylko jeden. Zostaw tylko zalecany.";
      if (record.kind === "spf") return `Znaleziono: ${found}. Ten rekord nie dopuszcza serwera pocztowego, więc wysłane wiadomości mogą być odrzucane. Zastąp go zalecanym.`;
      if (record.kind === "mx") return `Znaleziono: ${record.found.join(", ")}. Poczta trafia na inny serwer. Zastąp rekordy MX zalecanym.`;
      return `Znaleziono: ${found}. Zastąp go wartością powyżej.`;
  }
}

function ValueRow({ label, value, mono = true, copy = true, mobile }: { label: string; value: string; mono?: boolean; copy?: boolean; mobile: boolean }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: mobile ? "1fr auto" : "96px minmax(0,1fr) auto", alignItems: "center", gap: mobile ? "4px 8px" : 10 }}>
      <span className="hint" style={{ fontSize: 13, gridColumn: mobile ? "1 / -1" : undefined }}>
        {label}
      </span>
      <span
        className={mono ? "mono trunc" : "trunc"}
        title={value}
        style={{ fontSize: 12.5, padding: copy ? "5px 10px" : "5px 0", borderRadius: 6, background: copy ? "var(--surface-sunken)" : undefined, border: copy ? "1px solid var(--border)" : undefined, minWidth: 0 }}
      >
        {value}
      </span>
      {copy ? <CopyButton text={value} compact={mobile} /> : <span />}
    </div>
  );
}

function RecordCard({ record, mobile }: { record: DnsRecord; mobile: boolean }) {
  const bad = record.status === "missing" || record.status === "mismatch" || record.status === "error";
  const note = recordNote(record);
  return (
    <div className="card" style={{ padding: mobile ? 14 : 18, display: "flex", flexDirection: "column", gap: 10, borderColor: bad ? "var(--danger)" : record.status === "warn" ? "var(--warning)" : undefined }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <span className="lbl mono" style={{ background: "var(--fill)", color: "var(--text)", fontWeight: 600 }}>
          {record.type}
        </span>
        <span style={{ fontWeight: 600, flex: 1, minWidth: 120 }}>{CARD_TITLES[record.kind] ?? record.name}</span>
        <StatusBadge status={record.status} />
      </div>
      <ValueRow label="Nazwa / host" value={record.host === "@" ? `@ (${record.name})` : record.host} mobile={mobile} />
      <ValueRow label="Wartość" value={record.value} mobile={mobile} />
      <ValueRow label={record.priority !== undefined ? "Priorytet · TTL" : "TTL"} value={record.priority !== undefined ? `${record.priority} · 3600` : "3600"} copy={false} mobile={mobile} />
      {note && (
        <div style={{ display: "flex", gap: 8, padding: "10px 12px", borderRadius: 8, background: bad ? "var(--danger-soft)" : "var(--warning-soft)", color: bad ? "var(--danger-text)" : "var(--warning-text)", fontSize: 13, lineHeight: "19px", overflowWrap: "anywhere" }}>
          <Icon name="alert" size={16} style={{ marginTop: 1 }} />
          <span>{note}</span>
        </div>
      )}
    </div>
  );
}

function zoneText(records: DnsRecord[]): string {
  return records
    .map((r) => {
      const value = r.type === "TXT" ? `"${r.value.replace(/"/g, '\\"')}"` : r.value;
      return `${r.name}. 3600 IN ${r.type} ${r.priority !== undefined ? `${r.priority} ` : ""}${value}`;
    })
    .join("\n");
}

function OptionalRecords({ records, mobile }: { records: DnsRecord[]; mobile: boolean }) {
  const [open, setOpen] = useState(false);
  if (!records.length) return null;
  const ok = records.filter((r) => r.status === "ok").length;
  return (
    <div className="card" style={{ overflow: "hidden" }}>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} style={{ width: "100%", display: "flex", alignItems: "center", gap: 10, padding: mobile ? 14 : "14px 18px", border: 0, background: "transparent", font: "inherit", color: "inherit", cursor: "pointer", textAlign: "left" }}>
        <Icon name={open ? "cdown" : "cright"} size={16} color="var(--text-muted)" />
        <span style={{ flex: 1 }}>
          <span style={{ fontWeight: 600 }}>Rekordy dodatkowe</span>
          <span className="hint" style={{ display: "block", fontSize: 13 }}>
            Opcjonalne · {ok} z {records.length} ustawionych. Automatyczna konfiguracja programów pocztowych, MTA-STS i raporty TLS.
          </span>
        </span>
      </button>
      {open && (
        <div style={{ borderTop: "1px solid var(--border)" }}>
          {records.map((r) => (
            <div key={`${r.type}${r.name}${r.value}`} style={{ display: "grid", gridTemplateColumns: mobile ? "minmax(0,1fr) auto" : "64px minmax(0,220px) minmax(0,1fr) 150px auto", alignItems: "center", gap: mobile ? "4px 8px" : 12, padding: mobile ? "10px 14px" : "8px 18px", borderBottom: "1px solid var(--border)", fontSize: 13 }}>
              {mobile ? (
                <>
                  <span className="mono trunc" style={{ fontSize: 12 }}>
                    <strong>{r.type}</strong> {r.host}
                  </span>
                  <StatusBadge status={r.status === "ok" ? "ok" : r.status === "error" ? "error" : "missing"} />
                  <span className="mono trunc hint" style={{ fontSize: 12 }}>
                    {r.value}
                  </span>
                  <CopyButton text={r.value} compact />
                </>
              ) : (
                <>
                  <span className="mono" style={{ fontWeight: 600, fontSize: 12 }}>
                    {r.type}
                  </span>
                  <span className="mono trunc" style={{ fontSize: 12 }} title={r.name}>
                    {r.host}
                  </span>
                  <span className="mono trunc hint" style={{ fontSize: 12 }} title={r.value}>
                    {r.value}
                  </span>
                  <span>
                    <StatusBadge status={r.status === "ok" ? "ok" : r.status === "error" ? "error" : "missing"} />
                  </span>
                  <CopyButton text={r.value} compact />
                </>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function DomainDns({ mobile, domain: name, setup }: { mobile: boolean; domain: string; setup: false | "dns" | "mailboxes" | "done" }) {
  const data = useAdminData();
  const domain = data.data?.domains.find((d) => d.name === name);
  if (data.isPending) return <div aria-busy="true" style={{ flex: 1 }} />;
  if (data.isError) return <PageError error={data.error} onRetry={() => data.refetch()} />;
  if (!domain) {
    return (
      <div style={{ padding: 28, display: "flex", flexDirection: "column", gap: 12, alignItems: "flex-start" }}>
        <ErrorNote>Nie znaleziono domeny {name}.</ErrorNote>
        <a className="btn btn-o" href={adminHash({ page: "domains" })}>
          Wróć do domen
        </a>
      </div>
    );
  }
  if (setup === "mailboxes") return <SetupMailboxes mobile={mobile} domain={domain} data={data.data!} />;
  if (setup === "done") return <SetupDone mobile={mobile} domain={domain} data={data.data!} />;
  return <DnsRecords mobile={mobile} domain={domain} setup={setup === "dns"} />;
}

function DnsRecords({ mobile, domain, setup }: { mobile: boolean; domain: AdminDomain; setup: boolean }) {
  const report = useDnsReport(domain.name);
  const refresh = useRefreshDns();
  const now = useNow(15_000);
  const [checking, setChecking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const required = report.data?.records.filter((r) => r.required) ?? [];
  const optional = report.data?.records.filter((r) => !r.required) ?? [];
  const verified = required.filter((r) => r.status === "ok" || r.status === "warn").length;
  const missingDkim = required.some((r) => r.kind === "dkim" && r.status !== "ok");
  const anyFailing = required.some((r) => r.status === "missing" || r.status === "mismatch" || r.status === "error");
  const pendingKeys = !!report.data && !required.some((r) => r.kind === "dkim");

  const recheck = async () => {
    setChecking(true);
    try {
      await refresh(domain.name);
    } finally {
      setChecking(false);
    }
  };

  const progress = (
    <div className="card" style={{ padding: mobile ? 14 : "16px 18px", display: "flex", alignItems: mobile ? "stretch" : "center", gap: mobile ? 12 : 20, flexDirection: mobile ? "column" : "row" }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 8, flex: mobile ? undefined : "0 0 360px" }}>
        <span style={{ fontWeight: 600 }}>{report.data ? `${verified} z ${required.length} ${plural(required.length, "rekordu", "rekordów", "rekordów")} zweryfikowanych` : "Sprawdzanie rekordów…"}</span>
        <span style={{ height: 6, borderRadius: 9999, background: "var(--fill)", overflow: "hidden" }}>
          <span style={{ display: "block", height: "100%", width: `${required.length ? (verified / required.length) * 100 : 0}%`, background: "var(--success)", borderRadius: 9999, transition: "width var(--dur-slow) var(--ease)" }} />
        </span>
      </div>
      <span className="hint" style={{ flex: 1, fontSize: 13, textAlign: mobile ? "left" : "right" }}>
        {report.data && <>Sprawdzono {relativeTime(report.data.checkedAt, now)} · </>}zmiany DNS mogą potrwać do 48 h
      </span>
      <button type="button" className="btn btn-p" disabled={checking || report.isFetching} onClick={recheck} style={mobile ? { height: 44 } : undefined}>
        <Icon name="refresh" size={16} className={checking || report.isFetching ? "spin" : undefined} />
        Sprawdź ponownie
      </button>
    </div>
  );

  const body = (
    <>
      {setup && <Stepper step={1} mobile={mobile} />}
      {progress}
      {report.isError && <ErrorNote>{report.error instanceof Error ? report.error.message : "Nie udało się sprawdzić DNS."}</ErrorNote>}
      {pendingKeys && <InfoNote>Serwer generuje jeszcze klucze DKIM. Za chwilę kliknij „Sprawdź ponownie”, żeby zobaczyć ich rekordy.</InfoNote>}
      {report.isPending && !report.isError && (
        <div style={{ display: "grid", gridTemplateColumns: mobile ? "1fr" : "1fr 1fr", gap: 16 }}>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="card" style={{ height: 160, background: "var(--surface-sunken)" }} />
          ))}
        </div>
      )}
      {required.length > 0 && (
        <div style={{ display: "grid", gridTemplateColumns: mobile ? "minmax(0,1fr)" : "repeat(2, minmax(0,1fr))", gap: 16 }}>
          {required.map((r) => (
            <RecordCard key={`${r.type}${r.name}`} record={r} mobile={mobile} />
          ))}
        </div>
      )}
      <OptionalRecords records={optional} mobile={mobile} />
      {report.data && (
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <CopyButton text={zoneText(report.data.records)} label="Kopiuj wszystkie rekordy (format BIND)" />
          <span className="hint">Przydatne, jeśli panel DNS pozwala zaimportować plik strefy.</span>
        </div>
      )}
      {!setup && (
        <div className="card" style={{ padding: mobile ? 14 : 18, display: "flex", flexDirection: "column", gap: 12 }}>
          <span style={{ fontWeight: 600 }}>Domena</span>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <a className="btn btn-o" href={adminHash({ page: "directory", tab: "mailboxes", domain: domain.name })}>
              <Icon name="inbox" size={16} />
              Skrzynki
            </a>
            <a className="btn btn-o" href={adminHash({ page: "directory", tab: "aliases", domain: domain.name })}>
              <Icon name="at" size={16} />
              Aliasy i catch-all
            </a>
            <span style={{ flex: 1 }} />
            <button type="button" className="btn btn-g" style={{ color: "var(--danger-text)" }} onClick={() => setDeleting(true)}>
              <Icon name="trash" size={16} />
              Usuń domenę
            </button>
          </div>
        </div>
      )}
      {deleting && <DeleteDomainDialog domain={domain} onClose={() => setDeleting(false)} />}
    </>
  );

  return (
    <Page
      mobile={mobile}
      title={setup ? `Dodaj domenę: ${domain.name}` : domain.name}
      subtitle="Skopiuj rekordy do panelu DNS u rejestratora domeny."
      footer={
        setup ? (
          <>
            {!mobile && anyFailing && <span className="hint" style={{ flex: 1, textAlign: "right", fontSize: 13 }}>{missingDkim ? "Możesz przejść dalej — bez DKIM poczta może trafiać do spamu." : "Możesz przejść dalej i wrócić do rekordów później."}</span>}
            {(mobile || !anyFailing) && <span style={{ flex: 1 }} />}
            <a className="btn btn-o" href={adminHash({ page: "domains" })}>
              Dokończę później
            </a>
            <a className="btn btn-p" href={adminHash({ page: "dns", domain: domain.name, setup: "mailboxes" })}>
              Dalej: skrzynki
              <Icon name="cright" size={16} />
            </a>
          </>
        ) : undefined
      }
    >
      {body}
    </Page>
  );
}

function SetupMailboxes({ mobile, domain, data }: { mobile: boolean; domain: AdminDomain; data: AdminData }) {
  const [creating, setCreating] = useState(false);
  const [password, setPassword] = useState<{ email: string; password: string } | null>(null);
  const accounts = data.accounts.filter((a) => a.domainId === domain.id && a["@type"] === "User");
  return (
    <Page
      mobile={mobile}
      title={`Dodaj domenę: ${domain.name}`}
      subtitle="Załóż pierwsze skrzynki. Kolejne dodasz w każdej chwili."
      footer={
        <>
          <a className="btn btn-g" href={adminHash({ page: "dns", domain: domain.name, setup: "dns" })}>
            <Icon name="cleft" size={16} />
            Wstecz
          </a>
          <span style={{ flex: 1 }} />
          <a className="btn btn-p" href={adminHash({ page: "dns", domain: domain.name, setup: "done" })}>
            {accounts.length ? "Dalej" : "Pomiń"}
            <Icon name="cright" size={16} />
          </a>
        </>
      }
    >
      <Stepper step={2} mobile={mobile} />
      <div className="card" style={{ overflow: "hidden" }}>
        {accounts.map((a) => (
          <div key={a.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 16px", borderBottom: "1px solid var(--border)" }}>
            <Avatar name={a.description} email={a.emailAddress} size={32} />
            <span style={{ flex: 1, minWidth: 0 }}>
              <span className="trunc" style={{ display: "block", fontWeight: 500 }}>
                {a.emailAddress}
              </span>
              <span className="hint trunc" style={{ display: "block" }}>
                {a.description || "—"}
              </span>
            </span>
          </div>
        ))}
        <div style={{ padding: 16, display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <span className="hint" style={{ flex: 1, fontSize: 13, minWidth: 180 }}>
            {accounts.length ? `${accounts.length} ${plural(accounts.length, "skrzynka", "skrzynki", "skrzynek")} w domenie.` : "W tej domenie nie ma jeszcze skrzynek."}
          </span>
          <button type="button" className="btn btn-p" onClick={() => setCreating(true)}>
            <Icon name="plus" size={16} />
            Nowa skrzynka
          </button>
        </div>
      </div>
      <InfoNote>Zamiast osobnej skrzynki możesz też dodać alias, który przekazuje pocztę do istniejącej skrzynki. Zrobisz to w zakładce „Aliasy”.</InfoNote>
      {creating && <MailboxDrawer mobile={mobile} domain={domain} onClose={() => setCreating(false)} onCreated={(email, pw) => (setCreating(false), setPassword({ email, password: pw }))} />}
      {password && <PasswordNotice email={password.email} password={password.password} onClose={() => setPassword(null)} />}
    </Page>
  );
}

function SetupDone({ mobile, domain, data }: { mobile: boolean; domain: AdminDomain; data: AdminData }) {
  const report = useDnsReport(domain.name);
  const failing = problems(report.data).failing;
  const stats = domainStats(data, domain);
  return (
    <Page mobile={mobile} title={`Dodaj domenę: ${domain.name}`}>
      <Stepper step={3} mobile={mobile} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", gap: 12, padding: mobile ? "24px 0" : "40px 0" }}>
        <span style={{ width: 56, height: 56, borderRadius: 9999, display: "grid", placeItems: "center", background: failing.length ? "var(--warning-soft)" : "var(--success-soft)", color: failing.length ? "var(--warning-text)" : "var(--success-text)" }}>
          <Icon name={failing.length ? "alert" : "check"} size={28} strokeWidth={2.5} />
        </span>
        <h2 style={{ margin: 0, font: "600 20px/28px var(--font-ui)" }}>{failing.length ? `Domena ${domain.name} jest dodana` : `Domena ${domain.name} jest gotowa`}</h2>
        <p className="hint" style={{ margin: 0, fontSize: 14, lineHeight: "21px", maxWidth: 440 }}>
          {failing.length
            ? `Brakuje jeszcze ${failing.length} ${plural(failing.length, "rekordu", "rekordów", "rekordów")} DNS. Gdy je dodasz, sprawdź domenę ponownie na liście domen.`
            : "Wszystkie wymagane rekordy DNS są poprawne, więc poczta może przychodzić i wychodzić."}{" "}
          {stats.mailboxes} {plural(stats.mailboxes, "skrzynka", "skrzynki", "skrzynek")} w domenie.
        </p>
        <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap", justifyContent: "center" }}>
          <a className="btn btn-o" href={adminHash({ page: "domains" })}>
            Wróć do domen
          </a>
          <a className="btn btn-p" href={adminHash({ page: "directory", tab: "mailboxes", domain: domain.name })}>
            Przejdź do skrzynek
          </a>
        </div>
      </div>
    </Page>
  );
}
