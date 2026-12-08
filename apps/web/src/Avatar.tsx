import { colorFor, initials } from "./format.ts";

export function Avatar({ name, email, size = 32 }: { name: string | null | undefined; email: string; size?: number }) {
  const color = colorFor(email);
  return (
    <span
      className="av"
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        background: `var(--l${color}-bg)`,
        color: `var(--l${color}-fg)`,
        fontSize: Math.max(10, Math.round(size * 0.38)),
        lineHeight: 1,
      }}
    >
      {initials(name || email)}
    </span>
  );
}

export function Label({ name, color }: { name: string; color: string }) {
  return (
    <span className="lbl" style={{ background: `var(--l${color}-bg)`, color: `var(--l${color}-fg)` }}>
      {name}
    </span>
  );
}
