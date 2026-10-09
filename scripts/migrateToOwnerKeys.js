// Moves stored data from the single shared encryption key to per-owner keys
// (see utils/ownerKeys.js and utils/secretCrypto.js).
//
// Nothing breaks if you never run this: legacy values keep being read, and new
// writes already use each person's own key. Running it is what finishes the job
// (and is required before relying on a deleted user's data being unreadable).
//
// What it converts: Account/Transaction/Schedule notes (and split and
// occurrence-override notes), Payee name/address/phone/account number (and the
// name's blind index), SimpleFIN connection URLs, and each user's SMTP
// password. The LDAP bind password belongs to no one person and stays as is.
//
// It is safe to re-run: values already converted are skipped. Every new value is
// decrypted again and compared with the original before anything is written.
//
// BEFORE --apply:
//   1. STOP the app (a running app could write a row between this script
//      reading it and rewriting it).
//   2. Take a database backup (Admin > Backups, or mongodump).
//   3. Use the same sessionSecret the app runs with (.env).
//
// Usage:
//   node scripts/migrateToOwnerKeys.js            # dry run: counts only
//   node scripts/migrateToOwnerKeys.js --apply    # write the changes
require('dotenv').config({ path: require('path').join(__dirname, '../.env') });
const mongoose = require('mongoose');
const buildMongoUri = require('../config/mongoUri');
const ownerKeys = require('../utils/ownerKeys');
const { encrypt, decrypt, hashLookup, hashLookupLegacy, isLegacy } = require('../utils/secretCrypto');

const APPLY = process.argv.includes('--apply');
const BATCH = 500;

if (!process.env.sessionSecret) {
    console.error('sessionSecret is not set — see .env. Refusing to run (nothing would be recoverable).');
    process.exit(1);
}

const stats = {};
const bump = (collection, key) => {
    stats[collection] = stats[collection] || { documents: 0, values: 0 };
    stats[collection][key]++;
};

// Re-encrypts one Iv/Ciphertext pair held in `holder` (a document or sub-object)
// in place. Returns true if it changed.
function reseal(holder, ivField, ctField, owner, label) {
    const iv = holder[ivField];
    const ct = holder[ctField];
    if (!iv || !ct || !isLegacy(iv)) return false;
    const plain = decrypt({ iv, ciphertext: ct }, owner);
    const sealed = encrypt(plain, owner);
    const roundTrip = decrypt({ iv: sealed.iv, ciphertext: sealed.ciphertext }, owner);
    if (roundTrip !== plain || !sealed.iv.startsWith('v2.')) {
        throw new Error(`Verification failed for ${label}; nothing was written for it`);
    }
    holder[ivField] = sealed.iv;
    holder[ctField] = sealed.ciphertext;
    return true;
}

const resealNotes = (holder, owner, label) => reseal(holder, 'notesIv', 'notesCiphertext', owner, label);

