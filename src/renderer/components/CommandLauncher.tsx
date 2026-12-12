import React, { useEffect, useMemo, useState } from 'react';
import { Keyboard, Search, Sparkles, X } from 'lucide-react';
import { NavRoute, useAppStore } from '../store/appStore';

interface CommandAction {
  id: string;
  label: string;
  category: string;
  keywords: string;
  route: NavRoute;
}

const COMMAND_ACTIONS: CommandAction[] = [
  { id: 'go-home', label: 'Home Workspace', category: 'Navigation', keywords: 'start recent drop', route: 'home' },
  { id: 'image-convert', label: 'Image Format Conversion (WebP / AVIF / PNG / JPEG / ICO)', category: 'Image Tools', keywords: 'convert format svg bmp tiff', route: 'image' },
  { id: 'image-compress', label: 'Image Smart Compression & Target KB Size', category: 'Image Tools', keywords: 'compress optimize smaller mozjpeg', route: 'image' },
  { id: 'image-resize', label: 'Resize, Crop, Rotate & Print DPI', category: 'Image Tools', keywords: 'crop resize rotate flip dpi', route: 'image' },
  { id: 'image-enhance', label: 'Color, Exposure, Sharpen & Denoise', category: 'Image Tools', keywords: 'levels curves vibrance sharpen', route: 'image' },
  { id: 'image-ai', label: 'AI Upscale & Background Removal (Local ONNX DirectML)', category: 'Image Tools', keywords: 'ai super resolution bg remove cutout', route: 'image' },
  { id: 'image-redact', label: 'Watermark, Annotations & Irreversible Redaction', category: 'Image Tools', keywords: 'blur pixelate redact text arrow', route: 'image' },
  { id: 'image-ocr', label: 'Local OCR Text Extraction & QR/Barcode Reader', category: 'Image Tools', keywords: 'ocr tesseract qr barcode palette', route: 'image' },
  { id: 'video-compress', label: 'Video Compress & Transcode (NVENC / AMF / Software)', category: 'Video Tools', keywords: 'mp4 mkv webm h264 h265 av1 crf', route: 'video' },
  { id: 'video-trim', label: 'Trim, Split & Merge Video Clips', category: 'Video Tools', keywords: 'cut trim concat merge slideshow', route: 'video' },
  { id: 'video-audio', label: 'Audio Extract, Mute, Replace & Loudness Normalize', category: 'Video Tools', keywords: 'mp3 wav flac fade loudnorm', route: 'video' },
  { id: 'video-subtitles', label: 'Subtitles Extract, Mux & Burn-in', category: 'Video Tools', keywords: 'srt captions burn', route: 'video' },
  { id: 'video-stabilize', label: 'Video Stabilization, Deinterlace & AI Preview Upscale', category: 'Video Tools', keywords: 'vidstab denoise sharpen', route: 'video' },
  { id: 'gif-studio', label: 'GIF & Frame Studio (Video→GIF, GIF→MP4, Contact Sheet)', category: 'GIF & Frames', keywords: 'palette loop frames sequence', route: 'gif' },
  { id: 'batch-studio', label: 'Batch Studio & Linear Workflow Builder', category: 'Automation', keywords: 'workflow folder batch rename duplicate', route: 'batch' },
  { id: 'media-inspector', label: 'Media Inspector (Streams, EXIF/GPS, Histogram, Compare)', category: 'Diagnostics', keywords: 'probe exif gps diff metadata', route: 'inspector' },
  { id: 'job-queue', label: 'Job Queue & Batch Reports', category: 'Queue', keywords: 'progress cancel retry csv', route: 'queue' },
  { id: 'presets-page', label: 'Presets & Saved Workflows', category: 'Presets', keywords: 'presets templates', route: 'presets' },
  { id: 'settings-page', label: 'Settings, AI Models, Privacy & Licenses', category: 'Settings', keywords: 'gpu directml models theme privacy', route: 'settings' },
];

export function CommandLauncher() {
  const { commandOpen, setCommandOpen, shortcutsOpen, setShortcutsOpen, setRoute, recordToolUsed } = useAppStore();
  const [query, setQuery] = useState('');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen(!commandOpen);
      } else if (e.key === '?' && !['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)) {
        e.preventDefault();
        setShortcutsOpen(!shortcutsOpen);
      } else if (e.key === 'Escape') {
        setCommandOpen(false);
        setShortcutsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [commandOpen, shortcutsOpen, setCommandOpen, setShortcutsOpen]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return COMMAND_ACTIONS;
    return COMMAND_ACTIONS.filter(
      (a) =>
        a.label.toLowerCase().includes(q) ||
        a.category.toLowerCase().includes(q) ||
        a.keywords.toLowerCase().includes(q)
    );
  }, [query]);

  if (shortcutsOpen) {
    const shortcuts = [
      ['Ctrl + K', 'Open global tool & command launcher'],
      ['Ctrl + O', 'Open native file picker'],
      ['Ctrl + Shift + O', 'Import folder recursively'],
      ['Ctrl + V', 'Paste image from clipboard'],
      ['Ctrl + 1 .. 9', 'Switch main navigation workspace'],
      ['?', 'Toggle keyboard shortcut reference'],
      ['Esc', 'Close active dialog or launcher'],
    ];
    return (
      <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4" role="dialog" aria-label="Keyboard Shortcuts">
        <div className="w-full max-w-md rounded-xl bg-surface-2 border border-border shadow-2xl overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-border">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Keyboard className="w-4 h-4 text-accent" />
              Keyboard Shortcuts
            </div>
            <button type="button" onClick={() => setShortcutsOpen(false)} className="p-1 rounded hover:bg-surface-3 cursor-pointer" aria-label="Close">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="p-4 space-y-2.5">
            {shortcuts.map(([keys, desc]) => (
              <div key={keys} className="flex items-center justify-between text-xs py-1 border-b border-border/50 last:border-0">
                <span className="text-fg-muted">{desc}</span>
                <kbd className="px-2 py-0.5 rounded bg-surface-3 border border-border font-mono text-[11px] text-fg">{keys}</kbd>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (!commandOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/55 flex items-start justify-center pt-20 p-4" role="dialog" aria-label="Command Launcher">
      <div className="w-full max-w-xl rounded-xl bg-surface-2 border border-border shadow-2xl overflow-hidden">
        <div className="flex items-center gap-2.5 px-3.5 py-2.5 border-b border-border">
          <Search className="w-4 h-4 text-fg-muted shrink-0" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search tools, formats, workflows, or settings..."
            className="w-full bg-transparent text-sm text-fg placeholder:text-fg-muted focus:outline-none"
          />
          <button type="button" onClick={() => setCommandOpen(false)} className="p-1 rounded hover:bg-surface-3 cursor-pointer" aria-label="Close launcher">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="max-h-80 overflow-y-auto p-1.5">
          {filtered.length === 0 ? (
            <p className="text-xs text-fg-muted p-4 text-center">No matching tools found.</p>
          ) : (
            filtered.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  recordToolUsed(item.id);
                  setRoute(item.route);
                  setCommandOpen(false);
                  setQuery('');
                }}
                className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-left hover:bg-surface-3 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2.5">
                  <Sparkles className="w-3.5 h-3.5 text-accent shrink-0" />
                  <span className="text-xs font-medium text-fg">{item.label}</span>
                </div>
                <span className="text-[11px] text-fg-muted">{item.category}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
