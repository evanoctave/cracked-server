// server.js
// Simple authoritative WebSocket server for CRACKED with atomic state persistence
// Usage: npm install && node server.js

const fs = require('fs');
const http = require('http');
const path = require('path');
const WebSocket = require('ws');

const STATE_PATH = process.env.STATE_PATH || path.resolve(__dirname, 'state.json');
const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 8080;
const MAX_MESSAGE_BYTES = 256 * 1024;

// default state
let state = {
  players: {},
  draftOrder: [],
  currentDraftPick: 0,
  phase: 'login',
  pendingVerifications: [],
  version: 1
};

// Only these keys can be changed by clients; `version` is owned by the server.
const CLIENT_KEYS = ['players', 'draftOrder', 'currentDraftPick', 'phase', 'pendingVerifications'];

// --- Persistence helpers ---
function loadState() {
  if (!fs.existsSync(STATE_PATH)) return;
  try {
    const raw = fs.readFileSync(STATE_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    // very small safety merge (avoid totally replacing shape)
    state = Object.assign(state, parsed);
    console.log('Loaded state from', STATE_PATH);
  } catch (err) {
    console.error('Failed to load state.json — starting with default state', err);
  }
}

function saveStateSync() {
  try {
    const tmp = STATE_PATH + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
    fs.renameSync(tmp, STATE_PATH);
  } catch (err) {
    console.error('Failed to save state:', err);
  }
}

let _saveTimer = null;
function scheduleSave(debounce = 400) {
  if (_saveTimer) clearTimeout(_saveTimer);
  _saveTimer = setTimeout(() => { saveStateSync(); _saveTimer = null; }, debounce);
}

// load at startup
loadState();

// --- HTTP + WebSocket server ---
// Plain HTTP requests get a small health response (hosts like Render probe the port over HTTP).
const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ ok: true, phase: state.phase, version: state.version, clients: wss.clients.size }));
});

const wss = new WebSocket.Server({ server, maxPayload: MAX_MESSAGE_BYTES });

function send(ws, message) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
}

function broadcastState() {
  const message = JSON.stringify({ type: 'state', state });
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) client.send(message);
  }
}

// Apply a client patch. Returns an error string, or null on success.
function applyPatch(patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return 'patch must be an object';
  const keys = Object.keys(patch);
  if (keys.length === 0) return 'patch is empty';
  const unknown = keys.filter(k => !CLIENT_KEYS.includes(k));
  if (unknown.length) return 'unknown state keys: ' + unknown.join(', ');
  for (const key of keys) state[key] = patch[key];
  state.version += 1;
  return null;
}

function handleMessage(ws, raw) {
  let msg;
  try {
    msg = JSON.parse(raw.toString());
  } catch (err) {
    return send(ws, { type: 'error', error: 'messages must be JSON' });
  }
  if (!msg || typeof msg !== 'object') return send(ws, { type: 'error', error: 'messages must be JSON objects' });

  switch (msg.type) {
    case 'get':
      return send(ws, { type: 'state', state });
    case 'ping':
      return send(ws, { type: 'pong' });
    case 'update': {
      const error = applyPatch(msg.patch);
      if (error) return send(ws, { type: 'error', error });
      scheduleSave();
      return broadcastState();
    }
    default:
      return send(ws, { type: 'error', error: 'unknown message type: ' + msg.type });
  }
}

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('message', (raw) => handleMessage(ws, raw));
  ws.on('error', (err) => console.error('Client error:', err.message));
  // every new client starts from the server's copy of the state
  send(ws, { type: 'state', state });
});

// Drop connections that stopped answering pings (closed laptops, dead wifi).
const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}, 30000);

function gracefulShutdown() {
  console.log('Shutting down — saving state...');
  clearInterval(heartbeat);
  if (_saveTimer) clearTimeout(_saveTimer);
  saveStateSync();
  process.exit(0);
}
process.on('SIGINT', gracefulShutdown);
process.on('SIGTERM', gracefulShutdown);

server.listen(PORT, '0.0.0.0', () => {
  console.log(`CRACKED server listening on ws://0.0.0.0:${PORT}`);
});
