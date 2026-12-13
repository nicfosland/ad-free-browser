'use strict';

const {
  app,
  BrowserWindow,
  Menu,
  clipboard,
  ipcMain,
  nativeTheme,
  net,
  safeStorage,
  session,
  shell,
  webContents,
} = require('electron');
const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { Readable, Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { ElectronBlocker } = require('@ghostery/adblocker-electron');
const { autoUpdater } = require('electron-updater');
const AD_FILTERS = require('./ad-filters');
const FALLBACK_FILTERS = require('./fallback-filters');
const appPackage = require('../package.json');

const APP_NAME = 'Aegis';
const PARTITION = 'persist:aegis';
const PRIVATE_PARTITION = 'private';
const DEFAULTS = Object.freeze({
  searchEngine: 'duckduckgo',
  adblock: true,
  theme: 'dark',
  bookmarks: [],
});
const SEARCH_ENGINES = new Set(['duckduckgo', 'brave', 'google', 'bing', 'ecosia', 'startpage']);
const THEMES = new Set(['dark', 'light', 'system']);
const PASSWORDS_FILE = 'passwords.json';
// Chrome, Edge, Firefox, and Safari all export these columns under these names.
const IMPORT_COLUMNS = {
  url: ['url', 'website', 'login_uri', 'web address', 'origin'],
  username: ['username', 'login', 'user', 'login name'],
  password: ['password', 'pass'],
};
const HTTP_URL = /^https?:\/\//i;
const YOUTUBE_FILTERS = `
! Aegis YouTube ad rules
! Stop the late Ghostery scriptlets on YouTube. They do not beat the
! pre-roll, and YouTube reacts to them.
youtube.com#@#+js()
||youtube.com/api/stats/ads
||youtube.com/get_midroll_info
||youtube.com/pagead/
||youtube.com/ptracking
`;

let mainWindow = null;
let browserSession = null;
let settings = { ...DEFAULTS };
let settingsPath = '';
let blocker = null;
let blockerStatus = {
  state: 'loading',
  error: null,
  fallback: false,
  networkFilters: 0,
  cosmeticFilters: 0,
  lists: 0,
};
let blockedThisSession = 0;
let electronUserAgent = '';
let chromeUserAgent = '';
let privateSession = null;
let privateBlockingEnabled = false;
let updateReadyVersion = null;
let passwordEntries = [];
let passwordsPath = '';
const blockedKeysByTab = new Map();
const FILTER_CACHE_MAX_AGE = 7 * 24 * 60 * 60 * 1000;
const FILTER_CACHE_FILE = 'adblock-engine.bin';
const FILTER_CACHE_BACKUP = 'adblock-engine.backup.bin';

app.setName(APP_NAME);
installApplicationMenu();

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });

  app.whenReady().then(() => {
    settingsPath = path.join(app.getPath('userData'), 'settings.json');
    settings = readSettings();
    passwordsPath = path.join(app.getPath('userData'), PASSWORDS_FILE);
    passwordEntries = readPasswordEntries();
    nativeTheme.themeSource = settings.theme;
    configureSession();
    configurePrivateSession();
    registerIpc();
    wireGuestHardening();
    createWindow();
    initBlocker();
    setupAutoUpdater();
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}

function installApplicationMenu() {
  // macOS sends the clipboard shortcuts (Cmd+C, Cmd+V) through the Edit menu.
  // With no menu, copy and paste stop working in the pages.
  if (process.platform !== 'darwin') {
    Menu.setApplicationMenu(null);
    return;
  }

  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: APP_NAME,
        submenu: [
          { role: 'about' },
          { type: 'separator' },
          { role: 'hide' },
          { role: 'hideOthers' },
          { role: 'unhide' },
          { type: 'separator' },
          { role: 'quit' },
        ],
      },
      {
        label: 'Edit',
        submenu: [
          { role: 'undo' },
          { role: 'redo' },
          { type: 'separator' },
          { role: 'cut' },
          { role: 'copy' },
          { role: 'paste' },
          { role: 'pasteAndMatchStyle' },
          { role: 'delete' },
          { role: 'selectAll' },
        ],
      },
      {
        label: 'View',
        submenu: [
          { role: 'reload' },
          { role: 'forceReload' },
          { role: 'toggleDevTools' },
          { type: 'separator' },
          { role: 'resetZoom' },
          { role: 'zoomIn' },
          { role: 'zoomOut' },
          { type: 'separator' },
          { role: 'togglefullscreen' },
        ],
      },
      {
        label: 'Window',
        submenu: [
          { role: 'minimize' },
          { role: 'zoom' },
          { type: 'separator' },
          { role: 'front' },
        ],
      },
    ]),
  );
}

