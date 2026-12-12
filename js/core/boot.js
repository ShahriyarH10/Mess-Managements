/* Entry point — runs last (all core scripts are deferred, so order is guaranteed). */
Router.start();

/* Installable app + offline app shell (see sw.js). Secure contexts only. */
if ("serviceWorker" in navigator && window.isSecureContext) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").catch(() => { /* offline support is optional */ });
  });
}
