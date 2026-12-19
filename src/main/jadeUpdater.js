'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const APP_ID = 'stream-chat-overlay';
const APP_NAME = 'Stream Chat Overlay';
const GITHUB_REPO = 'JustJade2007/Streamers-Overlay';
const EXECUTABLE_NAME = 'StreamChatOverlay.exe';
const EMBEDDED_PUBLIC_KEY_BASE64 = 'Ea+zXqc9YCOaV7veqipiegoqQT9ZHrukOCAQUI7vKRc=';
const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

const RELEASE_MANIFEST_FILE = 'jade-release.json';
const RELEASE_SIG_FILE = 'jade-release.json.sig';
const APP_MANIFEST_FILE = 'app.jade.json';
const APP_MANIFEST_SIG_FILE = 'app.jade.json.sig';
const UPDATER_EXE_NAME = 'JadeUpdater.exe';

/**
 * Verifies a detached Base64 Ed25519 signature over raw bytes using a Base64-encoded 32-byte raw public key.
 */
function verifyEd25519Bytes(dataBuffer, signatureBase64, publicKeyBase64 = EMBEDDED_PUBLIC_KEY_BASE64) {
  if (!dataBuffer || typeof signatureBase64 !== 'string' || typeof publicKeyBase64 !== 'string') {
    return false;
  }

  const sigTrimmed = signatureBase64.trim();
  const pubTrimmed = publicKeyBase64.trim();
  if (!sigTrimmed || !pubTrimmed) {
    return false;
  }

  try {
    const sigBytes = Buffer.from(sigTrimmed, 'base64');
    const pubBytes = Buffer.from(pubTrimmed, 'base64');
    if (sigBytes.length !== 64 || pubBytes.length !== 32) {
      return false;
    }

    // Re-encode check prevents non-base64 garbage from slipping past permissive decoders
    if (sigBytes.toString('base64') !== sigTrimmed.replace(/\s+/g, '') ||
        pubBytes.toString('base64') !== pubTrimmed.replace(/\s+/g, '')) {
      return false;
    }

    const spkiDer = Buffer.concat([ED25519_SPKI_PREFIX, pubBytes]);
    const keyObj = crypto.createPublicKey({ key: spkiDer, format: 'der', type: 'spki' });
    const payload = Buffer.isBuffer(dataBuffer) ? dataBuffer : Buffer.from(dataBuffer);
    return crypto.verify(null, payload, keyObj, sigBytes);
  } catch (_) {
    return false;
  }
}

/**
 * Computes lowercase hex SHA-256 for an in-memory Buffer.
 */
function computeBufferSha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex').toLowerCase();
}

/**
 * Streams a file on disk and returns its lowercase hex SHA-256 digest.
 */
function computeFileSha256(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex').toLowerCase()));
    stream.on('error', reject);
  });
}

function normalizeVersion(version) {
  if (typeof version !== 'string' || !version.trim()) {
    return '0.0.0';
  }
  const trimmed = version.trim();
  if (trimmed.startsWith('v') || trimmed.startsWith('V')) {
    return trimmed.slice(1);
  }
  return trimmed;
}

function parseSemVer(version) {
  if (typeof version !== 'string' || !version.trim()) {
    return null;
  }

  let raw = normalizeVersion(version);
  const buildIdx = raw.indexOf('+');
  if (buildIdx >= 0) {
    raw = raw.slice(0, buildIdx);
  }

  let preParts = [];
  const dashIdx = raw.indexOf('-');
  if (dashIdx >= 0) {
    const preRaw = raw.slice(dashIdx + 1);
    raw = raw.slice(0, dashIdx);
    if (preRaw.trim()) {
      preParts = preRaw.split('.').filter(Boolean);
    }
  }

  const coreParts = raw.split('.');
  if (coreParts.length < 1 || coreParts.length > 4) {
    return null;
  }

  const parseNonNegInt = (token) => {
    if (!/^\d+$/.test(token)) return null;
    const val = Number.parseInt(token, 10);
    return Number.isSafeInteger(val) && val >= 0 ? val : null;
  };

  const major = parseNonNegInt(coreParts[0]);
  if (major === null) return null;

  const minor = coreParts.length >= 2 ? parseNonNegInt(coreParts[1]) : 0;
  if (minor === null) return null;

  const patch = coreParts.length >= 3 ? parseNonNegInt(coreParts[2]) : 0;
  if (patch === null) return null;

  if (coreParts.length === 4 && parseNonNegInt(coreParts[3]) === null) {
    return null;
  }

  return { major, minor, patch, preParts };
}

