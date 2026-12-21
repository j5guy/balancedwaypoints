// A read-write share on one account must not reach a transfer or autopay schedule's other, unshared account.
const { test } = require('node:test');
const assert = require('node:assert/strict');

process.env.sessionSecret = process.env.sessionSecret || 'test-session-secret';

const schedules = require('../services/database/schedules');
const accountShares = require('../services/database/accountShares');
const controller = require('../controllers/schedulesController');
const { fakeRes } = require('./helpers');

const monthly = { kind: 'interval', unit: 'months', interval: 1 };
const transfer = { account: 'shared', transferAccount: 'private' };
const autopay = { account: 'shared', autopayFromAccount: 'private' };

// `writable`: the accounts the caller can write to. Returns what reached the database.
function world(t, fields, { userId = 'collaborator', writable = ['shared'] } = {}) {
    const calls = [];
    const stored = {
        _id: 's1', frequency: monthly, occurrenceOverrides: [], active: true, amountCents: -1000,
        nextDate: new Date('2030-01-01T00:00:00.000Z'), ...fields
    };
    t.mock.method(schedules, 'findByIdRaw', async () => stored);
    for (const name of ['remove', 'update', 'setOccurrenceOverride']) {
        t.mock.method(schedules, name, async () => { calls.push(name); return null; });
    }
    t.mock.method(accountShares, 'resolveAccountAccess', async (id) =>
        (userId === 'owner' || writable.includes(id) ? { ownerId: 'owner', role: userId === 'owner' ? 'owner' : 'readwrite' } : null));
    const call = async (fn, body = {}) => {
        const res = Object.assign(fakeRes(), { end() { return this; } });
        await fn({ params: { id: 's1' }, body, query: {}, session: { userId } }, res);
        return res;
    };
    return { calls, call };
}

const skip = { occurrenceDate: '2030-01-01T00:00:00.000Z', scope: 'forever', skip: true };

for (const [kind, fields] of [['transfer', transfer], ['autopay', autopay]]) {
    test(`without the other account, a ${kind} schedule cannot be skipped, deleted or edited`, async (t) => {
        const { calls, call } = world(t, fields);
        assert.equal((await call(controller.setOccurrenceOverride, skip)).statusCode, 404);
        assert.equal((await call(controller.remove)).statusCode, 404);
        assert.equal((await call(controller.update, { transferAccount: null, autopayFromAccount: null })).statusCode, 404);
        assert.deepEqual(calls, []);
    });

    test(`with both accounts, a ${kind} schedule can be deleted`, async (t) => {
        const { calls, call } = world(t, fields, { writable: ['shared', 'private'] });
        await call(controller.remove);
        assert.deepEqual(calls, ['remove']);
    });
}

test('the owner can delete a schedule whose other account no longer resolves', async (t) => {
    const { calls, call } = world(t, transfer, { userId: 'owner' });
    await call(controller.remove);
    assert.deepEqual(calls, ['remove']);
});
