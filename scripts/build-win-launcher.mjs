import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT_DIR = process.cwd();
const SOURCE_PATH = path.join(ROOT_DIR, 'launcher', 'windows', 'CueShelfTray.cs');
const OUT_DIR = path.join(ROOT_DIR, 'release', 'cueshelf-win');
const OUT_EXE = path.join(OUT_DIR, 'CueShelf.exe');

function findCscCompiler() {
  const winDir = process.env['WINDIR'] || 'C:\\Windows';
  const candidates = [
    path.join(winDir, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'),
    path.join(winDir, 'Microsoft.NET', 'Framework', 'v4.0.30319', 'csc.exe'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

if (process.platform !== 'win32') {
  throw new Error('build:win-tray requires Windows (.NET Framework csc.exe).');
}

const cscPath = findCscCompiler();
if (!cscPath) {
  throw new Error(
    'Could not find .NET Framework C# compiler (csc.exe) in Windows\\Microsoft.NET\\Framework{64}\\v4.0.30319.'
  );
}

if (!fs.existsSync(SOURCE_PATH)) {
  throw new Error(`Missing launcher source file: ${SOURCE_PATH}`);
}

fs.mkdirSync(OUT_DIR, { recursive: true });

execFileSync(
  cscPath,
  [
    '/nologo',
    '/target:winexe',
    '/optimize+',
    '/utf8output',
    `/out:${OUT_EXE}`,
    '/r:System.Windows.Forms.dll',
    '/r:System.Drawing.dll',
    '/r:System.Web.Extensions.dll',
    SOURCE_PATH,
  ],
  { stdio: 'inherit' }
);

const stat = fs.statSync(OUT_EXE);
const kb = (stat.size / 1024).toFixed(1);
console.log(`Built ${path.relative(ROOT_DIR, OUT_EXE)} (${kb} KB)`);
