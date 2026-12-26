// Ways to close the window that must never be held up: idle, setting off, panic key, a page that hangs.
const { BrowserWindow } = require('electron');
const { guardWindow } = require('../../src/main/close-guard');
const { e2e, ROOT } = require('./harness');
const path = require('node:path');

e2e('close paths', async (t) => {
  const { b } = t;

  /** Another CryptChat window that believes it is in a call. */
  const inCall = async (prepare = '') => {
    const win = new BrowserWindow({
      show: false,
      webPreferences: { preload: path.join(ROOT, 'src', 'preload', 'preload.js'), contextIsolation: true, sandbox: true, additionalArguments: ['--cc-dev', '--cc-version=test'] },
    });
    guardWindow(win);
    await win.loadURL('app://cryptchat/index.html');
    await t.js(win, `(() => {
      const { connection } = window.__cc;
      const say = (phase) => { connection.phase = phase; connection.dispatchEvent(new CustomEvent('phase', { detail: { phase } })); };
      window.__say = say;
      say('reconnecting');
      ${prepare}
    })()`);
    await t.sleep(200);
    return win;
  };
  const gone = (win, ms = 3000) => t.waitFor(() => win.isDestroyed(), ms, 50);

  const asks = await inCall();
  asks.close();
  t.ok(!(await gone(asks, 800)), 'in a call the window stays (reconnecting counts)');
  await t.js(asks, `window.__say('idle')`);
  await t.sleep(200);
  asks.close();
  t.ok(await gone(asks), 'without a call it closes at once');

  const off = await inCall(`const check = document.getElementById('ask-close'); check.checked = false; check.dispatchEvent(new Event('change'));`);
  off.close();
  t.ok(await gone(off), 'with ASK_BEFORE_CLOSING off it closes at once');
  t.equal(await t.js(b, `localStorage.getItem('cc.ask-close')`), 'off', 'the choice is remembered');
  await t.js(b, `localStorage.removeItem('cc.ask-close')`);

  const panicking = await inCall('window.__cc.panic.active = true;');
  panicking.close();
  t.ok(await gone(panicking), 'after the panic key nothing pops up, it just closes');

  const hung = await inCall();
  t.js(hung, 'const end = Date.now() + 40000; while (Date.now() < end);').catch(() => {});
  await t.sleep(300);
  hung.close();
  t.ok(!(await gone(hung, 1200)), 'a page that hangs cannot ask');
  hung.close();
  t.ok(await gone(hung, 15000), 'but the second try closes the window, long before the page is back');

  const crashed = await inCall();
  crashed.webContents.forcefullyCrashRenderer();
  await t.expect(() => crashed.webContents.isCrashed(), 'crashed', 5000);
  await t.sleep(200);
  crashed.close();
  t.ok(await gone(crashed), 'a crashed page closes at once');
}, { timeoutMs: 90000 });