function readSettings() {
  try {
    return sanitizeSettings(JSON.parse(fs.readFileSync(settingsPath, 'utf8')));
  } catch {
    return { ...DEFAULTS };
  }
}

function sanitizeSettings(raw) {
  const value = raw && typeof raw === 'object' ? raw : {};
  return {
    searchEngine: SEARCH_ENGINES.has(value.searchEngine) ? value.searchEngine : DEFAULTS.searchEngine,
    adblock: typeof value.adblock === 'boolean' ? value.adblock : DEFAULTS.adblock,
    theme: THEMES.has(value.theme) ? value.theme : DEFAULTS.theme,
    bookmarks: sanitizeBookmarks(value.bookmarks),
  };
}

function sanitizeBookmarks(raw) {
  if (!Array.isArray(raw)) return [];

  const bookmarks = [];
  const seen = new Set();

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const value = typeof item.url === 'string' ? item.url.trim() : '';
    if (!HTTP_URL.test(value)) continue;

    let parsed;
    try {
      parsed = new URL(value);
    } catch {
      continue;
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue;
    if (seen.has(parsed.href)) continue;
    seen.add(parsed.href);

    const rawTitle = typeof item.title === 'string' ? item.title.replace(/\s+/g, ' ').trim() : '';
    const title = rawTitle || parsed.hostname.replace(/^www\./, '') || parsed.href;
    bookmarks.push({
      url: parsed.href,
      title: title.slice(0, 120),
      addedAt: Number.isFinite(item.addedAt) ? item.addedAt : 0,
    });
  }

  return bookmarks.slice(0, 200);
}

function writeSettings() {
  if (!settingsPath) return;
  fsp
    .writeFile(settingsPath, JSON.stringify(settings, null, 2))
    .catch((error) => console.error('[aegis] could not save settings:', error.message));
}

function readPasswordEntries() {
  try {
    const data = JSON.parse(fs.readFileSync(passwordsPath, 'utf8'));
    const list = Array.isArray(data?.entries) ? data.entries : [];
    return list
      .filter((entry) => entry && entry.id && entry.host && entry.secret)
      .map((entry) => ({
        id: String(entry.id),
        host: String(entry.host),
        url: String(entry.url || ''),
        username: String(entry.username || ''),
        secret: String(entry.secret),
        updatedAt: Number(entry.updatedAt) || 0,
      }));
  } catch {
    return [];
  }
}

function writePasswordEntries() {
  if (!passwordsPath) return;
  try {
    fs.writeFileSync(
      passwordsPath,
      JSON.stringify({ version: 1, entries: passwordEntries }, null, 2),
    );
    try {
      fs.chmodSync(passwordsPath, 0o600);
    } catch {
      // Windows does not use file modes.
    }
  } catch (error) {
    console.error('[aegis] could not save passwords:', error.message);
  }
}

function canStorePasswords() {
  try {
    return safeStorage.isEncryptionAvailable();
  } catch {
    return false;
  }
}

function encryptPassword(value) {
  if (!canStorePasswords()) throw new Error('This computer cannot store passwords safely.');
  return safeStorage.encryptString(value).toString('base64');
}

function decryptPassword(secret) {
  return safeStorage.decryptString(Buffer.from(secret, 'base64'));
}

