// server.js
// Simple authoritative WebSocket server for CRACKED with atomic state persistence
// Usage: npm install && node server.js

const fs = require('fs');
const path = require('path');
const fse = require('fs-extra');
const WebSocket = require('ws');


const STATE_PATH = path.resolve(__dirname, 'state.json');
const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 8080;


// default state
let state = {
players: {},
draftOrder: [],
currentDraftPick: 0,
phase: 'login',
pendingVerifications: [],
version: 1
};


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
// console.log('State saved');
} catch (err) {
console.error('Failed to save state:', err);
}
}


let _saveTimer = null;
function scheduleSave(debounce = 400) {
if (_saveTimer) clearTimeout(_saveTimer);
_saveTimer = setTimeout(() => { saveStateSync(); _saveTimer = null; }, debounce);
}


// defensive periodic flush
setInterval(() => { if (!_saveTimer) saveStateSync(); }, 5000);


function gracefulShutdown() {
console.log('Shutting down — saving state...');
saveStateSync();
process.exit(0);
}
process.on('SIGINT', gracefulShutdown);
process.on('SIGTERM', gracefulShutdown);


// load at startup
loadState();


setInterval(() => { scheduleSave(); }, 15000);