function compareSemVer(left, right) {
  const a = parseSemVer(left);
  const b = parseSemVer(right);

  if (!a || !b) {
    const normA = normalizeVersion(left).toLowerCase();
    const normB = normalizeVersion(right).toLowerCase();
    if (normA === normB) return 0;
    return normA > normB ? 1 : -1;
  }

  if (a.major !== b.major) return a.major > b.major ? 1 : -1;
  if (a.minor !== b.minor) return a.minor > b.minor ? 1 : -1;
  if (a.patch !== b.patch) return a.patch > b.patch ? 1 : -1;

  const aHasPre = a.preParts.length > 0;
  const bHasPre = b.preParts.length > 0;
  if (!aHasPre && !bHasPre) return 0;
  if (!aHasPre) return 1;
  if (!bHasPre) return -1;

  const minLen = Math.min(a.preParts.length, b.preParts.length);
  for (let i = 0; i < minLen; i++) {
    const partA = a.preParts[i];
    const partB = b.preParts[i];
    const isNumA = /^\d+$/.test(partA);
    const isNumB = /^\d+$/.test(partB);

    if (isNumA && isNumB) {
      const numA = Number.parseInt(partA, 10);
      const numB = Number.parseInt(partB, 10);
      if (numA !== numB) return numA > numB ? 1 : -1;
    } else if (isNumA !== isNumB) {
      return isNumA ? -1 : 1;
    } else if (partA !== partB) {
      return partA > partB ? 1 : -1;
    }
  }

  if (a.preParts.length === b.preParts.length) return 0;
  return a.preParts.length > b.preParts.length ? 1 : -1;
}

function isNewerVersion(candidate, current) {
  return compareSemVer(candidate, current) > 0;
}

function isSafeHttpsUrl(urlStr) {
  if (typeof urlStr !== 'string' || !urlStr.trim()) {
    return false;
  }
  try {
    const parsed = new URL(urlStr.trim());
    return parsed.protocol === 'https:';
  } catch (_) {
    return false;
  }
}

function isSafeExecutableName(name) {
  if (typeof name !== 'string' || !name.trim()) {
    return false;
  }
  if (name.includes('..') || name.includes('/') || name.includes('\\')) {
    return false;
  }
  return /^[a-zA-Z0-9._-]+\.exe$/i.test(name);
}

/**
 * Validates that a parsed jade-release.json manifest is cryptographically bound to the expected app, repo, executable, and channel.
 */
function validateReleaseManifest(manifest, expected = {}) {
  const appId = expected.appId || APP_ID;
  const repo = expected.repo || GITHUB_REPO;
  const executableName = expected.executableName || EXECUTABLE_NAME;
  const channel = (expected.channel || 'stable').toLowerCase();

  if (!manifest || typeof manifest !== 'object') {
    return false;
  }

  if (typeof manifest.schemaVersion !== 'number' || manifest.schemaVersion < 1) {
    return false;
  }

  if (typeof manifest.appId !== 'string' || manifest.appId.toLowerCase() !== appId.toLowerCase()) {
    return false;
  }

  if (typeof manifest.repo !== 'string' || manifest.repo.toLowerCase() !== repo.toLowerCase()) {
    return false;
  }

  if (typeof manifest.executableName !== 'string' ||
      manifest.executableName.toLowerCase() !== executableName.toLowerCase() ||
      !isSafeExecutableName(manifest.executableName)) {
    return false;
  }

  if (typeof manifest.assetName !== 'string' || !isSafeExecutableName(manifest.assetName)) {
    return false;
  }

  if (typeof manifest.sha256 !== 'string' || !/^[0-9a-f]{64}$/i.test(manifest.sha256)) {
    return false;
  }

  if (typeof manifest.version !== 'string' || !manifest.version.trim()) {
    return false;
  }

  const manifestChannel = String(manifest.channel || 'stable').toLowerCase();
  if (channel === 'stable' && (manifestChannel === 'prerelease' || manifestChannel === 'pre-release')) {
    return false;
  }

  return true;
}

