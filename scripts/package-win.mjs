import { execFileSync, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT_DIR = process.cwd();
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'));
const version = pkg.version;

const RELEASE_DIR = path.join(ROOT_DIR, 'release');
const STAGE_DIR = path.join(RELEASE_DIR, 'cueshelf-win');
const ZIP_NAME = `CueShelf-v${version}-win.zip`;
const ZIP_PATH = path.join(RELEASE_DIR, ZIP_NAME);

function copyDir(src, dest) {
  fs.cpSync(src, dest, { recursive: true });
}

function formatSize(bytes) {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  return `${(bytes / 1024).toFixed(1)} KB`;
}

if (process.platform !== 'win32') {
  throw new Error('package:win requires Windows.');
}

// 1. Clean previous release artifacts
fs.rmSync(STAGE_DIR, { recursive: true, force: true });
fs.rmSync(ZIP_PATH, { force: true });
fs.mkdirSync(STAGE_DIR, { recursive: true });

// 2. Build app + Windows tray launcher
console.log('Running npm run build...');
execSync('npm run build', { cwd: ROOT_DIR, stdio: 'inherit' });

console.log('Running npm run build:win-tray...');
execSync('npm run build:win-tray', { cwd: ROOT_DIR, stdio: 'inherit' });

// 3. Stage runtime files
copyDir(path.join(ROOT_DIR, 'dist'), path.join(STAGE_DIR, 'dist'));
copyDir(path.join(ROOT_DIR, 'web', 'dist'), path.join(STAGE_DIR, 'web', 'dist'));

for (const file of ['package.json', 'package-lock.json', 'LICENSE', 'README.md']) {
  fs.copyFileSync(path.join(ROOT_DIR, file), path.join(STAGE_DIR, file));
}

const defaultConfig = {
  host: '127.0.0.1',
  port: 8787,
  dataDir: './data',
};
fs.writeFileSync(
  path.join(STAGE_DIR, 'cueshelf.config.json'),
  `${JSON.stringify(defaultConfig, null, 2)}\n`,
  'utf8'
);

// 4. Install production-only dependencies into staged directory
console.log('Installing production-only dependencies (npm ci --omit=dev)...');
execSync('npm ci --omit=dev --prefer-offline --no-audit --no-fund', {
  cwd: STAGE_DIR,
  stdio: 'inherit',
});

// 5. Create ZIP archive via PowerShell Compress-Archive
console.log(`Creating ${ZIP_NAME}...`);
const psSource = `${STAGE_DIR}\\*`.replace(/'/g, "''");
const psDest = ZIP_PATH.replace(/'/g, "''");
execFileSync(
  'powershell.exe',
  [
    '-NoProfile',
    '-NonInteractive',
    '-Command',
    `$ProgressPreference = 'SilentlyContinue'; Compress-Archive -Path '${psSource}' -DestinationPath '${psDest}' -Force`,
  ],
  { stdio: 'inherit' }
);

const exeSize = fs.statSync(path.join(STAGE_DIR, 'CueShelf.exe')).size;
const zipSize = fs.statSync(ZIP_PATH).size;
console.log(`Release ready:`);
console.log(`  CueShelf.exe: ${path.relative(ROOT_DIR, path.join(STAGE_DIR, 'CueShelf.exe'))} (${formatSize(exeSize)})`);
console.log(`  Archive:      ${path.relative(ROOT_DIR, ZIP_PATH)} (${formatSize(zipSize)})`);