function hostFromUrl(url) {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

function hostMatches(entryHost, pageHost) {
  if (!entryHost || !pageHost) return false;
  return (
    pageHost === entryHost ||
    pageHost.endsWith(`.${entryHost}`) ||
    entryHost.endsWith(`.${pageHost}`)
  );
}

function publicPassword(entry) {
  return {
    id: entry.id,
    host: entry.host,
    username: entry.username,
    updatedAt: entry.updatedAt,
  };
}

function savePassword(payload) {
  const url = typeof payload?.url === 'string' ? payload.url : '';
  const host = hostFromUrl(url);
  const username = String(payload?.username || '').trim();
  const password = String(payload?.password || '');

  if (!host) return { ok: false, error: 'This page has no address to save against.' };
  if (!password) return { ok: false, error: 'The password is empty.' };

  let secret;
  try {
    secret = encryptPassword(password);
  } catch (error) {
    return { ok: false, error: error.message };
  }

  const existing = passwordEntries.find(
    (entry) => entry.host === host && entry.username === username,
  );
  if (existing) {
    existing.secret = secret;
    existing.url = url;
    existing.updatedAt = Date.now();
  } else {
    passwordEntries.push({
      id: crypto.randomUUID(),
      host,
      url,
      username,
      secret,
      updatedAt: Date.now(),
    });
  }

  writePasswordEntries();
  return { ok: true, created: !existing };
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (char !== '\r') {
      field += char;
    }
  }

  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((cells) => cells.some((cell) => cell.trim() !== ''));
}

function columnIndex(header, names) {
  return header.findIndex((cell) => names.includes(cell.trim().toLowerCase()));
}

function importPasswords(text) {
  if (!canStorePasswords()) {
    return { ok: false, error: 'This computer cannot store passwords safely.' };
  }

  const rows = parseCsv(String(text || ''));
  if (rows.length < 2) return { ok: false, error: 'The file has no password rows.' };

  const urlIndex = columnIndex(rows[0], IMPORT_COLUMNS.url);
  const userIndex = columnIndex(rows[0], IMPORT_COLUMNS.username);
  const passIndex = columnIndex(rows[0], IMPORT_COLUMNS.password);
  if (urlIndex < 0 || userIndex < 0 || passIndex < 0) {
    return { ok: false, error: 'The file needs url, username, and password columns.' };
  }

  let added = 0;
  let updated = 0;
  let skipped = 0;

  for (const cells of rows.slice(1)) {
    const url = (cells[urlIndex] || '').trim();
    const username = (cells[userIndex] || '').trim();
    const password = cells[passIndex] || '';
    const host = hostFromUrl(url);
    if (!host || !password) {
      skipped += 1;
      continue;
    }

    let secret;
    try {
      secret = encryptPassword(password);
    } catch {
      skipped += 1;
      continue;
    }

    const existing = passwordEntries.find(
      (entry) => entry.host === host && entry.username === username,
    );
    if (existing) {
      existing.secret = secret;
      existing.url = url;
      existing.updatedAt = Date.now();
      updated += 1;
    } else {
      passwordEntries.push({
        id: crypto.randomUUID(),
        host,
        url,
        username,
        secret,
        updatedAt: Date.now(),
      });
      added += 1;
    }
  }

  writePasswordEntries();
  return { ok: true, added, updated, skipped };
}

function configureSession() {
  browserSession = session.fromPartition(PARTITION);

  electronUserAgent = browserSession.getUserAgent();
  chromeUserAgent = electronUserAgent
    .replace(/ Electron\/[\d.]+/g, '')
    .replace(/ (Aegis|ad-free-browser)\/[\d.]+/gi, '');
  browserSession.setUserAgent(chromeUserAgent);
  configureCommonSession(browserSession);
}

function configurePrivateSession() {
  privateSession = session.fromPartition(PRIVATE_PARTITION);
  privateSession.setUserAgent(chromeUserAgent);
  configureCommonSession(privateSession);
}

function configureCommonSession(targetSession) {
  targetSession.setPermissionCheckHandler(
    (_contents, permission) => permission === 'fullscreen' || permission === 'clipboard-sanitized-write',
  );
  targetSession.setPermissionRequestHandler((_contents, permission, callback) => {
    callback(permission === 'fullscreen' || permission === 'clipboard-sanitized-write');
  });

  targetSession.webRequest.onBeforeSendHeaders((details, callback) => {
    details.requestHeaders.DNT = '1';
    details.requestHeaders['Sec-GPC'] = '1';

    // Google rejects a browser that claims to be Chrome but does not match
    // Chrome's other signals. Its sign-in pages accept Electron's own user
    // agent, so use it for those hosts only.
    if (isGoogleAuthUrl(details.url)) {
      details.requestHeaders['User-Agent'] = electronUserAgent;
    }

    callback({ requestHeaders: details.requestHeaders });
  });
}