// Each handler mutates `doc` and returns a $set object (empty if nothing to do).
const handlers = {
    accounts(doc) {
        const set = {};
        if (resealNotes(doc, doc.owner, `account ${doc._id}`)) { set.notesIv = doc.notesIv; set.notesCiphertext = doc.notesCiphertext; bump('accounts', 'values'); }
        return set;
    },
    transactions(doc) {
        const set = {};
        if (resealNotes(doc, doc.owner, `transaction ${doc._id}`)) { set.notesIv = doc.notesIv; set.notesCiphertext = doc.notesCiphertext; bump('transactions', 'values'); }
        let splitsChanged = false;
        (doc.splits || []).forEach((s) => { if (resealNotes(s, doc.owner, `transaction ${doc._id} split`)) { splitsChanged = true; bump('transactions', 'values'); } });
        if (splitsChanged) set.splits = doc.splits;
        return set;
    },
    schedules(doc) {
        const set = {};
        if (resealNotes(doc, doc.owner, `schedule ${doc._id}`)) { set.notesIv = doc.notesIv; set.notesCiphertext = doc.notesCiphertext; bump('schedules', 'values'); }
        let splitsChanged = false;
        (doc.splits || []).forEach((s) => { if (resealNotes(s, doc.owner, `schedule ${doc._id} split`)) { splitsChanged = true; bump('schedules', 'values'); } });
        if (splitsChanged) set.splits = doc.splits;
        let overridesChanged = false;
        (doc.occurrenceOverrides || []).forEach((o) => {
            if (resealNotes(o, doc.owner, `schedule ${doc._id} override`)) { overridesChanged = true; bump('schedules', 'values'); }
            (o.splits || []).forEach((s) => { if (resealNotes(s, doc.owner, `schedule ${doc._id} override split`)) { overridesChanged = true; bump('schedules', 'values'); } });
        });
        if (overridesChanged) set.occurrenceOverrides = doc.occurrenceOverrides;
        return set;
    },
    payees(doc) {
        const set = {};
        for (const field of ['name', 'address', 'phone', 'accountNumber']) {
            if (reseal(doc, `${field}Iv`, `${field}Ciphertext`, doc.owner, `payee ${doc._id} ${field}`)) {
                set[`${field}Iv`] = doc[`${field}Iv`];
                set[`${field}Ciphertext`] = doc[`${field}Ciphertext`];
                bump('payees', 'values');
            }
        }
        if (set.nameIv) {
            const name = decrypt({ iv: doc.nameIv, ciphertext: doc.nameCiphertext }, doc.owner);
            // The stored legacy index must match what we think the name hashes to,
            // otherwise the row was already inconsistent and is left for a human.
            if (doc.nameHash && doc.nameHash !== hashLookupLegacy(name)) {
                throw new Error(`payee ${doc._id}: stored name index does not match its name; skipped`);
            }
            set.nameHash = hashLookup(name, doc.owner);
        }
        return set;
    },
    simplefinconnections(doc) {
        const set = {};
        if (reseal(doc, 'accessUrlIv', 'accessUrlCiphertext', doc.owner, `bank connection ${doc._id}`)) {
            set.accessUrlIv = doc.accessUrlIv; set.accessUrlCiphertext = doc.accessUrlCiphertext; bump('simplefinconnections', 'values');
        }
        return set;
    },
    users(doc) {
        const set = {};
        if (doc.smtp && reseal(doc.smtp, 'passIv', 'passCiphertext', doc._id, `user ${doc._id} mail password`)) {
            set['smtp.passIv'] = doc.smtp.passIv; set['smtp.passCiphertext'] = doc.smtp.passCiphertext; bump('users', 'values');
        }
        return set;
    }
};

async function run() {
    await mongoose.connect(buildMongoUri());
    console.log(APPLY ? 'APPLY mode — changes will be written.\n' : 'DRY RUN — nothing will be written. Re-run with --apply to write.\n');

    // Gives every existing user their salt. Only written with --apply, so a dry
    // run leaves the database untouched.
    const User = require('../models/user');
    // ($in null also matches a missing field)
    const withoutSalt = await User.collection.countDocuments({ keySalt: { $in: [null, ''] } });
    console.log(`Users without an encryption key salt: ${withoutSalt}`);
    if (APPLY) await ownerKeys.load();
    else {
        // Dry run: load existing salts only, and use throwaway salts for the rest so
        // the round-trip check still exercises the real code path.
        const users = await User.collection.find({}, { projection: { keySalt: 1 } }).toArray();
        for (const u of users) ownerKeys.register(u._id, u.keySalt || ownerKeys.newSalt());
    }

    for (const [name, handler] of Object.entries(handlers)) {
        const collection = mongoose.connection.collection(name);
        const cursor = collection.find({});
        let ops = [];
        let failures = 0;
        const flush = async () => {
            if (APPLY && ops.length) await collection.bulkWrite(ops, { ordered: false });
            ops = [];
        };
        for await (const doc of cursor) {
            try {
                const set = handler(doc);
                if (Object.keys(set).length === 0) continue;
                bump(name, 'documents');
                ops.push({ updateOne: { filter: { _id: doc._id }, update: { $set: set } } });
                if (ops.length >= BATCH) await flush();
            } catch (err) {
                failures++;
                console.error(`  ! ${name}: ${err.message}`);
            }
        }
        await flush();
        const s = stats[name] || { documents: 0, values: 0 };
        console.log(`${name}: ${s.values} value(s) in ${s.documents} document(s) ${APPLY ? 'converted' : 'to convert'}${failures ? `, ${failures} skipped (see above)` : ''}`);
    }

    console.log(APPLY ? '\nDone. Start the app again.' : '\nDry run complete. Nothing was changed.');
    await mongoose.disconnect();
}

run().catch(async (err) => {
    console.error('Migration failed: ' + err.message);
    try { await mongoose.disconnect(); } catch (e) { /* ignore */ }
    process.exit(1);
});
