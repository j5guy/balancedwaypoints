// Creates an account for a person who signed up (controllers/authController.js signup) or signed in through the directory for the
// first time (loginLdap), and decides whether it is an administrator. One place so both paths follow the same rules:
//
//  - The first account on an empty install is the administrator. The slot is taken atomically: that account is written with
//    `firstUserClaim: true`, which a unique partial index (models/user.js) lets only one account ever hold, so two sign-ups
//    racing on an empty database cannot both become administrators (or, with DISABLE_SIGNUP, both get in). The loser is
//    created as an ordinary account, or refused when sign-up is closed.
//  - ADMIN_EMAIL is honored only while no administrator exists at all. A sign-up never proves the address is yours, so
//    honoring it forever let the next person to type the operator's address (after the admin changed their email, or while
//    ADMIN_EMAIL was set without ADMIN_PASSWORD) become an administrator. The ADMIN_EMAIL + ADMIN_PASSWORD bootstrap
//    (services/bootstrap/createInitialAdmin.js) is the way that proves a secret.
const usersDb = require('../database/users');

const isFirstUserClaimConflict = (err) => !!err && err.code === 11000 && /firstUserClaim/.test(String(err.message));

// data: the account's fields (email, displayName, ...). Options:
//   adminEmail          the configured ADMIN_EMAIL (lower case), or null
//   refuseIfSignupClosed  true for sign-up with DISABLE_SIGNUP: an install that already has users refuses a new one
// Resolves { user, first } or { closed: true }. Rejects like usersDb.create (E11000 for a duplicate email).
async function provisionUser(data, { adminEmail = null, refuseIfSignupClosed = false } = {}) {
    // At most two passes: the second only happens when another request took the first-user slot in between.
    for (let pass = 0; pass < 2; pass++) {
        const first = (await usersDb.count()) === 0;
        if (!first && refuseIfSignupClosed) return { closed: true };

        const adminByEmail = !first && !!adminEmail && data.email === adminEmail && !(await usersDb.adminExists());
        try {
            const user = await usersDb.create({
                ...data,
                isAdmin: first || adminByEmail,
                ...(first ? { firstUserClaim: true } : {})
            });
            return { user, first };
        } catch (err) {
            if (first && isFirstUserClaimConflict(err)) continue;
            throw err;
        }
    }
    throw new Error('Could not create the account; try again.');
}

module.exports = { provisionUser };
