import crypto from 'node:crypto';
import { execFileSync, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf-8'));
const version = pkg.version;
const outDir = path.join(ROOT, 'release', `v${version}`);

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

function run(cmd, env = {}) {
  execSync(cmd, {
    cwd: ROOT,
    stdio: 'inherit',
    env: { ...process.env, ...env },
  });
}

function zipDirPython(sourceDir, destZip) {
  const script = `
import os, sys, zipfile
src, dst = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(dst, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
    for root, dirs, files in os.walk(src):
        dirs.sort()
        files.sort()
        for f in files:
            full = os.path.join(root, f)
            rel = os.path.relpath(full, src)
            zf.write(full, rel)
`;
  execFileSync('python3', ['-c', script, sourceDir, destZip], { stdio: 'inherit' });
}

function zipFirefoxSourcePython(rootDir, destZip) {
  const includePaths = [
    'src',
    'public',
    'package.json',
    'package-lock.json',
    'wxt.config.ts',
    'tsconfig.json',
    'README.md',
    'LICENSE',
    'PRIVACY.md',
    'SECURITY.md',
    'CHANGELOG.md',
    'BUILD_FIREFOX_REVIEWER.md',
  ];
  const script = `
import os, sys, zipfile
root = sys.argv[1]
dst = sys.argv[2]
items = sys.argv[3:]
with zipfile.ZipFile(dst, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
    for item in items:
        full = os.path.join(root, item)
        if not os.path.exists(full):
            continue
        if os.path.isfile(full):
            zf.write(full, item)
        else:
            for r, dirs, files in os.walk(full):
                dirs[:] = sorted(d for d in dirs if d not in ('node_modules', '.git', '.output', '.wxt'))
                for f in sorted(files):
                    fp = os.path.join(r, f)
                    zf.write(fp, os.path.relpath(fp, root))
`;
  execFileSync('python3', ['-c', script, rootDir, destZip, ...includePaths], { stdio: 'inherit' });
}

function readZipManifest(zipPath) {
  const script = `
import sys, zipfile
with zipfile.ZipFile(sys.argv[1], 'r') as zf:
    print(zf.read('manifest.json').decode('utf-8'))
`;
  const raw = execFileSync('python3', ['-c', script, zipPath], { encoding: 'utf-8' });
  return JSON.parse(raw);
}

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

console.log(`\n==> Building FormUndo v${version} store-ready Chrome & Edge bundle (STRIP_MANIFEST_KEY=1)...`);
run('npm run build', { STRIP_MANIFEST_KEY: '1' });

const chromeDir = path.join(ROOT, '.output', 'chrome-mv3');
const chromeZip = path.join(outDir, `formundo-${version}-chrome.zip`);
const edgeZip = path.join(outDir, `formundo-${version}-edge.zip`);
zipDirPython(chromeDir, chromeZip);
fs.copyFileSync(chromeZip, edgeZip);

// Verify Chrome/Edge manifest constraints
const chromeManifest = readZipManifest(chromeZip);
if ('key' in chromeManifest) {
  throw new Error('Chrome/Edge release zip must NOT include manifest "key" (rejected by CWS)');
}
if (chromeManifest.default_locale !== 'en') {
  throw new Error(`Expected default_locale="en", got ${chromeManifest.default_locale}`);
}
if ((chromeManifest.permissions || []).includes('tabs')) {
  throw new Error('Release manifest must NOT include broad "tabs" permission');
}
if (!(chromeManifest.permissions || []).includes('activeTab')) {
  throw new Error('Release manifest missing "activeTab" permission');
}

console.log(`\n==> Building FormUndo v${version} Firefox MV3 bundle...`);
run('npm run build:firefox');

const firefoxDir = path.join(ROOT, '.output', 'firefox-mv3');
const firefoxZip = path.join(outDir, `formundo-${version}-firefox.zip`);
zipDirPython(firefoxDir, firefoxZip);

const firefoxManifest = readZipManifest(firefoxZip);
if (firefoxManifest.browser_specific_settings?.gecko?.id !== 'formundo@hashirsajid58200p.github.io') {
  throw new Error('Firefox release manifest missing expected gecko.id');
}
if (
  !Array.isArray(firefoxManifest.browser_specific_settings?.gecko?.data_collection_permissions?.required) ||
  firefoxManifest.browser_specific_settings.gecko.data_collection_permissions.required[0] !== 'none'
) {
  throw new Error('Firefox release manifest missing data_collection_permissions.required=["none"]');
}

console.log(`\n==> Packaging reproducible Firefox AMO source archive...`);
const firefoxSourceZip = path.join(outDir, `formundo-${version}-firefox-source.zip`);
zipFirefoxSourcePython(ROOT, firefoxSourceZip);

// Write SHA256SUMS.txt
const archives = [chromeZip, edgeZip, firefoxZip, firefoxSourceZip];
const checksumLines = archives.map((fp) => `${sha256File(fp)}  ${path.basename(fp)}`);
const checksumPath = path.join(outDir, 'SHA256SUMS.txt');
fs.writeFileSync(checksumPath, `${checksumLines.join('\n')}\n`, 'utf-8');

// Restore normal dev Chrome build (with fixed dev manifest key) so local E2E keeps fixed ID
console.log(`\n==> Restoring local dev Chromium build (.output/chrome-mv3 with fixed dev ID)...`);
run('npm run build');

console.log(`\nRelease archives ready in ${outDir}:`);
for (const fp of [...archives, checksumPath]) {
  const sizeKb = (fs.statSync(fp).size / 1024).toFixed(1);
  console.log(`  - ${path.basename(fp)} (${sizeKb} KB)`);
}
