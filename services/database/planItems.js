const PlanItem = require('../../models/planItem');

const list = (ownerId) => PlanItem.find({ owner: ownerId, dismissed: { $ne: true } }).sort({ sortOrder: 1, _id: 1 }).exec();
const listDismissed = (ownerId) => PlanItem.find({ owner: ownerId, dismissed: true }).exec();
// Every sourceKey the owner already has a line (or a dismissed suggestion) for.
const sourceKeys = async (ownerId) => (await PlanItem.find({ owner: ownerId, sourceKey: { $type: 'string' } }).select('sourceKey').lean().exec()).map((row) => row.sourceKey);
const create = (data) => PlanItem.create(data);
const insertMany = (rows) => PlanItem.insertMany(rows, { ordered: false });
const findById = (id, ownerId) => PlanItem.findOne({ _id: id, owner: ownerId }).exec();
const update = (id, data, ownerId) => PlanItem.findOneAndUpdate({ _id: id, owner: ownerId }, data, { returnDocument: 'after', runValidators: true }).exec();
const remove = (id, ownerId) => PlanItem.findOneAndDelete({ _id: id, owner: ownerId }).exec();

module.exports = { list, listDismissed, sourceKeys, create, insertMany, findById, update, remove };
