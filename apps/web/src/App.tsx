import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, activeAccount, api, setActiveAccount } from "./api.ts";
import { switchAccount } from "./accounts.ts";
import { Login } from "./Login.tsx";
import { Mail } from "./Mail.tsx";
import { Admin, isAdminHash } from "./Admin.tsx";
import { SessionProvider } from "./session.tsx";
import { useTheme } from "./theme.ts";

function takeAccountFromUrl() {
  const url = new URL(window.location.href);
  const account = url.searchParams.get("account");
  if (!account) return;
  setActiveAccount(account.toLowerCase());
  url.searchParams.delete("account");
  window.history.replaceState(null, "", url.pathname + url.search + url.hash);
}

takeAccountFromUrl();

export function App() {
  const theme = useTheme();
  const client = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [adminView, setAdminView] = useState(() => isAdminHash(window.location.hash));

  useEffect(() => {
    const onHash = () => setAdminView(isAdminHash(window.location.hash));
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  const me = useQuery({
    queryKey: ["me"],
    queryFn: api.me,
    retry: (count, error) => !(error instanceof ApiError && error.status === 401) && count < 2,
    staleTime: Infinity,
  });

  useEffect(() => {
    if (me.data && activeAccount() !== me.data.email) setActiveAccount(me.data.email);
  }, [me.data]);

  useEffect(() => {
    const onUnauthorized = () => client.setQueryData(["me"], null);
    const onAdd = () => setAdding(true);
    window.addEventListener("nyx:unauthorized", onUnauthorized);
    window.addEventListener("nyx:add-account", onAdd);
    return () => {
      window.removeEventListener("nyx:unauthorized", onUnauthorized);
      window.removeEventListener("nyx:add-account", onAdd);
    };
  }, [client]);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const onMessage = (event: MessageEvent<{ type?: string; url?: string; account?: string }>) => {
      if (event.data?.type !== "nyx:open") return;
      const { url, account } = event.data;
      if (account && account !== activeAccount()) switchAccount(client, account);
      if (url) window.location.hash = new URL(url, window.location.origin).hash;
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, [client]);

  let content;
  if (me.isPending) {
    content = <div style={{ height: "100%", display: "grid", placeItems: "center" }} aria-busy="true" />;
  } else if (me.data) {
    content = (
      <SessionProvider me={me.data}>
        {adminView ? <Admin key={`admin:${me.data.email}`} /> : <Mail key={me.data.email} />}
      </SessionProvider>
    );
  } else {
    content = (
      <Login
        onLoggedIn={(email) => {
          setActiveAccount(email);
          void client.invalidateQueries({ queryKey: ["me"] });
        }}
      />
    );
  }

  return (
    <div className={`tsr nyx app-root ${theme} d-default`}>
      {content}
      {adding && me.data && (
        <Login
          onCancel={() => setAdding(false)}
          onLoggedIn={(email) => {
            setAdding(false);
            switchAccount(client, email);
          }}
        />
      )}
    </div>
  );
}
