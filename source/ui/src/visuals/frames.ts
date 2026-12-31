/** Calls `draw` up to `fps` times a second, and never while the window can't be seen. */
export function frames(fps: () => number, draw: (seconds: number) => void, signal: AbortSignal): void {
  let last = 0;
  const step = (now: number) => {
    if (signal.aborted) return;
    requestAnimationFrame(step);
    const gap = now - last;
    // A little early is fine: screens don't refresh at exact intervals.
    if (gap < 1000 / fps() - 4 || document.documentElement.classList.contains('byco-hidden')) return;
    last = now;
    draw(Math.min(gap / 1000, 0.1));
  };
  requestAnimationFrame(step);
}
