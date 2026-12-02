// Side-by-side comparison of plans (tabs), used by the Compare tab on the Plan page and by the Plan report. It only
// reads: the host page hands it the plans (each { id, name, items }) and the period, and calls refresh() when either changes.
// All the arithmetic is public/js/planMath.js, so the numbers match the worksheets exactly.
(function (root) {
    const M = root.BWPlanMath;
    const fmt = (cents) => root.BWMoney.formatCents(cents);
    const esc = (text) => root.BWEscape.html(text);

    const PERIOD_LABELS = { daily: 'Daily', weekly: 'Weekly', biweekly: 'Bi-weekly', monthly: 'Monthly', quarterly: 'Quarterly', yearly: 'Yearly' };
    const PERIOD_UNITS = { daily: 'day', weekly: 'week', biweekly: 'two weeks', monthly: 'month', quarterly: 'quarter', yearly: 'year' };
    const SECTION_LABELS = { income: 'Income', transfer: 'Transfer', expense: 'Expense' };

    const signed = (cents) => (cents > 0 ? `+${fmt(cents)}` : fmt(cents));
    const deltaHtml = (cents) => (cents === 0 ? '' : `<span class="plan-delta${cents < 0 ? ' is-down' : ''}">${esc(signed(cents))}</span>`);
    const numCell = (html, cls) => `<td class="plan-num${cls ? ` ${cls}` : ''}">${html}</td>`;

    // The plans' totals for one period: { [planId]: { income, transfer, expense, left, share } }.
    function totalsFor(plans, period) {
        const out = {};
        plans.forEach((plan) => {
            const sum = M.summarize(plan.items || []);
            const costs = sum.transfer[period] + sum.expense[period];
            out[plan.id] = {
                income: sum.income[period], transfer: sum.transfer[period], expense: sum.expense[period], left: sum.left[period],
                leftYearly: sum.left.yearly, allLeft: sum.left, share: sum.income[period] > 0 ? (costs / sum.income[period]) * 100 : null
            };
        });
        return out;
    }

    // One sentence naming which plan leaves the most, and how it compares to the baseline.
    function verdict(plans, totals, baseline, period) {
        if (plans.length < 2) return 'Pick at least two plans to compare.';
        const unit = PERIOD_UNITS[period];
        const best = plans.reduce((a, b) => (totals[b.id].left > totals[a.id].left ? b : a));
        const tied = plans.filter((p) => totals[p.id].left === totals[best.id].left).length === plans.length;
        if (tied) return `All ${plans.length} plans leave the same amount: ${esc(fmt(totals[best.id].left))} each ${esc(unit)}.`;
        const text = `<strong>${esc(best.name)}</strong> leaves the most: ${esc(fmt(totals[best.id].left))} each ${esc(unit)}`;
        if (best.id === baseline.id) return `${text}.`;
        const diff = totals[best.id].left - totals[baseline.id].left;
        return `${text}, ${esc(fmt(diff))} more than ${esc(baseline.name)} (${esc(fmt(totals[best.id].leftYearly - totals[baseline.id].leftYearly))} a year).`;
    }

    // Builds the HTML for the comparison. `state` = { selected: Set|null, baselineId, onlyDiffs }.
    function html(allPlans, period, state, { controls }) {
        const plans = allPlans.filter((p) => !state.selected || state.selected.has(p.id));
        const baseline = plans.find((p) => p.id === state.baselineId) || plans[0];
        let out = '';

        if (controls) {
            out += '<div class="plan-compare-controls plan-no-print"><div class="plan-compare-plans" role="group" aria-label="Plans to compare">' +
                allPlans.map((p) => `<label class="plan-check"><input type="checkbox" data-cmp-plan="${esc(p.id)}"${!state.selected || state.selected.has(p.id) ? ' checked' : ''}> ${esc(p.name)}</label>`).join('') +
                '</div>';
            if (plans.length > 1) {
                out += '<label class="plan-baseline">Compare against <select data-cmp-baseline>' +
                    plans.map((p) => `<option value="${esc(p.id)}"${baseline && p.id === baseline.id ? ' selected' : ''}>${esc(p.name)}</option>`).join('') + '</select></label>';
            }
            out += `<label class="plan-check"><input type="checkbox" data-cmp-diffs${state.onlyDiffs ? ' checked' : ''}> Only lines that differ</label></div>`;
        }
        if (plans.length === 0) return `${out}<p class="form-hint">Pick at least one plan.</p>`;

        const totals = totalsFor(plans, period);
        const unit = PERIOD_UNITS[period];
        const head = (cols) => `<thead><tr>${cols.map((c, i) => `<th${i > 0 && c.num ? ' class="plan-num"' : ''}>${esc(c.text === undefined ? c : c.text)}</th>`).join('')}</tr></thead>`;
        const planHeads = plans.map((p) => ({ text: p.id === baseline.id && plans.length > 1 ? `${p.name} (baseline)` : p.name, num: true }));

        out += `<p class="plan-verdict">${verdict(plans, totals, baseline, period)}</p>`;

        // Totals for the chosen period, a column per plan; the others show how far they are from the baseline.
        const metric = (label, key, extraCls) => {
            const cells = plans.map((p) => {
                const value = totals[p.id][key];
                const delta = p.id === baseline.id ? '' : deltaHtml(value - totals[baseline.id][key]);
                return numCell(`${esc(fmt(value))} ${delta}`, `${extraCls || ''}${value < 0 ? ' is-short' : ''}`);
            }).join('');
            return `<tr class="${key === 'left' ? 'plan-total-row' : ''}"><td>${esc(label)}</td>${cells}</tr>`;
        };
        const shareRow = `<tr><td>Share of income committed</td>${plans.map((p) => numCell(totals[p.id].share === null ? '' : `${totals[p.id].share.toFixed(1)}%`)).join('')}</tr>`;
        out += `<section class="plan-report-section"><h2>Totals per ${esc(unit)}</h2><div class="table-wrap"><table class="data-table plan-table">${head(['', ...planHeads])}<tbody>` +
            metric('Income', 'income') + metric('Transfers', 'transfer') + metric('Expenses', 'expense') + metric('Left over', 'left') + shareRow + '</tbody></table></div></section>';

        // What is left, in every period.
        out += '<section class="plan-report-section"><h2>Left over, every period</h2><div class="table-wrap"><table class="data-table plan-table">' +
            head(['Plan', ...M.PERIODS.map((p) => ({ text: PERIOD_LABELS[p], num: true }))]) + '<tbody>' +
            plans.map((plan) => `<tr><td>${esc(plan.name)}</td>${M.PERIODS.map((p) => {
                const value = totals[plan.id].allLeft[p];
                return numCell(esc(fmt(value)), `${p === period ? 'is-selected' : ''}${value < 0 ? ' is-short' : ''}`);
            }).join('')}</tr>`).join('') + '</tbody></table></div></section>';

        // Line by line.
        let lines = M.compareLines(plans, period);
        if (state.onlyDiffs) lines = lines.filter((line) => line.differs);
        out += `<section class="plan-report-section"><h2>Line by line, per ${esc(unit)}</h2>`;
        if (lines.length === 0) {
            out += `<p class="form-hint">${state.onlyDiffs ? 'The selected plans have the same lines and amounts.' : 'No lines.'}</p></section>`;
        } else {
            out += '<div class="table-wrap"><table class="data-table plan-table">' + head(['Type', 'Line', ...planHeads]) + '<tbody>' +
                lines.map((line) => {
                    const base = line.values[baseline.id] ? line.values[baseline.id].cents : 0;
                    return `<tr><td>${esc(SECTION_LABELS[line.section])}</td><td>${esc(line.name)}</td>` + plans.map((p) => {
                        const value = line.values[p.id];
                        if (!value) return numCell('<span class="plan-absent">not in this plan</span>');
                        const delta = p.id === baseline.id ? '' : deltaHtml(value.cents - base);
                        return numCell(`${value.counted ? esc(fmt(value.cents)) : '<span class="plan-absent">off</span>'} ${delta}`);
                    }).join('') + '</tr>';
                }).join('') + '</tbody></table></div></section>';
        }
        return out;
    }

    // Puts a comparison into `container` and keeps it up to date. `getPlans()` and `getPeriod()` are read on every
    // refresh. Returns { refresh }.
    function mount(container, { getPlans, getPeriod, controls = true }) {
        const state = { selected: null, baselineId: null, onlyDiffs: true };

        function render() {
            const plans = getPlans();
            // Plans that have since been deleted drop out of the choice.
            if (state.selected) state.selected = new Set([...state.selected].filter((id) => plans.some((p) => p.id === id)));
            if (state.selected && state.selected.size === 0) state.selected = null;
            container.innerHTML = html(plans, getPeriod(), state, { controls });
        }

        container.addEventListener('change', (event) => {
            const target = event.target;
            if (target.hasAttribute('data-cmp-plan')) {
                const plans = getPlans();
                const picked = new Set(state.selected || plans.map((p) => p.id));
                if (target.checked) picked.add(target.dataset.cmpPlan); else picked.delete(target.dataset.cmpPlan);
                state.selected = picked;
            } else if (target.hasAttribute('data-cmp-baseline')) {
                state.baselineId = target.value;
            } else if (target.hasAttribute('data-cmp-diffs')) {
                state.onlyDiffs = target.checked;
            } else {
                return;
            }
            // A selection of "everything" is kept as no selection, so plans added later are included.
            if (state.selected && state.selected.size === getPlans().length) state.selected = null;
            render();
        });

        render();
        return { refresh: render };
    }

    root.BWPlanCompare = { mount, html, totalsFor, PERIOD_LABELS, PERIOD_UNITS, SECTION_LABELS };
})(window);
