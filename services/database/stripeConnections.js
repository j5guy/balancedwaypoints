const StripeConnection = require('../../models/stripeConnection');
const { encrypt, decrypt } = require('../../utils/secretCrypto');

const list = (ownerId) => StripeConnection.find({ owner: ownerId }).sort({ createdAt: 1 }).exec();
// Unscoped on purpose: the scheduled sync (services/stripe/stripeScheduler.js)
// walks every user's connections in one pass, like the SimpleFIN one.
const listAll = () => StripeConnection.find({}).exec();
const findById = (id, ownerId) => StripeConnection.findOne({ _id: id, owner: ownerId }).exec();

// `key` is the plaintext restricted key; it is stored encrypted and never
// returned by anything in this file except readKey().
function withEncryptedKey({ key, ...rest }, ownerId) {
    if (key === undefined) return rest;
    const { iv, ciphertext } = encrypt(key, ownerId);
    return { ...rest, keyIv: iv, keyCiphertext: ciphertext };
}

const create = (data) => StripeConnection.create(withEncryptedKey(data, data.owner));
const update = (id, data, ownerId) => StripeConnection.findOneAndUpdate({ _id: id, owner: ownerId }, withEncryptedKey(data, ownerId), { returnDocument: 'after', runValidators: true }).exec();
const readKey = (connection) => decrypt({ iv: connection.keyIv, ciphertext: connection.keyCiphertext }, connection.owner);

const updateSyncResult = (id, { status, error, lastCreated }) => {
    const set = { lastSyncAt: new Date(), lastSyncStatus: status, lastSyncError: error || null };
    if (lastCreated != null) set.lastCreated = lastCreated;
    return StripeConnection.findByIdAndUpdate(id, set).exec();
};

// Removes only the connection: the Balanced account and every transaction it
// imported stay exactly as they are.
const remove = (id, ownerId) => StripeConnection.findOneAndDelete({ _id: id, owner: ownerId }).exec();

module.exports = { list, listAll, findById, create, update, readKey, updateSyncResult, remove };
