export function watchForRelease(loadedRelease) {
  const notice = document.querySelector('#release-notice');
  let announcedRelease;
  let checking = false;

  document.querySelector('#release-refresh').addEventListener('click', () => location.reload());
  document.querySelector('#release-later').addEventListener('click', () => {
    notice.hidden = true;
  });

  async function check() {
    if (document.hidden || checking) return;
    checking = true;
    try {
      const response = await fetch('/api/version', {
        cache: 'no-store',
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) return;
      const { release } = await response.json();
      if (typeof release !== 'string' || !release || release === loadedRelease || release === announcedRelease) return;
      announcedRelease = release;
      notice.hidden = false;
    } catch {
      // A deploy can briefly interrupt requests. The next check will retry.
    } finally {
      checking = false;
    }
  }

  document.addEventListener('visibilitychange', check);
  window.setInterval(check, 60000);
  void check();
}
