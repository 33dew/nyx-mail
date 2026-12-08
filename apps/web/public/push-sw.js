self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }
  event.waitUntil(
    self.registration.showNotification(data.title || "Nyx Mail", {
      body: data.body || "",
      tag: data.tag ? `${data.account || ""}:${data.tag}` : undefined,
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      data: { url: data.url || "/", account: data.account || null },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const { url = "/", account = null } = event.notification.data || {};
  const target = new URL(url, self.location.origin);
  if (account) target.searchParams.set("account", account);
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of windows) {
        if (new URL(client.url).origin === self.location.origin) {
          await client.focus();
          client.postMessage({ type: "nyx:open", url: target.pathname + target.hash, account });
          return;
        }
      }
      await self.clients.openWindow(target.href);
    })(),
  );
});
