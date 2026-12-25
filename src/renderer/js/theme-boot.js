// Classic script in <head>: sets the saved theme before the first paint, so a STAGE user never sees
// a flash of the terminal look. Everything else about themes lives in ui/theme.js.
(() => {
  let theme = 'terminal';
  try {
    if (JSON.parse(localStorage.getItem('cc.appearance'))?.theme === 'stage') theme = 'stage';
  } catch {
    // nothing saved (or damaged): the default
  }
  document.documentElement.dataset.theme = theme;
})();
