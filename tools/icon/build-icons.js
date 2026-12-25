// Builds the app icons and the README banner from assets/logo.svg:
//
//   npm run icons
//
//   build/icon.png      256 px app icon
//   build/icon.ico      16–256 px, for the exe, the window, the taskbar and the installer
//   assets/banner.png   from banner.html
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { writeIco } = require('./make-ico');

const ROOT = path.join(__dirname, '..', '..');
const LOGO = path.join(ROOT, 'assets', 'logo.svg');
// The sizes Windows asks for at 100–200% scaling. Each is drawn from the vector, never scaled down.
const ICON_SIZES = [256, 128, 64, 48, 40, 32, 24, 20, 16];
const BANNER = { width: 1760, height: 520 };

// Runs in the page; returns one PNG data URL per size.
const drawIcons = (svg, sizes) => `Promise.all(${JSON.stringify(sizes)}.map(async (size) => {
  const img = new Image(size, size);
  img.src = 'data:image/svg+xml,' + encodeURIComponent(${JSON.stringify(svg)}.replace('<svg ', '<svg width="' + size + '" height="' + size + '" '));
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  canvas.getContext('2d').drawImage(img, 0, 0, size, size);
  return canvas.toDataURL('image/png');
}))`;

async function main() {
  const win = new BrowserWindow({
    ...BANNER, show: false, frame: false, transparent: true, enableLargerThanScreen: true,
    webPreferences: { offscreen: { deviceScaleFactor: 1 } },
  });
  await win.loadFile(path.join(__dirname, 'banner.html'));
  win.setContentSize(BANNER.width, BANNER.height);

  const urls = await win.webContents.executeJavaScript(drawIcons(fs.readFileSync(LOGO, 'utf8'), ICON_SIZES));
  const icons = urls.map((url) => Buffer.from(url.split(',')[1], 'base64'));
  fs.writeFileSync(path.join(ROOT, 'build', 'icon.png'), icons[0]);
  writeIco(path.join(ROOT, 'build', 'icon.ico'), icons);

  const banner = await win.webContents.capturePage({ x: 0, y: 0, ...BANNER });
  const { width, height } = banner.getSize();
  if (width !== BANNER.width || height !== BANNER.height) throw new Error(`banner came out ${width}×${height}`);
  fs.writeFileSync(path.join(ROOT, 'assets', 'banner.png'), banner.toPNG());
  console.log('wrote build/icon.png, build/icon.ico, assets/banner.png');
}

app.whenReady().then(main).then(() => app.exit(0), (error) => {
  console.error(error);
  app.exit(1);
});
