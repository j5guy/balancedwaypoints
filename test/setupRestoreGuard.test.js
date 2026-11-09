const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { EventEmitter } = require('events');
const express = require('express');

global.appRoot = global.appRoot || path.join(__dirname, '..');
process.env.sessionSecret = process.env.sessionSecret || 'test-session-secret';

// The first-run restore upload is open to anyone while an install has no users. Multer buffers a whole body (up to
// 250 MB) before any handler runs, so the "install already set up" answer has to come BEFORE it, and a fresh install
// takes one upload at a time. This counts how often multer is asked to read a body.
const backupUpload = require('../config/backupUpload');
const realSingle = backupUpload.single.bind(backupUpload);
let multerCalls = 0;
backupUpload.single = (field) => {
    const parse = realSingle(field);
    return (req, res, next) => { multerCalls++; return parse(req, res, next); };
};

const User = require('../models/user');
const authRouter = require('../routes/api/auth');
const setupRestoreController = require('../controllers/setupRestoreController');
const db = require('./dbHelpers');

let server;
let base;
before(async () => {
    await db.connect();
    const app = express();
    app.use(express.json());
    app.use('/api/auth', authRouter);
    await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
    base = `http://127.0.0.1:${server.address().port}/api/auth`;
}, { timeout: db.CONNECT_TIMEOUT_MS });
after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await db.disconnect();
});
beforeEach(async () => { await db.reset(); multerCalls = 0; });

const upload = (megabytes) => {
    const form = new FormData();
    form.append('file', new Blob([Buffer.alloc(megabytes * 1024 * 1024, 7)]), 'backup.json.gz');
    return fetch(`${base}/setup-restore/upload`, { method: 'POST', body: form });
};

test('an install that is already set up answers 403 without multer reading the body', async () => {
    await User.collection.insertOne({ email: 'admin@example.test', displayName: 'Admin' });

    const res = await upload(20);

    assert.equal(res.status, 403);
    assert.match((await res.json()).error, /already set up/);
    assert.equal(multerCalls, 0);
});

test('the other first-run endpoints are closed on a set-up install too', async () => {
    await User.collection.insertOne({ email: 'admin@example.test', displayName: 'Admin' });
    assert.equal((await fetch(`${base}/setup-restore/files`)).status, 403);
    const post = await fetch(`${base}/setup-restore/file`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'x' }) });
    assert.equal(post.status, 403);
});

test('a fresh install still takes the upload: multer reads it and the file is judged', async () => {
    const res = await upload(1);

    assert.equal(multerCalls, 1);
    assert.notEqual(res.status, 403);
    assert.equal(res.status, 422);   // not a Balanced backup
});

test('one first-run upload at a time: a second is refused until the first is over', () => {
    const response = () => Object.assign(new EventEmitter(), {
        headers: {},
        code: null,
        set(name, value) { this.headers[name] = value; return this; },
        status(code) { this.code = code; return this; },
        json() { return this; }
    });
    const middleware = setupRestoreController.oneUploadAtATime;
    let passed = 0;
    const next = () => { passed++; };

    const first = response();
    middleware({}, first, next);
    const second = response();
    middleware({}, second, next);
    assert.equal(passed, 1);
    assert.equal(second.code, 429);
    assert.equal(second.headers.Connection, 'close');

    first.emit('finish');
    const third = response();
    middleware({}, third, next);
    assert.equal(passed, 2);

    third.emit('close');   // a dropped connection frees the slot as well
    const fourth = response();
    middleware({}, fourth, next);
    assert.equal(passed, 3);
    fourth.emit('close');
});
