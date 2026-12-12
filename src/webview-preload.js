'use strict';

const { ipcRenderer, webFrame } = require('electron');

const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);

const YOUTUBE_CSS = `
.video-ads,
.ytp-ad-module,
.ytp-ad-overlay-container,
.ytp-ad-player-overlay,
.ytp-ad-image-overlay,
.ytp-ad-progress-list,
.ytp-ad-text,
.ytp-ad-survey,
.ytp-ad-button,
.ytp-ad-skip-button-container,
#player-ads,
#masthead-ad,
ytd-display-ad-renderer,
ytd-promoted-sparkles-web-renderer,
ytd-ad-slot-renderer,
ytd-in-feed-ad-layout-renderer,
ytd-banner-promo-renderer,
ytd-statement-banner-renderer,
ytd-promoted-video-renderer,
ytd-compact-promoted-video-renderer,
ytd-engagement-panel-section-list-renderer[target-id="engagement-panel-ads"] {
  display: none !important;
}
`;

// This function is serialized and run in the page's main world. It must not
// reference anything outside its own body.
function youtubeMain() {
  if (window.__aegisYouTubeAds) return;
  window.__aegisYouTubeAds = true;

  const AD_KEYS = [
    'adPlacements',
    'playerAds',
    'adSlots',
    'adBreakParams',
    'adBreakHeartbeatParams',
  ];

  function prunePlayerResponse(value) {
    if (!value || typeof value !== 'object') return value;

    if (Array.isArray(value)) {
      for (const item of value) prunePlayerResponse(item);
      return value;
    }

    for (const key of AD_KEYS) {
      if (Object.prototype.hasOwnProperty.call(value, key)) {
        try {
          delete value[key];
        } catch (_) {
          // Ignore read-only fields.
        }
      }
    }

    if (value.playerConfig && typeof value.playerConfig === 'object') {
      try {
        delete value.playerConfig.adConfig;
      } catch (_) {
        // Ignore read-only fields.
      }
    }

    for (const key of Object.keys(value)) {
      const child = value[key];
      if (child && typeof child === 'object') prunePlayerResponse(child);
    }

    return value;
  }

  function pruneResponse(value) {
    if (!value || typeof value !== 'object') return value;
    if (value.playerResponse) prunePlayerResponse(value.playerResponse);
    prunePlayerResponse(value);
    return value;
  }

  // YouTube embeds the first player response as a global object. Catch that
  // assignment before the player reads it.
  let initialPlayerResponse;
  try {
    Object.defineProperty(window, 'ytInitialPlayerResponse', {
      configurable: true,
      enumerable: true,
      get() {
        return initialPlayerResponse;
      },
      set(value) {
        initialPlayerResponse = pruneResponse(value);
      },
    });
  } catch (_) {
    // Leave the page alone if the property cannot be replaced.
  }

  // Later player responses can arrive as JSON. Remove the ad fields before
  // YouTube's player code sees them.
  const originalParse = JSON.parse;
  JSON.parse = function (text, reviver) {
    const result = originalParse.call(this, text, reviver);
    if (typeof text === 'string' && /adPlacements|playerAds|adSlots/.test(text)) {
      return pruneResponse(result);
    }
    return result;
  };

  if (window.Response && Response.prototype) {
    const originalJson = Response.prototype.json;
    if (typeof originalJson === 'function') {
      Response.prototype.json = async function () {
        const result = await originalJson.call(this);
        if (this.url && this.url.includes('/youtubei/v1/player')) {
          return pruneResponse(result);
        }
        return result;
      };
    }
  }

  const AD_SELECTORS = [
    '.video-ads',
    '.ytp-ad-module',
    '.ytp-ad-overlay-container',
    '.ytp-ad-player-overlay',
    '.ytp-ad-image-overlay',
    '.ytp-ad-progress-list',
    '.ytp-ad-text',
    '.ytp-ad-survey',
    '.ytp-ad-button',
    '.ytp-ad-skip-button-container',
    '#player-ads',
    '#masthead-ad',
    'ytd-display-ad-renderer',
    'ytd-promoted-sparkles-web-renderer',
    'ytd-ad-slot-renderer',
    'ytd-in-feed-ad-layout-renderer',
    'ytd-banner-promo-renderer',
    'ytd-statement-banner-renderer',
    'ytd-promoted-video-renderer',
    'ytd-compact-promoted-video-renderer',
    'ytd-engagement-panel-section-list-renderer[target-id="engagement-panel-ads"]',
  ];

  function removeAds() {
    for (const selector of AD_SELECTORS) {
      for (const element of document.querySelectorAll(selector)) {
        element.remove();
      }
    }

    const player = document.querySelector('.html5-video-player');
    if (!player || !player.classList.contains('ad-showing')) return;

    const skip = player.querySelector(
      '.ytp-ad-skip-button, .ytp-skip-ad-button, .ytp-ad-skip-button-modern, .ytp-skip-button',
    );
    if (skip) {
      try {
        skip.click();
      } catch (_) {
        // Ignore a disabled skip button.
      }
    }

    const video = player.querySelector('video');
    if (video && Number.isFinite(video.duration) && video.duration > 0) {
      try {
        video.currentTime = video.duration;
      } catch (_) {
        // Ignore videos that cannot seek yet.
      }
    }
  }

  const observer = new MutationObserver(removeAds);
  const startObserver = () => {
    if (document.documentElement) {
      observer.observe(document.documentElement, { childList: true, subtree: true });
      removeAds();
    } else {
      setTimeout(startObserver, 10);
    }
  };

  startObserver();
  setInterval(removeAds, 1000);
  document.addEventListener(
    'DOMContentLoaded',
    () => {
      if (window.ytInitialPlayerResponse) pruneResponse(window.ytInitialPlayerResponse);
      removeAds();
    },
    { once: true },
  );
}