function createWindow() {
  // macOS can send "activate" while the app is still starting.
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.show();
    mainWindow.focus();
    return;
  }

  const isMac = process.platform === 'darwin';
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 760,
    minHeight: 500,
    show: false,
    frame: isMac,
    // macOS keeps its own close and zoom buttons in the title bar.
    ...(isMac ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 16, y: 16 } } : {}),
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#080a0e' : '#f4f6f9',
    title: APP_NAME,
    icon: path.join(__dirname, '..', 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: true,
      spellcheck: false,
    },
  });

  mainWindow.loadFile(path.join(__dirname, 'browser.html'));
  mainWindow.once('ready-to-show', () => mainWindow?.show());
  mainWindow.on('maximize', () => sendToShell('win:maximized-change', true));
  mainWindow.on('unmaximize', () => sendToShell('win:maximized-change', false));
  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.webContents.on('will-attach-webview', (event, webPreferences, params) => {
    webPreferences.preload = path.join(__dirname, 'webview-preload.js');
    webPreferences.nodeIntegration = false;
    webPreferences.nodeIntegrationInSubFrames = false;
    webPreferences.contextIsolation = true;
    webPreferences.sandbox = true;
    webPreferences.webSecurity = true;
    webPreferences.allowRunningInsecureContent = false;
    webPreferences.webviewTag = false;

    const requestedPartition = params.partition;
    if (
      requestedPartition &&
      requestedPartition !== PARTITION &&
      requestedPartition !== PRIVATE_PARTITION
    ) {
      event.preventDefault();
      return;
    }
    webPreferences.partition =
      requestedPartition === PRIVATE_PARTITION ? PRIVATE_PARTITION : PARTITION;
    if (params.src && !HTTP_URL.test(params.src) && params.src !== 'about:blank') {
      event.preventDefault();
    }
  });
}

function wireGuestHardening() {
  app.on('web-contents-created', (_event, contents) => {
    if (contents.getType() !== 'webview') return;

    contents.setWindowOpenHandler(({ url }) => {
      if (HTTP_URL.test(url)) {
        sendToShell('tabs:open-url', {
          url,
          private: contents.session === privateSession,
        });
      } else if (/^mailto:/i.test(url)) {
        shell.openExternal(url).catch(() => {});
      }
      return { action: 'deny' };
    });

    contents.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown') return;
      const command = shortcutFor((input.key || '').toLowerCase(), {
        ctrl: input.control || input.meta,
        alt: input.alt,
        shift: input.shift,
      });
      if (!command) return;
      event.preventDefault();
      sendToShell('app:shortcut', command);
    });

    contents.on('context-menu', (_event, params) => showContextMenu(contents, params));

    contents.on('will-navigate', (event, url) => {
      if (HTTP_URL.test(url) || url.startsWith('about:')) return;
      event.preventDefault();
      if (/^mailto:/i.test(url)) shell.openExternal(url).catch(() => {});
    });

    contents.on('did-start-navigation', (_event, url, isInPlace, isMainFrame) => {
      if (!isMainFrame || isInPlace) return;
      blockedKeysByTab.delete(contents.id);
      contents.setUserAgent(isGoogleAuthUrl(url) ? electronUserAgent : chromeUserAgent);
    });

    contents.on('destroyed', () => blockedKeysByTab.delete(contents.id));

    contents.on('enter-html-full-screen', () => mainWindow?.setFullScreen(true));
    contents.on('leave-html-full-screen', () => mainWindow?.setFullScreen(false));
  });
}

function isGoogleAuthUrl(url) {
  try {
    const hostname = new URL(url).hostname;
    return hostname === 'accounts.google.com' || hostname === 'accounts.youtube.com';
  } catch {
    return false;
  }
}