/**
 * Filters raw GitHub releases, verifies Ed25519 signatures on jade-release.json receipts,
 * and returns the highest-versioned verified release or null.
 */
async function selectLatestVerifiedRelease(rawReleases, options = {}) {
  if (!Array.isArray(rawReleases) || rawReleases.length === 0) {
    return null;
  }

  const appId = options.appId || APP_ID;
  const repo = options.repo || GITHUB_REPO;
  const executableName = options.executableName || EXECUTABLE_NAME;
  const channel = (options.channel || 'stable').toLowerCase();
  const publicKeyBase64 = options.publicKeyBase64 || EMBEDDED_PUBLIC_KEY_BASE64;
  const fetchBytes = options.fetchBytes;
  const fetchText = options.fetchText;

  if (typeof fetchBytes !== 'function' || typeof fetchText !== 'function') {
    throw new Error('selectLatestVerifiedRelease requires fetchBytes and fetchText functions.');
  }

  const includePrereleases = channel === 'prerelease' || channel === 'pre-release';
  const candidates = [];

  for (const rel of rawReleases) {
    if (!rel || rel.draft) continue;
    if (!includePrereleases && rel.prerelease) continue;

    const assets = Array.isArray(rel.assets) ? rel.assets : [];
    const manifestAsset = assets.find((a) =>
      a && typeof a.name === 'string' && a.name.toLowerCase() === RELEASE_MANIFEST_FILE
    );
    const sigAsset = assets.find((a) =>
      a && typeof a.name === 'string' && a.name.toLowerCase() === RELEASE_SIG_FILE
    );

    if (!manifestAsset || !sigAsset) continue;
    if (!isSafeHttpsUrl(manifestAsset.browser_download_url) || !isSafeHttpsUrl(sigAsset.browser_download_url)) {
      continue;
    }

    try {
      const [rawManifestBytes, sigTextRaw] = await Promise.all([
        fetchBytes(manifestAsset.browser_download_url),
        fetchText(sigAsset.browser_download_url)
      ]);

      const sigBase64 = String(sigTextRaw || '').trim();
      if (!verifyEd25519Bytes(rawManifestBytes, sigBase64, publicKeyBase64)) {
        continue;
      }

      const manifest = JSON.parse(rawManifestBytes.toString('utf8'));
      if (!validateReleaseManifest(manifest, { appId, repo, executableName, channel })) {
        continue;
      }

      const exeAsset = assets.find((a) =>
        a && typeof a.name === 'string' && a.name.toLowerCase() === manifest.assetName.toLowerCase()
      );
      if (!exeAsset || !isSafeHttpsUrl(exeAsset.browser_download_url)) {
        continue;
      }

      candidates.push({
        release: {
          tagName: rel.tag_name || '',
          name: rel.name || rel.tag_name || '',
          body: rel.body || '',
          prerelease: Boolean(rel.prerelease),
          htmlUrl: rel.html_url || `https://github.com/${repo}/releases`,
          publishedAt: rel.published_at || ''
        },
        manifest,
        rawManifestBytes,
        signatureBase64: sigBase64,
        exeDownloadUrl: exeAsset.browser_download_url
      });
    } catch (_) {
      // Skip malformed or transient asset failures on individual releases
    }
  }

  if (candidates.length === 0) {
    return null;
  }

  candidates.sort((a, b) => compareSemVer(b.manifest.version, a.manifest.version));
  return candidates[0];
}

/**
 * Checks GitHub Releases for a newer Ed25519-verified release. Never throws on network/timeout errors.
 */
