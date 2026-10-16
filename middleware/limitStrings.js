// Refuses a JSON or form body that contains a single string longer than MAX_STRING characters (400). The
// per-field limits in utils/validate.js (names 150, notes 2000, and so on) are the real rules; this is the
// backstop for fields no route checks, so nothing can store or process a multi-megabyte value in a text
// field. The limit is far above any real value here (the JSON body limit is 2 MB). Multipart uploads are
// not in req.body at this point, so files are not affected.
const MAX_STRING = 20000;
const MAX_DEPTH = 12;

function hasLongString(value, depth = 0) {
    if (typeof value === 'string') return value.length > MAX_STRING;
    if (!value || typeof value !== 'object') return false;
    if (depth > MAX_DEPTH) return true;
    for (const key of Object.keys(value)) {
        if (key.length > MAX_STRING || hasLongString(value[key], depth + 1)) return true;
    }
    return false;
}

function limitStrings(req, res, next) {
    if (!hasLongString(req.body)) return next();
    if (req.originalUrl.startsWith('/api/') || req.accepts(['html', 'json']) === 'json') {
        return res.status(400).json({ error: 'A value is too long' });
    }
    return res.status(400).type('text').send('A value is too long');
}

module.exports = limitStrings;