function shortcutFor(key, { ctrl, alt, shift }) {
  if (ctrl && !alt) {
    if (key === 'tab') return shift ? 'prev-tab' : 'next-tab';
    if (shift && key === 'n') return 'new-private-tab';
    if (shift) return null;
    if (key === 't' || key === 'n') return 'new-tab';
    if (key === 'w') return 'close-tab';
    if (key === 'l') return 'focus-address';
    if (key === 'd') return 'toggle-bookmark';
    if (key === 'r') return 'reload';
    if (key === 'f') return 'find';
    if (key === ',') return 'settings';
  }
  if (alt && !ctrl) {
    if (key === 'arrowleft') return 'back';
    if (key === 'arrowright') return 'forward';
  }
  if (key === 'f5') return 'reload';
  return null;
}

function showContextMenu(contents, params) {
  const items = [];
  const isPrivate = contents.session === privateSession;

  if (params.linkURL && HTTP_URL.test(params.linkURL)) {
    items.push(
      {
        label: 'Open link in new tab',
        click: () => sendToShell('tabs:open-url', { url: params.linkURL, private: isPrivate }),
      },
      { label: 'Copy link address', click: () => clipboard.writeText(params.linkURL) },
      { type: 'separator' },
    );
  }

  if (params.mediaType === 'image' && params.srcURL) {
    if (HTTP_URL.test(params.srcURL)) {
      items.push({
        label: 'Open image in new tab',
        click: () => sendToShell('tabs:open-url', { url: params.srcURL, private: isPrivate }),
      });
    }
    items.push(
      { label: 'Save image as…', click: () => contents.downloadURL(params.srcURL) },
      { type: 'separator' },
    );
  }

  if (params.isEditable) {
    items.push(
      { role: 'cut' },
      { role: 'copy' },
      { role: 'paste' },
      { type: 'separator' },
      { role: 'selectAll' },
      { type: 'separator' },
    );
  } else if (params.selectionText) {
    items.push({ role: 'copy' }, { type: 'separator' });
  }

  items.push(
    { label: 'Back', enabled: contents.canGoBack(), click: () => contents.goBack() },
    { label: 'Forward', enabled: contents.canGoForward(), click: () => contents.goForward() },
    { label: 'Reload', click: () => contents.reload() },
  );

  Menu.buildFromTemplate(items).popup({ window: mainWindow });
}

