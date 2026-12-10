const https = require('https');
const { createHash } = require('crypto');
const { createWriteStream } = require('fs');
const { Transform } = require('stream');
const { pipeline } = require('stream/promises');

const repository = 'DmitriySol/ranalizator';
const api = 'https://api.github.com/repos/' + repository + '/releases/latest';
const hosts = new Set(['github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com']);
const versionPattern = /^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/;

function selectUpdate(release, installed) {
  if (!release || release.draft || release.prerelease) return null;
  const tag = release.tag_name;
  if (typeof tag !== 'string' || !tag.startsWith('v')) return null;
  const version = tag.slice(1);
  if (!versionPattern.test(version) || !versionPattern.test(installed)) return null;
  const current = installed.split('.').map(Number);
  const delta = version.split('.').map((part, i) => Number(part) - current[i]);
  if ((delta.find(n => n !== 0) || 0) <= 0) return null;
  const name = 'Ranalizator-Setup-' + version + '.exe';
  const url = 'https://github.com/' + repository + '/releases/download/' + tag + '/' + name;
  const asset = release.assets?.find(item => item.name === name && item.state === 'uploaded');
  if (!asset || asset.browser_download_url !== url || !/^sha256:[a-f0-9]{64}$/.test(asset.digest)
      || !Number.isSafeInteger(asset.size) || asset.size <= 0) return null;
  return { version, url, size: asset.size, digest: asset.digest.slice(7) };
}

function get(url, signal) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { signal, headers: { 'User-Agent': 'Ranalizator-Updater' } }, resolve);
    req.once('error', reject);
    req.setTimeout(30000, () => req.destroy(new Error('Тайм-аут сети')));
  });
}

async function check(installed, signal) {
  const res = await get(api, signal);
  if (res.statusCode !== 200) { res.destroy(); return null; }
  const chunks = [];
  let size = 0;
  for await (const chunk of res) {
    size += chunk.length;
    if (size > 1024 * 1024) throw new Error('Слишком большой ответ');
    chunks.push(chunk);
  }
  return selectUpdate(JSON.parse(Buffer.concat(chunks).toString('utf8')), installed);
}

async function assetStream(url, signal) {
  for (let redirects = 0; redirects < 5; redirects++) {
    const target = new URL(url);
    if (target.protocol !== 'https:' || target.username || target.password || target.port ||
        !hosts.has(target.hostname)) throw new Error('Недопустимый адрес загрузки');
    const res = await get(target, signal);
    if (res.statusCode === 200) return res;
    const location = res.headers.location;
    res.destroy();
    if (![301, 302, 303, 307, 308].includes(res.statusCode) || !location) break;
    url = new URL(location, target).href;
  }
  throw new Error('Установщик недоступен');
}

async function saveVerified(stream, file, asset, progress, signal) {
  const hash = createHash('sha256');
  let received = 0;
  let previous = -1;
  const verify = new Transform({
    transform(chunk, encoding, done) {
      received += chunk.length;
      if (received > asset.size) return done(new Error('Размер файла отличается'));
      hash.update(chunk);
      const percent = Math.floor(received / asset.size * 100);
      if (percent !== previous) progress(percent);
      previous = percent;
      done(null, chunk);
    }
  });
  await pipeline(stream, verify, createWriteStream(file, { flags: 'wx' }), { signal });
  if (received !== asset.size || hash.digest('hex') !== asset.digest) throw new Error('Ошибка проверки файла');
}

module.exports = { check, assetStream, selectUpdate, saveVerified };
