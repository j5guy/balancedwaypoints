const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

process.env.sessionSecret = process.env.sessionSecret || 'test-session-secret';

const Account = require('../models/account');
const AccountShare = require('../models/accountShare');
const User = require('../models/user');
const accountsDb = require('../services/database/accounts');
const controller = require('../controllers/accountsController');
const { repairForecastThresholdColors } = require('../config/mongoose');
const { checkHexColor } = require('../utils/hexColor');
const { fakeRes } = require('./helpers');
const db = require('./dbHelpers');

// An account's forecast warning color is drawn into the register's chart, and the account is served to everyone it is
// shared with. Only a plain #rrggbb may be stored or sent; anything else is a 400, a schema error, or repaired.

before(db.connect, { timeout: db.CONNECT_TIMEOUT_MS });
after(db.disconnect);
beforeEach(db.reset);

const DEFAULT = '#B5433A';
const INJECTION = 'red;"><a href="https://example.invalid">sign in again</a><form action="https://example.invalid">';
const BAD = [INJECTION, 'red', '#fff', '#12345g', '#12abef;', '#12abef ">', 'rgb(1,2,3)', 'url(x)', '#1234567', '12abef', 123, ['#12abef'], { a: 1 }, 'x'.repeat(5 * 1024 * 1024)];

const call = async (fn, userId, { params = {}, body = {} } = {}) => {
    const res = fakeRes();
    await fn({ params, body, session: { userId: String(userId) } }, res);
    return res;
};

test('only a plain #rrggbb passes the check, blank means the default', () => {
    for (const ok of ['#12abef', '#12ABEF', '#b5433a', undefined, null, '']) assert.equal(checkHexColor('c', ok), null, String(ok));
    for (const bad of BAD) assert.match(checkHexColor('forecastThresholdColor', bad), /must be a color/);
});

test('creating an account with anything but a #rrggbb is a 400 and creates nothing', async () => {
    const owner = db.newOwner();
    for (const forecastThresholdColor of BAD) {
        const res = await call(controller.create, owner, { body: { name: 'Checking', forecastThresholdColor } });
        assert.equal(res.statusCode, 400, String(forecastThresholdColor).slice(0, 40));
        assert.match(res.body.error, /forecastThresholdColor/);
    }
    assert.equal(await Account.countDocuments({ owner }), 0);
});

test('a valid color is saved as sent, and blank falls back to the default', async () => {
    const owner = db.newOwner();
    const blue = await call(controller.create, owner, { body: { name: 'Blue', forecastThresholdColor: '#12abef' } });
    assert.equal(blue.statusCode, 201);
    assert.equal(blue.body.forecastThresholdColor, '#12abef');

    const plain = await call(controller.create, owner, { body: { name: 'Plain' } });
    assert.equal(plain.body.forecastThresholdColor, DEFAULT);
    const blank = await call(controller.create, owner, { body: { name: 'Blank', forecastThresholdColor: '' } });
    assert.equal(blank.body.forecastThresholdColor, DEFAULT);
});

test('updating with a bad color is a 400 and the stored color stays', async () => {
    const owner = db.newOwner();
    const account = await Account.create({ owner, name: 'Checking', forecastThresholdColor: '#12abef' });

    for (const forecastThresholdColor of BAD) {
        const res = await call(controller.update, owner, { params: { id: String(account._id) }, body: { forecastThresholdColor } });
        assert.equal(res.statusCode, 400, String(forecastThresholdColor).slice(0, 40));
    }
    assert.equal((await Account.findById(account._id)).forecastThresholdColor, '#12abef');

    const ok = await call(controller.update, owner, { params: { id: String(account._id) }, body: { forecastThresholdColor: '#00ff7f' } });
    assert.equal(ok.statusCode, 200);
    assert.equal(ok.body.forecastThresholdColor, '#00ff7f');
});

test('a bad value that is already stored is never sent out, to the owner or to someone it is shared with', async () => {
    const owner = db.newOwner();
    const partner = db.newOwner();
    await User.collection.insertMany([
        { _id: owner, email: 'owner@example.test', displayName: 'Owner' },
        { _id: partner, email: 'partner@example.test', displayName: 'Partner' }
    ]);
    const id = new mongoose.Types.ObjectId();
    await Account.collection.insertOne({ _id: id, owner, name: 'Checking', type: 'checking', forecastThresholdColor: INJECTION });
    await AccountShare.create({ account: id, owner, sharedWith: partner, permission: 'readonly' });

    for (const viewer of [owner, partner]) {
        const res = await call(controller.get, viewer, { params: { id: String(id) } });
        assert.equal(res.statusCode, 200);
        assert.equal(res.body.forecastThresholdColor, DEFAULT);
        assert.ok(!JSON.stringify(res.body).includes('example.invalid'));
    }
});

test('the schema refuses a bad color on save and on update', async () => {
    const owner = db.newOwner();
    await assert.rejects(() => Account.create({ owner, name: 'A', forecastThresholdColor: INJECTION }), /color like/);
    const account = await Account.create({ owner, name: 'B' });
    assert.equal(account.forecastThresholdColor, DEFAULT);
    await assert.rejects(() => accountsDb.update(account._id, { forecastThresholdColor: 'red' }, owner), /color like/);
    assert.equal((await Account.findById(account._id)).forecastThresholdColor, DEFAULT);
});

test('the startup repair resets only the colors that are not a #rrggbb', async () => {
    const owner = db.newOwner();
    const insert = (name, extra) => Account.collection.insertOne({ _id: new mongoose.Types.ObjectId(), owner, name, type: 'checking', ...extra });
    await insert('injected', { forecastThresholdColor: INJECTION });
    await insert('named', { forecastThresholdColor: 'red' });
    await insert('number', { forecastThresholdColor: 7 });
    await insert('null', { forecastThresholdColor: null });
    await insert('good', { forecastThresholdColor: '#12abef' });
    await insert('none', {});

    assert.equal(await repairForecastThresholdColors(), 4);

    const colors = Object.fromEntries((await Account.collection.find({ owner }).toArray()).map((a) => [a.name, a.forecastThresholdColor]));
    assert.deepEqual(colors, { injected: DEFAULT, named: DEFAULT, number: DEFAULT, null: DEFAULT, good: '#12abef', none: undefined });
    assert.equal(await repairForecastThresholdColors(), 0);
});
