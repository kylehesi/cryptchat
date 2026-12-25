// "LINK: SRFLX · 23 ms · ↑48k ↓1.2M · LOSS 0.0%" in the KERNEL_LOG header.

import { setLabel } from './labels.js';

const PLAIN_ROUTES = { HOST: 'Local network', SRFLX: 'Direct', RELAY: 'Relay' };

export function mountLinkStatus({ connection, element }) {
  let lastStats = null;

  connection.addEventListener('link-stats', ({ detail }) => {
    lastStats = detail;
    render();
  });
  connection.addEventListener('phase', ({ detail }) => {
    if (detail.phase === 'idle') lastStats = null;
    render();
  });

  function render() {
    const { phase } = connection;
    element.classList.toggle('is-online', phase === 'connected');
    element.classList.toggle('is-unstable', phase === 'reconnecting');

    if (phase === 'reconnecting') {
      setLabel(element, 'LINK: UNSTABLE', 'Reconnecting...');
    } else if (phase === 'connected' && lastStats) {
      const route = routeLabel(lastStats.route);
      const parts = [];
      if (lastStats.rttMs != null) parts.push(`${lastStats.rttMs} ms`);
      if (lastStats.upKbps != null) parts.push(`↑${formatRate(lastStats.upKbps)} ↓${formatRate(lastStats.downKbps)}`);
      if (lastStats.lossPct != null) parts.push(`LOSS ${lastStats.lossPct.toFixed(1)}%`);
      setLabel(element, [`LINK: ${route}`, ...parts].join(' · '), [PLAIN_ROUTES[route], ...parts].join(' · ').replace('LOSS', 'loss'));
    } else if (phase === 'connected' || phase === 'connecting') {
      setLabel(element, 'LINK: ...', 'Connecting...');
    } else {
      setLabel(element, 'LINK: OFFLINE', 'Offline');
    }
  }

  render();
}

function routeLabel(route) {
  const types = [route.localType, route.remoteType];
  if (types.includes('relay')) return 'RELAY';
  if (types.every((type) => type === 'host')) return 'HOST';
  return 'SRFLX';
}

/** kbps → "48k" / "1.2M" (bits per second). */
function formatRate(kbps) {
  return kbps >= 1000 ? `${(kbps / 1000).toFixed(1)}M` : `${kbps}k`;
}
