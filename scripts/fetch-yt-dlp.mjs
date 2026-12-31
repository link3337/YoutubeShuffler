// Downloads the yt-dlp build that ships inside the desktop app into src-tauri/yt-dlp.
// Anything that does not match a checksum below fails the build.
//
// To update: change VERSION, take the new checksums from the release's SHA2-256SUMS (its
// signature can be checked with yt-dlp's public.key), and recompute those of the license files.
import { createHash } from 'node:crypto';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const VERSION = '2026.12.12';
const RELEASE_URL = `https://github.com/yt-dlp/yt-dlp/releases/download/${VERSION}`;
const SOURCE_URL = `https://raw.githubusercontent.com/yt-dlp/yt-dlp/${VERSION}`;
const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'src-tauri', 'yt-dlp');

const MACOS = {
  url: `${RELEASE_URL}/yt-dlp_macos`,
  sha256: '1f5896e8d8f6a29c97ce1b9831923284cbe852d086a52b9d7286065e5bbed619'
};

// Tauri picks the file whose name ends in the target it builds for.
const BINARIES = {
  win32: {
    'x86_64-pc-windows-msvc.exe': {
      url: `${RELEASE_URL}/yt-dlp.exe`,
      sha256: '4ecf269cf8d492df9a1e5c8b52658a2b531bb18cb7739045229707fa3d8c76b6'
    }
  },
  // One universal binary; either Mac can build for both architectures.
  darwin: { 'aarch64-apple-darwin': MACOS, 'x86_64-apple-darwin': MACOS },
  linux: {
    'x86_64-unknown-linux-gnu': {
      url: `${RELEASE_URL}/yt-dlp_linux`,
      sha256: '57fb976d662123be366065e364f0f4a8924007c2988c7b1ca3b309201333cc7a'
    },
    'aarch64-unknown-linux-gnu': {
      url: `${RELEASE_URL}/yt-dlp_linux_aarch64`,
      sha256: '13bfe554bc33a4c476a57f95484ddc3003a67d57381002ce2193005b84cbb81a'
    }
  }
};

const LICENSES = {
  'LICENSE.txt': {
    url: `${SOURCE_URL}/LICENSE`,
    sha256: '7e12e5df4bae12cb21581ba157ced20e1986a0508dd10d0e8a4ab9a4cf94e85c'
  },
  'THIRD_PARTY_LICENSES.txt': {
    url: `${SOURCE_URL}/THIRD_PARTY_LICENSES.txt`,
    sha256: '510233b06ab5222b087d3384ac82ee3f369fde9991fb71e08175d88b72383584'
  }
};

const sha256 = (data) => createHash('sha256').update(data).digest('hex');

async function fetchVerified(name, { url, sha256: expected }) {
  const path = join(OUT_DIR, name);
  const existing = await readFile(path).catch(() => null);
  if (existing && sha256(existing) === expected) {
    return;
  }

  console.log(`Downloading ${url}`);
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`${url} returned HTTP ${response.status}`);
  }
  const data = Buffer.from(await response.arrayBuffer());
  const actual = sha256(data);
  if (actual !== expected) {
    throw new Error(`Checksum mismatch for ${url}\n  expected ${expected}\n  received ${actual}`);
  }
  await writeFile(path, data);
  await chmod(path, 0o755);
}

const binaries = BINARIES[process.platform];
if (!binaries) {
  throw new Error(`No yt-dlp build configured for ${process.platform}`);
}

await mkdir(OUT_DIR, { recursive: true });
for (const [target, file] of Object.entries(binaries)) {
  await fetchVerified(`yt-playlist-shuffler-ytdlp-${target}`, file);
}
for (const [name, file] of Object.entries(LICENSES)) {
  await fetchVerified(name, file);
}
