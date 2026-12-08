import type { CSSProperties } from "react";
import paths from "./icon-paths.json";

export type IconName = keyof typeof paths;

interface IconProps {
  name: IconName;
  size?: number;
  color?: string;
  fill?: string;
  strokeWidth?: number;
  className?: string;
  style?: CSSProperties;
}

export function Icon({ name, size = 16, color = "currentColor", fill = "none", strokeWidth = 2, className, style }: IconProps) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={fill}
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ flex: "none", ...style }}
      dangerouslySetInnerHTML={{ __html: paths[name] }}
    />
  );
}

export function Star({ on, size = 16 }: { on: boolean; size?: number }) {
  return on ? <Icon name="star" size={size} color="var(--star)" fill="var(--star)" /> : <Icon name="star" size={size} color="var(--text-muted)" />;
}

export function Logo({ size = 30, word = true, wordSize = 17 }: { size?: number; word?: boolean; wordSize?: number }) {
  const mark = (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" style={{ flex: "none" }}>
      <rect width="32" height="32" rx="8" fill="var(--accent)" />
      <path d="M15.2 7.5a6.6 6.6 0 0 0 9.3 9.3A9.4 9.4 0 1 1 15.2 7.5Z" fill="#FFFFFF" />
      <path d="M23 6.2l.75 1.75 1.75.75-1.75.75L23 11.2l-.75-1.75-1.75-.75 1.75-.75z" fill="#FFFFFF" />
    </svg>
  );
  if (!word) return mark;
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
      {mark}
      <span style={{ font: `600 ${wordSize}px/24px var(--font-ui)`, letterSpacing: "-0.01em", color: "var(--text)" }}>
        Nyx <span style={{ color: "var(--text-muted)", fontWeight: 500 }}>Mail</span>
      </span>
    </span>
  );
}

export function Kbd({ children, inverted = false, title }: { children: string; inverted?: boolean; title?: string }) {
  return (
    <span className={inverted ? "kbd inv" : "kbd"} title={title}>
      {children}
    </span>
  );
}
