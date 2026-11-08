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

// A rule's actions hold ids as plain strings (the schema has no `ref` for them), so refPaths cannot see them. These
// action types point at records of another model.
const RULE_ACTION_TARGETS = { setCategory: 'Category', setProject: 'Project' };
const OBJECT_ID_TEXT = /^[0-9a-fA-F]{24}$/;

// The ids a Rule document's actions point at, per target model. A value that is not an id at all is not a link to
// anyone's record (the rules engine ignores it), so it is left alone rather than refusing a whole backup over it.
function ruleActionLinks(doc) {
    const links = [];
    for (const action of Array.isArray(doc.actions) ? doc.actions : []) {
        const target = action && RULE_ACTION_TARGETS[action.type];
        if (target && typeof action.value === 'string' && OBJECT_ID_TEXT.test(action.value)) links.push({ target, id: action.value });
    }
    return links;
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

            if (model.modelName === 'Rule') {
                for (const { target, id } of ruleActionLinks(doc)) {
                    if (!referenced.has(target)) referenced.set(target, new Map());
                    referenced.get(target).set(id, new mongoose.Types.ObjectId(id));
                }
            }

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

module.exports = { checkUserFile, refPaths, valuesAt, ruleActionLinks };
