import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("jarvis", {
  confirmOpenUrl: (payload: { url: string; reason: string }) =>
    ipcRenderer.invoke("jarvis:confirm-open-url", payload) as Promise<boolean>,
  openExternal: (url: string) => ipcRenderer.invoke("jarvis:open-external", url) as Promise<void>,
});
