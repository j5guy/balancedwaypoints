const Entity = require('../../models/entity');
const Account = require('../../models/account');

const list = (ownerId) => Entity.find({ owner: ownerId }).sort({ name: 1 }).exec();
const findById = (id, ownerId) => Entity.findOne({ _id: id, owner: ownerId }).exec();
const create = (data) => Entity.create(data);
const update = (id, data, ownerId) => Entity.findOneAndUpdate({ _id: id, owner: ownerId }, data, { returnDocument: 'after', runValidators: true }).exec();

// Deleting an entity only unassigns its accounts; no transactions are touched.
const remove = async (id, ownerId) => {
    const deleted = await Entity.findOneAndDelete({ _id: id, owner: ownerId }).exec();
    if (deleted) await Account.updateMany({ owner: ownerId, entity: id }, { $set: { entity: null } }).exec();
    return deleted;
};

module.exports = { list, findById, create, update, remove };
