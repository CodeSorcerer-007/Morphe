import React, { useEffect } from 'react';
import { CommandLauncher } from './components/CommandLauncher';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { BatchStudioPage } from './pages/BatchStudioPage';
import { GifToolsPage } from './pages/GifToolsPage';
import { HomePage } from './pages/HomePage';
import { ImageToolsPage } from './pages/ImageToolsPage';
import { InspectorPage } from './pages/InspectorPage';
import { JobQueuePage } from './pages/JobQueuePage';
import { PresetsPage } from './pages/PresetsPage';
import { SettingsPage } from './pages/SettingsPage';
import { VideoToolsPage } from './pages/VideoToolsPage';
import { applyThemeClass, NavRoute, useAppStore } from './store/appStore';

const ROUTE_SHORTCUTS: Record<string, NavRoute> = {
  '1': 'home',
  '2': 'image',
  '3': 'video',
  '4': 'gif',
  '5': 'batch',
  '6': 'inspector',
  '7': 'queue',
  '8': 'presets',
  '9': 'settings',
};

export function App() {
  const {
    route,
    setRoute,
    initialize,
    settings,
    importPaths,
    importClipboardImage,
    toast,
  } = useAppStore();

  useEffect(() => {
    void initialize();
  }, [initialize]);

  // Listen to Windows OS theme changes when set to 'system'
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = () => {
      if (settings?.theme === 'system') {
        applyThemeClass('system');
      }
    };
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, [settings?.theme]);

  // Global keyboard shortcuts (Ctrl+1..9, Ctrl+O, Ctrl+Shift+O, Ctrl+V)
  useEffect(() => {
    const onKeyDown = async (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const targetTag = (e.target as HTMLElement)?.tagName;
      const key = e.key.toLowerCase();

      if (ROUTE_SHORTCUTS[key]) {
        e.preventDefault();
        setRoute(ROUTE_SHORTCUTS[key]!);
        return;
      }

      if (key === 'o' && e.shiftKey) {
        e.preventDefault();
        const folder = await window.morphe.pickFolder();
        if (folder) {
          const files = await window.morphe.scanFolder({
            folderPath: folder,
            recursive: true,
            includeImages: true,
            includeVideos: true,
            includeGifs: true,
          });
          await importPaths(files, true);
        }
      } else if (key === 'o') {
        e.preventDefault();
        const files = await window.morphe.pickFiles('all');
        if (files.length > 0) await importPaths(files, true);
      } else if (key === 'v' && !['INPUT', 'TEXTAREA'].includes(targetTag)) {
        e.preventDefault();
        await importClipboardImage();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setRoute, importPaths, importClipboardImage]);

  const renderPage = () => {
    switch (route) {
      case 'home':
        return <HomePage />;
      case 'image':
        return <ImageToolsPage />;
      case 'video':
        return <VideoToolsPage />;
      case 'gif':
        return <GifToolsPage />;
      case 'batch':
        return <BatchStudioPage />;
      case 'inspector':
        return <InspectorPage />;
      case 'queue':
        return <JobQueuePage />;
      case 'presets':
        return <PresetsPage />;
      case 'settings':
        return <SettingsPage />;
    }
  };

  return (
    <div className="h-screen w-screen overflow-hidden flex bg-bg text-fg">
      <Sidebar />
      <div className="flex-1 flex flex-col min-w-0 h-full">
        <TopBar />
        <main className="flex-1 min-h-0 overflow-y-auto">{renderPage()}</main>
      </div>

      <CommandLauncher />

      {toast && (
        <div
          role="status"
          className={`fixed bottom-4 right-4 z-50 px-3.5 py-2.5 rounded-lg shadow-lg border text-xs font-medium ${
            toast.type === 'error'
              ? 'bg-rose-950/95 border-rose-500/40 text-rose-200'
              : toast.type === 'warning'
                ? 'bg-amber-950/95 border-amber-500/40 text-amber-200'
                : toast.type === 'success'
                  ? 'bg-emerald-950/95 border-emerald-500/40 text-emerald-200'
                  : 'bg-surface-2 border-border text-fg'
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}
export default App;
