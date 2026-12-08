import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { api, setActiveAccount } from "./api.ts";
import { navigate } from "./router.ts";

export function useAccounts() {
  return useQuery({ queryKey: ["accounts"], queryFn: async () => (await api.accounts()).accounts, staleTime: 60_000 });
}

export function switchAccount(client: QueryClient, email: string) {
  setActiveAccount(email);
  client.clear();
  navigate({ view: "mailbox", mailbox: "inbox", thread: null });
  void client.invalidateQueries({ queryKey: ["me"] });
}

export async function logout(client: QueryClient, all = false) {
  const result = await api.logout(all).catch(() => ({ remaining: 0 }));
  setActiveAccount(null);
  client.clear();
  navigate({ view: "mailbox", mailbox: "inbox", thread: null });
  if (result.remaining > 0) void client.invalidateQueries({ queryKey: ["me"] });
  else client.setQueryData(["me"], null);
}

export function requestAddAccount() {
  window.dispatchEvent(new Event("nyx:add-account"));
}

export function useAccountActions() {
  const client = useQueryClient();
  return {
    switchTo: (email: string) => switchAccount(client, email),
    logout: (all = false) => logout(client, all),
    add: requestAddAccount,
  };
}
