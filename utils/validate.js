// Server-side input checks. The browser's own checks (type="email", minlength, required) are a convenience
// only: anyone can call the API directly. Every route that takes input checks it here (or in the schema)
// and answers 400 with a plain message instead of failing deep inside Mongoose.
//
// Each check* returns an error message (a string) or null, so a route reads:
//     const problem = firstProblem(checkEmail(email), checkText('Name', name, { max: LIMITS.name, required: true }));
//     if (problem) return res.status(400).json({ error: problem });
//
// Keep this file identical in every app (copy it, don't fork it) and keep the limits generous: they stop
// abuse and accidents, not normal use.
const LIMITS = {
    email: 254,
    username: 64,
    displayName: 80,
    name: 150,          // names of things: accounts, categories, plans, exercises, tags
    text: 2000,         // notes and short descriptions
    longText: 5000,     // descriptions
    passwordMin: 8,
    passwordMax: 128,   // bcrypt only uses the first 72 bytes; this just stops absurd request sizes
    cents: 1e12         // 10 billion dollars either way
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OBJECT_ID_RE = /^[0-9a-fA-F]{24}$/;
// Letters, digits and . _ - @ + only, so a username is safe in URLs, logs and HTML. Applied when an account is
// created here; directory (LDAP) usernames are whatever the directory says.
const USERNAME_RE = /^[A-Za-z0-9._@+-]+$/;

// Control characters (except newline, carriage return and tab) and the invisible bidirectional overrides used to
// disguise text are never wanted in anything a person types.
const BAD_CHARS = new RegExp('[' + [[0x00, 0x08], [0x0B, 0x0C], [0x0E, 0x1F], [0x7F, 0x7F], [0x202A, 0x202E], [0x2066, 0x2069]]
    .map(([from, to]) => String.fromCharCode(from) + '-' + String.fromCharCode(to)).join('') + ']');

const firstProblem = (...results) => results.find((r) => typeof r === 'string') || null;

function checkText(label, value, { max = LIMITS.text, required = false } = {}) {
    if (value === undefined || value === null || value === '') return required ? `${label} is required` : null;
    if (typeof value !== 'string') return `${label} must be text`;
    if (BAD_CHARS.test(value)) return `${label} contains characters that aren't allowed`;
    const trimmed = value.trim();
    if (required && !trimmed) return `${label} is required`;
    if (trimmed.length > max) return `${label} must be ${max} characters or fewer`;
    return null;
}

function checkEmail(value, { required = true } = {}) {
    const email = typeof value === 'string' ? value.trim() : '';
    if (!email) return required ? 'Email is required' : null;
    if (email.length > LIMITS.email) return 'Email address is too long';
    return EMAIL_RE.test(email) ? null : 'Enter a valid email address';
}

function checkUsername(value) {
    const name = typeof value === 'string' ? value.trim() : '';
    if (!name) return 'Username is required';
    if (name.length > LIMITS.username) return `Username must be ${LIMITS.username} characters or fewer`;
    return USERNAME_RE.test(name) ? null : 'Username can use letters, numbers and . _ - @ + only';
}

function checkPassword(value) {
    if (typeof value !== 'string' || value.length < LIMITS.passwordMin) return `Password must be at least ${LIMITS.passwordMin} characters`;
    if (value.length > LIMITS.passwordMax) return `Password must be ${LIMITS.passwordMax} characters or fewer`;
    return null;
}

// A whole number (not 1.5, not "abc", not NaN or Infinity) within [min, max]. Accepts numeric strings.
function checkInt(label, value, { min = -LIMITS.cents, max = LIMITS.cents, required = true } = {}) {
    if (value === undefined || value === null || value === '') return required ? `${label} is required` : null;
    const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
    if (typeof n !== 'number' || !Number.isSafeInteger(n)) return `${label} must be a whole number`;
    if (n < min || n > max) return `${label} must be between ${min} and ${max}`;
    return null;
}

// A real calendar date: a Date, an ISO string such as 2026-10-15 or a full timestamp.
function checkDate(label, value, { required = true } = {}) {
    if (value === undefined || value === null || value === '') return required ? `${label} is required` : null;
    if (typeof value !== 'string' && !(value instanceof Date)) return `${label} must be a date`;
    return Number.isNaN(new Date(value).getTime()) ? `${label} must be a valid date` : null;
}

const isObjectId = (value) => typeof value === 'string' && OBJECT_ID_RE.test(value);

// Whole-number money field for a Mongoose schema: required in the schema stays the caller's choice.
const centsField = (extra = {}) => ({
    type: Number,
    min: [-LIMITS.cents, 'Amount is too large'],
    max: [LIMITS.cents, 'Amount is too large'],
    validate: { validator: (v) => v === null || v === undefined || Number.isSafeInteger(v), message: 'Amount must be a whole number of cents' },
    ...extra
});

// A message a route raised on purpose for the person to read (throw new InputError(...)).
class InputError extends Error {
    constructor(message) { super(message); this.name = 'InputError'; this.expose = true; }
}

// Turns an error caught in a route into something safe to show a person. Validation and cast errors from
// Mongoose become a short plain sentence; anything else (a crash, a database error) becomes a generic line,
// so internal wording never reaches the page. The real error should already have been logged by the caller.
function friendlyError(err, fallback = 'Something went wrong. Please try again.') {
    if (!err) return fallback;
    if (err.expose) return err.message;
    if (err.name === 'ValidationError' && err.errors) {
        const first = Object.values(err.errors)[0];
        return first && first.message && !/^Path `/.test(first.message)
            ? first.message
            : first && first.path ? `${first.path.split('.').pop().replace(/^./, (c) => c.toUpperCase())} is missing or not valid` : fallback;
    }
    if (err.name === 'CastError') return `${String(err.path || 'A value').replace(/^./, (c) => c.toUpperCase())} is not valid`;
    if (err.code === 11000) return 'That name is already in use';
    return fallback;
}

module.exports = {
    LIMITS, firstProblem, checkText, checkEmail, checkUsername, checkPassword, checkInt, checkDate,
    isObjectId, centsField, friendlyError, InputError
};
