export function registerAppServiceWorker({ onUpdateAvailable } = {}) {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
    return () => {};
  }

  let registrationRef = null;

  const onLoad = async () => {
    try {
      const reg = await navigator.serviceWorker.register("/sw.js");
      registrationRef = reg;

      if (reg.waiting && typeof onUpdateAvailable === "function") {
        onUpdateAvailable(reg.waiting);
      }

      reg.addEventListener("updatefound", () => {
        const newWorker = reg.installing;
        if (!newWorker) return;
        newWorker.addEventListener("statechange", () => {
          if (newWorker.state === "installed" && navigator.serviceWorker.controller) {
            if (typeof onUpdateAvailable === "function") {
              onUpdateAvailable(newWorker);
            }
          }
        });
      });
    } catch {
      // Service worker registration failure should never break the app
    }
  };

  window.addEventListener("load", onLoad);

  return () => {
    window.removeEventListener("load", onLoad);
    void registrationRef;
  };
}

export function applyServiceWorkerUpdate(waitingWorker) {
  if (!waitingWorker) return;
  waitingWorker.postMessage({ type: "SKIP_WAITING" });
  if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      window.location.reload();
    });
  }
}