async function checkForVerifiedUpdate({
  currentVersion,
  channel = 'stable',
  timeoutMs = 2500,
  fetchFn = globalThis.fetch,
  repo = GITHUB_REPO,
  appId = APP_ID,
  executableName = EXECUTABLE_NAME,
  publicKeyBase64 = EMBEDDED_PUBLIC_KEY_BASE64
} = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    if (typeof fetchFn !== 'function') {
      throw new Error('No fetch implementation available.');
    }

    const headers = {
      Accept: 'application/vnd.github+json',
      'User-Agent': `StreamChatOverlay/${normalizeVersion(currentVersion)}`
    };

    const apiUrl = `https://api.github.com/repos/${repo}/releases?per_page=15`;
    const res = await fetchFn(apiUrl, { headers, signal: controller.signal });
    if (!res.ok) {
      return {
        success: false,
        updateAvailable: false,
        currentVersion,
        latestRelease: null,
        error: `GitHub API returned HTTP ${res.status}`
      };
    }

    const rawReleases = await res.json();
    const fetchBytes = async (url) => {
      const r = await fetchFn(url, { headers: { 'User-Agent': headers['User-Agent'] }, signal: controller.signal });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return Buffer.from(await r.arrayBuffer());
    };
    const fetchText = async (url) => {
      const r = await fetchFn(url, { headers: { 'User-Agent': headers['User-Agent'] }, signal: controller.signal });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.text();
    };

    const latestRelease = await selectLatestVerifiedRelease(rawReleases, {
      fetchBytes,
      fetchText,
      appId,
      repo,
      executableName,
      channel,
      publicKeyBase64
    });

    if (!latestRelease) {
      return {
        success: true,
        updateAvailable: false,
        currentVersion,
        latestRelease: null,
        error: null
      };
    }

    const updateAvailable = isNewerVersion(latestRelease.manifest.version, currentVersion);
    return {
      success: true,
      updateAvailable,
      currentVersion,
      latestRelease,
      error: null
    };
  } catch (err) {
    return {
      success: false,
      updateAvailable: false,
      currentVersion,
      latestRelease: null,
      error: err?.name === 'AbortError' ? 'Update check timed out' : (err?.message || 'Update check failed')
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Detects whether the app is running as a Windows portable EXE (and whether JadeUpdater sidecar files exist)
 * or as a Linux AppImage.
 */
function detectPortableContext(env = process.env, execPath = process.execPath, platform = process.platform) {
  const isWin = platform === 'win32';
  const isLinux = platform === 'linux';

  const portableFile = isWin && typeof env.PORTABLE_EXECUTABLE_FILE === 'string' && env.PORTABLE_EXECUTABLE_FILE.trim()
    ? path.resolve(env.PORTABLE_EXECUTABLE_FILE.trim())
    : '';
  const portableDir = isWin && typeof env.PORTABLE_EXECUTABLE_DIR === 'string' && env.PORTABLE_EXECUTABLE_DIR.trim()
    ? path.resolve(env.PORTABLE_EXECUTABLE_DIR.trim())
    : '';
  const appImagePath = isLinux && typeof env.APPIMAGE === 'string' && env.APPIMAGE.trim()
    ? path.resolve(env.APPIMAGE.trim())
    : '';

  const isPortable = isWin && Boolean(portableFile);
  const isAppImage = isLinux && Boolean(appImagePath);
  const exePath = portableFile || appImagePath || (execPath ? path.resolve(execPath) : '');
  const appDir = portableDir || (portableFile ? path.dirname(portableFile) : (exePath ? path.dirname(exePath) : process.cwd()));

  const updaterExePath = path.join(appDir, UPDATER_EXE_NAME);
  const hasJadeUpdater = isWin && fs.existsSync(updaterExePath);
  const hasWrappedManifest =
    isWin &&
    fs.existsSync(path.join(appDir, APP_MANIFEST_FILE)) &&
    fs.existsSync(path.join(appDir, APP_MANIFEST_SIG_FILE));

  return {
    isPortable,
    isAppImage,
    appImagePath,
    exePath,
    appDir,
    updaterExePath,
    hasJadeUpdater,
    hasWrappedManifest
  };
}

/**
 * Downloads the verified release EXE into stagingDir, verifies Ed25519 + SHA-256, and writes the signed receipts.
 */
async function downloadAndVerifyRelease(
  verifiedRelease,
  stagingDir,
  { fetchFn = globalThis.fetch, onProgress, publicKeyBase64 = EMBEDDED_PUBLIC_KEY_BASE64 } = {}
) {
  if (!verifiedRelease || !verifiedRelease.manifest) {
    throw new Error('Missing verified release metadata.');
  }

  if (!verifyEd25519Bytes(verifiedRelease.rawManifestBytes, verifiedRelease.signatureBase64, publicKeyBase64)) {
    throw new Error('Release manifest failed Ed25519 signature re-verification.');
  }

  if (!isSafeExecutableName(verifiedRelease.manifest.executableName) ||
      !isSafeHttpsUrl(verifiedRelease.exeDownloadUrl)) {
    throw new Error('Release contains unsafe executable name or download URL.');
  }

  fs.mkdirSync(stagingDir, { recursive: true });
  const stagedExePath = path.join(stagingDir, verifiedRelease.manifest.executableName);

  const response = await fetchFn(verifiedRelease.exeDownloadUrl, {
    headers: { 'User-Agent': `StreamChatOverlay/${verifiedRelease.manifest.version}` }
  });
  if (!response.ok) {
    throw new Error(`Download failed with HTTP ${response.status}`);
  }

  const totalBytes = Number(response.headers.get('content-length')) || Number(verifiedRelease.manifest.sizeBytes) || 0;
  const writeStream = fs.createWriteStream(stagedExePath);

  try {
    if (response.body && typeof response.body.getReader === 'function') {
      const reader = response.body.getReader();
      let received = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value && value.length > 0) {
          await new Promise((resolve, reject) => {
            if (!writeStream.write(Buffer.from(value))) {
              writeStream.once('drain', resolve);
              writeStream.once('error', reject);
            } else {
              resolve();
            }
          });
          received += value.length;
          if (typeof onProgress === 'function' && totalBytes > 0) {
            onProgress(Math.min(1, Math.max(0, received / totalBytes)));
          }
        }
      }
    } else {
      const buf = Buffer.from(await response.arrayBuffer());
      await new Promise((resolve, reject) => {
        writeStream.write(buf, (err) => (err ? reject(err) : resolve()));
      });
      if (typeof onProgress === 'function') onProgress(1);
    }

    await new Promise((resolve, reject) => {
      writeStream.end((err) => (err ? reject(err) : resolve()));
    });
  } catch (err) {
    try { writeStream.destroy(); } catch (_) {}
    try { fs.unlinkSync(stagedExePath); } catch (_) {}
    throw err;
  }

  const actualSha = await computeFileSha256(stagedExePath);
  if (actualSha !== verifiedRelease.manifest.sha256.toLowerCase()) {
    try { fs.unlinkSync(stagedExePath); } catch (_) {}
    throw new Error(`Downloaded EXE SHA-256 mismatch (expected ${verifiedRelease.manifest.sha256}, got ${actualSha}).`);
  }

  fs.writeFileSync(path.join(stagingDir, RELEASE_MANIFEST_FILE), verifiedRelease.rawManifestBytes);
  fs.writeFileSync(path.join(stagingDir, RELEASE_SIG_FILE), `${verifiedRelease.signatureBase64}\n`, 'utf8');

  if (typeof onProgress === 'function') onProgress(1);
  return stagedExePath;
}

