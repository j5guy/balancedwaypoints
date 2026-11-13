// A color chosen with <input type="color"> is always '#rrggbb'. Anything else stored in a color field could end up
// in a style attribute or a stylesheet, so the account's forecast warning color is accepted in that one form only,
// by the routes, by the schema and (as a last line of defense) by the register page when it draws the chart.
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const DEFAULT_FORECAST_COLOR = '#B5433A';

// Same shape as utils/validate.js: an error message, or null. Blank is fine (the default color is used).
function checkHexColor(label, value) {
    if (value === undefined || value === null || value === '') return null;
    return typeof value === 'string' && HEX_COLOR_RE.test(value) ? null : `${label} must be a color like #b5433a`;
}

module.exports = { HEX_COLOR_RE, DEFAULT_FORECAST_COLOR, checkHexColor };
