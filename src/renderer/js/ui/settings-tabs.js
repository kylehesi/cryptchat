/**
 * Tabs of the settings dialog. Each button in `list` names its panel in aria-controls. The last tab
 * stays open until the app is closed.
 */
export function mountSettingsTabs({ list, body }) {
  const tabs = [...list.querySelectorAll('[role="tab"]')];

  function select(tab) {
    for (const other of tabs) {
      const selected = other === tab;
      other.setAttribute('aria-selected', String(selected));
      other.tabIndex = selected ? 0 : -1; // Tab goes on to the settings, the arrows change the tab
      document.getElementById(other.getAttribute('aria-controls')).hidden = !selected;
    }
    body.scrollTop = 0;
  }

  for (const tab of tabs) tab.addEventListener('click', () => select(tab));

  list.addEventListener('keydown', (event) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    const index = tabs.indexOf(document.activeElement);
    if (!step || index < 0) return;
    event.preventDefault();
    const next = tabs[(index + step + tabs.length) % tabs.length];
    select(next);
    next.focus();
  });

  select(tabs[0]);
}