/**
 * Updates Just Jade Launcher's installed.json record if the current app directory is tracked by it,
 * preventing hash mismatches after an in-app self-update.
 */
function syncLauncherInstalledRecord({
  appId = APP_ID,
  appDir,
  version,
  sha256,
  localAppData = process.env.LOCALAPPDATA
}) {
  if (!localAppData || !appDir || !version || !sha256) {
    return false;
  }

  const normalizedAppDir = path.resolve(appDir).replace(/[\\/]+$/, '').toLowerCase();
  const candidates = [
    path.join(localAppData, 'JustJade', 'installed.json'),
    path.join(localAppData, 'JustJade-Standalone', 'installed.json')
  ];

  let updatedAny = false;
  for (const installedPath of candidates) {
    if (!fs.existsSync(installedPath)) continue;
    try {
      const raw = fs.readFileSync(installedPath, 'utf8');
      const list = JSON.parse(raw);
      if (!Array.isArray(list)) continue;

      let changed = false;
      for (const item of list) {
        if (!item || typeof item !== 'object') continue;
        const idMatch = typeof item.appId === 'string' && item.appId.toLowerCase() === appId.toLowerCase();
        const dirMatch = typeof item.installDirectory === 'string' &&
          path.resolve(item.installDirectory).replace(/[\\/]+$/, '').toLowerCase() === normalizedAppDir;
        if (idMatch && dirMatch) {
          item.installedVersion = normalizeVersion(version);
          item.sha256 = sha256.toLowerCase();
          item.updatedAtUtc = new Date().toISOString();
          changed = true;
        }
      }

      if (changed) {
        const tmpPath = `${installedPath}.${process.pid}.${Date.now()}.tmp`;
        fs.writeFileSync(tmpPath, JSON.stringify(list, null, 2), 'utf8');
        fs.renameSync(tmpPath, installedPath);
        updatedAny = true;
      }
    } catch (_) {
      // Ignore unreadable state files
    }
  }

  return updatedAny;
}

