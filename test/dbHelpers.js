// A throwaway MongoDB for tests that need real queries (budget math, scheduler runs, reconcile). Each test file
// runs in its own process, so each starts its own in-memory server. The first run downloads a mongod binary
// (cached afterwards); set MONGOMS_VERSION to pin the server version if the default doesn't suit this machine.
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const ownerKeys = require('../utils/ownerKeys');

// Registers every model so populate() and index builds work like they do in the app.
fs.readdirSync(path.join(__dirname, '..', 'models')).filter((f) => f.endsWith('.js')).forEach((f) => require(path.join('..', 'models', f)));

let server = null;

async function connect() {
    const { MongoMemoryServer } = require('mongodb-memory-server');
    server = await MongoMemoryServer.create();
    await mongoose.connect(server.getUri(), { dbName: 'balanced-test' });
    // Build indexes now (the scheduler tests rely on the unique occurrence index).
    await Promise.all(mongoose.modelNames().map((name) => mongoose.model(name).init()));
}

async function disconnect() {
    await mongoose.disconnect();
    if (server) await server.stop();
}

// Empties every collection but keeps the indexes.
async function reset() {
    await Promise.all(mongoose.modelNames().map((name) => mongoose.model(name).deleteMany({})));
}

// A new owner id with its own encryption key registered, like a user created through the app.
function newOwner() {
    const id = new mongoose.Types.ObjectId();
    ownerKeys.register(id, ownerKeys.newSalt());
    return id;
}

// Time to wait for the first-ever mongod download.
const CONNECT_TIMEOUT_MS = 180000;

module.exports = { connect, disconnect, reset, newOwner, CONNECT_TIMEOUT_MS };
