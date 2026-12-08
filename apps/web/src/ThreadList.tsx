import { Icon, Kbd, Star } from "./icons.tsx";
import { Label } from "./Avatar.tsx";
import { colorFor, listDate } from "./format.ts";
import type { Mailbox, ThreadRow } from "./mail.ts";

interface ListProps {
  rows: ThreadRow[];
  labels: Mailbox[];
  focused: number;
  selected: Set<string>;
  activeThread: string | null;
  compact: boolean;
  onOpen: (row: ThreadRow) => void;
  onFocus: (index: number) => void;
  onToggleSelect: (row: ThreadRow) => void;
  onStar: (row: ThreadRow) => void;
  onArchive: (row: ThreadRow) => void;
  onTrash: (row: ThreadRow) => void;
  onToggleSeen: (row: ThreadRow) => void;
}

function rowLabels(row: ThreadRow, labels: Mailbox[]) {
  return labels.filter((l) => row.email.mailboxIds[l.id]);
}

export function ThreadList(props: ListProps) {
  return props.compact ? <SplitList {...props} /> : <WideList {...props} />;
}

function WideList({ rows, labels, focused, selected, onOpen, onFocus, onToggleSelect, onStar, onArchive, onTrash, onToggleSeen }: ListProps) {
  return (
    <div role="list" aria-label="Wątki">
      {rows.map((row, i) => {
        const cls = ["trow", row.unread && "u", focused === i && "kf", selected.has(row.threadId) && "sel"].filter(Boolean).join(" ");
        const subject = row.email.subject || "(bez tematu)";
        return (
          <div key={row.threadId} role="listitem" className={cls} data-index={i} onClick={() => onOpen(row)} onMouseEnter={() => onFocus(i)}>
            <input
              type="checkbox"
              className="cb"
              aria-label={`Zaznacz wątek: ${subject}`}
              checked={selected.has(row.threadId)}
              onClick={(e) => e.stopPropagation()}
              onChange={() => onToggleSelect(row)}
              style={{ margin: "0 6px 0 4px" }}
            />
            <button
              type="button"
              className="ib sm"
              aria-label={row.flagged ? "Usuń gwiazdkę" : "Oznacz gwiazdką"}
              aria-pressed={row.flagged}
              onClick={(e) => {
                e.stopPropagation();
                onStar(row);
              }}
            >
              <Star on={row.flagged} size={17} />
            </button>
            <a
              href="#"
              className="tm"
              onClick={(e) => e.preventDefault()}
              aria-label={`${row.unread ? "Nieprzeczytana. " : ""}${row.participants.join(", ")}: ${subject}`}
            >
              <span className="snd">
                {row.unread ? <span className="dot" style={{ background: "var(--unread)" }} aria-hidden="true" /> : <span style={{ width: 8, flex: "none" }} />}
                <span className="trunc">{row.participants.join(", ")}</span>
                {row.count > 1 && (
                  <span className="num" style={{ color: "var(--text-muted)", fontWeight: 400, fontSize: 12 }}>
                    {row.count}
                  </span>
                )}
              </span>
              <span className="trunc" style={{ flex: 1 }}>
                {rowLabels(row, labels).map((l) => (
                  <span key={l.id}>
                    <Label name={l.name} color={colorFor(l.name)} />{" "}
                  </span>
                ))}
                <span className="subj">{subject}</span>
                {row.email.preview && <span className="snip"> — {row.email.preview}</span>}
              </span>
            </a>
            <span className="row-meta">
              {row.email.hasAttachment && <Icon name="clip" size={15} color="var(--text-muted)" />}
              <span className="date num">{listDate(row.email.receivedAt)}</span>
            </span>
            <span className="row-actions">
              <RowAction icon="archive" label="Archiwizuj (e)" onClick={() => onArchive(row)} />
              <RowAction icon="trash" label="Usuń (#)" onClick={() => onTrash(row)} />
              <RowAction
                icon={row.unread ? "mailopen" : "mail"}
                label={row.unread ? "Oznacz jako przeczytane" : "Oznacz jako nieprzeczytane"}
                onClick={() => onToggleSeen(row)}
              />
            </span>
          </div>
        );
      })}
    </div>
  );
}

