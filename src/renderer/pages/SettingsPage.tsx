import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  Download,
  FileText,
  HardDrive,
  RefreshCw,
  RotateCcw,
  Shield,
  Trash2,
} from 'lucide-react';
import { formatBytes } from '@shared/formats';
import { StatusPill } from '../components/StatusPill';
import { useAppStore } from '../store/appStore';

type SettingsTab = 'general' | 'performance' | 'models' | 'privacy' | 'licenses';

export function SettingsPage() {
  const {
    settings,
    updateSettings,
    capabilities,
    refreshCapabilities,
    models,
    modelProgress,
    refreshModels,
    featureMatrix,
    appInfo,
    showToast,
  } = useAppStore();

  const [tab, setTab] = useState<SettingsTab>('general');
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [notices, setNotices] = useState<{ licenseText: string; thirdPartyNotices: string } | null>(null);

  useEffect(() => {
    if (tab === 'licenses' && !notices) {
      void window.morphe.getThirdPartyNotices().then(setNotices);
    }
  }, [tab, notices]);

  if (!settings) return null;

  const handleDownloadModel = async (modelId: string) => {
    setDownloadingId(modelId);
    try {
      await window.morphe.downloadModel(modelId);
      await refreshModels();
      await refreshCapabilities();
      showToast('success', 'Model downloaded and SHA-256 verified.');
    } catch (err) {
      showToast('error', `Model download failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div className="p-4 h-full flex flex-col gap-4 max-w-[1300px] mx-auto">
      <div className="flex flex-wrap gap-1 border-b border-border pb-2" role="tablist">
        {(
          [
            ['general', 'Paths, Defaults & Theme'],
            ['performance', 'Hardware & Performance'],
            ['models', 'AI Models & Engines'],
            ['privacy', 'Privacy & Diagnostics'],
            ['licenses', 'Licenses & Feature Matrix'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
              tab === id ? 'bg-accent text-accent-fg' : 'bg-surface-2 border border-border text-fg-muted hover:text-fg'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto space-y-4 text-xs">
        {tab === 'general' && (
          <div className="rounded-xl bg-surface-2 border border-border p-5 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1">
                <span className="text-fg-muted font-medium">Default Image Output Folder</span>
                <div className="flex gap-2">
                  <input
                    value={settings.defaultImageOutputDir}
                    onChange={(e) => void updateSettings({ defaultImageOutputDir: e.target.value })}
                    className="flex-1 px-2.5 py-1.5 rounded bg-surface-3 border border-border"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      const d = await window.morphe.pickFolder();
                      if (d) await updateSettings({ defaultImageOutputDir: d });
                    }}
                    className="px-2.5 py-1.5 rounded bg-surface-3 border border-border cursor-pointer"
                  >
                    Browse
                  </button>
                </div>
              </div>

              <div className="space-y-1">
                <span className="text-fg-muted font-medium">Default Video Output Folder</span>
                <div className="flex gap-2">
                  <input
                    value={settings.defaultVideoOutputDir}
                    onChange={(e) => void updateSettings({ defaultVideoOutputDir: e.target.value })}
                    className="flex-1 px-2.5 py-1.5 rounded bg-surface-3 border border-border"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      const d = await window.morphe.pickFolder();
                      if (d) await updateSettings({ defaultVideoOutputDir: d });
                    }}
                    className="px-2.5 py-1.5 rounded bg-surface-3 border border-border cursor-pointer"
                  >
                    Browse
                  </button>
                </div>
              </div>

              <div className="space-y-1">
                <span className="text-fg-muted font-medium">Temporary / Cache Folder</span>
                <input
                  value={settings.tempDir}
                  onChange={(e) => void updateSettings({ tempDir: e.target.value })}
                  className="w-full px-2.5 py-1.5 rounded bg-surface-3 border border-border"
                />
              </div>

              <div className="space-y-1">
                <span className="text-fg-muted font-medium">Default Naming Template</span>
                <input
                  value={settings.namingTemplate}
                  onChange={(e) => void updateSettings({ namingTemplate: e.target.value })}
                  className="w-full px-2.5 py-1.5 rounded bg-surface-3 border border-border font-mono"
                />
              </div>

              <label className="space-y-1">
                <span className="text-fg-muted font-medium">Theme</span>
                <select
                  value={settings.theme}
                  onChange={(e) => void updateSettings({ theme: e.target.value as 'system' | 'dark' | 'light' })}
                  className="w-full px-2.5 py-1.5 rounded bg-surface-3 border border-border"
                >
                  <option value="system">Follow Windows System Theme</option>
                  <option value="dark">Dark Mode (Graphite)</option>
                  <option value="light">Light Mode</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-fg-muted font-medium">Default Conflict Policy</span>
                <select
                  value={settings.conflictPolicy}
                  onChange={(e) =>
                    void updateSettings({ conflictPolicy: e.target.value as 'rename' | 'skip' | 'overwrite' })
                  }
                  className="w-full px-2.5 py-1.5 rounded bg-surface-3 border border-border"
                >
                  <option value="rename">Auto-rename (never overwrite)</option>
                  <option value="skip">Skip existing output</option>
                  <option value="overwrite">Overwrite (when explicitly allowed)</option>
                </select>
              </label>
            </div>

            <div className="pt-3 border-t border-border space-y-2">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.fileAssociationsEnabled}
                  onChange={(e) => void updateSettings({ fileAssociationsEnabled: e.target.checked })}
                />
                <span>Opt-in: Register Windows per-user "Open with Morphe" associations (HKCU)</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.launchOnStartup}
                  onChange={(e) => void updateSettings({ launchOnStartup: e.target.checked })}
                />
                <span>Launch Morphe when signing in to Windows</span>
              </label>
            </div>

            <div className="pt-3 border-t border-border flex items-center justify-between">
              <span className="text-fg-muted">
                Morphe v{appInfo?.version ?? '1.0.0'} • Data Root: <span className="font-mono">{appInfo?.userDataDir}</span>
              </span>
              <button
                type="button"
                onClick={async () => {
                  const restored = await window.morphe.restoreDefaultSettings();
                  useAppStore.setState({ settings: restored });
                  showToast('info', 'Restored default settings.');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-surface-3 border border-border hover:bg-surface-1 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Restore Defaults
              </button>
            </div>
          </div>
        )}

        {tab === 'performance' && (
          <div className="rounded-xl bg-surface-2 border border-border p-5 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <label className="space-y-1">
                <span className="text-fg-muted font-medium">Resource Profile</span>
                <select
                  value={settings.performanceProfile}
                  onChange={(e) =>
                    void updateSettings({
                      performanceProfile: e.target.value as 'quiet' | 'balanced' | 'maximum',
                    })
                  }
                  className="w-full px-2.5 py-1.5 rounded bg-surface-3 border border-border"
                >
                  <option value="quiet">Quiet / Low Resource (1 worker)</option>
                  <option value="balanced">Balanced (up to 3 workers, guards heavy RAM jobs)</option>
                  <option value="maximum">Maximum Throughput (full configured concurrency)</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-fg-muted font-medium">Max Parallel Workers ({settings.maxConcurrency})</span>
                <input
                  type="number"
                  min={1}
                  max={16}
                  value={settings.maxConcurrency}
                  onChange={(e) => void updateSettings({ maxConcurrency: Number(e.target.value) })}
                  className="w-full px-2.5 py-1.5 rounded bg-surface-3 border border-border"
                />
              </label>

              <label className="space-y-1">
                <span className="text-fg-muted font-medium">Hardware Acceleration</span>
                <select
                  value={settings.hwAccelMode}
                  onChange={(e) =>
                    void updateSettings({
                      hwAccelMode: e.target.value as 'auto' | 'nvenc' | 'qsv' | 'amf' | 'software',
                    })
                  }
                  className="w-full px-2.5 py-1.5 rounded bg-surface-3 border border-border"
                >
                  <option value="auto">Auto-detect (NVENC → AMF → QSV → Software)</option>
                  <option value="nvenc">Prefer NVIDIA NVENC</option>
                  <option value="amf">Prefer AMD AMF</option>
                  <option value="qsv">Prefer Intel Quick Sync</option>
                  <option value="software">Software Only (Compatibility Mode)</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-fg-muted font-medium">Custom FFmpeg Executable Path (optional)</span>
                <input
                  value={settings.customFfmpegPath}
                  onChange={(e) => void updateSettings({ customFfmpegPath: e.target.value })}
                  placeholder="Leave blank to use bundled FFmpeg"
                  className="w-full px-2.5 py-1.5 rounded bg-surface-3 border border-border font-mono"
                />
              </label>
            </div>

            {capabilities && (
              <div className="rounded-lg bg-surface-3 border border-border p-4 space-y-2">
                <div className="flex items-center justify-between font-semibold">
                  <span className="flex items-center gap-1.5">
                    <Cpu className="w-4 h-4 text-accent" />
                    Runtime Hardware & Codec Capabilities
                  </span>
                  <button
                    type="button"
                    onClick={() => void refreshCapabilities()}
                    className="inline-flex items-center gap-1 text-accent hover:underline cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Re-probe
                  </button>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px] text-fg-muted">
                  <div>FFmpeg: {capabilities.ffmpeg.version}</div>
                  <div>libvips: {capabilities.imageEngine.libvipsVersion}</div>
                  <div>GPUs: {capabilities.gpus.map((g) => g.name).join(', ') || 'None'}</div>
                  <div>Verified Encoders: {capabilities.ffmpeg.videoEncoders.map((e) => e.id).join(', ')}</div>
                  <div>ONNX Runtime: {capabilities.aiEngine.ortVersion} ({capabilities.aiEngine.availableProviders.join(', ')})</div>
                  <div>HEIC: {capabilities.imageEngine.heicSupport} • RAW: {capabilities.imageEngine.rawSupport}</div>
                </div>
              </div>
            )}
          </div>
        )}

        {tab === 'models' && (
          <div className="space-y-3">
            <div className="rounded-xl bg-surface-2 border border-border p-4">
              <div className="font-semibold text-sm mb-1">Optional Local AI Models (ONNX Runtime)</div>
              <p className="text-fg-muted">
                Models are never downloaded automatically. Every download verifies HTTPS transport, disk space, and SHA-256 checksums before installation.
              </p>
            </div>

            {models.map((m) => {
              const prog = modelProgress[m.id];
              const isBusy = downloadingId === m.id;
              return (
                <div key={m.id} className="rounded-xl bg-surface-2 border border-border p-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-semibold text-sm flex items-center gap-2">
                        {m.name}
                        <StatusPill status={m.installed ? 'ok' : 'info'} label={m.installed ? 'Installed & Verified' : 'Not Installed'} />
                      </div>
                      <div className="text-[11px] text-fg-muted mt-0.5">
                        Size: {formatBytes(m.sizeBytes)} • License: {m.license} • Version: {m.version}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {m.installed ? (
                        <button
                          type="button"
                          onClick={async () => {
                            await window.morphe.removeModel(m.id);
                            await refreshModels();
                            showToast('info', `Removed ${m.name}.`);
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-surface-3 border border-border text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Remove
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDownloadModel(m.id)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent text-accent-fg font-medium hover:bg-accent-hover cursor-pointer disabled:opacity-50"
                        >
                          <Download className="w-3.5 h-3.5" />
                          {isBusy ? `Downloading ${prog?.pct ?? 0}%...` : `Download (${formatBytes(m.sizeBytes)})`}
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="text-fg-muted">{m.description}</p>
                  <div className="text-[11px] text-fg-muted font-mono break-all">
                    SHA-256: {m.sha256} • {m.inputShapeNote}
                  </div>
                  <div className="text-[11px] text-amber-500">Limitations: {m.limitations}</div>
                </div>
              );
            })}
          </div>
        )}

        {tab === 'privacy' && (
          <div className="rounded-xl bg-surface-2 border border-border p-5 space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Shield className="w-4 h-4 text-emerald-500" />
              Local-First Privacy Guarantees
            </div>
            <p className="text-fg-muted">
              Morphe requires no account, disables telemetry by default, never scans unrelated drives, and keeps all files, settings, EXIF/GPS inspection, and history on your PC.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {(
                [
                  ['Clear Recent File History', { recentHistory: true }],
                  ['Clear Finished Job History', { jobHistory: true }],
                  ['Clear Diagnostic Logs', { logs: true }],
                  ['Clear Preview Cache', { previewCache: true }],
                  ['Clean Abandoned Temp Files', { tempFiles: true }],
                  ['Delete Downloaded AI Models', { models: true }],
                ] as const
              ).map(([label, payload]) => (
                <button
                  key={label}
                  type="button"
                  onClick={async () => {
                    const res = await window.morphe.clearPrivacyData(payload);
                    await refreshModels();
                    showToast('success', `${label}: done (${formatBytes(res.freedBytes)} freed).`);
                  }}
                  className="px-3 py-2 rounded-lg bg-surface-3 border border-border hover:border-rose-500/50 text-left cursor-pointer flex items-center justify-between"
                >
                  <span>{label}</span>
                  <Trash2 className="w-3.5 h-3.5 text-fg-muted" />
                </button>
              ))}
            </div>

            <div className="pt-3 border-t border-border flex items-center justify-between">
              <span className="text-fg-muted">
                Export a redacted JSON diagnostic bundle (user profile paths stripped) to review before sharing.
              </span>
              <button
                type="button"
                onClick={async () => {
                  const p = await window.morphe.exportDiagnostics();
                  if (p) showToast('success', `Saved diagnostics to ${p}`);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent text-accent-fg font-medium cursor-pointer"
              >
                <HardDrive className="w-3.5 h-3.5" />
                Export Redacted Diagnostics
              </button>
            </div>
          </div>
        )}

        {tab === 'licenses' && (
          <div className="space-y-4">
            {/* Runtime Feature Matrix */}
            <div className="rounded-xl bg-surface-2 border border-border overflow-hidden">
              <div className="px-4 py-2.5 bg-surface-1 border-b border-border font-semibold flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-accent" />
                Runtime Feature Status Matrix
              </div>
              <div className="divide-y divide-border">
                {featureMatrix.map((row, i) => (
                  <div key={i} className="px-4 py-2.5 grid grid-cols-1 md:grid-cols-12 gap-2 items-center">
                    <div className="md:col-span-2 font-medium text-fg">{row.area}</div>
                    <div className="md:col-span-4 text-fg">{row.feature}</div>
                    <div className="md:col-span-2">
                      <StatusPill
                        status={
                          row.status === 'Implemented'
                            ? 'ok'
                            : row.status === 'Partially implemented'
                              ? 'warning'
                              : 'unsupported'
                        }
                        label={row.status}
                      />
                    </div>
                    <div className="md:col-span-4 text-fg-muted">{row.notes}</div>
                  </div>
                ))}
              </div>
            </div>

            {/* Notices */}
            <div className="rounded-xl bg-surface-2 border border-border p-4 space-y-3">
              <div className="font-semibold flex items-center gap-1.5">
                <FileText className="w-4 h-4 text-accent" />
                Third-Party Licenses & Notices
              </div>
              <pre className="p-3 rounded bg-surface-3 border border-border text-[11px] whitespace-pre-wrap max-h-60 overflow-y-auto">
                {notices?.thirdPartyNotices ?? 'Loading notices...'}
              </pre>
              <div className="font-semibold pt-2">Application License (GPL-3.0-or-later)</div>
              <pre className="p-3 rounded bg-surface-3 border border-border text-[11px] whitespace-pre-wrap max-h-48 overflow-y-auto">
                {notices?.licenseText ?? ''}
              </pre>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
