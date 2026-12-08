import { useMemo, useState } from "react";
import { Icon } from "./icons.tsx";
import {
  addressTaken,
  formatBytes,
  generatePassword,
  isValidEmail,
  isValidLocalPart,
  QUOTA_OPTIONS,
  relativeTime,
  useAdminActions,
  useAdminData,
  useDnsReport,
  useNow,
  useServerName,
  type AdminAccount,
  type AdminData,
  type AdminDomain,
  type AliasRef,
} from "./adminApi.ts";
import { AddressInput, ChipsInput, CopyButton, Dialog, Drawer, ErrorNote, Field, InfoNote, RowMenu, UsageBar } from "./AdminUi.tsx";
import { adminHash, goAdmin, plural } from "./Admin.tsx";
import { PageError } from "./AdminDomains.tsx";
import { Avatar } from "./Avatar.tsx";
import { SAFE_BOTTOM } from "./Mobile.tsx";
import { useSession } from "./session.tsx";

interface AliasRow {
  key: string;
  local: string;
  address: string;
  targets: string[];
  ref: AliasRef;
}

function domainAliases(data: AdminData, domain: AdminDomain): AliasRow[] {
  const rows: AliasRow[] = [];
  for (const account of data.accounts) {
    for (const [index, alias] of Object.entries(account.aliases)) {
      if (alias.domainId !== domain.id) continue;
      rows.push({ key: `a-${account.id}-${index}`, local: alias.name, address: `${alias.name}@${domain.name}`, targets: [account.emailAddress], ref: { kind: "account", accountId: account.id, index } });
    }
  }
  for (const list of data.lists) {
    if (list.domainId !== domain.id) continue;
    rows.push({ key: `l-${list.id}`, local: list.name, address: list.emailAddress, targets: Object.keys(list.recipients).filter((r) => list.recipients[r]), ref: { kind: "list", listId: list.id } });
  }
  return rows.sort((a, b) => a.address.localeCompare(b.address));
}

