const Category = require('../../models/category');
const Transaction = require('../../models/transaction');
const CategoryBudget = require('../../models/categoryBudget');
const { repointOtherReferences, mergeCategories } = require('./categoryCleanup');

const list = (ownerId, { includeArchived = false } = {}) => {
    const query = { owner: ownerId, ...(includeArchived ? {} : { archived: false }) };
    return Category.find(query).sort({ sortOrder: 1, name: 1 }).populate('group').exec();
};
const findById = (id, ownerId) => Category.findOne({ _id: id, owner: ownerId }).populate('group').exec();
const create = (data) => Category.create(data);
const update = (id, data, ownerId) => Category.findOneAndUpdate({ _id: id, owner: ownerId }, data, { returnDocument: 'after', runValidators: true }).exec();

const escapeRegExp = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// The uniqueness index is per-owner-per-group, so the lookup needs a
// groupId — callers (e.g. CSV import) resolve/create the group first via
// categoryGroups.findOrCreateByName.
const findOrCreateByName = async (name, groupId, ownerId) => {
    const trimmed = (name || '').trim();
    if (!trimmed || !groupId) return null;
    const nameMatch = new RegExp(`^${escapeRegExp(trimmed)}$`, 'i');
    const existing = await Category.findOne({ owner: ownerId, group: groupId, name: nameMatch }).exec();
    if (existing) return existing;
    try {
        return await Category.create({ owner: ownerId, name: trimmed, group: groupId });
    } catch (err) {
        if (err.code === 11000) return Category.findOne({ owner: ownerId, group: groupId, name: nameMatch }).exec();
        throw err;
    }
};

const remove = async (id, ownerId) => {
    const inUse = await Transaction.exists({ owner: ownerId, $or: [{ category: id }, { 'splits.category': id }] });
    if (inUse) return null;
    return Category.findOneAndDelete({ _id: id, owner: ownerId }).exec();
};

// A split's category is required by schema (it exists specifically to
// assign part of an amount to a category) — so a split referencing this
// category can never be moved to "no category", only to a real replacement.
const hasSplitReferences = (id, ownerId) => Transaction.exists({ owner: ownerId, 'splits.category': id });

// Moves every transaction off this category (to `toCategoryId`, or to no
// category at all if that's null and nothing blocks it — see
// hasSplitReferences, which the caller is expected to have already checked),
// then deletes it. Mechanical only — the controller validates toCategoryId
// actually exists / the split conflict above before calling this, same division
// of labor as the rest of this app.
//
// With a replacement this is exactly the Clean up categories merge: the transactions, the other references AND the
// per-month assigned amounts all move to the replacement. Dropping the assigned amounts while the spending moved left
// the replacement short by everything the old category had spent and Ready to Assign higher by everything it had been
// given, though no money had moved. With no replacement the assigned history goes with the category (the spending is
// then uncategorized, so the leftover returns to Ready to Assign).
const reassignAndRemove = async (id, toCategoryId, ownerId) => {
    if (toCategoryId) {
        const existing = await Category.findOne({ _id: id, owner: ownerId }).exec();
        if (!existing) return null;
        await mergeCategories([id], toCategoryId, ownerId);
        return existing;
    }
    await Transaction.updateMany({ owner: ownerId, category: id }, { category: null }).exec();
    await repointOtherReferences(id, null, ownerId);
    await CategoryBudget.deleteMany({ owner: ownerId, category: id }).exec();
    return Category.findOneAndDelete({ _id: id, owner: ownerId }).exec();
};

module.exports = { list, findById, create, update, remove, hasSplitReferences, reassignAndRemove, findOrCreateByName };
