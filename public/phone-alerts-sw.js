// Phone alerts only. It keeps no pages and no data on the phone, and the
// alert it receives is empty: this fixed line is all that is ever shown.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  event.waitUntil(
    self.registration.showNotification("EdgeConnect", {
      body: "You have something new. Open the app to see it.",
      icon: "/brand/edgeconnect/app-192.png",
      tag: "edgeconnect-new",
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (windows) => {
      const open = windows[0];
      if (open) {
        await open.focus();
        return open.navigate("/notifications").catch(() => undefined);
      }
      return self.clients.openWindow("/notifications");
    }),
  );
});
