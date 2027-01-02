import { contextBridge } from "electron";

contextBridge.exposeInMainWorld("auravibeDesktop", {
  isDesktopApp: true,
  platform: process.platform,
  version: "1.2.6",
});
