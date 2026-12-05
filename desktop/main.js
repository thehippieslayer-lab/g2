// G2 desktop app. Electron is a way to ship a web page as a normal program:
// this file starts the game server inside the app and opens a window showing
// the client from it. Hosting an online match uses that same server.
//
// The same file runs on Windows, macOS and Linux. The only difference is the
// menu bar (see below). Building the app for each system is explained in
// docs/07-client-server-desktop.md.
import { app, BrowserWindow, Menu, shell } from 'electron';
import { startServer } from '../server/server.js';

const SMOKE = !!process.env.G2_SMOKE; // start, check the page loaded, print the result and quit

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  let win = null;
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  app.on('window-all-closed', () => app.quit());

  app.whenReady().then(async () => {
    // A fixed port keeps saved decks: browser storage belongs to the address the page came from.
    const server = await startServer({ port: 5180 });
    // Windows and Linux: no menu bar, the window is all game.
    // macOS always shows a menu bar at the top of the screen, and on a Mac the
    // keyboard shortcuts live in that menu: without an Edit menu, Cmd+C and
    // Cmd+V do nothing in the deck name and deck list boxes, and without the
    // app menu Cmd+Q does not quit. So the Mac gets the standard menus, built
    // from Electron's ready-made "roles".
    if (process.platform === 'darwin') {
      Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' }]));
    } else {
      Menu.setApplicationMenu(null);
    }
    win = new BrowserWindow({
      width: 1440,
      height: 900,
      minWidth: 1000,
      minHeight: 680,
      backgroundColor: '#14181c',
      title: 'G2: Gremlins & Goobers',
      autoHideMenuBar: true,
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    // The window only ever shows the game; anything else opens in the normal browser.
    const own = (url) => url.startsWith(server.url + '/');
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:/.test(url)) shell.openExternal(url); // includes the dev sandbox, served by this app
      return { action: 'deny' };
    });
    win.webContents.on('will-navigate', (e, url) => {
      if (!own(url)) e.preventDefault();
    });
    win.webContents.on('before-input-event', (e, input) => {
      if (input.type !== 'keyDown') return;
      if (input.key === 'F11') win.setFullScreen(!win.isFullScreen());
      if (input.key === 'F12') win.webContents.toggleDevTools();
    });

    if (SMOKE) {
      const errors = [];
      win.webContents.on('console-message', (e, level, message) => level >= 3 && errors.push(message));
      win.webContents.on('did-fail-load', (e, code, desc) => errors.push(`load failed: ${desc}`));
      win.webContents.once('did-finish-load', async () => {
        await new Promise((r) => setTimeout(r, 1500));
        const page = await win.webContents.executeJavaScript(
          `({ title: document.title, menu: !document.getElementById('screen-menu').hidden, buttons: document.querySelectorAll('#screen-menu button').length, session: typeof window.g2 })`,
        );
        console.log('G2_SMOKE ' + JSON.stringify({ url: win.webContents.getURL(), port: server.port, page, errors }));
        app.quit();
      });
    }
    await win.loadURL(server.url + '/client/index.html');
  });
}
