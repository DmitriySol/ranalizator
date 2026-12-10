import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { cp, mkdir, open, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
if (process.platform !== 'win32' || process.arch !== 'x64') {
  throw new Error('Для сборки нужен компьютер Windows x64 с Node.js x64.');
}
const appVersion = JSON.parse(await readFile('package.json', 'utf8')).version;
if (!/^\d+\.\d+\.\d+$/.test(appVersion)) throw new Error('Некорректная версия приложения');
const work = path.resolve('.ran-build');
const iscc = [process.env.ISCC, ...['ProgramFiles(x86)', 'ProgramFiles', 'LOCALAPPDATA']
  .filter(key => process.env[key]).map(key => path.join(process.env[key],
    key === 'LOCALAPPDATA' ? 'Programs' : '', 'Inno Setup 6', 'ISCC.exe'))]
  .find(candidate => candidate && existsSync(candidate));
if (!iscc) throw new Error('Установите Inno Setup 6.4+ (ветка 6.x) или укажите переменную ISCC.');
if (!process.env.npm_execpath) throw new Error('Запустите npm run setup:windows.');

function run(exe, args, extraEnv = {}) {
  const result = spawnSync(exe, args, { stdio: 'inherit', env: { ...process.env, ...extraEnv } });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(exe + ' завершился с кодом ' + result.status);
}
async function download(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(600000) });
  if (!response.ok) throw new Error(response.status + ' ' + url);
  return Buffer.from(await response.arrayBuffer());
}
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

async function stageRuntime(channel, arch, version) {
  const file = 'electron-v' + version + '-win32-' + arch + '.zip';
  const base = 'https://github.com/electron/electron/releases/download/v' + version + '/';
  const sums = (await download(base + 'SHASUMS256.txt')).toString('utf8');
  const line = sums.split(/\r?\n/).find(entry => entry.trim().split(/\s+\*?/).at(-1) === file);
  const expected = line?.trim().split(/\s+/)[0];
  if (!expected || !/^[a-f0-9]{64}$/i.test(expected)) throw new Error('Нет контрольной суммы для ' + file);
  const zip = path.join(work, file);
  if (!existsSync(zip) || sha256(await readFile(zip)) !== expected) {
    const bytes = await download(base + file);
    if (sha256(bytes) !== expected) throw new Error('Не совпадает SHA-256: ' + file);
    await writeFile(zip, bytes);
  }
  const dir = path.join(work, channel + '-' + arch);
  await rm(dir, { recursive: true, force: true });
  run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    'Expand-Archive -LiteralPath $env:RAN_ZIP -DestinationPath $env:RAN_DEST -ErrorAction Stop'],
    { RAN_ZIP: zip, RAN_DEST: dir });
  const exe = path.join(dir, 'electron.exe');
  const pe = await readFile(exe);
  const header = pe.readUInt32LE(0x3c);
  if (pe.readUInt32LE(header) !== 0x4550 || pe.readUInt16LE(header + 4) !== (arch === 'x64' ? 0x8664 : 0x14c))
    throw new Error('Некорректная архитектура: ' + file);
  await rename(exe, path.join(dir, 'Ranalizator.exe'));
  await rm(path.join(dir, 'resources/default_app.asar'), { force: true });
  const app = path.join(dir, 'resources/app');
  await mkdir(app, { recursive: true });
  await cp(path.join(work, 'ui-' + channel), path.join(app, 'dist'), { recursive: true });
  await cp('electron', path.join(app, 'electron'), { recursive: true });
  await writeFile(path.join(app, 'package.json'), JSON.stringify({
    name: 'ranalizator-universal', version: appVersion, main: 'electron/main.cjs'
  }, null, 2));
}

await mkdir(work, { recursive: true });
const lockPath = path.join(work, 'build.lock');
const lock = await open(lockPath, 'wx');
try {
  const npm = (...args) => run(process.execPath, [process.env.npm_execpath, ...args]);
  run(process.execPath, ['--test', 'tests/geometry-and-contour.mjs', 'tests/installer-matrix.mjs', 'tests/startup-updater.cjs']);
  const cssTools = path.join(work, 'css-tools');
  await mkdir(cssTools, { recursive: true });
  await writeFile(path.join(cssTools, 'package.json'), JSON.stringify({private: true, dependencies: {tailwindcss: '3.4.17'}}));
  if (existsSync(path.join(cssTools, 'package-lock.json'))) npm('ci', '--prefix', cssTools, '--ignore-scripts');
  else npm('install', '--prefix', cssTools, '--ignore-scripts');
  run(process.execPath, [path.join(cssTools, 'node_modules/tailwindcss/lib/cli.js'),
    '-c', 'packaging/tailwind-legacy.cjs', '-i', 'packaging/legacy.css', '-o', path.join(work, 'legacy.css'), '--minify']);
  for (const channel of ['legacy', 'modern']) {
    run(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--mode', channel,
      '--outDir', path.join(work, 'ui-' + channel), '--emptyOutDir']);
    for (const arch of ['ia32', 'x64']) {
      const version = channel === 'legacy' ? '22.3.27' : arch === 'ia32' ? '43.9.2' : '44.12.2';
      await stageRuntime(channel, arch, version);
    }
  }
  run(iscc, ['/DAppRelease=' + appVersion, 'packaging/Setup.iss']);
  const setup = path.resolve('release/Ranalizator-Setup-' + appVersion + '.exe');
  await writeFile(setup + '.sha256', sha256(await readFile(setup)) + '  ' + path.basename(setup) + '\n');
  console.log(setup);
} finally {
  await lock.close();
  await rm(lockPath, {force: true});
}
