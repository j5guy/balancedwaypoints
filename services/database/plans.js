const Plan = require('../../models/plan');
const PlanItem = require('../../models/planItem');
const logger = require('../../utils/logger');

const DEFAULT_NAME = 'My plan';

// Version 1.10.0 kept one unique index on { owner, sourceKey }, which would stop the same suggestion being added to a
// second plan. Mongoose creates the new index but never drops an old one, so it is dropped here, once per process, the
// first time anything touches plans.
let legacyIndexChecked = false;
async function dropLegacyIndex() {
    if (legacyIndexChecked) return;
    legacyIndexChecked = true;
    try {
        await PlanItem.collection.dropIndex('owner_1_sourceKey_1');
    } catch (err) {
        // 27 = no such index, 26 = no such collection yet: nothing to drop.
        if (err.code !== 27 && err.code !== 26) logger.warn(`Could not drop the old plan index: ${err.message}`);
    }
}

// The owner's plans in tab order, creating the first one when there are none, and moving any line saved before tabs
// existed onto the first plan. Every request that reads or writes plans goes through here.
async function ensureDefault(ownerId) {
    await dropLegacyIndex();
    let plans = await Plan.find({ owner: ownerId }).sort({ sortOrder: 1, _id: 1 }).exec();
    if (plans.length === 0) {
        try {
            plans = [await Plan.create({ owner: ownerId, name: DEFAULT_NAME })];
        } catch (err) {
            if (err.code !== 11000) throw err;
            plans = await Plan.find({ owner: ownerId }).sort({ sortOrder: 1, _id: 1 }).exec();
        }
    }
    await PlanItem.updateMany({ owner: ownerId, plan: null }, { $set: { plan: plans[0]._id } }).exec();
    return plans;
}

const create = (ownerId, name) => Plan.create({ owner: ownerId, name });

// A copy of a plan under a new name: every line, including switched-off ones and turned-down suggestions, so the copy
// starts out identical and only differs after it is edited.
async function duplicate(ownerId, source, name) {
    const copy = await Plan.create({ owner: ownerId, name });
    const lines = await PlanItem.find({ owner: ownerId, plan: source._id }).sort({ sortOrder: 1, _id: 1 }).lean().exec();
    if (lines.length) {
        await PlanItem.insertMany(lines.map((line) => ({
            owner: ownerId, plan: copy._id, section: line.section, name: line.name, amountCents: line.amountCents,
            frequency: line.frequency, included: line.included, sourceType: line.sourceType, sourceKey: line.sourceKey,
            dismissed: line.dismissed, sortOrder: line.sortOrder
        })));
    }
    return copy;
}

const rename = (id, name, ownerId) => Plan.findOneAndUpdate({ _id: id, owner: ownerId }, { name }, { returnDocument: 'after', runValidators: true }).exec();

// Deleting a plan deletes its lines. The last plan can not be deleted: there is always a tab to work in.
async function remove(id, ownerId) {
    if ((await Plan.countDocuments({ owner: ownerId }).exec()) <= 1) return 'last';
    const deleted = await Plan.findOneAndDelete({ _id: id, owner: ownerId }).exec();
    if (!deleted) return null;
    await PlanItem.deleteMany({ owner: ownerId, plan: id }).exec();
    return deleted;
}

// "Name", "Name copy", "Name copy 2", ... the first one no plan of the owner has.
function freeName(base, taken) {
    const names = new Set(taken.map((n) => n.toLowerCase()));
    if (!names.has(base.toLowerCase())) return base;
    for (let n = 1; n < 1000; n++) {
        const candidate = n === 1 ? `${base} copy` : `${base} copy ${n}`;
        if (!names.has(candidate.toLowerCase())) return candidate;
    }
    return `${base} ${Date.now()}`;
}

module.exports = { ensureDefault, create, duplicate, rename, remove, freeName, DEFAULT_NAME };
