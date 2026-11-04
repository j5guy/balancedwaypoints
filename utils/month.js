// A budget month is the string 'YYYY-MM': a real month (01 to 12) in a sensible year. Anything else, such as
// 2026-13 or 2026-00, would be stored as a row no month page can show (months are compared as strings) or make
// a date query fail, so every route and the CategoryBudget schema check it here.
const MONTH_RE = /^(20\d{2}|2100)-(0[1-9]|1[0-2])$/;

const isMonth = (value) => typeof value === 'string' && MONTH_RE.test(value);

// Same shape as utils/validate.js: an error message, or null. A blank value is only fine when not required.
function checkMonth(label, value, { required = true } = {}) {
    if (value === undefined || value === null || value === '') return required ? `${label} is required` : null;
    return isMonth(value) ? null : `${label} must be a real month in YYYY-MM format (2000-01 to 2100-12)`;
}

module.exports = { MONTH_RE, isMonth, checkMonth };