/**
 * Spawns the wrapped JadeUpdater.exe sidecar detached in the app directory.
 */
function spawnWrappedJadeUpdater(ctx, extraArgs = []) {
  if (process.platform !== 'win32') {
    throw new Error('JadeUpdater.exe is only supported on Windows.');
  }
  const child = spawn(ctx.updaterExePath, extraArgs, {
    cwd: ctx.appDir,
    detached: true,
    stdio: 'ignore',
    windowsHide: false
  });
  child.unref();
  return child;
}

/**
 * Writes a parameterized PowerShell swap script into %TEMP%\JadeSwap\<uuid> and spawns it detached
 * to wait for the current process exit, back up the old EXE, atomically replace it, and relaunch.
 */
function spawnPowerShellDeferredSwap({
  stagingDir,
  appDir,
  exePath,
  executableName = EXECUTABLE_NAME,
  waitPid = process.pid,
  updateReceipts = false
}) {
  if (process.platform !== 'win32') {
    throw new Error('PowerShell deferred swap is only supported on Windows.');
  }
  const swapId = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const swapDir = path.join(os.tmpdir(), 'JadeSwap', swapId);
  fs.mkdirSync(swapDir, { recursive: true });

  const scriptPath = path.join(swapDir, 'apply-swap.ps1');
  const scriptLines = [
    'param(',
    '    [Parameter(Mandatory=$true)][string]$StagingDir,',
    '    [Parameter(Mandatory=$true)][string]$AppDir,',
    '    [Parameter(Mandatory=$true)][string]$ExePath,',
    '    [Parameter(Mandatory=$true)][string]$ExecutableName,',
    '    [Parameter(Mandatory=$true)][int]$WaitPid,',
    '    [switch]$UpdateReceipts',
    ')',
    '$ErrorActionPreference = "Stop"',
    'if ($WaitPid -gt 0) {',
    '    $deadline = (Get-Date).AddSeconds(20)',
    '    while ((Get-Date) -lt $deadline) {',
    '        $p = Get-Process -Id $WaitPid -ErrorAction SilentlyContinue',
    '        if (-not $p) { break }',
    '        Start-Sleep -Milliseconds 200',
    '    }',
    '}',
    '$stagedExe = Join-Path $StagingDir $ExecutableName',
    'if (-not (Test-Path $stagedExe)) { exit 1 }',
    '$backupDir = Join-Path $AppDir ".jade-backup"',
    'try {',
    '    New-Item -ItemType Directory -Force -Path $backupDir | Out-Null',
    '    if (Test-Path $ExePath) {',
    '        Copy-Item -LiteralPath $ExePath -Destination (Join-Path $backupDir $ExecutableName) -Force',
    '    }',
    '    $curManifest = Join-Path $AppDir "jade-release.json"',
    '    $curSig = Join-Path $AppDir "jade-release.json.sig"',
    '    if (Test-Path $curManifest) { Copy-Item -LiteralPath $curManifest -Destination (Join-Path $backupDir "jade-release.json") -Force }',
    '    if (Test-Path $curSig) { Copy-Item -LiteralPath $curSig -Destination (Join-Path $backupDir "jade-release.json.sig") -Force }',
    '} catch {}',
    '$copied = $false',
    'for ($i = 0; $i -lt 40; $i++) {',
    '    try {',
    '        Copy-Item -LiteralPath $stagedExe -Destination $ExePath -Force',
    '        $copied = $true',
    '        break',
    '    } catch {',
    '        Start-Sleep -Milliseconds 500',
    '    }',
    '}',
    'if (-not $copied) { exit 2 }',
    'if ($UpdateReceipts) {',
    '    $stagedManifest = Join-Path $StagingDir "jade-release.json"',
    '    $stagedSig = Join-Path $StagingDir "jade-release.json.sig"',
    '    if (Test-Path $stagedManifest) { Copy-Item -LiteralPath $stagedManifest -Destination (Join-Path $AppDir "jade-release.json") -Force }',
    '    if (Test-Path $stagedSig) { Copy-Item -LiteralPath $stagedSig -Destination (Join-Path $AppDir "jade-release.json.sig") -Force }',
    '}',
    'try { Remove-Item -LiteralPath $StagingDir -Recurse -Force -ErrorAction SilentlyContinue } catch {}',
    'if (Test-Path $ExePath) {',
    '    Start-Process -FilePath $ExePath -WorkingDirectory $AppDir',
    '}',
    'try { Remove-Item -LiteralPath $PSScriptRoot -Recurse -Force -ErrorAction SilentlyContinue } catch {}'
  ];
  fs.writeFileSync(scriptPath, `${scriptLines.join('\r\n')}\r\n`, 'utf8');

  const psArgs = [
    '-NoProfile',
    '-ExecutionPolicy', 'Bypass',
    '-WindowStyle', 'Hidden',
    '-File', scriptPath,
    '-StagingDir', stagingDir,
    '-AppDir', appDir,
    '-ExePath', exePath,
    '-ExecutableName', executableName,
    '-WaitPid', String(waitPid)
  ];
  if (updateReceipts) {
    psArgs.push('-UpdateReceipts');
  }

  const child = spawn('powershell.exe', psArgs, {
    detached: true,
    stdio: 'ignore',
    windowsHide: true
  });
  child.unref();
  return child;
}

