# Aegis

A quiet, ad-free desktop web browser. It is built on Electron and Chromium, and it does not include an AI search experience.

## Features

- Tabs with favicons, titles, and middle-click close.
- Private tabs with a separate in-memory session. Cookies and sign-ins do not mix with normal tabs.
- Address bar that opens URLs or searches with your chosen engine.
- Bookmarks bar with a star button, middle-click open, and `Ctrl+D`.
- Saved logins that fill a page and ask before they save a new one, with CSV import from other browsers.
- Ad and tracker blocking with EasyList and EasyPrivacy, plus cosmetic filtering.
- YouTube video ads are removed before the player reads them.
- Live count of blocked ads and trackers for each page, with the top blocked domains.
- New tab page with search, your bookmarks, and a session protection count.
- Dark, light, and system themes.
- Custom window controls, context menus, and keyboard shortcuts.

## Run

```bash
npm install
npm start
```

The first start downloads the filter lists and saves them in the app data folder. Aegis fetches them again every week. If the download fails, Aegis uses the saved lists, or a small built-in blocklist if there are none.

## Install

On Windows, run `Aegis-Setup-<version>.exe` and follow the wizard. The installer is for the current user, so it does not need admin rights.

On macOS, open `Aegis-<version>-universal.dmg` and drag Aegis to the Applications folder. The app is not signed. On first open, right-click Aegis and choose **Open**.

## Build installers

Run these commands on the matching operating system:

```bash
npm install
npm run dist:win   # Windows installer
npm run dist:mac   # macOS DMG and ZIP
```

`npm run dist` builds the installer for the current operating system. The files are written to `dist/`. The macOS DMG must be built on macOS. The Windows installer must be built on Windows.

The installers are not code-signed. Windows SmartScreen and macOS Gatekeeper may show a warning. For public distribution, sign the Windows installer with a code-signing certificate and sign and notarize the macOS app with an Apple Developer ID.

## Auto-update

Pushes to `main` run `.github/workflows/build.yml`. The workflow builds the Windows installer and the macOS DMG/ZIP, then creates a GitHub Release.

The installed Windows app checks for updates when it starts and every 4 hours. When an update is ready, a notice appears in the bottom-right corner. Choose **Restart** to install it.

Both apps also have **Settings > Updates > Check**. The app reads the newest release from GitHub. On Windows it downloads the update and shows the notice. On macOS it downloads the DMG into your Downloads folder and opens it. Drag Aegis to Applications, then open Aegis again. macOS cannot replace a running app by itself: Apple requires a signed app for silent updates.

The GitHub repository must be public so the Windows app can read the release files. The local branch is `dev`; merge or push to `main` to start the workflow.

The `installers/` folder holds local copies for sharing. Large installer files are not committed. GitHub Releases is the public download page.

## Shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl+T` / `Ctrl+N` | New tab |
| `Ctrl+Shift+N` | New private tab |
| `Ctrl+W` | Close tab |
| `Ctrl+L` | Focus the address bar |
| `Ctrl+D` | Bookmark or remove the current page |
| `Ctrl+R` / `F5` | Reload or stop |
| `Ctrl+F` | Find text in the page |
| `Ctrl+Tab` / `Ctrl+Shift+Tab` | Next or previous tab |
| `Alt+Left` / `Alt+Right` | Back or forward |
| `Ctrl+,` | Settings |

## Passwords

Aegis offers a saved login when you click a password field, and it asks before it saves a new login. Saved passwords are encrypted with the operating system key store: Windows DPAPI, or the macOS Keychain. Other apps cannot read them.

To import, export a CSV file from your old browser, then open **Settings > Passwords > Import**.

- **Chrome:** open `chrome://password-manager/settings` and choose **Download file**.
- **Edge:** open `edge://settings/passwords` and choose **Export passwords**.
- **Firefox:** open `about:logins`, open the menu, and choose **Export passwords**.
- **Safari:** open the Passwords app, then **File > Export All Passwords**.

Aegis reads the `url`, `username`, and `password` columns. It updates a login that has the same site and username. It skips rows without a web address.

## Private tabs

A private tab uses its own in-memory session. It does not share cookies, storage, or sign-ins with normal tabs. When you close the last private tab, Aegis clears the private session. Network ad and tracker blocking works in private tabs. Cosmetic filters are not applied there yet.

## How blocking works

Aegis uses the [Ghostery adblocker](https://github.com/ghostery/adblocker) engine in the Electron session. Network requests that match a filter are cancelled before they load. Cosmetic filters hide leftover ad slots. The shield button shows what was blocked on the current page.

Aegis also blocks ad-recovery networks. These networks load ads again after a block, with new domain names. The list covers Raptive/Ad-Shield (`html-load.com` and related domains) and the Mediavine ad script. Extra cosmetic rules hide ad slots that remain in the page.

Some pages keep a right column for ads. When the ads are gone, the column is empty or much shorter than the article. Aegis hides the empty ad slots, centers the article, and moves that column below it.

On YouTube, a small script runs before the page starts. It removes the ad data from the player response, hides ad slots, and skips any ad that still starts. This stops pre-roll and mid-roll video ads.

## Project layout

```
.github/workflows/build.yml  Build and release on push to main
installers/README.md         Installer download notes
src/main.js             Electron main process, sessions, ad blocking, settings
src/preload.js          Safe bridge between the main process and the UI
src/browser.html        Browser shell markup
src/browser.css         Browser shell styles
src/browser.js          Tabs, navigation, bookmarks, shield UI, settings
src/webview-preload.js  YouTube ad filtering and saved-login filling for webviews
src/ad-filters.js       Extra rules for ad-recovery networks and ad slots
src/fallback-filters.js Offline blocklist used when filter downloads fail
assets/icon.png         App icon used by the installers
```

## Limits

- This is an early build. History, downloads UI, and per-site allowlists are not included yet.
- Private tabs do not hide your activity from your network or your employer.
- YouTube changes its player often. The YouTube ad filter may need updates when it changes.
- Some sites may not support every Chromium feature, such as DRM video.
- The update check needs a public GitHub release. Without one, the button reports that it cannot reach GitHub.
- Password import reads CSV files only. Aegis does not read browser database files.
- The macOS build is unsigned. The Keychain may ask again for access to saved passwords after an update.
