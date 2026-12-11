export const SCROLLBAR_IDLE_MS = 900;

/**
 * Shows scrollbars on scrollable elements only while scrolling is active and
 * removes the indicator after `idleMs` of inactivity.
 */
export function attachAutoHideScrollbars(
  root = document,
  { idleMs = SCROLLBAR_IDLE_MS } = {}
) {
  if (!root?.addEventListener || !root?.removeEventListener) {
    return () => {};
  }

  const timers = new WeakMap();
  const activeTargets = new Set();

  const handleScroll = (event) => {
    const rawTarget = event?.target;
    const target =
      rawTarget === root && root.scrollingElement
        ? root.scrollingElement
        : rawTarget;
    if (!target?.classList) {
      return;
    }

    target.classList.add('is-scrolling');
    const previousTimer = timers.get(target);
    if (previousTimer) {
      clearTimeout(previousTimer);
    }

    activeTargets.add(target);
    const timer = setTimeout(() => {
      timers.delete(target);
      activeTargets.delete(target);
      target.classList.remove('is-scrolling');
    }, idleMs);
    timers.set(target, timer);
  };

  root.addEventListener('scroll', handleScroll, {
    capture: true,
    passive: true
  });

  return () => {
    root.removeEventListener('scroll', handleScroll, { capture: true });
    for (const target of activeTargets) {
      const timer = timers.get(target);
      if (timer) {
        clearTimeout(timer);
      }
      timers.delete(target);
      target.classList.remove('is-scrolling');
    }
    activeTargets.clear();
  };
}
