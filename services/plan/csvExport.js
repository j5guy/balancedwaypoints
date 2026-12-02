// The Plan page as a spreadsheet file: the same layout as the worksheet it replaces (Income, Transfers and Expenses, each
// with a total, then what is left), with every line worked out per day, week, bi-week, month, quarter and year. Amounts are
// plain numbers with two decimals so a spreadsheet can add them up; a line switched off on the page is still listed (Counted
// = No) but is left out of the totals, exactly as on the page.
//
// planToCsv() is one plan (one tab). plansToCsv() is every plan one after another, followed by a Comparison block with a
// row per plan and period, so the plans can be set side by side in a spreadsheet.
const { stringify } = require('csv-stringify/sync');
const { neutralizeCell } = require('../csv/csvUtils');
const math = require('../../public/js/planMath');

const PERIOD_HEADINGS = { daily: 'Daily', weekly: 'Weekly', biweekly: 'Bi-Weekly', monthly: 'Monthly', quarterly: 'Quarterly', yearly: 'Yearly' };
const SECTION_TITLES = { income: 'Income', transfer: 'Transfers', expense: 'Expenses' };
const HEADER = ['Name', 'Amount', 'Frequency', ...math.PERIODS.map((p) => PERIOD_HEADINGS[p]), 'Counted'];

const money = (cents) => (cents / 100).toFixed(2);
// Every row is as wide as the header, so spreadsheet programs never see ragged rows.
const padded = (cells) => cells.concat(Array(Math.max(0, HEADER.length - cells.length)).fill(''));

// Excel only reads UTF-8 correctly when the file starts with a byte-order mark.
const BOM = '﻿';

// The rows of one plan. `name` (the tab's name) adds a "Plan:" row first, when given.
function planRows(items, name) {
    const live = (items || []).filter((item) => !item.dismissed);
    const totals = math.summarize(live);
    const rows = [];

    if (name !== undefined && name !== null) rows.push(padded(['Plan:', name]), padded([]));

    math.SECTIONS.forEach((section) => {
        rows.push(padded([`${SECTION_TITLES[section]}:`]));
        rows.push(HEADER);
        live.filter((item) => item.section === section).forEach((item) => {
            const row = math.breakdown(item.amountCents, item.frequency);
            rows.push([
                item.name, money(item.amountCents), math.FREQUENCY_LABELS[item.frequency],
                ...math.PERIODS.map((p) => money(row[p])), item.included === false ? 'No' : 'Yes'
            ]);
        });
        rows.push(padded(['Total', '', '', ...math.PERIODS.map((p) => money(totals[section][p]))]));
        rows.push(padded([]));
    });

    rows.push(padded(['Left over:']));
    rows.push(['', '', '', ...math.PERIODS.map((p) => PERIOD_HEADINGS[p]), '']);
    rows.push(padded(['Income less transfers and expenses', '', '', ...math.PERIODS.map((p) => money(totals.left[p]))]));
    return rows;
}

const toText = (rows) => BOM + stringify(rows.map((row) => row.map(neutralizeCell)));

function planToCsv(items, { name } = {}) {
    return toText(planRows(items, name));
}

// `plans` is [{ name, items }] in tab order.
function plansToCsv(plans) {
    const rows = [];
    plans.forEach((plan) => {
        rows.push(...planRows(plan.items, plan.name), padded([]), padded([]));
    });

    rows.push(padded(['Comparison:']));
    rows.push(padded(['Plan', 'Period', 'Income', 'Transfers', 'Expenses', 'Left over', 'Share of income committed']));
    plans.forEach((plan) => {
        const sum = math.summarize(plan.items || []);
        math.PERIODS.forEach((p) => {
            const income = sum.income[p];
            const share = income > 0 ? `${(((sum.transfer[p] + sum.expense[p]) / income) * 100).toFixed(1)}%` : '';
            rows.push(padded([plan.name, PERIOD_HEADINGS[p], money(income), money(sum.transfer[p]), money(sum.expense[p]), money(sum.left[p]), share]));
        });
    });
    return toText(rows);
}

module.exports = { planToCsv, plansToCsv, HEADER };
