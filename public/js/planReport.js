// The Plan report: a read-only, printable summary of the plans saved on the Plan page. It shows one plan, a comparison of
// the plans (public/js/planCompare.js, the same view as the Compare tab), or every plan after a comparison. It reads the
// same lines (GET /api/plan) and does the same arithmetic (public/js/planMath.js), so every figure matches the worksheets.
(function () {
    const root = document.getElementById('plan-report');
    if (!root) return;
    const M = window.BWPlanMath;
    const C = window.BWPlanCompare;
    const fmt = (cents) => window.BWMoney.formatCents(cents);
    const esc = (text) => window.BWEscape.html(text);
    const { PERIOD_LABELS, PERIOD_UNITS, SECTION_LABELS } = C;

    // Which owner and plan come from the link on the Plan page ("?for=", "?plan=").
    const params = new URLSearchParams(window.location.search);
    const forId = params.get('for');

    let plans = [];
    let mode = params.get('plan') || '';   // a plan's id, 'compare' or 'all'
    let period = 'monthly';
    let compareView = null;
    try {
        const saved = window.localStorage.getItem('bw-plan-period');
        if (M.PERIODS.includes(saved)) period = saved;
    } catch (err) { /* the choice just is not remembered */ }

    function query(extra) {
        const out = new URLSearchParams();
        Object.entries(extra || {}).forEach(([key, value]) => { if (value) out.set(key, value); });
        if (forId) out.set('for', forId);
        const text = out.toString();
        return text ? `?${text}` : '';
    }

    const cell = (value, cls) => `<td class="plan-num${cls ? ` ${cls}` : ''}">${value}</td>`;
    const head = (cols) => `<thead><tr>${cols.map((c, i) => `<th${i > 0 && c.num ? ' class="plan-num"' : ''}>${esc(c.text === undefined ? c : c.text)}</th>`).join('')}</tr></thead>`;
    const periodHeads = () => M.PERIODS.map((p) => ({ text: PERIOD_LABELS[p], num: true }));

    function verdict(sum) {
        const income = sum.income[period];
        const costs = sum.transfer[period] + sum.expense[period];
        const left = sum.left[period];
        const unit = PERIOD_UNITS[period];
        if (income === 0 && costs === 0) return 'Nothing is counted in this plan yet. Add lines on the Plan page and they will appear here.';
        if (left >= 0) {
            const pct = income > 0 ? Math.round((costs / income) * 100) : 0;
            return `Income covers transfers and expenses, with <strong>${esc(fmt(left))}</strong> left over each ${esc(unit)} (${esc(fmt(sum.left.yearly))} a year). ${pct}% of income is committed.`;
        }
        const cut = costs > 0 ? Math.ceil((-left / costs) * 100) : 0;
        return `Transfers and expenses are <strong>${esc(fmt(-left))}</strong> more than income each ${esc(unit)} (${esc(fmt(-sum.left.yearly))} a year). ` +
            `Closing the gap would take about ${cut}% off transfers and expenses, or ${esc(fmt(-left))} more income each ${esc(unit)}.`;
    }

    function summaryTable(sum) {
        const row = (label, values, cls) => `<tr class="${cls || ''}"><td>${esc(label)}</td>${M.PERIODS.map((p) => cell(esc(fmt(values[p])), `${p === period ? 'is-selected' : ''}${values[p] < 0 ? ' is-short' : ''}`)).join('')}</tr>`;
        const committed = M.PERIODS.map((p) => cell(sum.income[p] > 0 ? `${Math.round(((sum.transfer[p] + sum.expense[p]) / sum.income[p]) * 100)}%` : '', p === period ? 'is-selected' : '')).join('');
        return `<div class="table-wrap"><table class="data-table plan-table">${head(['', ...periodHeads()])}<tbody>` +
            row('Income', sum.income) + row('Transfers', sum.transfer) + row('Expenses', sum.expense) + row('Left over', sum.left, 'plan-total-row') +
            `<tr><td>Share of income committed</td>${committed}</tr></tbody></table></div>`;
    }

    // Every transfer and expense that counts, biggest first, with its share of income for the chosen period.
    function costsTable(counted, sum) {
        const income = sum.income[period];
        const costs = counted.filter((i) => i.section !== 'income')
            .map((i) => ({ item: i, perPeriod: M.periodCents(i.amountCents, i.frequency, period), yearly: M.yearlyCents(i.amountCents, i.frequency) }))
            .sort((a, b) => b.yearly - a.yearly);
        if (costs.length === 0) return '<p class="form-hint">No transfers or expenses are counted.</p>';
        const rows = costs.map(({ item, perPeriod, yearly }) => {
            const share = income > 0 ? (perPeriod / income) * 100 : 0;
            return `<tr><td>${esc(item.name)}</td><td>${esc(SECTION_LABELS[item.section])}</td><td>${esc(M.FREQUENCY_LABELS[item.frequency])}</td>` +
                cell(esc(fmt(item.amountCents))) + cell(esc(fmt(perPeriod)), 'is-selected') + cell(esc(fmt(yearly))) +
                cell(income > 0 ? `${share.toFixed(1)}%` : '') +
                `<td class="plan-bar-cell"><progress max="100" value="${Math.min(100, Math.max(0, share)).toFixed(1)}" aria-label="Share of income"></progress></td></tr>`;
        }).join('');
        return `<p class="form-hint">Largest first, shown per ${esc(PERIOD_UNITS[period])}. The share is of income for the same period.</p>` +
            `<div class="table-wrap"><table class="data-table plan-table">${head(['Name', 'Type', 'Repeats', { text: 'Amount', num: true }, { text: `Per ${PERIOD_UNITS[period]}`, num: true }, { text: 'Per year', num: true }, { text: '% of income', num: true }, ''])}` +
            `<tbody>${rows}</tbody></table></div>`;
    }

    // What the transfers and expenses come to when grouped by how often they are paid.
    function frequencyTable(counted) {
        const groups = M.FREQUENCIES.map((f) => {
            const list = counted.filter((i) => i.section !== 'income' && i.frequency === f);
            return { f, count: list.length, perPeriod: list.reduce((s, i) => s + M.periodCents(i.amountCents, i.frequency, period), 0), yearly: list.reduce((s, i) => s + M.yearlyCents(i.amountCents, i.frequency), 0) };
        }).filter((g) => g.count > 0);
        if (groups.length === 0) return '<p class="form-hint">Nothing to group.</p>';
        return `<div class="table-wrap"><table class="data-table plan-table">${head(['Repeats', { text: 'Lines', num: true }, { text: `Per ${PERIOD_UNITS[period]}`, num: true }, { text: 'Per year', num: true }])}<tbody>` +
            groups.map((g) => `<tr><td>${esc(M.FREQUENCY_LABELS[g.f])}</td>${cell(g.count)}${cell(esc(fmt(g.perPeriod)), 'is-selected')}${cell(esc(fmt(g.yearly)))}</tr>`).join('') + '</tbody></table></div>';
    }

    function offTable(items) {
        const off = items.filter((i) => i.included === false);
        if (off.length === 0) return '';
        return '<h3>Not counted</h3><p class="form-hint">These lines are switched off in the plan, so they are left out of every figure.</p>' +
            `<div class="table-wrap"><table class="data-table plan-table">${head(['Name', 'Type', 'Repeats', { text: 'Amount', num: true }, { text: `Per ${PERIOD_UNITS[period]}`, num: true }])}<tbody>` +
            off.map((i) => `<tr><td>${esc(i.name)}</td><td>${esc(SECTION_LABELS[i.section])}</td><td>${esc(M.FREQUENCY_LABELS[i.frequency])}</td>${cell(esc(fmt(i.amountCents)))}${cell(esc(fmt(M.periodCents(i.amountCents, i.frequency, period))), 'is-selected')}</tr>`).join('') + '</tbody></table></div>';
    }

    function planReportHtml(plan) {
        const sum = M.summarize(plan.items);
        const counted = plan.items.filter(M.counts);
        return `<section class="plan-report-plan"><h2 class="plan-report-title">${esc(plan.name)}</h2>` +
            `<p class="plan-verdict">${verdict(sum)}</p>${summaryTable(sum)}` +
            `<h3>Where the money goes</h3>${costsTable(counted, sum)}` +
            `<h3>By how often it is paid</h3>${frequencyTable(counted)}` +
            `${offTable(plan.items)}</section>`;
    }

    function render() {
        const body = document.getElementById('report-body');
        const compareEl = document.getElementById('report-compare');
        const showCompare = mode === 'compare' || mode === 'all';
        compareEl.hidden = !showCompare;
        if (showCompare) compareView.refresh();

        if (mode === 'compare') body.innerHTML = '';
        else if (mode === 'all') body.innerHTML = plans.map(planReportHtml).join('');
        else body.innerHTML = planReportHtml(plans.find((p) => p.id === mode) || plans[0]);

        root.querySelectorAll('.plan-period [data-period]').forEach((btn) => {
            const on = btn.dataset.period === period;
            btn.classList.toggle('btn-primary', on);
            btn.classList.toggle('btn-secondary', !on);
            btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        });

        const csvPlan = showCompare ? 'all' : (plans.find((p) => p.id === mode) || plans[0]).id;
        document.getElementById('report-csv').href = `/api/plan/export.csv${query({ plan: csvPlan })}`;
        document.getElementById('report-back').href = `/plan${query()}`;
    }

    function fillSelect() {
        const select = document.getElementById('report-plan');
        select.innerHTML = plans.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('') +
            (plans.length >= 2 ? '<option value="compare">Compare plans</option><option value="all">All plans (comparison, then each plan)</option>' : '');
        select.value = mode;
    }

    root.addEventListener('click', (event) => {
        const btn = event.target.closest('.plan-period [data-period]');
        if (!btn) return;
        period = btn.dataset.period;
        try { window.localStorage.setItem('bw-plan-period', period); } catch (err) { /* not remembered */ }
        render();
    });
    document.getElementById('report-plan').addEventListener('change', (event) => {
        mode = event.target.value;
        window.history.replaceState(null, '', `/plan/report${query({ plan: mode })}`);
        render();
    });
    document.getElementById('report-print').addEventListener('click', () => window.print());

    compareView = C.mount(document.getElementById('report-compare'), { getPlans: () => plans, getPeriod: () => period });

    (async function load() {
        try {
            const data = await window.BWApi.apiFetch(`/api/plan${query()}`);
            plans = data.plans;
            if (!plans.some((p) => p.id === mode) && !((mode === 'compare' || mode === 'all') && plans.length >= 2)) {
                let saved = '';
                try { saved = window.localStorage.getItem('bw-plan-active') || ''; } catch (err) { /* none */ }
                mode = plans.some((p) => p.id === saved) ? saved : plans[0].id;
            }
            fillSelect();
            document.getElementById('report-generated').textContent = `Prepared ${new Date().toLocaleString()}`;
            render();
        } catch (err) {
            const box = document.getElementById('report-error');
            box.textContent = err.message || 'The report could not be loaded';
            box.hidden = false;
        }
    })();
})();
