import { useSyncExternalStore } from 'react';

/** Chromium's install prompt event (not in the TypeScript DOM lib). */
interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferredInstallPrompt: BeforeInstallPromptEvent | null = null;
const installListeners = new Set<() => void>();

function notifyInstallListeners(): void {
  for (const listener of installListeners) listener();
}

/**
 * Captures the install prompt as early as possible (it can fire before React mounts) and
 * registers the service worker in production builds so the app works offline.
 */
export function initPwa(): void {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredInstallPrompt = event as BeforeInstallPromptEvent;
    notifyInstallListeners();
  });
  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    notifyInstallListeners();
  });

  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch((error: unknown) => {
      console.warn('Offline support is unavailable: service worker registration failed', error);
    });
  });
}

function subscribeInstall(listener: () => void): () => void {
  installListeners.add(listener);
  return () => installListeners.delete(listener);
}

/** True while the browser offers to install FlowForge as an app. */
export function useCanInstall(): boolean {
  return useSyncExternalStore(subscribeInstall, () => deferredInstallPrompt !== null);
}

export async function promptInstall(): Promise<boolean> {
  const event = deferredInstallPrompt;
  if (!event) return false;
  deferredInstallPrompt = null;
  notifyInstallListeners();
  await event.prompt();
  const choice = await event.userChoice;
  return choice.outcome === 'accepted';
}

function subscribeOnline(listener: () => void): () => void {
  window.addEventListener('online', listener);
  window.addEventListener('offline', listener);
  return () => {
    window.removeEventListener('online', listener);
    window.removeEventListener('offline', listener);
  };
}

export function useOnline(): boolean {
  return useSyncExternalStore(subscribeOnline, () => navigator.onLine);
}
