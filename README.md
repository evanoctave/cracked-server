# CRACKED - WebSocket Server


## Local (development)


1. Clone repo
git clone <repo> && cd cracked-server
2. Install
npm install
3. Run
npm start


Server listens on `ws://0.0.0.0:8080` by default. Use the client HTML and point the WebSocket URL to this address (or use your machine IP for other devices on the LAN).


State is persisted to `state.json` atomically. To reset, stop the server and remove `state.json`.


## Deploy to Render
1. Push repo to GitHub.
2. Create a new Web Service on Render and connect your repo.
3. Use `node server.js` as the start command (or use this repo's `render.yaml`).


The server will run 24/7 on Render (or other cloud provider), so your clients will remain connected even when your local machine is off.