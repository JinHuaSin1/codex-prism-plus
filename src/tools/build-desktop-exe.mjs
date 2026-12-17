/**
 * Codex Prism — Dual-Edition Single-File Windows Desktop Builder
 * Produces:
 *   - dist/CodexPrism-Setup-Standalone.exe (includes portable runtime/node.exe)
 *   - dist/CodexPrism-Setup-Lite.exe       (excludes node.exe; uses system Node.js >= 22)
 * Uses only Node.js built-ins + Windows built-in .NET Framework 4.x csc.exe (zero external deps).
 * Licensed under GPL-3.0-only
 */
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');
const BUILD_DIR = path.join(DIST_DIR, '.build');
const CS_SOURCE = path.join(REPO_ROOT, 'src', 'desktop', 'CodexPrismApp.cs');
const PKG = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
const VERSION = String(PKG.version || '0.2.3');

const PAYLOAD_ROOT_FILES = [
  'package.json',
  'config.example.json',
  'LICENSE',
  'NOTICE',
  'THIRD_PARTY_NOTICES.md',
  'README.md',
  'README.zh-CN.md',
  'CHANGELOG.md',
  'UPDATES.md',
  'native-themes.html',
];
const PAYLOAD_DIRS = ['bin', 'src', 'assets'];

function findCscExe() {
  const sysRoot = process.env.SystemRoot || 'C:\\Windows';
  const candidates = [
    path.join(sysRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'),
    path.join(sysRoot, 'Microsoft.NET', 'Framework', 'v4.0.30319', 'csc.exe'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error('Windows .NET Framework csc.exe not found.');
}

function findPowerShellExe() {
  const sysRoot = process.env.SystemRoot || 'C:\\Windows';
  return path.join(sysRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
}

// ---- Pure-Node PNG + multi-size ICO icon generator (zero binary assets in src/) ----
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[n] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}
function renderPrismPng(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const cx = (size - 1) / 2;
  const cy = (size - 1) / 2;
  const rad = size * 0.24;
  const half = size * 0.48;

  for (let y = 0; y < size; y++) {
    const rowOff = y * (size * 4 + 1);
    raw[rowOff] = 0;
    for (let x = 0; x < size; x++) {
      const dx = Math.abs(x - cx);
      const dy = Math.abs(y - cy);
      // Rounded square SDF
      const qx = Math.max(dx - (half - rad), 0);
      const qy = Math.max(dy - (half - rad), 0);
      const sdf = Math.hypot(qx, qy) - rad;
      let a = Math.max(0, Math.min(1, 0.5 - sdf));
      if (a <= 0) continue;

      // Deep obsidian base with subtle cyan-violet ambient radial gradient
      const nx = (x - cx) / half;
      const ny = (y - cy) / half;
      let r = 16 + Math.max(0, -nx * 14) + Math.max(0, ny * 12);
      let g = 21 + Math.max(0, -ny * 18);
      let b = 34 + Math.max(0, nx * 24) + Math.max(0, -ny * 18);

      // Border rim highlight
      if (sdf > -1.8) {
        const rim = Math.max(0, 1 - Math.abs(sdf + 0.9));
        r += rim * 48;
        g += rim * 76;
        b += rim * 120;
      }

      // Layered diamond prism in center
      const d1 = Math.abs(nx) * 1.15 + Math.abs(ny) * 0.85;
      if (d1 < 0.68) {
        const t = 1 - d1 / 0.68;
        const facet = nx < 0 ? 1.05 : 0.78;
        const pr = (62 + 128 * (0.5 + ny * 0.5) + 60 * t) * facet;
        const pg = (176 + 64 * (0.5 - ny * 0.4) + 35 * t) * facet;
        const pb = (255) * Math.min(1, facet + 0.12);
        const mix = Math.min(1, (0.68 - d1) * size * 0.35);
        r = r * (1 - mix) + pr * mix;
        g = g * (1 - mix) + pg * mix;
        b = b * (1 - mix) + pb * mix;
      }
      // Inner white optical core sparkle
      const d2 = Math.abs(nx + 0.04) * 1.6 + Math.abs(ny + 0.08) * 1.25;
      if (d2 < 0.28) {
        const glow = Math.pow(1 - d2 / 0.28, 1.4) * 0.82;
        r = r * (1 - glow) + 245 * glow;
        g = g * (1 - glow) + 252 * glow;
        b = b * (1 - glow) + 255 * glow;
      }

      const off = rowOff + 1 + x * 4;
      raw[off] = Math.max(0, Math.min(255, Math.round(r)));
      raw[off + 1] = Math.max(0, Math.min(255, Math.round(g)));
      raw[off + 2] = Math.max(0, Math.min(255, Math.round(b)));
      raw[off + 3] = Math.round(a * 255);
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function writePrismIco(targetPath) {
  const sizes = [32, 64, 128];
  const images = sizes.map(s => ({ size: s, data: renderPrismPng(s) }));
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // ICO
  header.writeUInt16LE(images.length, 4);

  const dirEntries = [];
  let offset = 6 + images.length * 16;
  for (const img of images) {
    const entry = Buffer.alloc(16);
    entry[0] = img.size >= 256 ? 0 : img.size;
    entry[1] = img.size >= 256 ? 0 : img.size;
    entry[2] = 0;
    entry[3] = 0;
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(img.data.length, 8);
    entry.writeUInt32LE(offset, 12);
    dirEntries.push(entry);
    offset += img.data.length;
  }
  fs.writeFileSync(targetPath, Buffer.concat([header, ...dirEntries, ...images.map(i => i.data)]));
}

function copyTree(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    const from = path.join(src, ent.name);
    const to = path.join(dst, ent.name);
    if (ent.isDirectory()) copyTree(from, to);
    else if (ent.isFile()) fs.copyFileSync(from, to);
  }
}

function createZipViaDotNet(sourceDir, zipPath) {
  if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);
  const psExe = findPowerShellExe();
  const script = `
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.IO.Compression.ZipFile]::CreateFromDirectory(
  '${sourceDir.replace(/'/g, "''")}',
  '${zipPath.replace(/'/g, "''")}',
  [System.IO.Compression.CompressionLevel]::Optimal,
  $false
)
`;
  execFileSync(psExe, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script], {
    stdio: 'pipe',
    windowsHide: true,
  });
}

function writeAssemblyInfo(filePath, title, description) {
  const verMatch = VERSION.match(/^(\d+)\.(\d+)\.(\d+)/);
  const asmVer = verMatch ? `${verMatch[1]}.${verMatch[2]}.${verMatch[3]}.0` : '0.2.3.0';
  const content = `using System.Reflection;
[assembly: AssemblyTitle("${title}")]
[assembly: AssemblyDescription("${description}")]
[assembly: AssemblyProduct("Codex Prism")]
[assembly: AssemblyCopyright("GPL-3.0-only (Upstream: XiGuaOhh/codex-prism & RMvdesi/obsidian-prism)")]
[assembly: AssemblyVersion("${asmVer}")]
[assembly: AssemblyFileVersion("${asmVer}")]
[assembly: AssemblyInformationalVersion("${VERSION}")]
`;
  fs.writeFileSync(filePath, content, 'utf8');
}

function compileExe({ cscExe, outExe, icoPath, asmInfoPath, payloadZip = '' }) {
  const args = [
    '/nologo',
    '/target:winexe',
    '/optimize+',
    '/platform:x64',
    `/win32icon:${icoPath}`,
    `/out:${outExe}`,
    '/r:System.dll',
    '/r:System.Core.dll',
    '/r:System.Drawing.dll',
    '/r:System.Windows.Forms.dll',
    '/r:System.IO.Compression.dll',
    '/r:System.IO.Compression.FileSystem.dll',
    '/r:System.Web.Extensions.dll',
  ];
  if (payloadZip) {
    args.push(`/resource:${payloadZip},CodexPrism.payload.zip`);
  }
  args.push(CS_SOURCE, asmInfoPath);
  execFileSync(cscExe, args, { stdio: 'pipe', windowsHide: true });
}

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(filePath, 'r');
  const buf = Buffer.alloc(1024 * 1024);
  try {
    let n;
    while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
      hash.update(buf.subarray(0, n));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

function main() {
  const flags = new Set(process.argv.slice(2));
  const buildStandalone = flags.has('--standalone') || (!flags.has('--lite'));
  const buildLite = flags.has('--lite') || (!flags.has('--standalone'));

  const cscExe = findCscExe();
  fs.rmSync(BUILD_DIR, { recursive: true, force: true });
  fs.mkdirSync(BUILD_DIR, { recursive: true });

  const icoPath = path.join(BUILD_DIR, 'prism.ico');
  writePrismIco(icoPath);

  // 1. Compile lightweight installed Manager exe (~80 KB, no embedded payload)
  const mgrInfo = path.join(BUILD_DIR, 'AssemblyInfo.manager.cs');
  writeAssemblyInfo(mgrInfo, 'Codex Prism Manager', 'Desktop manager for Codex Prism (GPL-3.0-only)');
  const mgrExe = path.join(BUILD_DIR, 'CodexPrism.exe');
  compileExe({ cscExe, outExe: mgrExe, icoPath, asmInfoPath: mgrInfo });

  // 2. Stage shared payload directory
  const stageLite = path.join(BUILD_DIR, 'stage-lite');
  fs.mkdirSync(stageLite, { recursive: true });
  for (const f of PAYLOAD_ROOT_FILES) {
    const src = path.join(REPO_ROOT, f);
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(stageLite, f));
  }
  for (const d of PAYLOAD_DIRS) {
    const src = path.join(REPO_ROOT, d);
    if (fs.existsSync(src)) copyTree(src, path.join(stageLite, d));
  }
  fs.copyFileSync(mgrExe, path.join(stageLite, 'CodexPrism.exe'));

  const outputs = [];

  if (buildLite) {
    const zipLite = path.join(BUILD_DIR, 'payload-lite.zip');
    createZipViaDotNet(stageLite, zipLite);
    const infoLite = path.join(BUILD_DIR, 'AssemblyInfo.lite.cs');
    writeAssemblyInfo(infoLite, 'Codex Prism Setup (Lite)', 'Single-file installer for Codex Prism (requires Node.js >= 22)');
    const outLite = path.join(DIST_DIR, `CodexPrism-v${VERSION}-Setup-Lite.exe`);
    compileExe({ cscExe, outExe: outLite, icoPath, asmInfoPath: infoLite, payloadZip: zipLite });
    const st = fs.statSync(outLite);
    outputs.push({
      edition: 'lite',
      file: outLite,
      bytes: st.size,
      mb: Number((st.size / 1048576).toFixed(2)),
      sha256: sha256File(outLite),
    });
  }

  if (buildStandalone) {
    const runtimeDir = path.join(stageLite, 'runtime');
    fs.mkdirSync(runtimeDir, { recursive: true });
    fs.copyFileSync(process.execPath, path.join(runtimeDir, 'node.exe'));
    const zipStandalone = path.join(BUILD_DIR, 'payload-standalone.zip');
    createZipViaDotNet(stageLite, zipStandalone);
    const infoStandalone = path.join(BUILD_DIR, 'AssemblyInfo.standalone.cs');
    writeAssemblyInfo(infoStandalone, 'Codex Prism Setup (Standalone)', 'Standalone single-file installer for Codex Prism (bundled Node.js)');
    const outStandalone = path.join(DIST_DIR, `CodexPrism-v${VERSION}-Setup-Standalone.exe`);
    compileExe({ cscExe, outExe: outStandalone, icoPath, asmInfoPath: infoStandalone, payloadZip: zipStandalone });
    const st = fs.statSync(outStandalone);
    outputs.push({
      edition: 'standalone',
      file: outStandalone,
      bytes: st.size,
      mb: Number((st.size / 1048576).toFixed(2)),
      sha256: sha256File(outStandalone),
    });
  }

  // Write checksums file and clean temporary build artifacts
  const sumsText = outputs.map(o => `${o.sha256}  ${path.basename(o.file)}`).join('\n') + '\n';
  fs.writeFileSync(path.join(DIST_DIR, 'SHA256SUMS.txt'), sumsText, 'utf8');
  fs.rmSync(BUILD_DIR, { recursive: true, force: true });

  console.log(JSON.stringify({ ok: true, version: VERSION, nodeBundled: process.version, outputs }, null, 2));
}

main();
