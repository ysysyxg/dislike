import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

declare const __APP_BUILD_ID__: string;

const BUILD_ID_KEY = 'xie_guangkun_build_id';
const RELOAD_GUARD_KEY = 'xie_guangkun_reloaded_for';

async function clearStaleCachesOnly(): Promise<void> {
  // Never clear localStorage keys for saved favorites or user API keys.
  try {
    if ('caches' in window && typeof window.caches?.keys === 'function') {
      const names = await window.caches.keys();
      await Promise.all(names.map((name) => window.caches.delete(name)));
    }
  } catch {
    // Ignore browser cache access restrictions
  }
  try {
    if ('serviceWorker' in navigator && typeof navigator.serviceWorker?.getRegistrations === 'function') {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((reg) => reg.unregister()));
    }
  } catch {
    // Ignore
  }
}

function reloadOnceForBuild(targetBuildId: string): void {
  try {
    if (window.sessionStorage.getItem(RELOAD_GUARD_KEY) === targetBuildId) {
      return;
    }
    window.sessionStorage.setItem(RELOAD_GUARD_KEY, targetBuildId);
  } catch {
    // Ignore sessionStorage restrictions
  }
  const url = new URL(window.location.href);
  url.searchParams.set('_v', targetBuildId);
  window.location.replace(url.toString());
}

function cleanReloadParamFromUrl(): void {
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.has('_v')) {
      url.searchParams.delete('_v');
      window.history.replaceState({}, '', url.toString());
    }
  } catch {
    // Ignore
  }
}

function initAutoCacheRecovery(): void {
  cleanReloadParamFromUrl();
  const currentBuildId =
    typeof __APP_BUILD_ID__ === 'string' ? __APP_BUILD_ID__ : 'dev';

  if (currentBuildId === 'dev') {
    return;
  }

  try {
    const previousBuildId = window.localStorage.getItem(BUILD_ID_KEY);
    if (previousBuildId !== currentBuildId) {
      window.localStorage.setItem(BUILD_ID_KEY, currentBuildId);
      if (previousBuildId) {
        void clearStaleCachesOnly();
      }
    }
  } catch {
    // Ignore localStorage restrictions
  }

  window.addEventListener('vite:preloadError', () => {
    void clearStaleCachesOnly().finally(() => {
      reloadOnceForBuild(`preload_${Date.now()}`);
    });
  });

  // Check if a newer deployment is live (e.g. when reopening a cached/stale tab)
  void fetch(`/version.json?t=${Date.now()}`, {cache: 'no-store'})
    .then((res) => (res.ok ? res.json() : null))
    .then((data: {buildId?: string} | null) => {
      const serverBuildId =
        data && typeof data.buildId === 'string' ? data.buildId : '';
      if (
        serverBuildId &&
        serverBuildId !== 'dev' &&
        serverBuildId !== currentBuildId
      ) {
        void clearStaleCachesOnly().finally(() => {
          reloadOnceForBuild(serverBuildId);
        });
      }
    })
    .catch(() => {
      // Offline or transient failure — keep rendering normally
    });
}

initAutoCacheRecovery();
createRoot(document.getElementById('root')!).render(<App />);
