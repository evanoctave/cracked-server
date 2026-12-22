const test = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const WebSocket = require('ws');

const PORT = 18080 + Math.floor(Math.random() * 1000);

function nextMessage(ws) {
  return new Promise((resolve, reject) => {
    ws.once('message', (raw) => resolve(JSON.parse(raw.toString())));
    ws.once('error', reject);
  });
}

function connect() {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}`);
  return nextMessage(ws).then((first) => ({ ws, first }));
}

test('state sync, validation and persistence', async (t) => {
  const statePath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cracked-')), 'state.json');
  const server = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PORT: String(PORT), STATE_PATH: statePath },
    stdio: ['ignore', 'pipe', 'inherit']
  });
  t.after(() => server.kill('SIGTERM'));
  await new Promise((resolve) => server.stdout.once('data', resolve));

  const a = await connect();
  const b = await connect();
  assert.equal(a.first.type, 'state');
  assert.equal(a.first.state.phase, 'login');

  // an update from A reaches B
  const seenByB = nextMessage(b.ws);
  const seenByA = nextMessage(a.ws); // the sender gets the broadcast too
  a.ws.send(JSON.stringify({ type: 'update', patch: { phase: 'draft', players: { evan: { ready: true } } } }));
  const update = await seenByB;
  assert.equal(update.state.phase, 'draft');
  assert.deepEqual(update.state.players, { evan: { ready: true } });
  assert.equal(update.state.version, a.first.state.version + 1);

  // bad input gets an error instead of crashing the server
  assert.equal((await seenByA).state.phase, 'draft');
  const err1 = nextMessage(a.ws);
  a.ws.send('not json');
  assert.equal((await err1).type, 'error');
  const err2 = nextMessage(a.ws);
  a.ws.send(JSON.stringify({ type: 'update', patch: { version: 999 } }));
  assert.match((await err2).error, /unknown state keys/);

  // HTTP health check
  const health = await (await fetch(`http://127.0.0.1:${PORT}/`)).json();
  assert.equal(health.ok, true);
  assert.equal(health.clients, 2);

  // state is written to disk
  await new Promise((resolve) => setTimeout(resolve, 700));
  assert.equal(JSON.parse(fs.readFileSync(statePath, 'utf8')).phase, 'draft');

  a.ws.close();
  b.ws.close();
});
