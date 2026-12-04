// Service worker registration with an "update available" prompt.

export function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
  const badge = document.getElementById('offline-badge');
  const update = document.getElementById('update-btn');
  navigator.serviceWorker
    .register('./sw.js')
    .then((reg) => {
      if (reg.active && badge) badge.hidden = false;
      navigator.serviceWorker.ready.then(() => {
        if (badge) badge.hidden = false;
      });
      reg.addEventListener('updatefound', () => {
        const sw = reg.installing;
        sw?.addEventListener('statechange', () => {
          if (sw.state === 'installed' && navigator.serviceWorker.controller && update) {
            update.hidden = false;
            update.onclick = () => sw.postMessage({ type: 'SKIP_WAITING' });
          }
        });
      });
      let reloaded = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (reloaded || update?.hidden) return;
        reloaded = true;
        location.reload();
      });
    })
    .catch(() => {});
}
