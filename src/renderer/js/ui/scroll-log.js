const STICK_THRESHOLD_PX = 24;

/**
 * Appends `line` to a scrolling log, drops the oldest lines beyond `maxLines`, and keeps the
 * view pinned to the bottom only if the user was already there (so reading history is not
 * interrupted by new lines).
 */
export function appendToLog(container, line, maxLines) {
  const atBottom = container.scrollHeight - container.scrollTop - container.clientHeight < STICK_THRESHOLD_PX;
  container.append(line);
  while (container.childElementCount > maxLines) container.firstElementChild.remove();
  if (atBottom) container.scrollTop = container.scrollHeight;
}

/** Keeps a log at its newest line when its box changes size (window resized, STAGE layout change). */
export function keepPinned(container) {
  const size = () => container.offsetWidth + 'x' + container.offsetHeight;
  let pinned = true;
  let lastSize = size();
  container.addEventListener('scroll', () => {
    if (size() !== lastSize) return; // the resize moved it, not the user; the observer is next
    pinned = container.scrollHeight - container.scrollTop - container.clientHeight < STICK_THRESHOLD_PX;
  });
  new ResizeObserver(() => {
    lastSize = size();
    if (pinned) container.scrollTop = container.scrollHeight;
  }).observe(container);
}
