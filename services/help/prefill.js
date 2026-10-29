const usersDb = require('../database/users');

// Name and email for the Help and Leave a comment forms: the signed-in user's own, else blank.
async function prefillFromSession(req) {
    const user = req.session && req.session.userId ? await usersDb.findById(req.session.userId) : null;
    return { name: (user && user.displayName) || '', email: (user && user.email) || '' };
}

module.exports = { prefillFromSession };