// Saved logins: offer to fill a login, and offer to save a new one.

const LOGIN_PANEL_CSS = `
  :host { all: initial; }
  .panel {
    min-width: 190px;
    max-width: 260px;
    max-height: 220px;
    overflow: auto;
    padding: 6px;
    border: 1px solid rgba(255, 255, 255, 0.14);
    border-radius: 10px;
    background: #12161d;
    box-shadow: 0 14px 34px rgba(0, 0, 0, 0.45);
    color: #e7ecf3;
    font: 12.5px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif;
  }
  .title {
    padding: 4px 8px 6px;
    color: #8a94a6;
    font-size: 10.5px;
    font-weight: 600;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }
  .row {
    display: block;
    width: 100%;
    padding: 7px 8px;
    border: 0;
    border-radius: 7px;
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .row:hover { background: rgba(255, 255, 255, 0.08); }
`;

let loginPanelHost = null;
let loginPanelShadow = null;
let focusedPasswordField = null;
let lastReportedLogin = { key: '', at: 0 };

function isPasswordField(element) {
  return Boolean(element && element.tagName === 'INPUT' && element.type === 'password');
}

function loginPanel() {
  if (loginPanelHost) return loginPanelHost;

  const host = document.createElement('div');
  host.id = 'aegis-login-panel';
  host.hidden = true;
  host.style.cssText = 'position:fixed;top:0;left:0;z-index:2147483647;';

  const shadow = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = LOGIN_PANEL_CSS;
  const list = document.createElement('div');
  list.className = 'panel';
  shadow.append(style, list);
  (document.body || document.documentElement).append(host);

  loginPanelHost = host;
  loginPanelShadow = shadow;
  return host;
}

function positionLoginPanel() {
  if (!loginPanelHost || !focusedPasswordField) return;
  const rect = focusedPasswordField.getBoundingClientRect();
  const left = Math.min(Math.max(rect.left, 8), Math.max(window.innerWidth - 248, 8));
  const top = Math.min(rect.bottom + 6, Math.max(window.innerHeight - 180, 8));
  loginPanelHost.style.left = `${left}px`;
  loginPanelHost.style.top = `${top}px`;
}

function hideLoginPanel() {
  if (loginPanelHost) loginPanelHost.hidden = true;
}