function RowAction({ icon, label, onClick }: { icon: "archive" | "trash" | "mailopen" | "mail"; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      className="ib"
      aria-label={label}
      title={label}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
    >
      <Icon name={icon} size={18} />
    </button>
  );
}

function SplitList({ rows, labels, focused, activeThread, onOpen, onFocus }: ListProps) {
  return (
    <div role="list" aria-label="Wątki">
      {rows.map((row, i) => {
        const weight = row.unread ? 600 : 400;
        const cls = ["split-row", row.unread && "u", activeThread === row.threadId && "active", focused === i && activeThread !== row.threadId && "kf"]
          .filter(Boolean)
          .join(" ");
        return (
          <div key={row.threadId} role="listitem" className={cls} data-index={i} aria-current={activeThread === row.threadId ? "true" : undefined} onClick={() => onOpen(row)} onMouseEnter={() => onFocus(i)}>
            <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
              {row.unread && <span className="dot" style={{ background: "var(--unread)" }} />}
              <span className="trunc" style={{ flex: 1, fontWeight: weight }}>
                {row.participants.join(", ")}
                {row.count > 1 && <span style={{ color: "var(--text-muted)", fontWeight: 400, fontSize: 12 }}> {row.count}</span>}
              </span>
              {row.email.hasAttachment && <Icon name="clip" size={14} color="var(--text-muted)" />}
              <span className="num" style={{ fontSize: 12, color: row.unread ? "var(--text)" : "var(--text-muted)", fontWeight: weight }}>
                {listDate(row.email.receivedAt)}
              </span>
            </span>
            <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span className="trunc" style={{ flex: 1, fontWeight: weight }}>
                {row.email.subject || "(bez tematu)"}
              </span>
              {row.flagged && <Star on size={14} />}
            </span>
            <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span className="trunc" style={{ flex: 1, color: "var(--text-muted)" }}>
                {row.email.preview}
              </span>
              {rowLabels(row, labels).map((l) => (
                <Label key={l.id} name={l.name} color={colorFor(l.name)} />
              ))}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export function SkeletonRows({ count = 16 }: { count?: number }) {
  const widths = [
    [120, 62],
    [150, 48],
    [96, 70],
    [132, 55],
    [110, 66],
    [140, 42],
    [104, 58],
    [126, 64],
  ] as const;
  return (
    <div aria-busy="true">
      <span className="sr-only">Wczytywanie wiadomości…</span>
      {Array.from({ length: count }, (_, k) => {
        const [a, b] = widths[k % widths.length]!;
        return (
          <div key={k} className="trow" style={{ background: "var(--surface)" }} aria-hidden="true">
            <span className="skel" style={{ width: 16, height: 16, margin: "0 6px 0 4px" }} />
            <span className="skel" style={{ width: 16, height: 16, margin: "0 8px" }} />
            <span style={{ width: 188, flex: "none", display: "flex", paddingLeft: 16 }}>
              <span className="skel" style={{ width: a, height: 10 }} />
            </span>
            <span style={{ flex: 1, display: "flex", gap: 10 }}>
              <span className="skel" style={{ width: `${b}%`, height: 10 }} />
            </span>
            <span className="skel" style={{ width: 40, height: 10, marginLeft: 24 }} />
          </div>
        );
      })}
    </div>
  );
}

export function HintFooter() {
  const item = (keys: string[], text: string) => (
    <span style={{ display: "flex", gap: 6, alignItems: "center" }}>
      {keys.map((k) => (
        <Kbd key={k}>{k}</Kbd>
      ))}
      {text}
    </span>
  );
  return (
    <div style={{ height: 36, flex: "none", borderTop: "1px solid var(--border)", display: "flex", alignItems: "center", gap: 18, padding: "0 16px", fontSize: 12, color: "var(--text-muted)", background: "var(--surface)" }}>
      {item(["j", "k"], "następny / poprzedni")}
      {item(["o"], "otwórz")}
      {item(["e"], "archiwizuj")}
      {item(["#"], "usuń")}
      {item(["x"], "zaznacz")}
      <span style={{ flex: 1 }} />
      {item(["?"], "wszystkie skróty")}
    </div>
  );
}