/**
 * Builds a pre-filled GitHub New Issue URL with safe non-sensitive OS and app version diagnostics.
 */
function buildIssueReportUrl({
  repo = GITHUB_REPO,
  appName = APP_NAME,
  version = 'unknown',
  category = 'Bug Report',
  details = ''
} = {}) {
  const title = `[${category}] ${appName} v${normalizeVersion(version)}`;
  const bodyLines = [
    '### Description',
    details || '_Describe what happened and how to reproduce it._',
    '',
    '### Diagnostics',
    `- **App**: ${appName} (\`${APP_ID}\`)`,
    `- **Version**: v${normalizeVersion(version)}`,
    `- **OS**: ${os.type()} ${os.release()} (${os.arch()})`
  ];
  const params = new URLSearchParams({
    title,
    body: bodyLines.join('\n')
  });
  return `https://github.com/${repo}/issues/new?${params.toString()}`;
}

module.exports = {
  APP_ID,
  APP_NAME,
  GITHUB_REPO,
  EXECUTABLE_NAME,
  EMBEDDED_PUBLIC_KEY_BASE64,
  RELEASE_MANIFEST_FILE,
  RELEASE_SIG_FILE,
  APP_MANIFEST_FILE,
  APP_MANIFEST_SIG_FILE,
  UPDATER_EXE_NAME,
  verifyEd25519Bytes,
  computeBufferSha256,
  computeFileSha256,
  normalizeVersion,
  parseSemVer,
  compareSemVer,
  isNewerVersion,
  isSafeHttpsUrl,
  isSafeExecutableName,
  validateReleaseManifest,
  selectLatestVerifiedRelease,
  checkForVerifiedUpdate,
  detectPortableContext,
  downloadAndVerifyRelease,
  syncLauncherInstalledRecord,
  spawnWrappedJadeUpdater,
  spawnPowerShellDeferredSwap,
  buildIssueReportUrl
};
