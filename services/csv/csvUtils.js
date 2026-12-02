const { parse } = require('csv-parse/sync');
const { stringify } = require('csv-stringify/sync');

// Spreadsheet programs run a cell that starts with = + - @ (or a tab or carriage return) as a formula, so a
// plan name like =HYPERLINK(...) in an export could run when someone opens the file. Exports put a single
// quote in front of such text (plain numbers like -5 are left alone); imports take the quote off again, so
// a file survives a round trip unchanged.
const FORMULA_START = /^[=+\-@\t\r]/;
const PLAIN_NUMBER = /^[+-]?\d+(\.\d+)?$/;
const neutralizeCell = (v) => (typeof v === 'string' && FORMULA_START.test(v) && !PLAIN_NUMBER.test(v) ? `'${v}` : v);
const restoreCell = (v) => (typeof v === 'string' && /^'[=+\-@\t\r]/.test(v) ? v.slice(1) : v);
const mapRow = (row, fn) => (Array.isArray(row) ? row.map(fn) : Object.fromEntries(Object.entries(row).map(([k, v]) => [k, fn(v)])));

function parseCsvBuffer(buffer) {
    const records = parse(buffer, {
        columns: true,
        skip_empty_lines: true,
        trim: true,
        bom: true
    });
    return records.map((r) => mapRow(r, restoreCell));
}

function toCsv(rows, columns) {
    return stringify(rows.map((r) => mapRow(r, neutralizeCell)), { header: true, columns });
}

module.exports = { parseCsvBuffer, toCsv, neutralizeCell };
