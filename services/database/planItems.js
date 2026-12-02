const PlanItem = require('../../models/planItem');

// Every call that lists is for one plan (a tab); the owner is always part of the query.
const list = (ownerId, planId) => PlanItem.find({ owner: ownerId, plan: planId, dismissed: { $ne: true } }).sort({ sortOrder: 1, _id: 1 }).exec();
// All the owner's lines, on every plan, for the comparison and the all-plans export.
const listAll = (ownerId) => PlanItem.find({ owner: ownerId, dismissed: { $ne: true } }).sort({ sortOrder: 1, _id: 1 }).exec();
const listDismissed = (ownerId, planId) => PlanItem.find({ owner: ownerId, plan: planId, dismissed: true }).exec();
// Every sourceKey the plan already has a line (or a dismissed suggestion) for.
const sourceKeys = async (ownerId, planId) => (await PlanItem.find({ owner: ownerId, plan: planId, sourceKey: { $type: 'string' } }).select('sourceKey').lean().exec()).map((row) => row.sourceKey);
const create = (data) => PlanItem.create(data);
const insertMany = (rows) => PlanItem.insertMany(rows, { ordered: false });
const findById = (id, ownerId) => PlanItem.findOne({ _id: id, owner: ownerId }).exec();
const update = (id, data, ownerId) => PlanItem.findOneAndUpdate({ _id: id, owner: ownerId }, data, { returnDocument: 'after', runValidators: true }).exec();
const remove = (id, ownerId) => PlanItem.findOneAndDelete({ _id: id, owner: ownerId }).exec();

module.exports = { list, listAll, listDismissed, sourceKeys, create, insertMany, findById, update, remove };
