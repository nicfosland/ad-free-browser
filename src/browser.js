'use strict';

const api = window.aegis;

const ENGINES = {
  duckduckgo: { name: 'DuckDuckGo', search: 'https://duckduckgo.com/?q=' },
  brave: { name: 'Brave Search', search: 'https://search.brave.com/search?q=' },
  google: { name: 'Google', search: 'https://www.google.com/search?q=' },
  bing: { name: 'Bing', search: 'https://www.bing.com/search?q=' },
  ecosia: { name: 'Ecosia', search: 'https://www.ecosia.org/search?q=' },
  startpage: { name: 'Startpage', search: 'https://www.startpage.com/sp/search?query=' },
};

const GENERIC_BOOKMARK_TITLES = new Set([
  'New Tab',
  'Private tab',
  'Page not available',
  'Page crashed',
  'Untitled',
]);

const BOOKMARK_TILE_COLORS = [
  '#7dd3fc',
  '#f0abfc',
  '#fca5a5',
  '#fdba74',
  '#86efac',
  '#fde047',
  '#a5b4fc',
  '#5eead4',
];
const QUICK_BOOKMARK_LIMIT = 8;

const systemTheme = window.matchMedia('(prefers-color-scheme: dark)');

const state = {
  tabs: new Map(),
  order: [],
  byGuest: new Map(),
  activeId: null,
  nextId: 1,
  settings: { searchEngine: 'duckduckgo', adblock: true, theme: 'dark', bookmarks: [] },
  blocker: { state: 'loading', fallback: false, networkFilters: 0, cosmeticFilters: 0, lists: 0 },
  sessionBlocked: 0,
  updateDownloading: false,
  updateVersion: '',
  knownLogins: new Set(),
  pendingLogin: null,
};

const els = {
  tabs: document.getElementById('tabs'),
  views: document.getElementById('views'),
  newTabBtn: document.getElementById('new-tab-btn'),
  winMin: document.getElementById('win-min'),
  winMax: document.getElementById('win-max'),
  winMaxIcon: document.getElementById('win-max-icon'),
  winClose: document.getElementById('win-close'),
  backBtn: document.getElementById('back-btn'),
  forwardBtn: document.getElementById('forward-btn'),
  reloadBtn: document.getElementById('reload-btn'),
  reloadIcon: document.getElementById('reload-icon'),
  omnibox: document.getElementById('omnibox'),
  addressInput: document.getElementById('address-input'),
  siteIcon: document.getElementById('site-icon'),
  siteIconUse: document.getElementById('site-icon-use'),
  bookmarkBtn: document.getElementById('bookmark-btn'),
  shieldBtn: document.getElementById('shield-btn'),
  shieldCount: document.getElementById('shield-count'),
  shieldPanel: document.getElementById('shield-panel'),
  shieldStatusDot: document.getElementById('shield-status-dot'),
  shieldBigCount: document.getElementById('shield-big-count'),
  shieldBigLabel: document.getElementById('shield-big-label'),
  domainList: document.getElementById('domain-list'),
  shieldSwitch: document.getElementById('shield-switch'),
  shieldFilterDesc: document.getElementById('shield-filter-desc'),
  shieldSettings: document.getElementById('shield-settings'),
  menuBtn: document.getElementById('menu-btn'),
  menuPanel: document.getElementById('menu-panel'),
  menuNewTab: document.getElementById('menu-new-tab'),
  menuPrivateTab: document.getElementById('menu-private-tab'),
  menuBookmark: document.getElementById('menu-bookmark'),
  menuBookmarkLabel: document.getElementById('menu-bookmark-label'),
  menuSettings: document.getElementById('menu-settings'),
  menuQuit: document.getElementById('menu-quit'),
  bookmarksBar: document.getElementById('bookmarks-bar'),
  bookmarks: document.getElementById('bookmarks'),
  newtab: document.getElementById('newtab'),
  greeting: document.getElementById('greeting'),
  newtabForm: document.getElementById('newtab-form'),
  newtabInput: document.getElementById('newtab-input'),
  newtabEyebrowIcon: document.getElementById('newtab-eyebrow-icon'),
  newtabEyebrowText: document.getElementById('newtab-eyebrow-text'),
  newtabSub: document.getElementById('newtab-sub'),
  newtabPrivateBtn: document.getElementById('newtab-private-btn'),
  quickLinks: document.getElementById('quick-links'),
  quickLinksEmpty: document.getElementById('quick-links-empty'),
  quickLinksMore: document.getElementById('quick-links-more'),
  protectionPill: document.getElementById('protection-pill'),
  protectionText: document.getElementById('protection-text'),
  loadingBar: document.getElementById('loading-bar'),
  errorView: document.getElementById('error-view'),
  errorTitle: document.getElementById('error-title'),
  errorMessage: document.getElementById('error-message'),
  errorUrl: document.getElementById('error-url'),
  errorRetry: document.getElementById('error-retry'),
  settingsModal: document.getElementById('settings-modal'),
  settingsClose: document.getElementById('settings-close'),
  searchEngine: document.getElementById('search-engine'),
  adblockSwitch: document.getElementById('adblock-switch'),
  filterStatus: document.getElementById('filter-status'),
  themeControl: document.getElementById('theme-control'),
  appVersion: document.getElementById('app-version'),
  runtimeInfo: document.getElementById('runtime-info'),
  updateStatus: document.getElementById('update-status'),
  updateCheck: document.getElementById('update-check'),
  updateDownload: document.getElementById('update-download'),
  updateToast: document.getElementById('update-toast'),
  updateText: document.getElementById('update-text'),
  updateInstall: document.getElementById('update-install'),
  updateDismiss: document.getElementById('update-dismiss'),
  findBar: document.getElementById('find-bar'),
  findInput: document.getElementById('find-input'),
  findCount: document.getElementById('find-count'),
  findPrev: document.getElementById('find-prev'),
  findNext: document.getElementById('find-next'),
  findClose: document.getElementById('find-close'),
  passwordList: document.getElementById('password-list'),
  passwordStatus: document.getElementById('passwords-status'),
  passwordsImport: document.getElementById('passwords-import'),
  passwordFile: document.getElementById('password-file'),
  saveLoginBar: document.getElementById('save-login-bar'),
  saveLoginText: document.getElementById('save-login-text'),
  saveLoginSave: document.getElementById('save-login-save'),
  saveLoginDismiss: document.getElementById('save-login-dismiss'),
};

let chromeFrame = 0;

init();

