const Tag = require('../../models/tag');
const Transaction = require('../../models/transaction');
const Schedule = require('../../models/schedule');
const Rule = require('../../models/rule');

const list = (ownerId) => Tag.find({ owner: ownerId }).sort({ name: 1 }).exec();
const create = (data) => Tag.create(data);
// A rule's "Add tag" action names the tag by its text, not its id. Renaming the tag changes the rule's text with it, or the
// next sync or import that matched the rule would create the old name again and keep tagging with it (renaming "Biz" to
// "Business" left both in use).
const update = async (id, data, ownerId) => {
    const before = data && data.name !== undefined ? await Tag.findOne({ _id: id, owner: ownerId }).select('name').lean().exec() : null;
    const updated = await Tag.findOneAndUpdate({ _id: id, owner: ownerId }, data, { returnDocument: 'after', runValidators: true }).exec();
    if (updated && before && before.name !== updated.name) {
        await Rule.updateMany(
            { owner: ownerId, actions: { $elemMatch: { type: 'addTag', value: before.name } } },
            { $set: { 'actions.$[a].value': updated.name } },
            { arrayFilters: [{ 'a.type': 'addTag', 'a.value': before.name }] }
        ).exec();
    }
    return updated;
};

const remove = async (id, ownerId) => {
    const deleted = await Tag.findOneAndDelete({ _id: id, owner: ownerId }).exec();
    if (deleted) {
        // ...and deleting it takes the rule actions that add it, for the same reason: they would bring it back.
        await Rule.updateMany({ owner: ownerId }, { $pull: { actions: { type: 'addTag', value: deleted.name } } }).exec();
        await Transaction.updateMany({ owner: ownerId, tags: id }, { $pull: { tags: id } }).exec();
        // Schedules carry tags too, on the schedule itself and on single-occurrence edits. Left alone, auto-enter kept
        // writing the deleted id onto every new transaction.
        await Schedule.updateMany({ owner: ownerId, tags: id }, { $pull: { tags: id } }).exec();
        await Schedule.updateMany({ owner: ownerId, 'occurrenceOverrides.tags': id }, { $pull: { 'occurrenceOverrides.$[].tags': id } }).exec();
    }
    return deleted;
};

const findOrCreateByName = async (name, ownerId) => {
    const trimmed = name.trim();
    if (!trimmed) return null;
    const existing = await Tag.findOne({ owner: ownerId, name: trimmed }).exec();
    if (existing) return existing;
    try {
        return await Tag.create({ owner: ownerId, name: trimmed });
    } catch (err) {
        if (err.code === 11000) return Tag.findOne({ owner: ownerId, name: trimmed }).exec();
        throw err;
    }
};

module.exports = { list, create, update, remove, findOrCreateByName };
