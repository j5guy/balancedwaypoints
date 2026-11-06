// A backup stores encrypted fields (payee names, notes, passwords) exactly as they are in the database, and they open
// only with the session secret of the install that wrote them. Restored onto an install with a different secret
// everything looks fine (accounts, budgets and rules carry no encrypted fields) but every register, payee list and
// invoice fails, because each of those has to decrypt something. This looks at a sample of the restored documents so
// the restore can say so, and be undone, instead of leaving that behind.
const { decrypt } = require('../../utils/secretCrypto');

const SAMPLE = 25;

// Top-level `<name>Iv` + `<name>Ciphertext` pairs (payee name, transaction notes, customer details, and so on).
function* encryptedFields(doc) {
    for (const key of Object.keys(doc)) {
        if (!key.endsWith('Iv') || !doc[key]) continue;
        const ciphertext = doc[`${key.slice(0, -2)}Ciphertext`];
        if (ciphertext) yield { iv: doc[key], ciphertext };
    }
}

// prepared: [{ name, docs }] already deserialized. True when some sampled value was encrypted and none of them
// could be read with this install's keys. A single unreadable value proves nothing (a deleted person's leftovers),
// which is why it takes all of them failing, as a wrong secret makes every value fail.
function nothingReadable(prepared) {
    let tried = 0;
    for (const { name, docs } of prepared) {
        for (const doc of docs) {
            if (!doc || typeof doc !== 'object') continue;
            for (const field of encryptedFields(doc)) {
                // A person's own record is keyed by its own id.
                const ownerId = doc.owner || (name === 'users' ? doc._id : undefined);
                try {
                    if (decrypt(field, ownerId) !== undefined) return false;
                } catch (err) {
                    // counted below
                }
                if (++tried >= SAMPLE) return true;
            }
        }
    }
    return tried > 0;
}

module.exports = { nothingReadable };