function registerIpc() {
  ipcMain.on('win:minimize', () => mainWindow?.minimize());
  ipcMain.on('win:toggle-maximize', () => {
    if (!mainWindow) return;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  });
  ipcMain.on('win:close', () => mainWindow?.close());
  ipcMain.on('app:quit', () => app.quit());

  ipcMain.handle('win:is-maximized', () => Boolean(mainWindow?.isMaximized()));

  ipcMain.handle('update:get', () => ({
    ready: Boolean(updateReadyVersion),
    version: updateReadyVersion,
  }));

  ipcMain.on('update:install', () => {
    if (updateReadyVersion) autoUpdater.quitAndInstall();
  });

  ipcMain.handle('update:check', async () => {
    const current = app.getVersion();
    let release;

    try {
      release = await readLatestRelease();
    } catch (error) {
      console.error('[aegis] release check failed:', error?.message || error);
      return { current, error: 'Could not reach GitHub. Check your connection and try again.' };
    }

    const latest = String(release.tag_name || '').replace(/^v/i, '');
    const newer = Boolean(latest) && isNewerVersion(latest, current);
    const assets = Array.isArray(release.assets) ? release.assets : [];
    const installer = assets.find((asset) =>
      process.platform === 'darwin'
        ? /\.dmg$/i.test(asset.name || '')
        : /\.exe$/i.test(asset.name || ''),
    );
    const auto = newer && app.isPackaged && process.platform === 'win32';

    if (auto) {
      autoUpdater.checkForUpdates().catch((error) => {
        console.error('[aegis] update check failed:', error?.message || error);
      });
    }

    return {
      current,
      latest,
      newer,
      auto,
      ready: Boolean(updateReadyVersion),
      pageUrl: release.html_url || '',
      downloadUrl: installer?.browser_download_url || release.html_url || '',
    };
  });

  ipcMain.handle('update:download', async () => {
    if (process.platform !== 'darwin') {
      return { ok: false, error: 'Only the macOS build downloads the DMG.' };
    }

    let release;
    try {
      release = await readLatestRelease();
    } catch (error) {
      console.error('[aegis] release check failed:', error?.message || error);
      return { ok: false, error: 'Could not reach GitHub. Check your connection and try again.' };
    }

    const assets = Array.isArray(release.assets) ? release.assets : [];
    const asset = assets.find((item) => /\.dmg$/i.test(item.name || ''));
    if (!asset) return { ok: false, error: 'This release has no DMG file.' };

    const target = path.join(app.getPath('downloads'), asset.name);

    try {
      const response = await net.fetch(asset.browser_download_url, {
        headers: { 'User-Agent': `${APP_NAME}/${app.getVersion()}` },
      });
      if (!response.ok || !response.body) throw new Error(`GitHub returned ${response.status}`);

      const total = Number(response.headers.get('content-length')) || asset.size || 0;
      let received = 0;
      let lastSent = 0;
      const counter = new Transform({
        transform(chunk, _encoding, callback) {
          received += chunk.length;
          const now = Date.now();
          if (now - lastSent > 250) {
            lastSent = now;
            sendToShell('update:progress', { received, total });
          }
          callback(null, chunk);
        },
      });

      await pipeline(Readable.fromWeb(response.body), counter, fs.createWriteStream(target));
      sendToShell('update:progress', { received, total, done: true });
      await shell.openPath(target);
      return { ok: true, file: target };
    } catch (error) {
      console.error('[aegis] update download failed:', error?.message || error);
      return { ok: false, error: 'Could not download the update. Try again.' };
    }
  });

  ipcMain.handle('private:clear', async () => {
    if (!privateSession) return false;
    try {
      await privateSession.clearStorageData();
      await privateSession.clearCache();
      await privateSession.clearAuthCache();
    } catch (error) {
      console.error('[aegis] could not clear private data:', error.message);
    }
    return true;
  });

  ipcMain.handle('aegis:adblock-enabled', () => settings.adblock);

  ipcMain.handle('settings:get', () => ({
    settings: { ...settings },
    meta: buildMeta(),
  }));

  ipcMain.handle('settings:update', (_event, patch) => {
    settings = sanitizeSettings({
      ...settings,
      ...(patch && typeof patch === 'object' ? patch : {}),
    });
    writeSettings();
    nativeTheme.themeSource = settings.theme;
    applyAdblockSetting();
    return { settings: { ...settings }, meta: buildMeta() };
  });

  ipcMain.handle('passwords:list', () => passwordEntries.map(publicPassword));

  ipcMain.handle('passwords:for-site', (_event, host) => {
    const pageHost = String(host || '').toLowerCase();
    return passwordEntries
      .filter((entry) => hostMatches(entry.host, pageHost))
      .map((entry) => ({ id: entry.id, username: entry.username }));
  });

  ipcMain.handle('passwords:save', (_event, payload) => {
    const result = savePassword(payload || {});
    if (result.ok) sendToShell('passwords:changed', {});
    return result;
  });

  ipcMain.handle('passwords:delete', (_event, id) => {
    const wanted = String(id || '');
    const before = passwordEntries.length;
    passwordEntries = passwordEntries.filter((entry) => entry.id !== wanted);
    if (passwordEntries.length === before) {
      return { ok: false, error: 'That login is not in the list.' };
    }
    writePasswordEntries();
    sendToShell('passwords:changed', {});
    return { ok: true };
  });

  ipcMain.handle('passwords:import', (_event, text) => {
    const result = importPasswords(text);
    if (result.ok) sendToShell('passwords:changed', {});
    return result;
  });

  ipcMain.handle('passwords:fill', (_event, payload) => {
    const guestId = Number(payload?.guestId);
    const entry = passwordEntries.find((item) => item.id === String(payload?.id || ''));
    if (!entry || !guestId) return { ok: false, error: 'That login is not in the list.' };

    const contents = webContents.fromId(guestId);
    if (!contents || contents.isDestroyed()) {
      return { ok: false, error: 'This page is not open.' };
    }

    let password;
    try {
      password = decryptPassword(entry.secret);
    } catch {
      return { ok: false, error: 'Could not read the saved password.' };
    }

    contents.send('aegis:fill', { username: entry.username, password });
    return { ok: true };
  });

  ipcMain.handle('app:open-external', (_event, url) => {
    if (typeof url !== 'string' || !/^(https?|mailto):/i.test(url)) return false;
    shell.openExternal(url).catch(() => {});
    return true;
  });
}

