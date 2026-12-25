import { log } from '../core/logger.js';
import { plainNames } from './labels.js';
import { appendToLog, keepPinned } from './scroll-log.js';

const MAX_LINES = 300;

const timeFormat = new Intl.DateTimeFormat('en-US', {
  hour: 'numeric',
  minute: '2-digit',
  second: '2-digit',
  hour12: true,
});

/**
 * Renders log entries into `container`, auto-scrolling only if the user is already at the bottom.
 * With HIDE_IP_AND_PAYLOAD on, IP addresses are masked; in STAGE, buttons go by their plain names.
 * Toggling either redraws the existing lines.
 */
export function mountLogPanel(container, privacy, theme) {
  const render = (entry) => {
    const line = document.createElement('div');
    line.className = `log-line log-${entry.level}`;
    line.textContent = `[${timeFormat.format(entry.time)}] ${plainNames(privacy.maskText(entry.message))}`;
    return line;
  };

  const redraw = () => {
    container.replaceChildren(...log.history().slice(-MAX_LINES).map(render));
    container.scrollTop = container.scrollHeight;
  };
  privacy.addEventListener('change', redraw);
  theme.addEventListener('change', redraw);

  keepPinned(container);
  return log.subscribe((entry) => appendToLog(container, render(entry), MAX_LINES));
}
