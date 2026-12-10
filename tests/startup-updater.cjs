const test = require('node:test');
const assert = require('node:assert/strict');
const { Readable } = require('node:stream');
const { createHash } = require('node:crypto');
const { mkdtemp, rm, readFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { selectUpdate, saveVerified } = require('../electron/update-service.cjs');
const bytes = Buffer.from('mock installer');
const name = 'Ranalizator-Setup-1.10.0.exe';
const asset = { name, state: 'uploaded', size: bytes.length,
  digest: 'sha256:' + createHash('sha256').update(bytes).digest('hex'),
  browser_download_url: 'https://github.com/DmitriySol/ranalizator/releases/download/v1.10.0/' + name };
const release = { tag_name: 'v1.10.0', assets: [asset] };
test('offers only a newer stable installer with expected URL and digest', () => {
  assert.equal(selectUpdate(release, '1.9.9').version, '1.10.0');
  for (const installed of ['1.10.0', '2.0.0']) assert.equal(selectUpdate(release, installed), null);
  for (const extra of [{ draft: true }, { prerelease: true }, { tag_name: 'latest' },
    { assets: [] }, { assets: [{ ...asset, digest: null }] },
    { assets: [{ ...asset, browser_download_url: 'https://example.com/installer' }] }]) {
    assert.equal(selectUpdate({ ...release, ...extra }, '1.2.0'), null);
  }
});
test('verified download reports progress and rejects damaged, truncated and oversized data', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'ran-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const selected = selectUpdate(release, '1.2.0');
  const percent = [];
  const file = path.join(dir, 'valid');
  await saveVerified(Readable.from([bytes]), file, selected, n => percent.push(n));
  assert.deepEqual(await readFile(file), bytes);
  assert.deepEqual(percent, [100]);
  for (const [i, bad] of [Buffer.alloc(bytes.length), bytes.subarray(1), Buffer.concat([bytes, bytes])].entries()) {
    await assert.rejects(saveVerified(Readable.from([bad]), path.join(dir, String(i)), selected, () => {}));
  }
});

const vm = require('node:vm');
const { EventEmitter } = require('node:events');
const { readFileSync } = require('node:fs');
const startupSource = readFileSync(require.resolve('../electron/startup.cjs'), 'utf8');
async function simulate(check, assetStream) {
  const ipc = new EventEmitter();
  let window;
  let opened = 0;
  class Window extends EventEmitter {
    constructor() {
      super(); window = this;
      this.states = [];
      this.webContents = Object.assign(new EventEmitter(), {
        setWindowOpenHandler() {}, send: (_, state) => this.states.push(state)
      });
    }
    removeMenu() {}
    async loadFile() {}
    isDestroyed() { return !!this.closed; }
    close() { this.closed = true; this.emit('closed'); }
  }
  const context = {
    require(id) {
      if (id === 'electron') return { app: { getVersion: () => '1.2.0' }, BrowserWindow: Window, ipcMain: ipc };
      if (id === './update-service.cjs') return { check, assetStream };
      return require(id);
    },
    module: { exports: {} }, __dirname, process, AbortController, setTimeout, clearTimeout,
    console: { warn() {} }
  };
  vm.runInNewContext(startupSource, context);
  await context.module.exports.startWithUpdate(() => opened++);
  return { window, ipc, opened: () => opened };
}
test('offline and current versions open the workspace and remove splash listeners', async () => {
  for (const check of [async () => null, async () => { throw Error('offline'); }]) {
    const run = await simulate(check);
    assert.equal(run.opened(), 1);
    assert.equal(run.ipc.listenerCount('startup-install'), 0);
  }
});
test('failed download re-enables actions and skip opens workspace once', async () => {
  const run = await simulate(async () => selectUpdate(release, '1.2.0'), async () => { throw Error('offline'); });
  const sender = { sender: run.window.webContents };
  assert.match(run.window.states[0].text, /1\.10\.0/);
  assert.equal(run.opened(), 0);
  await run.ipc.listeners('startup-install')[0](sender);
  assert.equal(run.window.states.at(-1).offer, true);
  run.ipc.emit('startup-skip', sender);
  run.ipc.emit('startup-skip', sender);
  assert.equal(run.opened(), 1);
});
