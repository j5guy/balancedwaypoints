// Per-owner encryption keys. Every person's data is encrypted under a key of
// their own: HKDF(sessionSecret, that person's random salt). The salt lives on
// their User document (models/user.js `keySalt`), the secret stays in the
// environment, so:
//  - one person's key can't open another's data, even if some query forgot to
//    scope by owner;
//  - deleting a person (and with it their salt) makes anything of theirs that
//    survives elsewhere — an old database backup — permanently unreadable;
//  - the server can still decrypt unattended (schedules, bank sync, reminders),
//    which a key derived from the person's password could not.
// It does NOT stop whoever holds sessionSecret and the database from reading
// everything; it narrows blast radius, it isn't end-to-end encryption.
//
// Reads are synchronous throughout the app, so salts are kept in memory:
// loaded at boot, added when a user is created, refreshed every minute (for a
// user created by another instance) and dropped when a user is deleted.
const crypto = require('crypto');
const logger = require('./logger');

const salts = new Map();   // ownerId -> Buffer
const derived = new Map(); // ownerId -> { enc, idx }
let refreshTimer = null;

const idOf = (owner) => String(owner && owner._id ? owner._id : owner);
const newSalt = () => crypto.randomBytes(32).toString('base64');

function register(ownerId, saltB64) {
    if (!ownerId || !saltB64) return;
    const id = idOf(ownerId);
    const salt = Buffer.from(saltB64, 'base64');
    const existing = salts.get(id);
    if (existing && existing.equals(salt)) return;
    salts.set(id, salt);
    derived.delete(id);
}

function forget(ownerId) {
    const id = idOf(ownerId);
    salts.delete(id);
    derived.delete(id);
}

const has = (ownerId) => !!ownerId && salts.has(idOf(ownerId));

// Two independent keys per owner: one encrypts, one builds the payee-name blind
// index, so an index value can never be turned back into an encryption key.
function keysFor(ownerId) {
    const id = idOf(ownerId);
    let k = derived.get(id);
    if (k) return k;
    const salt = salts.get(id);
    if (!salt) return null;
    const secret = Buffer.from(String(process.env.sessionSecret), 'utf8');
    k = {
        enc: Buffer.from(crypto.hkdfSync('sha256', secret, salt, 'balanced-owner-encryption-v2', 32)),
        idx: Buffer.from(crypto.hkdfSync('sha256', secret, salt, 'balanced-owner-blind-index-v2', 32))
    };
    derived.set(id, k);
    return k;
}

// Loads every user's salt, giving a salt to any user that predates this
// feature. Safe to run repeatedly.
async function load() {
    const User = require('../models/user');
    // lean: a hydrated document would invent a default salt for users that lack one,
    // which is not the same as having one stored.
    const users = await User.find().select('+keySalt').lean().exec();
    let provisioned = 0;
    for (const user of users) {
        if (!user.keySalt) {
            const salt = newSalt();
            // Conditional so two instances starting together agree on one salt.
            await User.updateOne({ _id: user._id, keySalt: null }, { $set: { keySalt: salt } });
            const fresh = await User.findById(user._id).select('+keySalt').lean().exec();
            if (fresh && fresh.keySalt) register(user._id, fresh.keySalt);
            provisioned++;
        } else {
            register(user._id, user.keySalt);
        }
    }
    if (provisioned) logger.info(`Owner keys: created a key salt for ${provisioned} existing user(s)`);
    return salts.size;
}

// Boot, then once a minute to pick up users created by another instance.
async function start() {
    await load();
    if (!refreshTimer) {
        refreshTimer = setInterval(() => {
            load().catch((err) => logger.error('Owner key refresh failed: ' + err.message));
        }, 60 * 1000);
        refreshTimer.unref();
    }
}

// Forgets every derived key but keeps the salts. Needed when the session secret changes (a restore that brings the
// original secret back), since each derived key was built from the old one.
function clearDerived() {
    derived.clear();
}

module.exports = { register, forget, has, keysFor, load, start, newSalt, idOf, clearDerived };
