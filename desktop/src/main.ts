import { app, BrowserWindow, Menu, shell, nativeTheme } from "electron";
import path from "path";

const APP_URL = process.env.AURAVIBE_APP_URL || "https://auravibe-app.vercel.app";
const APP_ORIGIN = new URL(APP_URL).origin;

const AUTH_HOSTS = new Set([
  "accounts.google.com",
  "accounts.youtube.com",
  "appleid.apple.com",
  "auravibe-app.vercel.app",
]);

function isAuthPopupUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
    if (parsed.origin === APP_ORIGIN) return true;
    if (AUTH_HOSTS.has(parsed.hostname)) return true;
    if (
      parsed.hostname.endsWith(".firebaseapp.com") ||
      parsed.hostname.endsWith(".web.app") ||
      parsed.hostname.endsWith(".google.com") ||
      parsed.hostname.endsWith(".googleapis.com")
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

let mainWindow: BrowserWindow | null = null;

// Enforce single instance so clicking the desktop icon focuses the running player.
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
}

app.on("second-instance", () => {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
});

function createMainWindow(): void {
  nativeTheme.themeSource = "dark";
  Menu.setApplicationMenu(null);

  const iconPath = path.join(__dirname, "..", "build", "icon.png");

  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    title: "Auravibe",
    icon: iconPath,
    backgroundColor: "#080808",
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  // Tag user agent cleanly so web UI can detect Auravibe Desktop without breaking Google OAuth.
  const cleanUa = mainWindow.webContents.userAgent
    .replace(/\sElectron\/[\d.]+/g, "")
    .concat(" AuravibeDesktop/1.2.6");
  mainWindow.webContents.setUserAgent(cleanUa);

  mainWindow.once("ready-to-show", () => {
    mainWindow?.show();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isAuthPopupUrl(url)) {
      return {
        action: "allow",
        overrideBrowserWindowOptions: {
          width: 520,
          height: 680,
          autoHideMenuBar: true,
          backgroundColor: "#ffffff",
          parent: mainWindow ?? undefined,
          modal: false,
          webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
          },
        },
      };
    }

    // Open external links (Ko-fi donation, GitHub releases, legal links) in default browser.
    if (/^https?:\/\//i.test(url)) {
      void shell.openExternal(url);
    }
    return { action: "deny" };
  });

  mainWindow.webContents.on("will-navigate", (event, url) => {
    try {
      const target = new URL(url);
      if (target.origin !== APP_ORIGIN && !isAuthPopupUrl(url)) {
        event.preventDefault();
        if (target.protocol === "https:" || target.protocol === "http:") {
          void shell.openExternal(url);
        }
      }
    } catch {
      event.preventDefault();
    }
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  void mainWindow.loadURL(APP_URL);
}

app.whenReady().then(() => {
  app.setAppUserModelId("com.auravibe.desktop");
  createMainWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
