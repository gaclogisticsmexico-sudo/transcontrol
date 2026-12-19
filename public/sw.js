/* Service worker de TransControl (18-dic-2026): solo para que se pueda instalar como app en el celular.
   No guarda nada en caché: siempre se ven los datos y la versión más nuevos. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", () => {});
