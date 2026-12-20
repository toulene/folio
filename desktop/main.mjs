// Folio desktop app: runs the Folio server inside the app and shows it in its own window.
import { app, BrowserWindow, Menu, dialog, ipcMain, shell, session } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
// Packaged: <folio>/app/Folio.exe, so the folio folder is one level up from the exe's folder.
const HOME = process.env.FOLIO_HOME || (app.isPackaged ? path.dirname(path.dirname(process.execPath)) : path.dirname(HERE));
const DATA = path.join(HOME, 'data');
const PROFILE = path.join(HOME, 'app-profile');
const ID = 'local.folio.app';
const WEB = /^(https?|mailto|tel):/i;
let win, server, origin, closing = false;

app.setName('Folio');
app.setAppUserModelId(ID);
const ready = fs.existsSync(DATA);
if (ready) app.setPath('userData', PROFILE);

const stateFile = path.join(PROFILE, 'window.json');
const readState = () => { try { return JSON.parse(fs.readFileSync(stateFile, 'utf8')); } catch { return {}; } };
const writeState = (s) => { try { fs.writeFileSync(stateFile, JSON.stringify({ ...readState(), ...s })); } catch { /* only window position is lost */ } };

const portBusy = (port) => new Promise((res) => {
  const s = net.connect(port, '127.0.0.1'); s.setTimeout(1500);
  s.on('connect', () => { s.destroy(); res(true); }); s.on('error', () => res(false)); s.on('timeout', () => { s.destroy(); res(true); });
});

async function startServer() {
  const port = Number(process.env.PORT || 4321);
  // Two servers writing the same files would overwrite each other, so never start a second one.
  if (await portBusy(port)) throw new Error(`Folio is already running another way, or another program is using port ${port}. Close the window running it, then try again.`);
  process.env.FOLIO_DATA = DATA; process.env.PORT = String(port);
  server = await import('../server.js');
  origin = `http://localhost:${port}`;
  for (let i = 0; i < 100; i++) { if (await portBusy(port)) return; await new Promise((r) => setTimeout(r, 50)); }
  throw new Error('Folio did not start.');
}

const openOutside = (url) => { if (WEB.test(url)) shell.openExternal(url); };
const openData = () => shell.openPath(DATA);

function guard(contents) {
  contents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(origin + '/')) return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, width: 1000, height: 800 } };
    openOutside(url); return { action: 'deny' };
  });
  contents.on('will-navigate', (e, url) => { if (!url.startsWith(origin + '/')) { e.preventDefault(); openOutside(url); } });
  contents.on('context-menu', (_e, p) => {
    const items = p.dictionarySuggestions.map((w) => ({ label: w, click: () => contents.replaceMisspelling(w) }));
    if (p.misspelledWord) items.push({ label: 'Add to dictionary', click: () => contents.session.addWordToSpellCheckerDictionary(p.misspelledWord) }, { type: 'separator' });
    if (p.isEditable) items.push({ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'pasteAndMatchStyle', label: 'Paste as plain text' });
    else if (p.selectionText) items.push({ role: 'copy' });
    if (items.length) Menu.buildFromTemplate(items).popup();
  });
}

function createWindow() {
  const s = readState();
  win = new BrowserWindow({
    width: 1280, height: 820, ...s.bounds, minWidth: 380, minHeight: 480, show: false, title: 'Folio', autoHideMenuBar: true,
    // Timers must keep running while minimised, or reminders and the focus timer would be late.
    webPreferences: { preload: path.join(HERE, 'preload.cjs'), backgroundThrottling: false },
  });
  if (s.max) win.maximize();
  win.once('ready-to-show', () => win.show());
  // Save first, then close. Ask only if saving fails.
  win.on('close', async (e) => {
    e.preventDefault(); if (closing) return; closing = true;
    writeState({ bounds: win.getNormalBounds(), max: win.isMaximized() });
    const late = new Promise((r) => setTimeout(r, 7000, false));
    const saved = await Promise.race([late, win.webContents.executeJavaScript("import('/js/core.js').then((m) => m.settle())").catch(() => false)]);
    if (!saved && dialog.showMessageBoxSync(win, { type: 'warning', message: 'Your last change could not be saved.', buttons: ['Keep Folio open', 'Close anyway'], cancelId: 0 }) === 0) { closing = false; return; }
    win.hide(); // phone reminders still waiting to be sent need a moment
    await Promise.race([server.phone.finish(), new Promise((r) => setTimeout(r, 8000))]);
    win.destroy();
  });
  win.on('closed', () => app.quit());
  win.loadURL(origin);
}

// A Start menu entry lets Windows show notifications under the name Folio. Added once per install location.
function addStartMenu() {
  if (!app.isPackaged || process.env.FOLIO_HOME || readState().startMenu === process.execPath) return;
  const link = path.join(app.getPath('appData'), 'Microsoft/Windows/Start Menu/Programs/Folio.lnk');
  if (shell.writeShortcutLink(link, fs.existsSync(link) ? 'replace' : 'create', { target: process.execPath, appUserModelId: ID, description: 'Folio' })) writeState({ startMenu: process.execPath });
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } });
  app.on('window-all-closed', () => app.quit());
  app.on('web-contents-created', (_e, c) => guard(c));
  app.whenReady().then(async () => {
    if (!ready) throw new Error(`Folio cannot find your data. It should be here:\n${DATA}\n\nKeep the "app" and "data" folders together inside the folio folder.`);
    await startServer();
    const allowed = new Set(['notifications', 'clipboard-sanitized-write', 'clipboard-read', 'fullscreen']);
    session.defaultSession.setPermissionRequestHandler((c, perm, cb) => cb(allowed.has(perm) && c.getURL().startsWith(origin + '/')));
    ipcMain.handle('open-data', (e) => { if (e.senderFrame?.url.startsWith(origin + '/')) return openData(); });
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      { label: 'Folio', submenu: [{ label: 'Open data folder', click: openData }, { type: 'separator' }, { role: 'quit', label: 'Exit' }] },
      { label: 'View', submenu: [{ role: 'reload' }, { type: 'separator' }, { role: 'zoomIn' }, { role: 'zoomIn', accelerator: 'CmdOrCtrl+=', visible: false }, { role: 'zoomOut' }, { role: 'resetZoom' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
    ]));
    addStartMenu();
    createWindow();
  }).catch((e) => { dialog.showErrorBox('Folio could not start', e.message); app.exit(1); });
}
