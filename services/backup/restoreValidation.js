// Checks a personal (user-scope) backup file before anything is deleted. The file's `meta` only says whose backup it
// claims to be; this looks at the documents themselves, because a restore writes them raw into collections shared by
// every user, so one that points at someone else's budget must never get in.
const mongoose = require('mongoose');

const CHUNK = 1000;

const isObjectId = (value) => !!value && typeof value === 'object' && value._bsontype === 'ObjectId';

// Every reference a schema declares, as { path, model }, including inside subdocument arrays such as splits. `owner`
// is skipped (checked on its own), and so are references to models with no owner, like User.
function refPaths(schema, prefix = '') {
    const found = [];
    schema.eachPath((name, type) => {
        if (name === 'owner') return;
        const full = prefix + name;
        if (type.schema) {
            found.push(...refPaths(type.schema, `${full}.`));
            return;
        }
        const options = type.options || {};
        const inner = type.caster && type.caster.options;
        const ref = options.ref || (inner && inner.ref) || (Array.isArray(options.type) && options.type[0] && options.type[0].ref);
        if (typeof ref !== 'string') return;
        const target = mongoose.models[ref];
        if (target && target.schema.path('owner')) found.push({ path: full, model: ref });
    });
    return found;
}

// Every value found at a dotted path, walking through arrays.
function valuesAt(value, dottedPath) {
    let current = [value];
    for (const key of dottedPath.split('.')) {
        const next = [];
        for (const item of current) {
            if (item === null || typeof item !== 'object') continue;
            const child = item[key];
            if (Array.isArray(child)) next.push(...child);
            else if (child !== undefined) next.push(child);
        }
        current = next;
    }
    return current;
}

// True when any of these ids exists in the collection under a different owner.
async function belongsToSomeoneElse(collection, ids, ownerId) {
    for (let i = 0; i < ids.length; i += CHUNK) {
        const count = await collection.countDocuments({ _id: { $in: ids.slice(i, i + CHUNK) }, owner: { $ne: ownerId } });
        if (count > 0) return true;
    }
    return false;
}

// prepared: [{ name, model, docs }] with the documents already deserialized. Returns null when the file is fine, else
// a short reason that is safe to show the person who uploaded it.
async function checkUserFile(userId, prepared) {
    const ownerId = new mongoose.Types.ObjectId(userId);
    const mine = String(ownerId);
    const referenced = new Map();

    for (const { name, model, docs } of prepared) {
        const refs = refPaths(model.schema);
        const seen = new Set();
        for (const doc of docs) {
            if (!doc || typeof doc !== 'object' || Array.isArray(doc) || doc._id === undefined || doc._id === null) {
                return `"${name}" contains a record that is not valid`;
            }
            if (!isObjectId(doc.owner) || String(doc.owner) !== mine) {
                return `"${name}" contains records that belong to another account`;
            }
            const key = String(doc._id);
            if (seen.has(key)) return `"${name}" contains the same record twice`;
            seen.add(key);

            for (const { path, model: target } of refs) {
                for (const value of valuesAt(doc, path)) {
                    if (value === null) continue;
                    if (!isObjectId(value)) return `"${name}" contains a link that is not valid`;
                    if (!referenced.has(target)) referenced.set(target, new Map());
                    referenced.get(target).set(String(value), value);
                }
            }
        }

        if (await belongsToSomeoneElse(model.collection, docs.map((d) => d._id), ownerId)) {
            return `"${name}" contains records that already belong to another account`;
        }
    }

    for (const [target, ids] of referenced) {
        if (await belongsToSomeoneElse(mongoose.models[target].collection, [...ids.values()], ownerId)) {
            return `The file links to records that belong to another account (${mongoose.models[target].collection.name})`;
        }
    }
    return null;
}

module.exports = { checkUserFile, refPaths, valuesAt };
