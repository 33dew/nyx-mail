import { useEffect, useState } from "react";

export type Route =
  | { view: "mailbox"; mailbox: string; thread: string | null }
  | { view: "starred"; thread: string | null }
  | { view: "search"; query: string; thread: string | null };

export function parseRoute(hash: string): Route {
  const parts = hash.replace(/^#\/?/, "").split("/").map(decodeURIComponent);
  const threadIndex = parts.indexOf("t");
  const thread = threadIndex >= 0 ? (parts[threadIndex + 1] ?? null) : null;
  if (parts[0] === "starred") return { view: "starred", thread };
  if (parts[0] === "search" && parts[1]) return { view: "search", query: parts[1], thread };
  if (parts[0] === "m" && parts[1]) return { view: "mailbox", mailbox: parts[1], thread };
  return { view: "mailbox", mailbox: "inbox", thread };
}

export function routeHash(route: Route): string {
  const base =
    route.view === "starred"
      ? "#/starred"
      : route.view === "search"
        ? `#/search/${encodeURIComponent(route.query)}`
        : `#/m/${encodeURIComponent(route.mailbox)}`;
  return route.thread ? `${base}/t/${encodeURIComponent(route.thread)}` : base;
}

export function navigate(route: Route): void {
  const hash = routeHash(route);
  if (window.location.hash !== hash) window.location.hash = hash;
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseRoute(window.location.hash));
  useEffect(() => {
    const onChange = () => setRoute(parseRoute(window.location.hash));
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return route;
}
