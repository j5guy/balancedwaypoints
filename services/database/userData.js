// Deleting a person has to delete everything that belongs to them, not just
// their login row. Collections are found from the schemas rather than listed by
// hand, so a model added later that carries an `owner` field is covered
// automatically (the same rule services/backup/backupService.js uses to decide
// what a personal backup contains).
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const usersDb = require('./users');
const logger = require('../../utils/logger');
const ownerKeys = require('../../utils/ownerKeys');

// Models register themselves on require; load them all so none is missed when
// this runs before a model's own service has been touched.
for (const file of fs.readdirSync(path.join(__dirname, '..', '..', 'models'))) {
    if (file.endsWith('.js')) require(path.join('..', '..', 'models', file));
}

async function deleteUserAndData(userId) {
    const id = new mongoose.Types.ObjectId(String(userId));
    const removed = {};

    for (const modelName of mongoose.modelNames()) {
        const model = mongoose.model(modelName);
        if (model.schema.path('owner')) {
            const result = await model.deleteMany({ owner: id });
            if (result.deletedCount) removed[modelName] = result.deletedCount;
        }
    }

    // Accounts of other people that were shared WITH this person.
    const AccountShare = mongoose.model('AccountShare');
    const shares = await AccountShare.deleteMany({ sharedWith: id });
    if (shares.deletedCount) removed.AccountShareReceived = shares.deletedCount;

    await mongoose.model('BackupRun').deleteMany({ $or: [{ user: id }, { triggeredBy: id }] });
    await mongoose.model('PasswordReset').deleteMany({ user: id });

    const user = await usersDb.remove(id);
    // Their key goes with them.
    ownerKeys.forget(id);
    logger.info(`Deleted user ${user ? user.email : id} and their data: ${JSON.stringify(removed)}`);
    return user;
}

module.exports = { deleteUserAndData };
