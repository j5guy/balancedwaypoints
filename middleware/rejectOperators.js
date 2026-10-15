// Refuses a request whose body or query string carries a key that starts with $ (a MongoDB operator such as
// {"email": {"$ne": ""}}) or one of the names used for prototype pollution. Form posts parse `a[$ne]=1` into
// exactly that kind of object, and the JSON body parser accepts it too, so a field the code expects to be a
// string could otherwise arrive as a query. Mongoose casts most schema paths, but this closes the gap for
// every route at once instead of relying on each query being written defensively. Legitimate forms never
// send such keys. (Multipart fields are parsed later, by multer, and are not covered here.)
const BAD_KEY = /^\$|^(__proto__|constructor|prototype)$/;
const MAX_DEPTH = 12;

function hasBadKey(value, depth = 0) {
    if (!value || typeof value !== 'object') return false;
    if (depth > MAX_DEPTH) return true;
    for (const key of Object.keys(value)) {
        if (BAD_KEY.test(key) || hasBadKey(value[key], depth + 1)) return true;
    }
    return false;
}

function rejectOperators(req, res, next) {
    if (!hasBadKey(req.body) && !hasBadKey(req.query)) return next();
    if (req.originalUrl.startsWith('/api/') || req.accepts(['html', 'json']) === 'json') {
        return res.status(400).json({ error: 'Invalid request' });
    }
    return res.status(400).type('text').send('Invalid request');
}

module.exports = rejectOperators;
