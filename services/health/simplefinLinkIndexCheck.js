// The unique { owner, simplefinConnection, simplefinAccountId } index on accounts (models/account.js) is what stops one
// bank account being linked to two local accounts. An install where that already happened can't build it, and
// Mongoose only reports that as a rejected index build, so this tries to build it at boot; on failure it names the
// accounts involved and raises an admin-visible issue.
const Account = require('../../models/account');
const startupIssues = require('./startupIssues');
const logger = require('../../utils/logger');

const KEY = 'simplefin-link-index';

const isDuplicateKey = (err) => !!err && (err.code === 11000 || err.codeName === 'DuplicateKey' || /E11000/.test(String(err.message)));

// Names of accounts that share a bank account link with another account of the same owner.
async function findDoublyLinkedAccounts() {
    const groups = await Account.aggregate([
        { $match: { simplefinConnection: { $type: 'objectId' }, simplefinAccountId: { $type: 'string' } } },
        { $group: { _id: { owner: '$owner', connection: '$simplefinConnection', remote: '$simplefinAccountId' }, names: { $push: '$name' }, count: { $sum: 1 } } },
        { $match: { count: { $gt: 1 } } }
    ]);
    return groups.map((g) => g.names);
}

// Returns the issue message if the index could not be built, else null. Never throws.
async function checkSimplefinLinkIndex() {
    try {
        await Account.createIndexes();
        startupIssues.clear(KEY);
        return null;
    } catch (err) {
        let message;
        if (isDuplicateKey(err)) {
            let detail = '';
            try {
                const groups = await findDoublyLinkedAccounts();
                if (groups.length) detail = ` (${groups.map((names) => names.join(' and ')).join('; ')})`;
            } catch (listErr) { /* the message below still helps */ }
            message = `Two accounts are linked to the same bank account${detail}, so the protection against importing a bank's transactions twice is off. `
                + 'Unlink one of each pair (Accounts > the plug button), delete the rows it imported twice, then restart.';
        } else {
            message = `The index that protects against linking a bank account twice could not be built: ${err.message}`;
        }
        logger.error(message);
        startupIssues.add(KEY, message);
        return message;
    }
}

module.exports = { checkSimplefinLinkIndex, findDoublyLinkedAccounts, KEY };
