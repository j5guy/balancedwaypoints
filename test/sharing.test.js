const test = require('node:test');
const assert = require('node:assert/strict');
const Account = require('../models/account');
const AccountShare = require('../models/accountShare');
const shares = require('../services/database/accountShares');
const { resolveActingOwner } = require('../services/authz/actingOwner');
const { fakeRes, stub } = require('./helpers');

// Account sharing: an owner has everything, a share is read-only or read-write, nobody else gets in.

const OWNER = 'owner-1';
const PARTNER = 'partner-2';
const STRANGER = 'stranger-3';

// Account.findById(id).exec(), AccountShare.findOne(...).exec() and the two find() chains below are the only lookups access checks make.
function world(t, { shareRows = [] } = {}) {
    stub(t, Account, 'findById', (id) => ({ exec: async () => (id === 'acct-1' ? { _id: 'acct-1', owner: OWNER } : null) }));
    stub(t, AccountShare, 'findOne', ({ account, sharedWith }) => ({
        exec: async () => shareRows.find(s => s.account === account && s.sharedWith === sharedWith) || null
    }));
    // The owner-wide grant looks up the readwrite shares, then checks that their accounts still exist.
    stub(t, AccountShare, 'find', ({ sharedWith, owner, permission }) => ({
        select: () => ({ exec: async () => shareRows.filter(s => s.sharedWith === sharedWith && s.owner === owner && s.permission === permission) })
    }));
    stub(t, Account, 'find', ({ _id, owner }) => ({
        select: () => ({ lean: () => ({ exec: async () => _id.$in.filter(id => id === 'acct-1' && owner === OWNER).map(id => ({ _id: id })) }) })
    }));
}

const row = (permission, who = PARTNER) => ({ account: 'acct-1', owner: OWNER, sharedWith: who, permission });

test('the owner of an account has the owner role', async (t) => {
    world(t);
    const access = await shares.resolveAccountAccess('acct-1', OWNER);
    assert.equal(access.role, 'owner');
    assert.equal(String(access.ownerId), OWNER);
});

test('a person it is shared with gets the share\'s permission', async (t) => {
    world(t, { shareRows: [row('readonly')] });
    assert.equal((await shares.resolveAccountAccess('acct-1', PARTNER)).role, 'readonly');
    world(t, { shareRows: [row('readwrite')] });
    assert.equal((await shares.resolveAccountAccess('acct-1', PARTNER)).role, 'readwrite');
});

test('anyone else gets nothing, and a missing account gives nothing to anyone', async (t) => {
    world(t, { shareRows: [row('readwrite')] });
    assert.equal(await shares.resolveAccountAccess('acct-1', STRANGER), null);
    assert.equal(await shares.resolveAccountAccess('no-such-account', OWNER), null);
});

test('write access to one account: owner and readwrite yes, readonly and strangers no', async (t) => {
    world(t, { shareRows: [row('readonly', 'ro-user'), row('readwrite', 'rw-user')] });
    assert.equal(await shares.hasWriteAccessToAccount(OWNER, 'acct-1'), true);
    assert.equal(await shares.hasWriteAccessToAccount('rw-user', 'acct-1'), true);
    assert.equal(await shares.hasWriteAccessToAccount('ro-user', 'acct-1'), false);
    assert.equal(await shares.hasWriteAccessToAccount(STRANGER, 'acct-1'), false);
});

test('acting as another owner needs a readwrite share with that owner (yourself is always fine)', async (t) => {
    world(t, { shareRows: [row('readonly', 'ro-user'), row('readwrite', 'rw-user')] });
    assert.equal(!!(await shares.hasWriteAccessToOwner(OWNER, OWNER)), true);
    assert.equal(!!(await shares.hasWriteAccessToOwner('rw-user', OWNER)), true);
    assert.equal(!!(await shares.hasWriteAccessToOwner('ro-user', OWNER)), false);
    assert.equal(!!(await shares.hasWriteAccessToOwner(STRANGER, OWNER)), false);
});

// resolveActingOwner: which owner's data a request operates on.

async function acting(req, opts) {
    const res = fakeRes();
    const ctx = await resolveActingOwner({ query: {}, body: {}, ...req }, res, opts);
    return { ctx, res };
}

test('with no account or owner given, a request is about the caller\'s own data', async (t) => {
    world(t);
    const { ctx } = await acting({ session: { userId: PARTNER } });
    assert.deepEqual(ctx, { ownerId: PARTNER, role: 'owner' });
});

test('?account=: a stranger is told it does not exist (404), not that it is forbidden', async (t) => {
    world(t, { shareRows: [row('readwrite')] });
    const { ctx, res } = await acting({ session: { userId: STRANGER }, query: { account: 'acct-1' } });
    assert.equal(ctx, null);
    assert.equal(res.statusCode, 404);
});

test('?account=: a read-only share can read but not write', async (t) => {
    world(t, { shareRows: [row('readonly')] });
    const read = await acting({ session: { userId: PARTNER }, query: { account: 'acct-1' } });
    assert.equal(read.ctx.role, 'readonly');
    const write = await acting({ session: { userId: PARTNER }, query: { account: 'acct-1' } }, { write: true });
    assert.equal(write.ctx, null);
    assert.equal(write.res.statusCode, 403);
});

test('?account=: a read-write share can write, and acts on the owner\'s data', async (t) => {
    world(t, { shareRows: [row('readwrite')] });
    const { ctx } = await acting({ session: { userId: PARTNER }, body: { account: 'acct-1' } }, { write: true });
    assert.equal(ctx.role, 'readwrite');
    assert.equal(String(ctx.ownerId), OWNER);
});

test('?for=: needs a readwrite share with that owner; read-only or none is 403', async (t) => {
    world(t, { shareRows: [row('readonly', 'ro-user'), row('readwrite', 'rw-user')] });
    assert.equal((await acting({ session: { userId: 'rw-user' }, query: { for: OWNER } })).ctx.ownerId, OWNER);
    for (const who of ['ro-user', STRANGER]) {
        const { ctx, res } = await acting({ session: { userId: who }, query: { for: OWNER } });
        assert.equal(ctx, null, who);
        assert.equal(res.statusCode, 403, who);
    }
});
