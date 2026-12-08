import { useEffect, useRef } from "react";
import { Icon, Kbd } from "./icons.tsx";

const GROUPS: { title: string; items: [string[], string][] }[] = [
  {
    title: "Nawigacja",
    items: [
      [["j"], "Następny wątek"],
      [["k"], "Poprzedni wątek"],
      [["o"], "Otwórz wątek"],
      [["u"], "Wróć do listy"],
      [["/"], "Szukaj"],
      [["?"], "Pokaż skróty"],
    ],
  },
  {
    title: "Akcje",
    items: [
      [["e"], "Archiwizuj"],
      [["#"], "Usuń"],
      [["s"], "Gwiazdka"],
      [["x"], "Zaznacz wątek"],
      [["Shift", "I"], "Oznacz jako przeczytane"],
      [["Shift", "U"], "Oznacz jako nieprzeczytane"],
      [["Esc"], "Odznacz / zamknij"],
    ],
  },
];

export function Shortcuts({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="Skróty klawiszowe"
        className="menu"
        style={{ position: "absolute", top: "50%", left: "50%", transform: "translate(-50%,-50%)", width: "min(640px, calc(100% - 32px))", zIndex: 50, padding: 24, borderRadius: 14, boxShadow: "var(--e3)", gap: 16 }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <h2 style={{ font: "600 18px/26px var(--font-ui)" }}>Skróty klawiszowe</h2>
          <button type="button" className="ib" aria-label="Zamknij" onClick={onClose}>
            <Icon name="x" size={18} />
          </button>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 24 }}>
          {GROUPS.map((g) => (
            <div key={g.title} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <span className="th">{g.title}</span>
              {g.items.map(([keys, label]) => (
                <div key={label} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 13 }}>
                  <span>{label}</span>
                  <span style={{ display: "flex", gap: 4 }}>
                    {keys.map((k) => (
                      <Kbd key={k}>{k}</Kbd>
                    ))}
                  </span>
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
