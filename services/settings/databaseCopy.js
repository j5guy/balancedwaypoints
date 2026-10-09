// Optional: keep a copy of the runtime settings file (services/settings/store.js)
// in MongoDB, so settings saved in the Admin screens survive on a host whose
// container disk is thrown away on every deploy, without needing a persistent
// disk (which on some platforms rules out zero-downtime deploys).
//
// Off unless SETTINGS_IN_DATABASE=true, so a normal install behaves exactly as
// before. When on:
//  - every save also writes the whole settings file to one document;
//  - at start-up, once the database is connected, a copy found there replaces the
//    local file (the database wins). With no copy yet, the local file seeds it.
// The settings can contain secrets (a backup passphrase, an SMTP password), so the
// stored copy is encrypted with a key derived from sessionSecret. The file on disk
// stays the thing the rest of the app reads; this only mirrors it.
//
// Another running instance picks up a change at its next start (it reads the file
// it loaded), which is fine for the one instance a deploy briefly overlaps with.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const logger = require('../../utils/logger');

const COLLECTION = 'appsettings';
const DOC_ID = 'settings';

const enabled = () => process.env.SETTINGS_IN_DATABASE === 'true';

const key = () => Buffer.from(crypto.hkdfSync('sha256', Buffer.from(String(process.env.sessionSecret), 'utf8'), Buffer.alloc(0), 'settings-copy-v1', 32));

function seal(text) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
    const body = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
    return { iv: iv.toString('base64'), data: Buffer.concat([body, cipher.getAuthTag()]).toString('base64') };
}

function open(doc) {
    const data = Buffer.from(doc.data, 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(doc.iv, 'base64'));
    decipher.setAuthTag(data.subarray(data.length - 16));
    return Buffer.concat([decipher.update(data.subarray(0, data.length - 16)), decipher.final()]).toString('utf8');
}

const collection = () => mongoose.connection.db.collection(COLLECTION);

// Saves are queued so they land in the order they were made.
let queue = Promise.resolve();
function push(text) {
    if (!enabled()) return;
    queue = queue.then(async () => {
        try {
            await collection().updateOne({ _id: DOC_ID }, { $set: { ...seal(text), updatedAt: new Date() } }, { upsert: true });
        } catch (err) {
            logger.error('Could not save the settings to the database: ' + err.message);
        }
    });
}

// Call once after the database has connected. Resolves to 'off', 'restored' (the
// local file was replaced from the database: re-apply anything that read settings
// at start-up), 'seeded', 'empty' or 'failed'. Never throws.
async function pull(filePath) {
    if (!enabled()) return 'off';
    try {
        const doc = await collection().findOne({ _id: DOC_ID });
        if (doc) {
            const text = open(doc);
            JSON.parse(text);
            fs.mkdirSync(path.dirname(filePath), { recursive: true });
            fs.writeFileSync(filePath, text);
            logger.info('Settings restored from the database');
            return 'restored';
        }
        if (fs.existsSync(filePath)) {
            push(fs.readFileSync(filePath, 'utf8'));
            return 'seeded';
        }
        return 'empty';
    } catch (err) {
        logger.error('Could not load the settings from the database: ' + err.message);
        return 'failed';
    }
}

module.exports = { enabled, push, pull };