function buildMeta() {
  return {
    blockerStatus: { ...blockerStatus },
    blockedThisSession,
    appInfo: {
      name: APP_NAME,
      version: app.getVersion(),
      electron: process.versions.electron,
      chrome: process.versions.chrome,
    },
    platform: process.platform,
  };
}

function releaseTarget() {
  // A packaged app loses the "build" field from package.json. The installer
  // writes app-update.yml next to the app, so read the owner and repo there.
  if (app.isPackaged) {
    try {
      const file = path.join(process.resourcesPath, 'app-update.yml');
      const text = fs.readFileSync(file, 'utf8');
      const owner = /^owner:\s*(.+)$/m.exec(text)?.[1]?.trim();
      const repo = /^repo:\s*(.+)$/m.exec(text)?.[1]?.trim();
      if (owner && repo) return { owner, repo };
    } catch {
      // Fall back to the package file.
    }
  }

  const target = appPackage.build?.publish || {};
  return { owner: target.owner, repo: target.repo };
}

async function readLatestRelease() {
  const target = releaseTarget();
  if (!target.owner || !target.repo) throw new Error('no release repository is configured');

  const response = await net.fetch(
    `https://api.github.com/repos/${target.owner}/${target.repo}/releases/latest`,
    {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': `${APP_NAME}/${app.getVersion()}`,
      },
    },
  );
  if (!response.ok) throw new Error(`GitHub returned ${response.status}`);
  return response.json();
}

function isNewerVersion(latest, current) {
  const next = String(latest).split('.');
  const now = String(current).split('.');

  for (let index = 0; index < Math.max(next.length, now.length); index += 1) {
    const a = Number.parseInt(next[index], 10) || 0;
    const b = Number.parseInt(now[index], 10) || 0;
    if (a !== b) return a > b;
  }
  return false;
}

async function cacheIsOld(file) {
  try {
    const stat = await fsp.stat(file);
    return Date.now() - stat.mtimeMs > FILTER_CACHE_MAX_AGE;
  } catch {
    return false;
  }
}

async function readSavedEngine(file) {
  try {
    const data = await fsp.readFile(file);
    return ElectronBlocker.deserialize(new Uint8Array(data));
  } catch {
    return null;
  }
}

async function createBlockerEngine() {
  const cachePath = path.join(app.getPath('userData'), FILTER_CACHE_FILE);
  const backupPath = path.join(app.getPath('userData'), FILTER_CACHE_BACKUP);

  if (await cacheIsOld(cachePath)) {
    // The lists change every day. Get a fresh copy, but keep the saved engine
    // for the case where the download fails.
    console.log('[aegis] filter lists are one week old, fetching them again');
    try {
      await fsp.copyFile(cachePath, backupPath);
    } catch {
      // There is no saved copy to keep.
    }
    try {
      await fsp.unlink(cachePath);
    } catch {
      // A failed delete leaves the old file for the download to replace.
    }
  }

  try {
    const engine = await ElectronBlocker.fromPrebuiltAdsAndTracking(
      (url, init) => net.fetch(url, init),
      { path: cachePath, read: fsp.readFile, write: fsp.writeFile },
    );
    return { engine, fallback: false };
  } catch (error) {
    console.warn('[aegis] online filter lists are not available:', error?.message || error);
  }

  for (const file of [cachePath, backupPath]) {
    const saved = await readSavedEngine(file);
    if (saved) {
      console.warn('[aegis] using the saved filter list');
      return { engine: saved, fallback: false };
    }
  }

  return { engine: ElectronBlocker.parse(FALLBACK_FILTERS), fallback: true };
}

