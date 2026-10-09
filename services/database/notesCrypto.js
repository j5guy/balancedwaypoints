const { encrypt, decrypt } = require('../../utils/secretCrypto');

// Shared helpers for the `notesIv`/`notesCiphertext` encrypted-text
// convention (AES-256-GCM, see utils/secretCrypto.js) as applied to `notes`
// on Transaction/Schedule/Account, their `splits[].notes`, and (Schedule
// only) `occurrenceOverrides[].notes` / `occurrenceOverrides[].splits[].notes`.
//
// Every helper takes the OWNER of the data: notes are encrypted under that
// person's own key (utils/ownerKeys.js). For a shared account that is the
// account's owner, not whoever happens to be editing it.

function encryptNotes(notes, ownerId) {
    const { iv, ciphertext } = encrypt(notes || '', ownerId);
    return { notesIv: iv, notesCiphertext: ciphertext };
}

function decryptNotes(source, ownerId) {
    return decrypt({ iv: source.notesIv, ciphertext: source.notesCiphertext }, ownerId) || '';
}

// Mutates each split (Mongoose subdocument or plain object) in place,
// attaching a plaintext `notes` alongside the stored ciphertext fields.
function decryptSplitsInPlace(splits, ownerId) {
    (splits || []).forEach((s) => { s.notes = decryptNotes(s, ownerId); });
    return splits;
}

// Builds a fresh plain array suitable for Transaction/Schedule create()/
// update() — each split's plaintext `notes` becomes notesIv/notesCiphertext.
function encryptSplitsForWrite(splits, ownerId) {
    return (splits || []).map((s) => ({
        category: s.category,
        amountCents: s.amountCents,
        project: s.project || null,
        ...encryptNotes(s.notes, ownerId)
    }));
}

// Mutates an occurrenceOverrides array in place — same notes + nested splits
// treatment as above.
function decryptOverridesInPlace(overrides, ownerId) {
    (overrides || []).forEach((o) => {
        o.notes = decryptNotes(o, ownerId);
        decryptSplitsInPlace(o.splits, ownerId);
    });
    return overrides;
}

module.exports = { encryptNotes, decryptNotes, decryptSplitsInPlace, encryptSplitsForWrite, decryptOverridesInPlace };
