const Project = require('../../models/project');
const Transaction = require('../../models/transaction');
const Schedule = require('../../models/schedule');
const Rule = require('../../models/rule');
const Invoice = require('../../models/invoice');

const list = (ownerId, { includeArchived = true } = {}) => {
    const query = { owner: ownerId };
    if (!includeArchived) query.archived = false;
    return Project.find(query).sort({ name: 1 }).exec();
};
const create = (data) => Project.create(data);
const update = (id, data, ownerId) => Project.findOneAndUpdate({ _id: id, owner: ownerId }, data, { returnDocument: 'after', runValidators: true }).exec();

// True only if every id is a project this owner actually has — callers use
// it to reject a transaction/split pointing at someone else's (or a made-up)
// project before it is written.
const allOwnedBy = async (ids, ownerId) => {
    const unique = [...new Set(ids.filter(Boolean).map(String))];
    if (!unique.length) return true;
    const found = await Project.countDocuments({ owner: ownerId, _id: { $in: unique } }).exec();
    return found === unique.length;
};

// Deleting a project clears it from everything that pointed at it rather than
// blocking — the transactions themselves stay, just unattributed.
const remove = async (id, ownerId) => {
    const deleted = await Project.findOneAndDelete({ _id: id, owner: ownerId }).exec();
    if (deleted) {
        await Transaction.updateMany({ owner: ownerId, project: id }, { $set: { project: null } }).exec();
        await Transaction.updateMany(
            { owner: ownerId, 'splits.project': id },
            { $set: { 'splits.$[s].project': null } },
            { arrayFilters: [{ 's.project': deleted._id }] }
        ).exec();
        // Schedules posting this project, and rules that would assign it.
        await Schedule.updateMany({ owner: ownerId, project: id }, { $set: { project: null } }).exec();
        await Schedule.updateMany({ owner: ownerId, 'occurrenceOverrides.project': id }, { $set: { 'occurrenceOverrides.$[o].project': null } }, { arrayFilters: [{ 'o.project': deleted._id }] }).exec();
        await Rule.updateMany({ owner: ownerId }, { $pull: { actions: { type: 'setProject', value: String(id) } } }).exec();
        await Schedule.updateMany(
            { owner: ownerId, 'splits.project': id },
            { $set: { 'splits.$[s].project': null } },
            { arrayFilters: [{ 's.project': deleted._id }] }
        ).exec();
        await Schedule.updateMany(
            { owner: ownerId, 'occurrenceOverrides.splits.project': id },
            { $set: { 'occurrenceOverrides.$[].splits.$[s].project': null } },
            { arrayFilters: [{ 's.project': deleted._id }] }
        ).exec();
        // Invoice lines carry a project as a bookkeeping hint too.
        await Invoice.updateMany(
            { owner: ownerId, 'lines.project': id },
            { $set: { 'lines.$[l].project': null } },
            { arrayFilters: [{ 'l.project': deleted._id }] }
        ).exec();
    }
    return deleted;
};

module.exports = { list, create, update, remove, allOwnedBy };