async function init() {
  if (api.platform === 'darwin') document.body.classList.add('mac');
  updateGreeting();
  bindEvents();
  subscribeEvents();
  applyTheme();
  updateEngineText();
  syncSettingsUI();
  renderProtection();
  renderBookmarks();

  try {
    const data = await api.settings.get();
    if (data?.settings) applySettings(data.settings);
    if (data?.meta?.blockerStatus) state.blocker = data.meta.blockerStatus;
    if (typeof data?.meta?.blockedThisSession === 'number') {
      state.sessionBlocked = data.meta.blockedThisSession;
    }
    if (data?.meta?.appInfo) renderAppInfo(data.meta.appInfo);
    renderBlockerMeta();
  } catch (error) {
    console.error('[aegis] could not load settings', error);
  }

  createTab();
  api.updates
    .get()
    .then((update) => {
      if (update?.ready) showUpdateToast(update.version);
    })
    .catch(() => {});
  api.window
    .isMaximized()
    .then(updateWindowControls)
    .catch(() => {});

  window.setTimeout(() => {
    els.addressInput.focus();
    els.addressInput.select();
  }, 80);
}

function bindEvents() {
  els.newTabBtn.addEventListener('click', () => createTab());
  els.winMin.addEventListener('click', () => api.window.minimize());
  els.winMax.addEventListener('click', () => api.window.toggleMaximize());
  els.winClose.addEventListener('click', () => api.window.close());

  els.backBtn.addEventListener('click', () => navigateHistory('back'));
  els.forwardBtn.addEventListener('click', () => navigateHistory('forward'));
  els.reloadBtn.addEventListener('click', reloadActive);
  els.bookmarkBtn.addEventListener('click', toggleBookmarkActive);
  els.updateCheck.addEventListener('click', runUpdateCheck);
  els.saveLoginSave.addEventListener('click', savePendingLogin);
  els.saveLoginDismiss.addEventListener('click', () => {
    if (state.pendingLogin) state.knownLogins.add(loginKey(state.pendingLogin));
    hideSaveLoginBar();
  });
  els.findInput.addEventListener('input', () => runFind(true, false));
  els.findInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      runFind(!event.shiftKey, true);
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      closeFindBar();
    }
  });
  els.findNext.addEventListener('click', () => runFind(true, true));
  els.findPrev.addEventListener('click', () => runFind(false, true));
  els.findClose.addEventListener('click', () => closeFindBar());
  els.passwordsImport.addEventListener('click', () => els.passwordFile.click());
  els.passwordFile.addEventListener('change', importPasswordFile);
  els.updateDownload.addEventListener('click', () => {
    const action = els.updateDownload.dataset.action;
    if (action === 'install') {
      api.updates.install();
      return;
    }
    if (action === 'download') {
      if (api.platform === 'darwin') startUpdateDownload();
      else if (els.updateDownload.dataset.url) api.app.openExternal(els.updateDownload.dataset.url);
    }
  });

  els.omnibox.addEventListener('submit', (event) => {
    event.preventDefault();
    const value = els.addressInput.value.trim();
    if (!value) return;
    navigateActive(value);
    els.addressInput.blur();
  });

  els.addressInput.addEventListener('focus', () => els.addressInput.select());
  els.addressInput.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    const tab = getActiveTab();
    els.addressInput.value = tab && !tab.isNewTab ? tab.url : '';
    els.addressInput.blur();
  });

  els.newtabForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const value = els.newtabInput.value.trim();
    if (!value) return;
    navigateActive(value);
    els.newtabInput.value = '';
  });

  els.newtabInput.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') els.newtabInput.blur();
  });

  els.newtabPrivateBtn.addEventListener('click', () => createTab(null, { private: true }));

  els.updateInstall.addEventListener('click', () => api.updates.install());
  els.updateDismiss.addEventListener('click', () => {
    els.updateToast.hidden = true;
  });

  els.shieldBtn.addEventListener('click', () => {
    updateShield(getActiveTab());
    togglePopover(els.shieldPanel);
  });

  els.shieldSwitch.addEventListener('click', () => saveSetting({ adblock: !state.settings.adblock }));
  els.shieldSettings.addEventListener('click', () => {
    closePopovers();
    openSettings();
  });

  els.menuBtn.addEventListener('click', () => {
    updateBookmarkButton();
    togglePopover(els.menuPanel);
  });
  els.menuNewTab.addEventListener('click', () => {
    closePopovers();
    createTab();
  });
  els.menuPrivateTab.addEventListener('click', () => {
    closePopovers();
    createTab(null, { private: true });
  });
  els.menuBookmark.addEventListener('click', () => {
    closePopovers();
    toggleBookmarkActive();
  });
  els.menuSettings.addEventListener('click', () => {
    closePopovers();
    openSettings();
  });
  els.menuQuit.addEventListener('click', () => api.app.quit());

  els.settingsClose.addEventListener('click', closeSettings);
  els.settingsModal.addEventListener('click', (event) => {
    if (event.target === els.settingsModal) closeSettings();
  });

  els.searchEngine.addEventListener('change', () => {
    saveSetting({ searchEngine: els.searchEngine.value });
  });

  els.adblockSwitch.addEventListener('click', () => {
    saveSetting({ adblock: !state.settings.adblock });
  });

  els.themeControl.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-theme-choice]');
    if (!button) return;
    saveSetting({ theme: button.dataset.themeChoice });
  });

  els.errorRetry.addEventListener('click', retryActive);

  document.addEventListener('click', (event) => {
    if (!event.target.closest('.popover-anchor')) closePopovers();
  });

  window.addEventListener('keydown', onWindowKeydown);
}

