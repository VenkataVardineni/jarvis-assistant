/// <reference types="vite/client" />

declare global {
  interface Window {
    jarvis: {
      confirmOpenUrl: (payload: { url: string; reason: string }) => Promise<boolean>;
      openExternal: (url: string) => Promise<void>;
    };
  }
}

export {};
