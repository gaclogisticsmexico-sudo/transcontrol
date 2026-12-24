/* Service worker de TransControl: hace que se pueda instalar como app (18-dic-2026) y recibe los avisos
   que manda el bot (22-dic-2026, bot/avisos_app.py). No guarda nada en caché: siempre se ve lo más nuevo. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", () => {});

self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data.json(); } catch { /* aviso sin datos: se enseña el genérico */ }
  e.waitUntil(Promise.all([
    self.registration.showNotification(d.titulo || "TransControl", { body: d.cuerpo || "", icon: "/icon-192.png", badge: "/icon-192.png", lang: "es-MX", data: { ir: d.ir || "avisos" } }),
    self.clients.matchAll({ type: "window" }).then((l) => l.forEach((c) => c.postMessage({ tipo: "llego" }))),
  ]));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const ir = String((e.notification.data || {}).ir || "avisos");
  // Se deja escrito a dónde va: en el iPhone el mensaje se pierde si la app estaba dormida
  const nota = caches.open("ir").then((c) => c.put("/__ir", new Response(JSON.stringify({ ir, t: Date.now() })))).catch(() => null);
  e.waitUntil(nota.then(() => self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((l) => {
    if (!l.length) return self.clients.openWindow("/?ir=" + encodeURIComponent(ir));
    l[0].postMessage({ tipo: "ir", ir });
    return l[0].focus();
  })));
});