function showLoginPanel(options) {
  const host = loginPanel();
  const panel = loginPanelShadow.querySelector('.panel');
  panel.replaceChildren();

  const title = document.createElement('div');
  title.className = 'title';
  title.textContent = 'Saved logins';
  panel.append(title);

  for (const option of options) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'row';
    row.textContent = option.username || 'Saved login';
    row.addEventListener('mousedown', (event) => {
      event.preventDefault();
      ipcRenderer.sendToHost('aegis:fill-request', { id: option.id });
      hideLoginPanel();
    });
    panel.append(row);
  }

  host.hidden = false;
  positionLoginPanel();
}

function visibleUsernameField(root, passwordField) {
  const fields = root.querySelectorAll('input');
  let best = null;

  for (const field of fields) {
    if (field === passwordField) continue;
    const type = (field.type || 'text').toLowerCase();
    if (type !== 'text' && type !== 'email' && type !== 'tel') continue;
    if (field.offsetParent === null) continue;
    if ((field.getAttribute('autocomplete') || '').toLowerCase() === 'username') return field;
    best = field;
  }

  return best;
}

function setFieldValue(field, value) {
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')?.set;
  if (setter) setter.call(field, value);
  else field.value = value;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  field.dispatchEvent(new Event('change', { bubbles: true }));
}

function reportLogin(username, password) {
  if (!password) return;
  const key = `${username}\u0000${password}`;
  const now = Date.now();
  if (lastReportedLogin.key === key && now - lastReportedLogin.at < 5000) return;
  lastReportedLogin = { key, at: now };
  ipcRenderer.sendToHost('aegis:login-submit', {
    url: window.location.href,
    host: window.location.hostname,
    username,
    password,
  });
}

function startPasswordHelper() {
  document.addEventListener(
    'focusin',
    (event) => {
      if (!isPasswordField(event.target)) {
        focusedPasswordField = null;
        hideLoginPanel();
        return;
      }
      focusedPasswordField = event.target;
      ipcRenderer.sendToHost('aegis:login-focus', { host: window.location.hostname });
    },
    true,
  );

  document.addEventListener(
    'submit',
    (event) => {
      const form = event.target;
      if (!form || form.tagName !== 'FORM') return;
      const field = form.querySelector('input[type="password"]');
      if (!field || !field.value) return;
      const usernameField = visibleUsernameField(form, field);
      reportLogin(usernameField?.value || '', field.value);
    },
    true,
  );

  document.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Escape') {
        hideLoginPanel();
        return;
      }
      if (event.key !== 'Enter' || !focusedPasswordField || !focusedPasswordField.value) return;
      const form = focusedPasswordField.form;
      if (!form) return;
      const usernameField = visibleUsernameField(form, focusedPasswordField);
      reportLogin(usernameField?.value || '', focusedPasswordField.value);
    },
    true,
  );

  window.addEventListener('resize', positionLoginPanel);
  window.addEventListener('scroll', hideLoginPanel, true);
}

ipcRenderer.on('aegis:login-options', (_event, options) => {
  if (!Array.isArray(options) || !options.length) {
    hideLoginPanel();
    return;
  }
  if (!focusedPasswordField || document.activeElement !== focusedPasswordField) return;
  showLoginPanel(options);
});

ipcRenderer.on('aegis:fill', (_event, payload) => {
  if (!payload || typeof payload.password !== 'string') return;
  const field = focusedPasswordField || document.querySelector('input[type="password"]');
  if (!field) return;

  const usernameField = visibleUsernameField(field.form || document, field);
  if (usernameField && payload.username) setFieldValue(usernameField, payload.username);
  setFieldValue(field, payload.password);
  field.focus();
  hideLoginPanel();
});

startPasswordHelper();

if (YOUTUBE_HOSTS.has(window.location.hostname)) {
  try {
    webFrame.insertCSS(YOUTUBE_CSS);
  } catch (error) {
    console.error('[aegis] could not add YouTube styles:', error);
  }

  const code = `(${youtubeMain.toString()})();`;
  Promise.resolve(webFrame.executeJavaScript(code)).catch((error) => {
    console.error('[aegis] could not start YouTube ad filtering:', error);
  });
}
