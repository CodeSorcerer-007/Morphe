import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const root = process.cwd();
const buildDir = path.join(root, 'build');
fs.mkdirSync(buildDir, { recursive: true });

// Clean architectural geometric SVG icon for Morphe (steel-cobalt & dark graphite)
const iconSvg = `
<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#181C24"/>
      <stop offset="100%" stop-color="#0F1218"/>
    </linearGradient>
    <linearGradient id="accent" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#3B82F6"/>
      <stop offset="100%" stop-color="#1D4ED8"/>
    </linearGradient>
  </defs>
  <rect x="24" y="24" width="464" height="464" rx="96" fill="url(#bg)" stroke="#2A3242" stroke-width="8"/>
  <rect x="96" y="120" width="200" height="200" rx="28" fill="#232A38" stroke="#475569" stroke-width="6"/>
  <rect x="216" y="192" width="200" height="200" rx="28" fill="url(#accent)"/>
  <path d="M258 292 L298 252 L338 292 L374 256" fill="none" stroke="#F8FAFC" stroke-width="18" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="282" cy="242" r="14" fill="#F8FAFC"/>
</svg>
`;

const png512 = await sharp(Buffer.from(iconSvg)).resize(512, 512).png().toBuffer();
fs.writeFileSync(path.join(buildDir, 'icon.png'), png512);

// Multi-size ICO writer (PNG-compressed entries for 16, 24, 32, 48, 64, 128, 256)
const sizes = [16, 24, 32, 48, 64, 128, 256];
const images = await Promise.all(
  sizes.map((size) => sharp(png512).resize(size, size).png().toBuffer())
);

const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0); // reserved
header.writeUInt16LE(1, 2); // type 1 = icon
header.writeUInt16LE(images.length, 4);

const entries = [];
let offset = 6 + images.length * 16;
for (let i = 0; i < images.length; i++) {
  const size = sizes[i];
  const img = images[i];
  const entry = Buffer.alloc(16);
  entry.writeUInt8(size === 256 ? 0 : size, 0);
  entry.writeUInt8(size === 256 ? 0 : size, 1);
  entry.writeUInt8(0, 2);
  entry.writeUInt8(0, 3);
  entry.writeUInt16LE(1, 4);
  entry.writeUInt16LE(32, 6);
  entry.writeUInt32LE(img.length, 8);
  entry.writeUInt32LE(offset, 12);
  entries.push(entry);
  offset += img.length;
}

const icoBuffer = Buffer.concat([header, ...entries, ...images]);
fs.writeFileSync(path.join(buildDir, 'icon.ico'), icoBuffer);
console.log('[generate-icon] Generated build/icon.png and build/icon.ico');