async function initBlocker() {
  let usedFallback = false;

  try {
    const created = await createBlockerEngine();
    blocker = created.engine;
    usedFallback = created.fallback;
  } catch (parseError) {
    blockerStatus = {
      state: 'error',
      error: parseError.message,
      fallback: false,
      networkFilters: 0,
      cosmeticFilters: 0,
      lists: 0,
    };
    sendToShell('blocker:status', blockerStatus);
    return;
  }

  try {
    const extra = ElectronBlocker.parse(`${YOUTUBE_FILTERS}\n${AD_FILTERS}`);
    const extraFilters = extra.getFilters();
    blocker.update({
      newNetworkFilters: extraFilters.networkFilters,
      newCosmeticFilters: extraFilters.cosmeticFilters,
    });
  } catch (error) {
    console.error('[aegis] could not add the extra ad filters:', error.message);
  }

  const filters = blocker.getFilters();
  blockerStatus = {
    state: 'ready',
    error: null,
    fallback: usedFallback,
    networkFilters: filters.networkFilters.length,
    cosmeticFilters: filters.cosmeticFilters.length,
    lists: blocker.lists.size,
  };

  blocker.on('request-blocked', onRequestBlocked);
  blocker.on('request-redirected', onRequestBlocked);
  applyAdblockSetting();

  console.log(
    `[aegis] ad blocker ready: ${blockerStatus.networkFilters} network filters, ` +
      `${blockerStatus.cosmeticFilters} cosmetic filters, ${blockerStatus.lists} lists`,
  );
  sendToShell('blocker:status', blockerStatus);
}

function setupAutoUpdater() {
  if (!app.isPackaged || process.platform !== 'win32') return;

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('error', (error) => {
    console.error('[aegis] update error:', error?.message || error);
  });
  autoUpdater.on('update-available', (info) => {
    console.log(`[aegis] update available: ${info.version}`);
  });
  autoUpdater.on('update-downloaded', (info) => {
    updateReadyVersion = info.version;
    console.log(`[aegis] update downloaded: ${info.version}`);
    sendToShell('update:ready', { version: info.version });
  });

  const check = () => {
    autoUpdater.checkForUpdates().catch((error) => {
      console.error('[aegis] update check failed:', error?.message || error);
    });
  };

  check();
  setInterval(check, 4 * 60 * 60 * 1000);
}

function applyAdblockSetting() {
  if (!blocker || !browserSession) return;
  try {
    const enabled = blocker.isBlockingEnabled(browserSession);
    if (settings.adblock && !enabled) blocker.enableBlockingInSession(browserSession);
    else if (!settings.adblock && enabled) blocker.disableBlockingInSession(browserSession);
  } catch (error) {
    console.error('[aegis] could not change ad blocking:', error.message);
  }
  applyPrivateAdblock();
}

function applyPrivateAdblock() {
  if (!blocker || !privateSession || privateBlockingEnabled) return;
  try {
    // Keep the listeners installed and check the setting inside them. Removing
    // and re-adding webRequest listeners did not restart blocking reliably.
    privateSession.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, callback) => {
      if (!settings.adblock) return callback({});
      return blocker.onBeforeRequest(details, callback);
    });
    privateSession.webRequest.onHeadersReceived({ urls: ['<all_urls>'] }, (details, callback) => {
      if (!settings.adblock) return callback({});
      return blocker.onHeadersReceived(details, callback);
    });
    privateBlockingEnabled = true;
  } catch (error) {
    console.error('[aegis] could not set up private ad blocking:', error.message);
  }
}

function onRequestBlocked(request) {
  if (!request) return;

  const tabId = request.tabId || 0;
  let key = request.url || '';
  try {
    const parsed = new URL(key);
    key = parsed.hostname + parsed.pathname;
  } catch {
    /* keep the raw URL */
  }
  let keys = blockedKeysByTab.get(tabId);
  if (!keys) {
    keys = new Set();
    blockedKeysByTab.set(tabId, keys);
  }

  // Some players retry the same blocked ad endlessly. Count each resource once
  // per page so the shield shows a useful number and the UI is not flooded.
  if (key && keys.has(key)) return;
  if (key) {
    if (keys.size > 5000) keys.clear();
    keys.add(key);
  }

  blockedThisSession += 1;
  let host = '';
  try {
    host = new URL(request.url).hostname.replace(/^www\./, '');
  } catch {
    host = '';
  }
  sendToShell('blocker:blocked', { tabId, host });
}

function sendToShell(channel, payload) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const contents = mainWindow.webContents;
  if (!contents || contents.isDestroyed()) return;
  contents.send(channel, payload);
}
