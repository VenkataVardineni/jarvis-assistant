import { app, BrowserWindow, dialog, ipcMain, shell } from "electron";
import { join } from "node:path";

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1100,
    height: 760,
    minWidth: 820,
    minHeight: 560,
    title: "Jarvis",
    webPreferences: {
      preload: join(__dirname, "../preload/index.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  win.on("ready-to-show", () => win.show());

  if (process.env.ELECTRON_RENDERER_URL) {
    void win.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    void win.loadFile(join(__dirname, "../renderer/index.html"));
  }

  return win;
}

app.whenReady().then(() => {
  ipcMain.handle("jarvis:confirm-open-url", async (_event, payload: { url: string; reason: string }) => {
    const res = await dialog.showMessageBox({
      type: "question",
      buttons: ["Open", "Cancel"],
      defaultId: 0,
      cancelId: 1,
      title: "Open link",
      message: "Open this URL in your browser?",
      detail: `${payload.url}\n\n${payload.reason}`,
    });
    return res.response === 0;
  });

  ipcMain.handle("jarvis:open-external", async (_event, url: string) => {
    await shell.openExternal(url);
  });

  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
