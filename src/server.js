'use strict';
const http = require('node:http');
const config = require('./config');
const { getDb } = require('./db');
const { createApp } = require('./app');
const { seed } = require('./seed');

const db = getDb();
seed(db); // no-op if users already exist

const app = createApp(db);
const server = http.createServer(app);

server.listen(config.port, () => {
  console.log(`Lead platform listening on http://localhost:${config.port}`);
});

module.exports = server;