function errorText(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

export function Directory({ mobile, tab, domainName }: { mobile: boolean; tab: "mailboxes" | "aliases"; domainName: string | null }) {
  const data = useAdminData();
  const me = useSession();
  const now = useNow(60_000);
  const [search, setSearch] = useState("");
  const [drawer, setDrawer] = useState<{ type: "mailbox"; account?: AdminAccount } | { type: "alias"; row?: AliasRow } | null>(null);
  const [password, setPassword] = useState<{ email: string; password: string; created: boolean } | null>(null);
  const [resetting, setResetting] = useState<AdminAccount | null>(null);
  const [deleting, setDeleting] = useState<AdminAccount | null>(null);
  const [deletingAlias, setDeletingAlias] = useState<AliasRow | null>(null);
  const [catchAll, setCatchAll] = useState(false);
  const domain = data.data?.domains.find((d) => d.name === domainName) ?? data.data?.domains[0];
  const report = useDnsReport(domain?.name);

  const mailboxes = useMemo(() => (data.data && domain ? data.data.accounts.filter((a) => a.domainId === domain.id) : []), [data.data, domain]);
  const aliases = useMemo(() => (data.data && domain ? domainAliases(data.data, domain) : []), [data.data, domain]);

  if (data.isPending) return <div aria-busy="true" style={{ flex: 1 }} />;
  if (data.isError) return <PageError error={data.error} onRetry={() => data.refetch()} />;
  if (!domain) {
    return (
      <div style={{ padding: 28, display: "flex", flexDirection: "column", gap: 12, alignItems: "flex-start" }}>
        <InfoNote>Na serwerze nie ma jeszcze domen.</InfoNote>
        <a className="btn btn-p" href={adminHash({ page: "new-domain" })}>
          Dodaj domenę
        </a>
      </div>
    );
  }

  const q = search.trim().toLowerCase();
  const shownMailboxes = q ? mailboxes.filter((a) => a.emailAddress.includes(q) || (a.description ?? "").toLowerCase().includes(q) || Object.values(a.aliases).some((al) => al.name.includes(q))) : mailboxes;
  const shownAliases = q ? aliases.filter((r) => r.address.includes(q) || r.targets.some((t) => t.includes(q))) : aliases;
  const failing = report.data?.records.some((r) => r.required && (r.status === "missing" || r.status === "mismatch" || r.status === "error"));
  const warn = report.data?.records.some((r) => r.required && r.status === "warn");
  const usedTotal = mailboxes.reduce((n, a) => n + (a.usedDiskQuota ?? 0), 0);
  const domainOf = (id: string) => data.data!.domains.find((d) => d.id === id)?.name ?? "";

  const tabs = (
    <div role="tablist" style={{ display: "flex", gap: mobile ? 0 : 4, borderBottom: "1px solid var(--border)" }}>
      {(["mailboxes", "aliases"] as const).map((t) => (
        <a
          key={t}
          role="tab"
          aria-selected={tab === t}
          href={adminHash({ page: "directory", tab: t, domain: domain.name })}
          style={{
            flex: mobile ? 1 : undefined,
            justifyContent: "center",
            display: "flex",
            alignItems: "center",
            gap: 8,
            padding: mobile ? "12px 0" : "10px 12px",
            fontWeight: tab === t ? 600 : 500,
            fontSize: 14,
            color: tab === t ? "var(--text)" : "var(--text-muted)",
            textDecoration: "none",
            borderBottom: `2px solid ${tab === t ? "var(--accent)" : "transparent"}`,
            marginBottom: -1,
          }}
        >
          {t === "mailboxes" ? "Skrzynki" : "Aliasy"}
          <span className="num" style={{ fontSize: 12, padding: "0 7px", borderRadius: 9999, background: "var(--fill)", color: "var(--text-muted)" }}>
            {t === "mailboxes" ? mailboxes.length : aliases.length + (domain.catchAllAddress ? 1 : 0)}
          </span>
        </a>
      ))}
    </div>
  );

  const domainPicker = (
    <label style={{ position: "relative", display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer", minWidth: 0 }}>
      <span className="sr-only">Domena</span>
      <span style={{ font: `600 ${mobile ? 20 : 22}px/30px var(--font-ui)` }} className="trunc">
        {domain.name}
      </span>
      {data.data!.domains.length > 1 && <Icon name="cdown" size={18} color="var(--text-muted)" />}
      {data.data!.domains.length > 1 && (
        <select
          value={domain.name}
          onChange={(e) => goAdmin({ page: "directory", tab, domain: e.target.value })}
          style={{ position: "absolute", inset: 0, opacity: 0, cursor: "pointer", fontSize: 16 }}
        >
          {data.data!.domains.map((d) => (
            <option key={d.id} value={d.name}>
              {d.name}
            </option>
          ))}
        </select>
      )}
    </label>
  );

  const dnsBadge = report.data && (
    <a
      href={adminHash({ page: "dns", domain: domain.name, setup: false })}
      className="lbl"
      style={{
        textDecoration: "none",
        fontSize: 12,
        padding: "2px 8px",
        borderRadius: 9999,
        background: failing ? "var(--danger-soft)" : warn ? "var(--warning-soft)" : "var(--success-soft)",
        color: failing ? "var(--danger-text)" : warn ? "var(--warning-text)" : "var(--success-text)",
      }}
    >
      <Icon name={failing ? "warn" : warn ? "alert" : "okc"} size={13} />
      {failing ? "DNS wymaga uwagi" : warn ? "DNS do poprawy" : "DNS poprawny"}
    </a>
  );

  const searchBox = (
    <div className="tf" style={{ width: mobile ? "100%" : 300, minHeight: mobile ? 40 : undefined }}>
      <Icon name="search" size={16} color="var(--text-muted)" />
      <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={tab === "mailboxes" ? "Szukaj skrzynki" : "Szukaj aliasu"} style={{ fontSize: mobile ? 16 : undefined }} />
      {search && (
        <button type="button" className="ib sm" aria-label="Wyczyść" onClick={() => setSearch("")}>
          <Icon name="x" size={14} />
        </button>
      )}
    </div>
  );

  const addLabel = tab === "mailboxes" ? "Nowa skrzynka" : "Nowy alias";
  const openAdd = () => setDrawer(tab === "mailboxes" ? { type: "mailbox" } : { type: "alias" });

  const mailboxMenu = (a: AdminAccount) => [
    { label: "Edytuj", onClick: () => setDrawer({ type: "mailbox", account: a }) },
    { label: "Ustaw nowe hasło", onClick: () => setResetting(a) },
    { label: a.emailAddress === me.email ? "Usuń (to Twoje konto)" : "Usuń skrzynkę", danger: true, disabled: a.emailAddress === me.email, onClick: () => setDeleting(a) },
  ];

  const aliasMenu = (r: AliasRow) => [
    { label: "Edytuj", onClick: () => setDrawer({ type: "alias", row: r }) },
    { label: "Usuń alias", danger: true, onClick: () => setDeletingAlias(r) },
  ];

  const aliasNames = (a: AdminAccount) =>
    Object.values(a.aliases)
      .map((al) => (al.domainId === domain.id ? `${al.name}@` : `${al.name}@${domainOf(al.domainId)}`))
      .join(", ");

  const catchAllRow = (
    <div style={{ display: "flex", alignItems: "center", gap: 12, padding: mobile ? "14px 16px" : "10px 16px", borderBottom: "1px solid var(--border)", background: "var(--surface-sunken)" }}>
      <span style={{ width: 32, height: 32, borderRadius: 9999, display: "grid", placeItems: "center", background: "var(--fill)", flex: "none" }}>
        <Icon name="mail" size={16} color="var(--text-muted)" />
      </span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: "block", fontWeight: 500 }}>Wszystkie inne adresy (catch-all)</span>
        <span className="hint trunc" style={{ display: "block" }}>
          {domain.catchAllAddress ? `*@${domain.name} → ${domain.catchAllAddress}` : "Wyłączony — poczta na nieistniejące adresy jest odrzucana"}
        </span>
      </span>
      <button type="button" className="btn btn-o" style={{ height: 30, fontSize: 13 }} onClick={() => setCatchAll(true)}>
        Zmień
      </button>
    </div>
  );

  let list;
  if (tab === "mailboxes") {
    if (!shownMailboxes.length) {
      list = <Empty text={q ? "Brak skrzynek pasujących do wyszukiwania." : "W tej domenie nie ma jeszcze skrzynek."} />;
    } else if (mobile) {
      list = shownMailboxes.map((a) => {
        const quota = a.quotas?.maxDiskQuota;
        const ratio = quota ? a.usedDiskQuota / quota : 0;
        const al = aliasNames(a);
        return (
          <button key={a.id} type="button" onClick={() => setDrawer({ type: "mailbox", account: a })} style={{ display: "flex", gap: 14, padding: "14px 16px", border: 0, borderBottom: "1px solid var(--border)", background: "transparent", font: "inherit", color: "inherit", textAlign: "left", width: "100%", cursor: "pointer" }}>
            <Avatar name={a.description} email={a.emailAddress} size={44} />
            <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 6 }}>
              <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span className="trunc" style={{ fontWeight: 600, fontSize: 16, flex: 1 }}>
                  {a.emailAddress}
                </span>
                {a.roles?.["@type"] === "Admin" && <AdminBadge />}
              </span>
              <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <span style={{ flex: 1, minWidth: 0, display: "flex" }}>
                  <UsageBar used={a.usedDiskQuota} quota={quota} width="100%" />
                </span>
                <span className="num" style={{ fontSize: 13, whiteSpace: "nowrap", color: ratio >= 0.9 ? "var(--danger-text)" : "var(--text-muted)", fontWeight: ratio >= 0.9 ? 600 : 400 }}>
                  {formatBytes(a.usedDiskQuota)}
                  {quota ? ` / ${formatBytes(quota)}` : ""}
                </span>
              </span>
              <span className="hint trunc" style={{ fontSize: 13 }}>
                {[a.description, al && `aliasy: ${al}`].filter(Boolean).join(" · ") || "—"}
              </span>
            </span>
          </button>
        );
      });
    } else {
      list = (
        <table className="tbl">
          <thead>
            <tr>
              <th>Skrzynka</th>
              <th>Wykorzystanie miejsca</th>
              <th>Aliasy</th>
              <th>Utworzono</th>
              <th style={{ width: 44 }} aria-label="Akcje" />
            </tr>
          </thead>
          <tbody>
            {shownMailboxes.map((a) => {
              const quota = a.quotas?.maxDiskQuota;
              const ratio = quota ? a.usedDiskQuota / quota : 0;
              return (
                <tr key={a.id} style={{ cursor: "pointer" }} onClick={() => setDrawer({ type: "mailbox", account: a })}>
                  <td style={{ height: 52 }}>
                    <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <Avatar name={a.description} email={a.emailAddress} size={30} />
                      <span style={{ minWidth: 0 }}>
                        <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <span style={{ fontWeight: 500 }}>{a.emailAddress}</span>
                          {a.roles?.["@type"] === "Admin" && <AdminBadge />}
                          {a["@type"] !== "User" && (
                            <span className="lbl" style={{ background: "var(--fill)", color: "var(--text-muted)" }}>
                              {a["@type"] === "Group" ? "Grupa" : "Zasób"}
                            </span>
                          )}
                        </span>
                        <span className="hint" style={{ display: "block" }}>
                          {a.description || "—"}
                        </span>
                      </span>
                    </span>
                  </td>
                  <td>
                    <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <UsageBar used={a.usedDiskQuota} quota={quota} width={110} />
                      <span className="num" style={{ fontSize: 13, whiteSpace: "nowrap" }}>
                        {formatBytes(a.usedDiskQuota)} {quota ? `/ ${formatBytes(quota)}` : <span className="hint">· bez limitu</span>}
                      </span>
                      {quota ? <span className="hint num">{Math.round(ratio * 100)}%</span> : null}
                      {ratio >= 0.9 && (
                        <span className="lbl" style={{ background: "var(--danger-soft)", color: "var(--danger-text)" }}>
                          <Icon name="alert" size={12} />
                          Prawie pełna
                        </span>
                      )}
                    </span>
                  </td>
                  <td className="hint" style={{ fontSize: 13, maxWidth: 220 }}>
                    <span className="trunc" style={{ display: "block" }}>
                      {aliasNames(a) || "—"}
                    </span>
                  </td>
                  <td className="hint" style={{ fontSize: 13, whiteSpace: "nowrap" }}>
                    {relativeTime(a.createdAt, now)}
                  </td>
                  <td onClick={(e) => e.stopPropagation()}>
                    <RowMenu items={mailboxMenu(a)} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      );
    }
  } else {
    const rows = shownAliases.map((r) => {
      const isList = r.ref.kind === "list";
      return mobile ? (
        <button key={r.key} type="button" onClick={() => setDrawer({ type: "alias", row: r })} style={{ display: "flex", flexDirection: "column", gap: 4, padding: "14px 16px", border: 0, borderBottom: "1px solid var(--border)", background: "transparent", font: "inherit", color: "inherit", textAlign: "left", width: "100%", cursor: "pointer" }}>
          <span style={{ display: "flex", gap: 8, alignItems: "center", width: "100%" }}>
            <span className="trunc" style={{ fontWeight: 600, fontSize: 16, flex: 1 }}>
              {r.address}
            </span>
            <span className="lbl" style={{ background: "var(--fill)", color: "var(--text-muted)" }}>
              {isList ? "Lista" : "Alias"}
            </span>
          </span>
          <span className="hint trunc" style={{ fontSize: 13, width: "100%" }}>
            → {r.targets.join(", ")}
          </span>
        </button>
      ) : (
        <tr key={r.key} style={{ cursor: "pointer" }} onClick={() => setDrawer({ type: "alias", row: r })}>
          <td style={{ fontWeight: 500 }}>{r.address}</td>
          <td>
            <span style={{ display: "flex", gap: 6, flexWrap: "wrap", padding: "6px 0" }}>
              {r.targets.map((t) => (
                <span key={t} className="chip" style={{ paddingLeft: 4, paddingRight: 10, fontSize: 12 }}>
                  <Avatar name={null} email={t} size={18} />
                  {t}
                </span>
              ))}
            </span>
          </td>
          <td className="hint" style={{ fontSize: 13, whiteSpace: "nowrap" }}>
            {isList ? `Lista dystrybucyjna · ${r.targets.length}` : "Alias skrzynki"}
          </td>
          <td onClick={(e) => e.stopPropagation()}>
            <RowMenu items={aliasMenu(r)} />
          </td>
        </tr>
      );
    });
    list = (
      <>
        {!q && catchAllRow}
        {!rows.length ? (
          <Empty text={q ? "Brak aliasów pasujących do wyszukiwania." : "W tej domenie nie ma jeszcze aliasów."} />
        ) : mobile ? (
          rows
        ) : (
          <table className="tbl">
            <thead>
              <tr>
                <th>Alias</th>
                <th>Dostarczane do</th>
                <th>Rodzaj</th>
                <th style={{ width: 44 }} aria-label="Akcje" />
              </tr>
            </thead>
            <tbody>{rows}</tbody>
          </table>
        )}
      </>
    );
  }

  const overlays = (
    <>
      {drawer?.type === "mailbox" && (
        <MailboxDrawer
          mobile={mobile}
          domain={domain}
          account={drawer.account}
          onClose={() => setDrawer(null)}
          onCreated={(email, pw) => {
            setDrawer(null);
            setPassword({ email, password: pw, created: true });
          }}
          onResetPassword={(a) => setResetting(a)}
          onDelete={(a) => setDeleting(a)}
        />
      )}
      {drawer?.type === "alias" && <AliasDrawer mobile={mobile} domain={domain} row={drawer.row} onClose={() => setDrawer(null)} onDelete={(r) => setDeletingAlias(r)} />}
      {password && <PasswordNotice email={password.email} password={password.password} created={password.created} onClose={() => setPassword(null)} />}
      {resetting && (
        <ResetPasswordDialog
          account={resetting}
          onClose={() => setResetting(null)}
          onDone={(pw) => {
            const email = resetting.emailAddress;
            setResetting(null);
            setDrawer(null);
            setPassword({ email, password: pw, created: false });
          }}
        />
      )}
      {deleting && (
        <DeleteMailboxDialog
          account={deleting}
          onClose={() => setDeleting(null)}
          onDone={() => {
            setDeleting(null);
            setDrawer(null);
          }}
        />
      )}
      {deletingAlias && (
        <DeleteAliasDialog
          row={deletingAlias}
          onClose={() => setDeletingAlias(null)}
          onDone={() => {
            setDeletingAlias(null);
            setDrawer(null);
          }}
        />
      )}
      {catchAll && <CatchAllDialog domain={domain} data={data.data!} onClose={() => setCatchAll(false)} />}
    </>
  );

  if (mobile) {
    return (
      <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
        <div style={{ padding: "12px 16px 0", display: "flex", flexDirection: "column", gap: 4, flex: "none" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
            {domainPicker}
            {dnsBadge}
          </div>
          <span className="hint" style={{ fontSize: 13 }}>
            {tab === "mailboxes"
              ? `${mailboxes.length} ${plural(mailboxes.length, "skrzynka", "skrzynki", "skrzynek")} · ${formatBytes(usedTotal)}`
              : `${aliases.length} ${plural(aliases.length, "alias", "aliasy", "aliasów")}`}
          </span>
        </div>
        <div className="scroll" style={{ flex: 1, minHeight: 0, paddingBottom: `calc(${SAFE_BOTTOM} + 96px)` }}>
          <div style={{ padding: "12px 16px" }}>{searchBox}</div>
          {list}
        </div>
        <button type="button" className="btn btn-p" onClick={openAdd} style={{ position: "fixed", right: 16, bottom: `calc(${SAFE_BOTTOM} + 16px)`, height: 56, borderRadius: 18, padding: "0 20px", fontSize: 16, boxShadow: "var(--e3)", zIndex: 10 }}>
          <Icon name="plus" size={20} />
          {addLabel}
        </button>
        {overlays}
      </div>
    );
  }

  return (
    <div style={{ padding: "24px 28px 32px", display: "flex", flexDirection: "column", gap: 18 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
        {domainPicker}
        {dnsBadge}
        <span style={{ flex: 1 }} />
        <span className="hint" style={{ fontSize: 13 }}>
          {formatBytes(usedTotal)} zajęte
        </span>
      </div>
      {tabs}
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        {searchBox}
        <span style={{ flex: 1 }} />
        <button type="button" className="btn btn-p" onClick={openAdd}>
          <Icon name="plus" size={16} />
          {addLabel}
        </button>
      </div>
      <div className="card" style={{ overflow: "visible" }}>
        {list}
      </div>
      {overlays}
    </div>
  );
}

function AdminBadge() {
  return (
    <span className="lbl" style={{ background: "var(--accent-soft)", color: "var(--accent-text)", fontSize: 12 }}>
      Administrator
    </span>
  );
}

function Empty({ text }: { text: string }) {
  return (
    <div className="hint" style={{ padding: "28px 16px", textAlign: "center", fontSize: 14 }}>
      {text}
    </div>
  );
}

function PasswordField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="tf" style={{ paddingRight: 4 }}>
      <input className="mono" value={value} onChange={(e) => onChange(e.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="new-password" style={{ fontSize: 14 }} />
      <button type="button" className="ib sm" aria-label="Wygeneruj nowe" title="Wygeneruj nowe" onClick={() => onChange(generatePassword())}>
        <Icon name="refresh" size={15} />
      </button>
      <CopyButton text={value} compact />
    </div>
  );
}

export function MailboxDrawer({
  mobile,
  domain,
  account,
  onClose,
  onCreated,
  onResetPassword,
  onDelete,
}: {
  mobile: boolean;
  domain: AdminDomain;
  account?: AdminAccount;
  onClose: () => void;
  onCreated: (email: string, password: string) => void;
  onResetPassword?: (a: AdminAccount) => void;
  onDelete?: (a: AdminAccount) => void;
}) {
  const data = useAdminData();
  const actions = useAdminActions();
  const me = useSession();
  const editing = !!account;
  const [local, setLocal] = useState("");
  const [name, setName] = useState(account?.description ?? "");
  const [password, setPassword] = useState(() => generatePassword());
  const [quota, setQuota] = useState<number | null>(account?.quotas?.maxDiskQuota ?? (editing ? null : 10 * 1024 ** 3));
  const ownAliases = account ? Object.values(account.aliases) : [];
  const [aliases, setAliases] = useState<string[]>(ownAliases.filter((a) => a.domainId === domain.id).map((a) => a.name));
  const [admin, setAdmin] = useState(account?.roles?.["@type"] === "Admin");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const address = `${local}@${domain.name}`;
  const localValid = isValidLocalPart(local);
  const taken = localValid && addressTaken(data.data, address);
  const originalAliases = new Set(ownAliases.filter((a) => a.domainId === domain.id).map((a) => a.name));
  const aliasOk = (v: string) => isValidLocalPart(v) && v !== local && (originalAliases.has(v) || !addressTaken(data.data, `${v}@${domain.name}`));
  const quotaOptions = QUOTA_OPTIONS.some((o) => o.value === quota) ? QUOTA_OPTIONS : [...QUOTA_OPTIONS, { label: formatBytes(quota ?? 0), value: quota }];
  const canSave = editing ? !busy : localValid && !taken && password.length >= 8 && !busy;
  const self = account?.emailAddress === me.email;

  const save = async () => {
    if (!canSave) return;
    setBusy(true);
    setError(null);
    const aliasList = [...ownAliases.filter((a) => a.domainId !== domain.id), ...aliases.map((a) => ({ name: a, domainId: domain.id }))];
    try {
      if (account) {
        await actions.updateMailbox(account.id, { description: name.trim(), quota, aliases: aliasList, admin: self ? undefined : admin });
        onClose();
      } else {
        await actions.createMailbox({ name: local, domainId: domain.id, description: name.trim(), password, quota, aliases: aliasList, admin });
        onCreated(address, password);
      }
    } catch (e) {
      setError(errorText(e, "Nie udało się zapisać skrzynki."));
      setBusy(false);
    }
  };

  return (
    <Drawer
      mobile={mobile}
      title={editing ? account.emailAddress : "Nowa skrzynka"}
      subtitle={editing ? `Utworzona ${new Date(account.createdAt).toLocaleDateString("pl-PL")}` : `w domenie ${domain.name}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-g" onClick={onClose}>
            Anuluj
          </button>
          <button type="button" className="btn btn-p" disabled={!canSave} onClick={save} style={mobile ? { height: 44, flex: 1 } : undefined}>
            {busy ? "Zapisywanie…" : editing ? "Zapisz zmiany" : "Utwórz skrzynkę"}
          </button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
        style={{ display: "contents" }}
      >
        {!editing && (
          <Field
            label="Adres"
            error={local && !localValid ? "Dozwolone: litery, cyfry, kropka, myślnik, podkreślnik." : taken ? "Ten adres jest już zajęty." : null}
            hint={
              localValid && !taken ? (
                <span style={{ color: "var(--success-text)", display: "inline-flex", alignItems: "center", gap: 4 }}>
                  <Icon name="check" size={12} />
                  Adres jest wolny
                </span>
              ) : undefined
            }
          >
            <AddressInput value={local} onChange={setLocal} domain={domain.name} invalid={(!!local && !localValid) || taken} large={mobile} />
          </Field>
        )}
        <Field label="Imię i nazwisko" hint="Widoczne jako nazwa nadawcy, można je zmienić później.">
          <div className="tf" style={{ minHeight: mobile ? 44 : undefined }}>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="np. Ola Nowak" style={{ fontSize: mobile ? 16 : undefined }} />
          </div>
        </Field>
        {!editing && (
          <Field label="Hasło tymczasowe" hint="Przekaż je osobiście. Po utworzeniu skrzynki zobaczysz je jeszcze raz razem z danymi do logowania.">
            <PasswordField value={password} onChange={setPassword} />
          </Field>
        )}
        <Field label="Limit miejsca" hint={editing ? `Zajęte: ${formatBytes(account.usedDiskQuota)}` : undefined}>
          <select className="tf" value={quota ?? ""} onChange={(e) => setQuota(e.target.value ? Number(e.target.value) : null)} style={{ maxWidth: mobile ? undefined : 220, minHeight: mobile ? 44 : undefined, fontSize: mobile ? 16 : undefined }}>
            {quotaOptions.map((o) => (
              <option key={o.label} value={o.value ?? ""}>
                {o.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Aliasy" hint={`Dodatkowe adresy @${domain.name}, które trafiają do tej skrzynki. Właściciel może też z nich wysyłać.`}>
          <ChipsInput values={aliases} onChange={setAliases} placeholder="Dodaj alias…" validate={aliasOk} format={(v) => `${v}@`} large={mobile} />
        </Field>
        {ownAliases.some((a) => a.domainId !== domain.id) && (
          <span className="hint">
            Aliasy w innych domenach:{" "}
            {ownAliases
              .filter((a) => a.domainId !== domain.id)
              .map((a) => `${a.name}@${data.data?.domains.find((d) => d.id === a.domainId)?.name ?? "?"}`)
              .join(", ")}
          </span>
        )}
        <label style={{ display: "flex", gap: 10, alignItems: "flex-start", cursor: self ? "default" : "pointer", opacity: self ? 0.6 : 1 }}>
          <input type="checkbox" className="cb" checked={admin} disabled={self} onChange={(e) => setAdmin(e.target.checked)} style={{ marginTop: 2 }} />
          <span>
            <span style={{ display: "block" }}>Administrator serwera</span>
            <span className="hint">{self ? "Nie możesz odebrać uprawnień samemu sobie." : "Pełny dostęp do tego panelu: domeny, skrzynki i aliasy."}</span>
          </span>
        </label>
        {error && <ErrorNote>{error}</ErrorNote>}
        {editing && (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", paddingTop: 8, borderTop: "1px solid var(--border)" }}>
            <button type="button" className="btn btn-o" onClick={() => onResetPassword?.(account)}>
              <Icon name="key" size={16} />
              Ustaw nowe hasło
            </button>
            <span style={{ flex: 1 }} />
            {!self && (
              <button type="button" className="btn btn-g" style={{ color: "var(--danger-text)" }} onClick={() => onDelete?.(account)}>
                <Icon name="trash" size={16} />
                Usuń skrzynkę
              </button>
            )}
          </div>
        )}
      </form>
    </Drawer>
  );
}

export function PasswordNotice({ email, password, created = true, onClose }: { email: string; password: string; created?: boolean; onClose: () => void }) {
  const server = useServerName();
  const text = `Adres: ${email}\nHasło: ${password}\nPoczta w przeglądarce: ${window.location.origin}\nIMAP: ${server}, port 993 (SSL)\nSMTP: ${server}, port 465 (SSL)`;
  return (
    <Dialog
      title={created ? "Skrzynka utworzona" : "Hasło zmienione"}
      onClose={onClose}
      footer={
        <>
          <CopyButton text={text} label="Kopiuj wszystko" />
          <button type="button" className="btn btn-p" onClick={onClose}>
            Gotowe
          </button>
        </>
      }
    >
      <p style={{ margin: 0 }}>Przekaż te dane właścicielowi skrzynki. Hasła nie da się później odczytać, można tylko ustawić nowe.</p>
      <div className="card" style={{ padding: 14, display: "flex", flexDirection: "column", gap: 10, background: "var(--surface-sunken)" }}>
        {[
          ["Adres", email],
          ["Hasło", password],
        ].map(([label, value]) => (
          <div key={label} style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span className="hint" style={{ width: 52, flex: "none" }}>
              {label}
            </span>
            <span className="mono" style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere", fontSize: 13.5, fontWeight: 500 }}>
              {value}
            </span>
            <CopyButton text={value!} compact />
          </div>
        ))}
      </div>
      <span className="hint" style={{ fontSize: 13 }}>
        Logowanie: {window.location.host} w przeglądarce lub w programie pocztowym — IMAP {server}:993, SMTP {server}:465.
      </span>
    </Dialog>
  );
}

function ResetPasswordDialog({ account, onClose, onDone }: { account: AdminAccount; onClose: () => void; onDone: (password: string) => void }) {
  const actions = useAdminActions();
  const [password, setPassword] = useState(() => generatePassword());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await actions.resetPassword(account.id, password);
      onDone(password);
    } catch (e) {
      setError(errorText(e, "Nie udało się zmienić hasła."));
      setBusy(false);
    }
  };
  return (
    <Dialog
      title={`Nowe hasło dla ${account.emailAddress}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-g" onClick={onClose}>
            Anuluj
          </button>
          <button type="button" className="btn btn-p" disabled={busy || password.length < 8} onClick={submit}>
            {busy ? "Zapisywanie…" : "Ustaw hasło"}
          </button>
        </>
      }
    >
      <p style={{ margin: 0 }}>Obecne hasło przestanie działać. Programy pocztowe na telefonie i komputerze trzeba będzie zalogować ponownie.</p>
      <Field label="Nowe hasło" hint="Minimum 8 znaków. Serwer odrzuca hasła zbyt łatwe do odgadnięcia.">
        <PasswordField value={password} onChange={setPassword} />
      </Field>
      {error && <ErrorNote>{error}</ErrorNote>}
    </Dialog>
  );
}

function DeleteMailboxDialog({ account, onClose, onDone }: { account: AdminAccount; onClose: () => void; onDone: () => void }) {
  const actions = useAdminActions();
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const aliasCount = Object.keys(account.aliases).length;
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await actions.deleteMailbox(account.id);
      onDone();
    } catch (e) {
      setError(errorText(e, "Nie udało się usunąć skrzynki."));
      setBusy(false);
    }
  };
  return (
    <Dialog
      title="Usunąć skrzynkę?"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-g" onClick={onClose}>
            Anuluj
          </button>
          <button type="button" className="btn btn-d" disabled={typed.toLowerCase() !== account.emailAddress.toLowerCase() || busy} onClick={submit}>
            Usuń na zawsze
          </button>
        </>
      }
    >
      <p style={{ margin: 0 }}>
        Skrzynka <strong>{account.emailAddress}</strong> zostanie usunięta razem z całą pocztą ({formatBytes(account.usedDiskQuota)}){aliasCount ? ` i ${aliasCount} ${plural(aliasCount, "aliasem", "aliasami", "aliasami")}` : ""}. Tego nie da się cofnąć.
      </p>
      <Field label="Wpisz adres skrzynki, aby potwierdzić">
        <div className="tf">
          <input value={typed} onChange={(e) => setTyped(e.target.value.trim())} autoCapitalize="none" spellCheck={false} placeholder={account.emailAddress} />
        </div>
      </Field>
      {error && <ErrorNote>{error}</ErrorNote>}
    </Dialog>
  );
}

function AliasDrawer({ mobile, domain, row, onClose, onDelete }: { mobile: boolean; domain: AdminDomain; row?: AliasRow; onClose: () => void; onDelete: (r: AliasRow) => void }) {
  const data = useAdminData();
  const actions = useAdminActions();
  const [local, setLocal] = useState(row?.local ?? "");
  const [targets, setTargets] = useState<string[]>(row?.targets ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const address = `${local}@${domain.name}`;
  const localValid = isValidLocalPart(local);
  const taken = localValid && address.toLowerCase() !== row?.address.toLowerCase() && addressTaken(data.data, address);
  const accounts = (data.data?.accounts ?? []).filter((a) => a["@type"] === "User");
  const localTarget = targets.length === 1 ? accounts.find((a) => a.emailAddress.toLowerCase() === targets[0]) : undefined;
  const selfLoop = targets.includes(address.toLowerCase());
  const canSave = localValid && !taken && targets.length > 0 && !selfLoop && !busy;
  const suggestions = accounts.map((a) => ({ value: a.emailAddress.toLowerCase(), hint: a.description ?? undefined }));

  const save = async () => {
    if (!canSave) return;
    setBusy(true);
    setError(null);
    try {
      const input = { name: local, domainId: domain.id, recipients: targets };
      if (row) await actions.updateAlias(row.ref, input);
      else await actions.createAlias(input);
      onClose();
    } catch (e) {
      setError(errorText(e, "Nie udało się zapisać aliasu."));
      setBusy(false);
    }
  };

  return (
    <Drawer
      mobile={mobile}
      title={row ? row.address : "Nowy alias"}
      subtitle={`w domenie ${domain.name}`}
      onClose={onClose}
      footer={
        <>
          {row && (
            <button type="button" className="btn btn-g" style={{ color: "var(--danger-text)", marginRight: "auto" }} onClick={() => onDelete(row)}>
              <Icon name="trash" size={16} />
              Usuń
            </button>
          )}
          <button type="button" className="btn btn-g" onClick={onClose}>
            Anuluj
          </button>
          <button type="button" className="btn btn-p" disabled={!canSave} onClick={save} style={mobile ? { height: 44 } : undefined}>
            {busy ? "Zapisywanie…" : row ? "Zapisz" : "Utwórz alias"}
          </button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
        style={{ display: "contents" }}
      >
        <Field label="Adres aliasu" error={local && !localValid ? "Dozwolone: litery, cyfry, kropka, myślnik, podkreślnik." : taken ? "Ten adres jest już zajęty." : null}>
          <AddressInput value={local} onChange={setLocal} domain={domain.name} invalid={(!!local && !localValid) || taken} large={mobile} />
        </Field>
        <Field label="Dostarczaj do" error={selfLoop ? "Alias nie może przekazywać poczty sam do siebie." : null} hint="Wybierz skrzynki z listy albo wpisz dowolny adres, także spoza serwera. Kilka adresów oddziel przecinkiem.">
          <ChipsInput values={targets} onChange={setTargets} placeholder="Skrzynka lub adres e-mail" suggestions={suggestions} validate={isValidEmail} large={mobile} />
        </Field>
        {targets.length > 0 &&
          (localTarget ? (
            <InfoNote>
              Alias skrzynki {localTarget.emailAddress}: poczta trafia prosto do niej, bez osobnego miejsca. Właściciel może też wysyłać jako {address} (Ustawienia → Adresy nadawcy).
            </InfoNote>
          ) : (
            <InfoNote>
              Lista dystrybucyjna: każda wiadomość trafia do {targets.length === 1 ? "wskazanego adresu" : `wszystkich ${targets.length} odbiorców`}. Z adresu listy nie można wysyłać poczty.
            </InfoNote>
          ))}
        {error && <ErrorNote>{error}</ErrorNote>}
      </form>
    </Drawer>
  );
}

function DeleteAliasDialog({ row, onClose, onDone }: { row: AliasRow; onClose: () => void; onDone: () => void }) {
  const actions = useAdminActions();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await actions.deleteAlias(row.ref);
      onDone();
    } catch (e) {
      setError(errorText(e, "Nie udało się usunąć aliasu."));
      setBusy(false);
    }
  };
  return (
    <Dialog
      title={`Usunąć alias ${row.address}?`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-g" onClick={onClose}>
            Anuluj
          </button>
          <button type="button" className="btn btn-d" disabled={busy} onClick={submit}>
            Usuń alias
          </button>
        </>
      }
    >
      <p style={{ margin: 0 }}>Wiadomości wysłane na ten adres przestaną być dostarczane do: {row.targets.join(", ")}. Poczta już odebrana zostaje w skrzynkach.</p>
      {error && <ErrorNote>{error}</ErrorNote>}
    </Dialog>
  );
}

function CatchAllDialog({ domain, data, onClose }: { domain: AdminDomain; data: AdminData; onClose: () => void }) {
  const actions = useAdminActions();
  const [enabled, setEnabled] = useState(!!domain.catchAllAddress);
  const [target, setTarget] = useState(domain.catchAllAddress ?? data.accounts.find((a) => a.domainId === domain.id && a["@type"] === "User")?.emailAddress ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const accounts = data.accounts.filter((a) => a["@type"] === "User");
  const valid = !enabled || isValidEmail(target);
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await actions.setCatchAll(domain.id, enabled ? target.trim().toLowerCase() : null);
      onClose();
    } catch (e) {
      setError(errorText(e, "Nie udało się zapisać."));
      setBusy(false);
    }
  };
  return (
    <Dialog
      title={`Catch-all dla ${domain.name}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-g" onClick={onClose}>
            Anuluj
          </button>
          <button type="button" className="btn btn-p" disabled={!valid || busy} onClick={submit}>
            Zapisz
          </button>
        </>
      }
    >
      <p style={{ margin: 0 }}>Co zrobić z pocztą na adresy, które nie istnieją w domenie (np. cokolwiek@{domain.name})?</p>
      <label style={{ display: "flex", gap: 10, alignItems: "center", cursor: "pointer" }}>
        <input type="radio" className="rd" name="catchall" checked={!enabled} onChange={() => setEnabled(false)} />
        Odrzucaj — nadawca dostanie informację o błędzie
      </label>
      <label style={{ display: "flex", gap: 10, alignItems: "center", cursor: "pointer" }}>
        <input type="radio" className="rd" name="catchall" checked={enabled} onChange={() => setEnabled(true)} />
        Przekazuj do skrzynki
      </label>
      {enabled && (
        <select className="tf" value={accounts.some((a) => a.emailAddress === target) ? target : ""} onChange={(e) => setTarget(e.target.value)} style={{ marginLeft: 26 }}>
          {!accounts.some((a) => a.emailAddress === target) && <option value="">Wybierz skrzynkę</option>}
          {accounts.map((a) => (
            <option key={a.id} value={a.emailAddress}>
              {a.emailAddress}
              {a.description ? ` — ${a.description}` : ""}
            </option>
          ))}
        </select>
      )}
      {enabled && <span className="hint">Catch-all przyciąga dużo spamu wysyłanego na losowe adresy. Dobrze, żeby trafiał do osobnej skrzynki.</span>}
      {error && <ErrorNote>{error}</ErrorNote>}
    </Dialog>
  );
}
