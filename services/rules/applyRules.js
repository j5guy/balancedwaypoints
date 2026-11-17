// Runs a candidate transaction (plain fields, not yet a Transaction doc)
// through the active, priority-ordered ruleset, returning suggested field
// changes. Used at CSV/OFX import preview time and via a manual "apply
// rules" action on an existing transaction — never runs automatically on
// save, so a bad rule can't silently mangle the register.
const payeesDb = require('../database/payees');
const tagsDb = require('../database/tags');
const { LIMITS } = require('../../utils/validate');

function conditionMatches(condition, candidate) {
    const { field, operator, value } = condition;
    if (field === 'amountCents') {
        const num = Number(value);
        const amount = candidate.amountCents;
        if (operator === 'equals') return amount === num;
        if (operator === 'greaterThan') return amount > num;
        if (operator === 'lessThan') return amount < num;
        return false;
    }

    const haystack = String(candidate[field] || '').toLowerCase();
    const needle = value.toLowerCase();
    if (operator === 'contains') return haystack.includes(needle);
    if (operator === 'equals') return haystack === needle;
    if (operator === 'startsWith') return haystack.startsWith(needle);
    return false;
}

function ruleMatches(rule, candidate) {
    if (rule.conditions.length === 0) return false;
    return rule.conditions.every(c => conditionMatches(c, candidate));
}

// candidate: { payee: <name string>, notes, amountCents }
// Returns { categoryId, projectId, payeeName, tagNames: [] } — null fields mean
// "no suggestion", left for the caller/UI to fill in some other way.
async function applyRules(rules, candidate) {
    const result = { categoryId: null, projectId: null, payeeName: candidate.payee || null, tagNames: [], skippedTagNames: [] };

    for (const rule of rules) {
        if (!ruleMatches(rule, { ...candidate, payee: result.payeeName })) continue;

        for (const action of rule.actions) {
            if (action.type === 'setCategory') result.categoryId = action.value;
            if (action.type === 'setProject') result.projectId = action.value;
            if (action.type === 'renamePayee') result.payeeName = action.value;
            if (action.type === 'addTag') {
                // A name that can never be created as a tag (blank, or longer than the schema allows: rules saved before the limit
                // was checked could hold one) is left out here, so it can't fail the import or sync row it was meant to tag.
                const name = String(action.value === undefined || action.value === null ? '' : action.value).trim();
                if (name && name.length <= LIMITS.name) result.tagNames.push(name);
                else result.skippedTagNames.push(name);
            }
        }

        if (rule.stopProcessing) break;
    }

    return result;
}

// Convenience wrapper that also resolves the payee name / tag names to docs,
// for callers that want ready-to-save references.
//
// A payee or tag a rule names that can't be created (a value too long for the schema, say) is left off and reported in
// `problems` instead of throwing: the bank syncs call this inside the per-row save, so a throw cost the whole transaction,
// which was then found "new" and failed again at every sync, so real bank activity never reached the register.
async function applyRulesResolved(rules, candidate, ownerId) {
    const result = await applyRules(rules, candidate);
    const problems = result.skippedTagNames.map((name) => `a rule's tag "${String(name).slice(0, 40)}" is blank or too long to be a tag`);
    const label = (value) => String(value).slice(0, 40) + (String(value).length > 40 ? '…' : '');

    let payee = null;
    if (result.payeeName) {
        try {
            payee = await payeesDb.findOrCreateByName(result.payeeName, ownerId);
        } catch (err) {
            problems.push(`a rule's payee "${label(result.payeeName)}" could not be used: ${err.message}`);
            // Fall back to the name the row came with, if a rule had renamed it.
            if (candidate.payee && candidate.payee !== result.payeeName) {
                try { payee = await payeesDb.findOrCreateByName(candidate.payee, ownerId); } catch (e) { /* left without a payee */ }
            }
        }
    }

    const tags = [];
    for (const name of result.tagNames) {
        try {
            const tag = await tagsDb.findOrCreateByName(name, ownerId);
            if (tag && !tags.some((t) => String(t._id) === String(tag._id))) tags.push(tag);
        } catch (err) {
            problems.push(`a rule's tag "${label(name)}" could not be added: ${err.message}`);
        }
    }
    return { categoryId: result.categoryId, projectId: result.projectId, payee, tags, problems };
}

module.exports = { applyRules, applyRulesResolved, ruleMatches, conditionMatches };
