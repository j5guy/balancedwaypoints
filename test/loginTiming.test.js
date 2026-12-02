// A wrong sign-in must do the same work and give the same answer whether or not the account exists, so neither the reply
// nor its timing says which accounts do.
const test = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcrypt');

process.env.sessionSecret = process.env.sessionSecret || 'test-session-secret';

const usersDb = require('../services/database/users');
const { login } = require('../controllers/authController');

function stub(t, object, name, replacement) {
    const original = object[name];
    object[name] = replacement;
    t.after(() => { object[name] = original; });
}

async function signIn(t, user, matches = false) {
    const compared = [];
    stub(t, usersDb, 'findByEmailWithPassword', async () => user);
    stub(t, bcrypt, 'compare', async (password, hash) => { compared.push(hash); return matches; });
    const out = { status: 200, body: null };
    const res = { status(code) { out.status = code; return this; }, json(body) { out.body = body; return this; }, set() { return this; } };
    // A new address each time, so a sign-in delay from another case can't get in the way
    const email = `person-${Math.random().toString(36).slice(2)}@example.com`;
    await login({ body: { email, password: 'guess' }, ip: '127.0.0.1', session: {} }, res);
    return { compared, ...out };
}

for (const [who, user] of [
    ['no account', null],
    ['an account with no local password', {}],
    ['a wrong password', { passwordHash: '$2b$12$stored' }]
]) {
    test(`${who}: one bcrypt compare and the same refusal`, async (t) => {
        const r = await signIn(t, user);
        assert.equal(r.compared.length, 1);
        assert.match(r.compared[0], /^\$2[aby]\$12\$/);
        assert.equal(r.status, 401);
        assert.deepEqual(r.body, { error: 'Invalid email or password' });
    });
}

test('a match against the stand-in hash never signs anyone in', async (t) => {
    assert.equal((await signIn(t, null, true)).status, 401);
});