function subscribeEvents() {
  api.blocker.onBlocked(onBlockedEvent);
  api.settings.onBlockerStatus(onBlockerStatus);
  api.tabs.onOpenUrl((payload) => {
    if (!payload || typeof payload.url !== 'string') return;
    if (!/^https?:\/\//i.test(payload.url)) return;
    createTab(payload.url, { private: Boolean(payload.private) });
  });
  api.app.onShortcut(handleShortcut);
  api.window.onMaximizedChange(updateWindowControls);
  api.updates.onReady((payload) => showUpdateToast(payload?.version));
  api.passwords.onChange(() => {
    if (els.settingsModal.classList.contains('open')) renderPasswords();
  });
  api.updates.onProgress((payload) => {
    if (!state.updateDownloading || !payload || payload.done) return;
    if (payload.total) {
      const percent = Math.round((payload.received / payload.total) * 100);
      els.updateStatus.textContent = `Downloading Aegis ${state.updateVersion}… ${percent}%`;
    } else {
      const megabytes = Math.round(payload.received / 1048576);
      els.updateStatus.textContent = `Downloading Aegis ${state.updateVersion}… ${megabytes} MB`;
    }
  });

  systemTheme.addEventListener('change', () => {
    if (state.settings.theme === 'system') applyTheme();
  });
}

function showUpdateToast(version) {
  els.updateText.textContent = version
    ? `Aegis ${version} is ready. Restart to install.`
    : 'Aegis update is ready. Restart to install.';
  els.updateToast.hidden = false;
}

async function runUpdateCheck() {
  els.updateCheck.disabled = true;
  els.updateCheck.textContent = 'Checking';
  els.updateStatus.textContent = 'Looking for the newest release on GitHub…';
  els.updateDownload.hidden = true;
  els.updateDownload.dataset.action = '';
  els.updateDownload.dataset.url = '';

  let result = null;
  try {
    result = await api.updates.check();
  } catch (error) {
    console.error('[aegis] could not check for updates', error);
  } finally {
    els.updateCheck.disabled = false;
    els.updateCheck.textContent = 'Check';
  }

  if (!result) {
    els.updateStatus.textContent = 'Could not check for updates. Try again later.';
    return;
  }
  if (result.error) {
    els.updateStatus.textContent = result.error;
    return;
  }
  if (!result.newer) {
    els.updateStatus.textContent = `Aegis ${result.current} is the newest version.`;
    return;
  }
  state.updateVersion = result.latest;
  if (result.ready) {
    els.updateStatus.textContent = `Aegis ${result.latest} is ready to install.`;
    els.updateDownload.textContent = 'Restart';
    els.updateDownload.dataset.action = 'install';
    els.updateDownload.hidden = false;
    return;
  }
  if (result.auto) {
    els.updateStatus.textContent = `Downloading Aegis ${result.latest}. A notice shows when it is ready.`;
    return;
  }

  const moveIt =
    api.platform === 'darwin'
      ? 'Download it, then drag Aegis to Applications.'
      : 'Download the new installer.';
  els.updateStatus.textContent = `Aegis ${result.latest} is available. ${moveIt}`;
  els.updateDownload.textContent = 'Download';
  els.updateDownload.dataset.action = 'download';
  els.updateDownload.dataset.url = result.downloadUrl || '';
  els.updateDownload.hidden = false;
}

async function startUpdateDownload() {
  state.updateDownloading = true;
  els.updateDownload.disabled = true;
  els.updateDownload.textContent = 'Downloading';
  els.updateStatus.textContent = `Downloading Aegis ${state.updateVersion}…`;

  let result = null;
  try {
    result = await api.updates.download();
  } catch (error) {
    console.error('[aegis] could not download the update', error);
  } finally {
    state.updateDownloading = false;
    els.updateDownload.disabled = false;
  }

  if (!result?.ok) {
    els.updateStatus.textContent = result?.error || 'Could not download the update. Try again.';
    els.updateDownload.textContent = 'Download';
    return;
  }

  els.updateDownload.textContent = 'Download';
  els.updateDownload.hidden = true;
  els.updateStatus.textContent =
    'The DMG is in your Downloads folder and is open now. Drag Aegis to Applications, then open it again.';
}

const findState = { text: '', requestId: 0 };

function openFindBar() {
  const tab = getActiveTab();
  if (!tab?.webview) return;

  els.findBar.hidden = false;
  els.findInput.focus();
  els.findInput.select();
  if (els.findInput.value) runFind(true, false);
}

function closeFindBar() {
  const tab = getActiveTab();
  els.findBar.hidden = true;
  els.findInput.value = '';
  els.findCount.textContent = '';
  findState.text = '';
  findState.requestId = 0;

  if (tab?.webview) {
    try {
      tab.webview.stopFindInPage('clearSelection');
    } catch {
      // The page closed.
    }
  }
}

function runFind(forward, findNext) {
  const tab = getActiveTab();
  if (!tab?.webview || els.findBar.hidden) return;

  const text = els.findInput.value;
  if (!text) {
    findState.text = '';
    els.findCount.textContent = '';
    try {
      tab.webview.stopFindInPage('clearSelection');
    } catch {
      // The page closed.
    }
    return;
  }

  const same = text === findState.text;
  try {
    findState.requestId = tab.webview.findInPage(text, {
      forward,
      findNext: same && findNext,
    });
  } catch {
    // The page closed.
  }
  findState.text = text;
}

function onWindowKeydown(event) {
  if (event.defaultPrevented) return;
  const key = event.key.toLowerCase();
  const ctrl = event.ctrlKey || event.metaKey;
  let command = null;

  if (ctrl && !event.altKey) {
    if (key === 'tab') command = event.shiftKey ? 'prev-tab' : 'next-tab';
    else if (event.shiftKey && key === 'n') command = 'new-private-tab';
    else if (!event.shiftKey) {
      if (key === 't' || key === 'n') command = 'new-tab';
      else if (key === 'w') command = 'close-tab';
      else if (key === 'l') command = 'focus-address';
      else if (key === 'd') command = 'toggle-bookmark';
      else if (key === 'r') command = 'reload';
      else if (key === 'f') command = 'find';
      else if (key === ',') command = 'settings';
    }
  }

  if (!command && event.altKey && !ctrl) {
    if (event.key === 'ArrowLeft') command = 'back';
    if (event.key === 'ArrowRight') command = 'forward';
  }

  if (!command && event.key === 'F5') command = 'reload';

  if (command) {
    event.preventDefault();
    handleShortcut(command);
    return;
  }

  if (event.key === 'Escape') {
    if (!els.findBar.hidden) {
      closeFindBar();
      return;
    }
    if (els.settingsModal.classList.contains('open')) {
      closeSettings();
      return;
    }
    closePopovers();
  }
}

function handleShortcut(command) {
  switch (command) {
    case 'new-tab':
      createTab();
      break;
    case 'new-private-tab':
      createTab(null, { private: true });
      break;
    case 'close-tab':
      if (state.activeId != null) closeTab(state.activeId);
      break;
    case 'focus-address':
      closeSettings();
      closePopovers();
      els.addressInput.focus();
      els.addressInput.select();
      break;
    case 'toggle-bookmark':
      toggleBookmarkActive();
      break;
    case 'reload':
      reloadActive();
      break;
    case 'next-tab':
      cycleTab(1);
      break;
    case 'prev-tab':
      cycleTab(-1);
      break;
    case 'back':
      navigateHistory('back');
      break;
    case 'forward':
      navigateHistory('forward');
      break;
    case 'settings':
      openSettings();
      break;
    case 'find':
      openFindBar();
      break;
    default:
      break;
  }
}

function createTab(url = null, { activate = true, private: isPrivate = false } = {}) {
  closeSettings();
  closePopovers();

  const id = state.nextId++;
  const tab = {
    id,
    title: isPrivate ? 'Private tab' : 'New Tab',
    url: '',
    private: Boolean(isPrivate),
    webview: null,
    webContentsId: null,
    loading: false,
    blocked: 0,
    domains: new Map(),
    isNewTab: true,
    error: null,
    hasLoaded: false,
  };

  const tabEl = document.createElement('div');
  tabEl.className = isPrivate ? 'tab private' : 'tab';
  tabEl.dataset.tabId = String(id);
  tabEl.setAttribute('role', 'tab');
  tabEl.setAttribute('aria-selected', 'false');
  tabEl.title = tab.title;
  tabEl.innerHTML = `
    <span class="tab-icon"><svg class="icon" aria-hidden="true"><use href="${isPrivate ? '#i-mask' : '#i-globe'}"></use></svg></span>
    <img class="tab-favicon" alt="" hidden />
    <span class="tab-title">${isPrivate ? 'Private tab' : 'New Tab'}</span>
    <button class="tab-close" type="button" tabindex="-1" title="Close tab" aria-label="Close tab">
      <svg class="icon" aria-hidden="true"><use href="#i-close"></use></svg>
    </button>`;

  tabEl.addEventListener('click', (event) => {
    if (event.target.closest('.tab-close')) return;
    selectTab(id);
  });
  tabEl.addEventListener('auxclick', (event) => {
    if (event.button !== 1) return;
    event.preventDefault();
    closeTab(id);
  });
  tabEl.querySelector('.tab-close').addEventListener('click', (event) => {
    event.stopPropagation();
    closeTab(id);
  });

  const pageEl = document.createElement('div');
  pageEl.className = 'page';
  pageEl.dataset.tabId = String(id);
  pageEl.hidden = true;

  tab.el = tabEl;
  tab.pageEl = pageEl;
  state.tabs.set(id, tab);
  state.order.push(id);
  els.tabs.append(tabEl);
  els.views.append(pageEl);

  if (activate) selectTab(id);
  if (url) navigateTab(tab, url);
  return tab;
}

function selectTab(id) {
  if (!state.tabs.has(id)) return;
  if (!els.findBar.hidden) closeFindBar();
  state.activeId = id;
  renderActiveTab();

  const tab = state.tabs.get(id);
  if (tab?.webview) {
    try {
      tab.webview.focus();
    } catch {
      /* guest is not ready yet */
    }
  }
  tab?.el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function closeTab(id) {
  const tab = state.tabs.get(id);
  if (!tab) return;

  const index = state.order.indexOf(id);
  const wasActive = state.activeId === id;

  state.order.splice(index, 1);
  state.tabs.delete(id);
  if (tab.webContentsId != null) state.byGuest.delete(tab.webContentsId);
  tab.el.remove();
  tab.pageEl.remove();

  if (tab.private && ![...state.tabs.values()].some((item) => item.private)) {
    api.private.clear().catch(() => {});
  }

  if (!wasActive) return;

  if (state.order.length === 0) {
    state.activeId = null;
    createTab();
    return;
  }

  selectTab(state.order[Math.min(index, state.order.length - 1)]);
}

function cycleTab(direction) {
  if (state.order.length < 2) return;
  const index = state.order.indexOf(state.activeId);
  const next = state.order[(index + direction + state.order.length) % state.order.length];
  selectTab(next);
}

function renderActiveTab() {
  const tab = getActiveTab();
  updateBookmarkButton();

  for (const item of state.tabs.values()) {
    const active = item.id === tab?.id;
    item.el.classList.toggle('active', active);
    item.el.setAttribute('aria-selected', String(active));
    item.pageEl.hidden = !active;
  }

  if (!tab) {
    els.newtab.hidden = false;
    els.errorView.hidden = true;
    els.addressInput.value = '';
    renderNewTab(null);
    updateShield(null);
    updateNavButtons();
    updateLoadingUI();
    renderProtection();
    return;
  }

  els.newtab.hidden = !tab.isNewTab;
  renderNewTab(tab);
  if (tab.error) renderErrorView(tab.error);
  else els.errorView.hidden = true;

  els.addressInput.value = tab.isNewTab ? '' : tab.url;
  updateSiteIcon(tab);
  updateShield(tab);
  updateNavButtons();
  updateLoadingUI();
  renderProtection();
}

function renderNewTab(tab) {
  const isPrivate = Boolean(tab?.private);
  els.newtab.classList.toggle('private', isPrivate);
  els.newtabEyebrowIcon.setAttribute('href', isPrivate ? '#i-mask' : '#i-shield-check');
  els.newtabEyebrowText.textContent = isPrivate ? 'Aegis private' : 'Aegis';
  els.greeting.textContent = isPrivate ? 'Private browsing' : greetingForTime();
  els.newtabSub.textContent = isPrivate
    ? 'This tab uses a separate session. Your normal sign-ins stay separate.'
    : 'The web, without the noise.';
  els.newtabPrivateBtn.hidden = isPrivate;
}

function ensureWebview(tab) {
  if (tab.webview) return tab.webview;

  const webview = document.createElement('webview');
  webview.className = 'guest';
  webview.setAttribute('partition', tab.private ? 'private' : 'persist:aegis');
  webview.setAttribute('allowpopups', '');
  webview.setAttribute('webpreferences', 'contextIsolation=yes');
  tab.pageEl.append(webview);
  tab.webview = webview;

  bindWebview(tab, webview);
  refreshGuestId(tab);
  return webview;
}

function refreshGuestId(tab) {
  if (!tab.webview) return;
  try {
    const id = tab.webview.getWebContentsId();
    if (!id) return;
    tab.webContentsId = id;
    state.byGuest.set(id, tab);
  } catch {
    /* the guest is not attached yet */
  }
}

function bindWebview(tab, webview) {
  webview.addEventListener('ipc-message', (event) => handleGuestMessage(tab, webview, event));
  webview.addEventListener('found-in-page', (event) => {
    if (els.findBar.hidden) return;
    const result = event.result || event;
    const matches = Number(result.matches) || 0;
    const ordinal = Number(result.activeMatchOrdinal) || 0;
    els.findCount.textContent = matches ? `${ordinal}/${matches}` : '0/0';
  });
  webview.addEventListener('did-attach', () => refreshGuestId(tab));
  webview.addEventListener('dom-ready', () => refreshGuestId(tab));

  webview.addEventListener('did-start-loading', () => {
    tab.loading = true;
    if (isActive(tab)) updateLoadingUI();
  });

  webview.addEventListener('did-stop-loading', () => {
    tab.loading = false;
    if (isActive(tab)) {
      updateLoadingUI();
      updateNavButtons();
    }
  });

  webview.addEventListener('did-start-navigation', (event) => {
    if (!event.isMainFrame || event.isInPlace) return;
    tab.blocked = 0;
    tab.domains.clear();
    tab.error = null;
    if (isActive(tab)) {
      els.errorView.hidden = true;
      updateShield(tab);
    }
  });

  webview.addEventListener('did-navigate', (event) => {
    tab.url = event.url;
    tab.isNewTab = false;
    tab.error = null;
    if (!isActive(tab)) return;
    els.addressInput.value = event.url;
    els.newtab.hidden = true;
    els.errorView.hidden = true;
    updateSiteIcon(tab);
    updateNavButtons();
    updateBookmarkButton();
    renderProtection();
  });

  webview.addEventListener('did-navigate-in-page', (event) => {
    if (!event.isMainFrame) return;
    tab.url = event.url;
    if (!isActive(tab)) return;
    els.addressInput.value = event.url;
    updateSiteIcon(tab);
    updateNavButtons();
    updateBookmarkButton();
  });

  webview.addEventListener('page-title-updated', (event) => {
    tab.title = event.title || 'Untitled';
    renderTabLabel(tab);
    syncBookmarkTitle(tab);
  });

  webview.addEventListener('page-favicon-updated', (event) => {
    const favicon = Array.isArray(event.favicons)
      ? event.favicons.find((url) => /^(https?|data):/i.test(url))
      : '';
    if (favicon) setFavicon(tab, favicon);
  });

  webview.addEventListener('did-fail-load', (event) => {
    if (!event.isMainFrame || event.errorCode === -3) return;
    tab.loading = false;
    tab.error = {
      title: 'This page could not load',
      message: friendlyError(event.errorCode, event.errorDescription),
      url: event.validatedURL || tab.url,
    };
    tab.title = 'Page not available';
    renderTabLabel(tab);
    if (!isActive(tab)) return;
    renderErrorView(tab.error);
    updateLoadingUI();
    updateNavButtons();
  });

  webview.addEventListener('render-process-gone', () => {
    tab.loading = false;
    tab.error = {
      title: 'This page crashed',
      message: 'The page stopped working. Reload it to try again.',
      url: tab.url,
    };
    tab.title = 'Page crashed';
    renderTabLabel(tab);
    if (!isActive(tab)) return;
    renderErrorView(tab.error);
    updateLoadingUI();
  });
}

function navigateActive(value) {
  const tab = getActiveTab();
  if (!tab) return;
  navigateTab(tab, value);
}

function navigateTab(tab, input) {
  const url = resolveInput(input);
  if (!url) return;

  closeSettings();
  closePopovers();

  const webview = ensureWebview(tab);
  tab.isNewTab = false;
  tab.error = null;
  tab.url = url;

  if (isActive(tab)) {
    els.errorView.hidden = true;
    els.newtab.hidden = true;
    els.addressInput.value = url;
    updateSiteIcon(tab);
    updateLoadingUI();
    updateNavButtons();
    updateBookmarkButton();
  }

  try {
    if (!tab.hasLoaded) {
      tab.hasLoaded = true;
      webview.src = url;
    } else {
      webview.loadURL(url).catch(() => {});
    }
  } catch (error) {
    console.error('[aegis] navigation failed', error);
  }
}

function resolveInput(raw) {
  const text = String(raw || '').trim();
  if (!text) return null;
  if (/^https?:\/\//i.test(text)) return text;

  const scheme = text.match(/^([a-z][a-z0-9+.-]*):/i);
  if (scheme) {
    const rest = text.slice(scheme[0].length);
    const isPort = /^\d{1,5}(\/|$)/.test(rest);
    if (!isPort) return null;
  }

  if (!/\s/.test(text)) {
    const isLocal =
      /^localhost(:\d+)?(\/|$)/i.test(text) || /^\d{1,3}(\.\d{1,3}){3}(:\d+)?(\/|$)/.test(text);
    if (isLocal) return `http://${text}`;
    if (/^[^\s/]+\.[^\s/]{2,}(:\d+)?([/?#].*)?$/.test(text)) return `https://${text}`;
  }

  const engine = ENGINES[state.settings.searchEngine] || ENGINES.duckduckgo;
  return engine.search + encodeURIComponent(text);
}

function navigateHistory(direction) {
  const webview = getActiveTab()?.webview;
  if (!webview) return;
  try {
    if (direction === 'back' && webview.canGoBack()) webview.goBack();
    else if (direction === 'forward' && webview.canGoForward()) webview.goForward();
  } catch {
    /* guest is not ready */
  }
}

function reloadActive() {
  const tab = getActiveTab();
  if (!tab?.webview) return;
  try {
    if (tab.loading) tab.webview.stop();
    else tab.webview.reload();
  } catch {
    /* guest is not ready */
  }
}

function retryActive() {
  const tab = getActiveTab();
  if (!tab) return;
  tab.error = null;
  els.errorView.hidden = true;
  if (tab.webview) {
    try {
      tab.webview.reload();
    } catch {
      /* guest is not ready */
    }
  } else if (tab.url) {
    navigateTab(tab, tab.url);
  }
}

function updateNavButtons() {
  const tab = getActiveTab();
  const webview = tab?.webview;
  let canGoBack = false;
  let canGoForward = false;

  if (webview) {
    try {
      canGoBack = webview.canGoBack();
      canGoForward = webview.canGoForward();
    } catch {
      /* guest is not ready */
    }
  }

  els.backBtn.disabled = !canGoBack;
  els.forwardBtn.disabled = !canGoForward;
  els.reloadBtn.disabled = !webview;
}

function updateLoadingUI() {
  const tab = getActiveTab();
  const loading = Boolean(tab?.loading && tab.webview);
  els.loadingBar.hidden = !loading;
  els.reloadIcon.setAttribute('href', loading ? '#i-close' : '#i-reload');
  els.reloadBtn.title = loading ? 'Stop loading' : 'Reload (Ctrl+R)';
  els.reloadBtn.setAttribute('aria-label', loading ? 'Stop loading' : 'Reload');
}

function updateSiteIcon(tab) {
  els.siteIcon.classList.remove('insecure');
  els.siteIcon.classList.toggle('private', Boolean(tab?.private));

  if (!tab || tab.isNewTab) {
    els.siteIconUse.setAttribute('href', tab?.private ? '#i-mask' : '#i-shield');
    els.siteIcon.title = tab?.private ? 'Private tab' : 'Aegis';
    return;
  }

  if (/^https:/i.test(tab.url)) {
    els.siteIconUse.setAttribute('href', '#i-lock');
    els.siteIcon.title = 'Secure connection';
  } else if (/^http:/i.test(tab.url)) {
    els.siteIconUse.setAttribute('href', '#i-globe');
    els.siteIcon.title = 'Not secure';
    els.siteIcon.classList.add('insecure');
  } else {
    els.siteIconUse.setAttribute('href', '#i-globe');
    els.siteIcon.title = '';
  }
}

function updateShield(tab) {
  const count = tab?.blocked || 0;
  const on = state.settings.adblock;

  els.shieldCount.hidden = count === 0;
  els.shieldCount.textContent = formatCount(count);
  els.shieldBtn.classList.toggle('active', on && count > 0);
  els.shieldBtn.classList.toggle('off', !on);

  const label = !on
    ? 'Ad blocking is paused'
    : count === 0
      ? 'Privacy shield'
      : `${formatNumber(count)} ads and trackers blocked on this page`;
  els.shieldBtn.title = label;
  els.shieldBtn.setAttribute('aria-label', label);

  els.shieldBigCount.textContent = on ? formatNumber(count) : '—';
  els.shieldBigLabel.textContent = on
    ? count === 1
      ? 'ad or tracker blocked on this page'
      : 'ads & trackers blocked on this page'
    : 'Ad blocking is paused';
  els.shieldPanel.classList.toggle('paused', !on);
  els.shieldStatusDot.dataset.state = !on ? 'paused' : state.blocker.state;
  syncSwitch(els.shieldSwitch, on);
  renderDomains(tab);
}

function renderDomains(tab) {
  const entries = tab
    ? [...tab.domains.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4)
    : [];

  els.domainList.replaceChildren();
  els.domainList.hidden = entries.length === 0;

  for (const [host, count] of entries) {
    const row = document.createElement('div');
    row.className = 'domain-row';

    const name = document.createElement('span');
    name.className = 'domain-name';
    name.textContent = host;

    const value = document.createElement('span');
    value.className = 'domain-count';
    value.textContent = formatCount(count);

    row.append(name, value);
    els.domainList.append(row);
  }
}

function renderProtection() {
  const on = state.settings.adblock;
  const status = state.blocker.state;
  let text = 'Ad blocking is on';
  let mode = '';

  if (!on) {
    text = 'Ad blocking is paused';
    mode = 'paused';
  } else if (status === 'loading') {
    text = 'Loading filter lists…';
  } else if (status === 'error') {
    text = 'Ad blocking is unavailable';
    mode = 'warn';
  } else if (state.sessionBlocked > 0) {
    text =
      state.sessionBlocked === 1
        ? '1 ad or tracker blocked this session'
        : `${formatNumber(state.sessionBlocked)} ads & trackers blocked this session`;
  }

  els.protectionText.textContent = text;
  els.protectionPill.classList.toggle('paused', mode === 'paused');
  els.protectionPill.classList.toggle('warn', mode === 'warn');
}

function renderBlockerMeta() {
  els.filterStatus.textContent = blockerLabel();
  els.shieldFilterDesc.textContent = state.settings.adblock
    ? blockerLabel()
    : 'Ad blocking is paused';
}

function blockerLabel() {
  const status = state.blocker;
  if (status.state === 'loading') return 'Loading filter lists…';
  if (status.state === 'error') return 'Filter lists are unavailable. Ads are not blocked.';
  const source = status.fallback ? 'Built-in list' : 'EasyList & EasyPrivacy';
  return `${source} · ${formatNumber(status.networkFilters)} network rules`;
}

function onBlockedEvent(payload) {
  if (!payload) return;
  state.sessionBlocked += 1;

  const tab = state.byGuest.get(payload.tabId);
  if (tab) {
    tab.blocked += 1;
    if (payload.host) {
      tab.domains.set(payload.host, (tab.domains.get(payload.host) || 0) + 1);
    }
  }

  scheduleChromeUpdate();
}

function onBlockerStatus(status) {
  if (!status) return;
  state.blocker = status;
  renderBlockerMeta();
  updateShield(getActiveTab());
  renderProtection();
}

function scheduleChromeUpdate() {
  if (chromeFrame) return;
  chromeFrame = requestAnimationFrame(() => {
    chromeFrame = 0;
    updateShield(getActiveTab());
    renderProtection();
  });
}

async function saveSetting(patch) {
  const previous = { ...state.settings };
  applySettings(patch);

  try {
    const result = await api.settings.update(patch);
    if (result?.settings) applySettings(result.settings);
    if (result?.meta?.blockerStatus) {
      state.blocker = result.meta.blockerStatus;
      renderBlockerMeta();
    }
  } catch (error) {
    console.error('[aegis] could not save settings', error);
    applySettings(previous);
  }
}

function applySettings(next) {
  state.settings = { ...state.settings, ...next };
  applyTheme();
  updateEngineText();
  syncSettingsUI();
  updateShield(getActiveTab());
  renderProtection();
  renderBookmarks();
}

function applyTheme() {
  const theme = state.settings.theme;
  const resolved = theme === 'system' ? (systemTheme.matches ? 'dark' : 'light') : theme;
  document.documentElement.dataset.theme = resolved;
}

function updateEngineText() {
  const engine = ENGINES[state.settings.searchEngine] || ENGINES.duckduckgo;
  els.addressInput.placeholder = `Search with ${engine.name} or enter address`;
  els.newtabInput.placeholder = `Search with ${engine.name}`;
}

function syncSettingsUI() {
  els.searchEngine.value = state.settings.searchEngine;
  syncSwitch(els.adblockSwitch, state.settings.adblock);
  syncSwitch(els.shieldSwitch, state.settings.adblock);

  for (const button of els.themeControl.querySelectorAll('button[data-theme-choice]')) {
    const selected = button.dataset.themeChoice === state.settings.theme;
    button.classList.toggle('selected', selected);
    button.setAttribute('aria-pressed', String(selected));
  }

  renderBlockerMeta();
}

function syncSwitch(button, on) {
  button.classList.toggle('on', Boolean(on));
  button.setAttribute('aria-checked', String(Boolean(on)));
}

function bookmarkKey(url) {
  try {
    return new URL(url).href;
  } catch {
    return String(url || '');
  }
}

function findBookmark(url) {
  const key = bookmarkKey(url);
  return (state.settings.bookmarks || []).find((item) => bookmarkKey(item.url) === key) || null;
}

function bookmarkTitle(title, url) {
  const text = String(title || '').replace(/\s+/g, ' ').trim();
  if (text && !GENERIC_BOOKMARK_TITLES.has(text)) return text.slice(0, 120);

  try {
    return new URL(url).hostname.replace(/^www\./, '') || url;
  } catch {
    return url;
  }
}

function renderBookmarks() {
  const bookmarks = Array.isArray(state.settings.bookmarks) ? state.settings.bookmarks : [];
  els.bookmarksBar.hidden = bookmarks.length === 0;
  els.bookmarks.replaceChildren();

  for (const bookmark of bookmarks) {
    const item = document.createElement('div');
    item.className = 'bookmark';
    item.setAttribute('role', 'listitem');

    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'bookmark-open';
    open.title = bookmark.url;
    open.setAttribute('aria-label', `Open ${bookmark.title}`);
    open.innerHTML =
      '<svg class="icon" aria-hidden="true"><use href="#i-globe"></use></svg>' +
      '<span class="bookmark-label"></span>';
    open.querySelector('.bookmark-label').textContent = bookmark.title;
    open.addEventListener('click', () => navigateActive(bookmark.url));
    open.addEventListener('auxclick', (event) => {
      if (event.button !== 1) return;
      event.preventDefault();
      createTab(bookmark.url, { private: Boolean(getActiveTab()?.private) });
    });

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'bookmark-remove';
    remove.title = 'Remove bookmark';
    remove.setAttribute('aria-label', `Remove bookmark ${bookmark.title}`);
    remove.innerHTML = '<svg class="icon" aria-hidden="true"><use href="#i-close"></use></svg>';
    remove.addEventListener('click', () => removeBookmark(bookmark.url));

    item.append(open, remove);
    els.bookmarks.append(item);
  }

  updateBookmarkButton();
  renderQuickBookmarks();
}

function bookmarkMonogram(bookmark) {
  const title = String(bookmark.title || '').trim();
  const words = title.split(/\s+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  if (title) return title.slice(0, 2).toUpperCase();

  try {
    const host = new URL(bookmark.url).hostname.replace(/^www\./, '');
    return host.slice(0, 2).toUpperCase() || '?';
  } catch {
    return '?';
  }
}

function bookmarkTileColor(bookmark) {
  const key = bookmarkKey(bookmark.url);
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return BOOKMARK_TILE_COLORS[hash % BOOKMARK_TILE_COLORS.length];
}

function renderQuickBookmarks() {
  const bookmarks = Array.isArray(state.settings.bookmarks) ? state.settings.bookmarks : [];
  const shown = bookmarks.slice(-QUICK_BOOKMARK_LIMIT);

  els.quickLinks.replaceChildren();
  els.quickLinks.hidden = shown.length === 0;
  els.quickLinksEmpty.hidden = bookmarks.length > 0;
  els.quickLinksMore.hidden = bookmarks.length <= QUICK_BOOKMARK_LIMIT;

  for (const bookmark of shown) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'quick-link';
    button.title = bookmark.url;

    const icon = document.createElement('span');
    icon.className = 'quick-link-icon';
    icon.style.setProperty('--tile-color', bookmarkTileColor(bookmark));
    icon.textContent = bookmarkMonogram(bookmark);

    const label = document.createElement('span');
    label.className = 'quick-link-label';
    label.textContent = bookmark.title;

    button.append(icon, label);
    button.addEventListener('click', () => navigateActive(bookmark.url));
    button.addEventListener('auxclick', (event) => {
      if (event.button !== 1) return;
      event.preventDefault();
      createTab(bookmark.url, { private: Boolean(getActiveTab()?.private) });
    });
    els.quickLinks.append(button);
  }
}

function updateBookmarkButton() {
  const tab = getActiveTab();
  const url = tab && !tab.isNewTab && /^https?:\/\//i.test(tab.url) ? tab.url : '';
  const saved = Boolean(url && findBookmark(url));

  els.bookmarkBtn.disabled = !url;
  els.bookmarkBtn.classList.toggle('active', saved);
  els.bookmarkBtn.setAttribute('aria-pressed', String(saved));

  const label = !url
    ? 'Open a page to bookmark it'
    : saved
      ? 'Remove bookmark (Ctrl+D)'
      : 'Bookmark this page (Ctrl+D)';
  els.bookmarkBtn.title = label;
  els.bookmarkBtn.setAttribute('aria-label', label);

  els.menuBookmark.disabled = !url;
  els.menuBookmarkLabel.textContent = saved ? 'Remove bookmark' : 'Bookmark this page';
}

function toggleBookmarkActive() {
  const tab = getActiveTab();
  if (!tab || tab.isNewTab || !/^https?:\/\//i.test(tab.url)) return;

  if (findBookmark(tab.url)) {
    removeBookmark(tab.url);
    return;
  }

  const url = bookmarkKey(tab.url);
  const bookmarks = Array.isArray(state.settings.bookmarks) ? state.settings.bookmarks : [];
  if (bookmarks.some((item) => bookmarkKey(item.url) === url)) return;

  const next = [
    ...bookmarks,
    { url, title: bookmarkTitle(tab.title, url), addedAt: Date.now() },
  ];
  saveSetting({ bookmarks: next });
}

function removeBookmark(url) {
  const key = bookmarkKey(url);
  const bookmarks = Array.isArray(state.settings.bookmarks) ? state.settings.bookmarks : [];
  const next = bookmarks.filter((item) => bookmarkKey(item.url) !== key);
  if (next.length === bookmarks.length) return;
  saveSetting({ bookmarks: next });
}

function syncBookmarkTitle(tab) {
  if (!tab || tab.isNewTab || !/^https?:\/\//i.test(tab.url)) return;
  const bookmark = findBookmark(tab.url);
  if (!bookmark) return;

  const title = bookmarkTitle(tab.title, tab.url);
  if (!title || title === bookmark.title) return;

  const key = bookmarkKey(tab.url);
  const next = state.settings.bookmarks.map((item) =>
    bookmarkKey(item.url) === key ? { ...item, title } : item,
  );
  saveSetting({ bookmarks: next });
}

function renderAppInfo(info) {
  els.appVersion.textContent = `v${info.version}`;
  els.runtimeInfo.textContent = `Electron ${info.electron} · Chromium ${info.chrome}`;
}

function renderTabLabel(tab) {
  const title = tab.title || 'New Tab';
  const titleEl = tab.el.querySelector('.tab-title');
  if (titleEl.textContent !== title) titleEl.textContent = title;
  tab.el.title = tab.url ? `${title}\n${tab.url}` : title;
}

function setFavicon(tab, url) {
  const image = tab.el.querySelector('.tab-favicon');
  const fallback = tab.el.querySelector('.tab-icon');
  image.referrerPolicy = 'no-referrer';
  image.onload = () => {
    image.hidden = false;
    fallback.hidden = true;
  };
  image.onerror = () => {
    image.hidden = true;
    fallback.hidden = false;
  };
  image.src = url;
}

function renderErrorView(error) {
  els.errorTitle.textContent = error.title;
  els.errorMessage.textContent = error.message;
  els.errorUrl.textContent = error.url || '';
  els.errorUrl.hidden = !error.url;
  els.errorView.hidden = false;
  els.newtab.hidden = true;
}

function friendlyError(code, description) {
  switch (code) {
    case -105:
      return 'The address could not be found. Check the spelling or your connection.';
    case -106:
      return 'You are offline. Check your internet connection.';
    case -107:
      return 'The site refused the connection.';
    case -118:
      return 'The site took too long to respond.';
    case -102:
      return 'The connection failed. Check your internet connection.';
    default:
      return description
        ? `The site could not be reached (${description}).`
        : 'The site may be offline or unreachable.';
  }
}

function loginKey(login) {
  return `${login.host}|${login.username}|${login.password}`;
}

function handleGuestMessage(tab, webview, event) {
  const payload = event.args?.[0] || {};

  if (event.channel === 'aegis:login-focus') {
    api.passwords
      .forSite(String(payload.host || ''))
      .then((options) => {
        if (!options?.length) return;
        try {
          webview.send('aegis:login-options', options);
        } catch {
          // The page closed before the list arrived.
        }
      })
      .catch(() => {});
    return;
  }

  if (event.channel === 'aegis:fill-request') {
    api.passwords
      .fill({ guestId: tab.webContentsId, id: String(payload.id || '') })
      .catch(() => {});
    return;
  }

  if (event.channel === 'aegis:login-submit') {
    offerToSaveLogin(tab, payload);
  }
}

function offerToSaveLogin(tab, payload) {
  if (tab.private) return;

  const host = String(payload.host || '').trim();
  const username = String(payload.username || '');
  const password = String(payload.password || '');
  if (!host || !password) return;

  const login = { host, username, password, url: String(payload.url || '') };
  if (state.knownLogins.has(loginKey(login))) return;

  state.pendingLogin = login;
  els.saveLoginText.textContent = username
    ? `Save ${username} for ${host}?`
    : `Save a login for ${host}?`;
  els.saveLoginSave.disabled = false;
  els.saveLoginBar.hidden = false;
}

async function savePendingLogin() {
  const pending = state.pendingLogin;
  if (!pending) return;

  els.saveLoginSave.disabled = true;
  const result = await api.passwords.save(pending).catch(() => null);
  els.saveLoginSave.disabled = false;

  if (result?.ok) {
    state.knownLogins.add(loginKey(pending));
    hideSaveLoginBar();
    return;
  }

  els.saveLoginText.textContent = result?.error || 'Could not save this login.';
}

function hideSaveLoginBar() {
  els.saveLoginBar.hidden = true;
  state.pendingLogin = null;
}

async function renderPasswords() {
  let entries = [];
  try {
    entries = await api.passwords.list();
  } catch {
    entries = [];
  }

  els.passwordList.replaceChildren();

  if (!entries.length) {
    const empty = document.createElement('li');
    empty.className = 'password-empty';
    empty.textContent = 'No saved logins yet.';
    els.passwordList.append(empty);
    return;
  }

  for (const entry of entries) {
    const item = document.createElement('li');
    item.className = 'password-item';

    const copy = document.createElement('div');
    copy.className = 'password-copy';

    const user = document.createElement('span');
    user.className = 'password-user';
    user.textContent = entry.username || 'No username';

    const site = document.createElement('span');
    site.className = 'password-site';
    site.textContent = entry.host;

    copy.append(user, site);

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'password-remove';
    remove.textContent = 'Remove';
    remove.addEventListener('click', async () => {
      remove.disabled = true;
      await api.passwords.remove(entry.id).catch(() => {});
      renderPasswords();
    });

    item.append(copy, remove);
    els.passwordList.append(item);
  }
}

async function importPasswordFile() {
  const file = els.passwordFile.files?.[0];
  if (!file) return;

  els.passwordStatus.textContent = 'Reading the file…';

  try {
    const text = await file.text();
    const result = await api.passwords.import(text);
    if (!result?.ok) {
      els.passwordStatus.textContent = result?.error || 'Could not import the file.';
      return;
    }
    els.passwordStatus.textContent = `Imported ${result.added} logins. Updated ${result.updated}. Skipped ${result.skipped}.`;
    renderPasswords();
  } catch {
    els.passwordStatus.textContent = 'Could not read the file.';
  } finally {
    els.passwordFile.value = '';
  }
}

function openSettings() {
  closePopovers();
  syncSettingsUI();
  renderPasswords();
  els.settingsModal.classList.add('open');
  els.settingsModal.setAttribute('aria-hidden', 'false');
  window.setTimeout(() => els.settingsClose.focus(), 40);
}

function closeSettings() {
  els.settingsModal.classList.remove('open');
  els.settingsModal.setAttribute('aria-hidden', 'true');
}

function togglePopover(panel) {
  const open = panel.classList.contains('open');
  closePopovers();
  if (open) return;
  panel.classList.add('open');
  panel.setAttribute('aria-hidden', 'false');
}

function closePopovers() {
  for (const panel of document.querySelectorAll('.popover.open')) {
    panel.classList.remove('open');
    panel.setAttribute('aria-hidden', 'true');
  }
}

function updateWindowControls(maximized) {
  els.winMaxIcon.setAttribute('href', maximized ? '#i-restore' : '#i-maximize');
  els.winMax.title = maximized ? 'Restore down' : 'Maximize';
  els.winMax.setAttribute('aria-label', els.winMax.title);
}

function greetingForTime() {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 12) return 'Good morning';
  if (hour >= 12 && hour < 18) return 'Good afternoon';
  if (hour >= 18 && hour < 23) return 'Good evening';
  return 'Working late';
}

function updateGreeting() {
  els.greeting.textContent = greetingForTime();
}

function getActiveTab() {
  return state.activeId == null ? null : state.tabs.get(state.activeId) || null;
}

function isActive(tab) {
  return Boolean(tab && tab.id === state.activeId);
}

function formatCount(value) {
  const number = Number(value) || 0;
  if (number >= 1000000) return `${(number / 1000000).toFixed(1).replace(/\.0$/, '')}M`;
  if (number >= 1000) return `${(number / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(number);
}

function formatNumber(value) {
  return (Number(value) || 0).toLocaleString('en-US');
}
