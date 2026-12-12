# Aegis installers

This folder holds local copies of the installers for sharing. The large installer files are not committed to Git. GitHub Releases is the public download page.

## Windows

Use `Aegis-Setup-<version>.exe`.

The Windows app checks for updates when it starts and every 4 hours. When an update is ready, a notice appears in the bottom-right corner. Choose **Restart** to install it.

## macOS

Use `Aegis-<version>-universal.dmg`.

macOS updates are manual. Download the new DMG and drag Aegis to Applications again. The app is not signed. On first open, right-click Aegis and choose **Open**, or open **System Settings > Privacy & Security** and choose **Open Anyway**.

## Build

```bash
npm run dist:win
npm run dist:mac
```

Run the macOS build on a Mac. The files are written to `dist/`. Copy the installers here when you want to share them.

The Windows installer is larger than 100 MB. A normal GitHub repository cannot hold it. Use GitHub Releases for public downloads.
