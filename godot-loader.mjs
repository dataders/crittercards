export function watchGodotLoad(frame, { onSlow, onFailure }) {
  let observer;
  let watchdog;
  const slowTimer = setTimeout(onSlow, 12_000);
  resetWatchdog();
  frame.addEventListener('load', observeFrame);

  function stop() {
    clearTimeout(slowTimer);
    clearTimeout(watchdog);
    frame.removeEventListener('load', observeFrame);
    observer?.disconnect();
  }

  function fail() {
    stop();
    onFailure();
  }

  function resetWatchdog() {
    clearTimeout(watchdog);
    watchdog = setTimeout(fail, 60_000);
  }

  function observeFrame() {
    observer?.disconnect();
    // The same-origin Godot Web loader exposes downloaded bytes and errors.
    const progress = frame.contentDocument?.getElementById('status-progress');
    const notice = frame.contentDocument?.getElementById('status-notice');
    if (!progress && !notice) return;
    let downloaded = 0;
    function observeLoader() {
      if (notice?.textContent.trim()) {
        fail();
        return;
      }
      const bytes = Number(progress?.getAttribute('value'));
      if (bytes > downloaded) {
        downloaded = bytes;
        resetWatchdog();
      }
    }
    observer = new MutationObserver(observeLoader);
    if (progress) observer.observe(progress, { attributeFilter: ['value'] });
    if (notice) observer.observe(notice, { childList: true });
    observeLoader();
  }

  return stop;
}
