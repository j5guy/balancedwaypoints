// A category, payee or tag id taken from a request must be one this owner actually has. Without the check a
// signed-in person could save another household's id on their own transaction or schedule, and reading it back
// would load (and decrypt) the other person's payee name or category name. Same idea as
// projectsDb.allOwnedBy; callers answer 400 with the message this returns.
const Category = require('../../models/category');
const Payee = require('../../models/payee');
const Tag = require('../../models/tag');
const { isObjectId } = require('../../utils/validate');

async function allOwned(Model, ids, ownerId) {
    const unique = [...new Set(ids.filter(Boolean).map(String))];
    if (!unique.length) return true;
    if (!unique.every(isObjectId)) return false;
    return (await Model.countDocuments({ owner: ownerId, _id: { $in: unique } }).exec()) === unique.length;
}

// Returns an error message, or null when every reference belongs to ownerId.
// `splits` lines are checked for their own category.
async function unknownRef(ownerId, { category, payee, tags, splits } = {}) {
    const categories = [category, ...(Array.isArray(splits) ? splits.map((s) => s && s.category) : [])];
    if (!(await allOwned(Category, categories, ownerId))) return 'Unknown category';
    if (!(await allOwned(Payee, [payee], ownerId))) return 'Unknown payee';
    if (!(await allOwned(Tag, Array.isArray(tags) ? tags : [], ownerId))) return 'Unknown tag';
    return null;
}

module.exports = { unknownRef, allOwned };
