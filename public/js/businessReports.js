(function () {
    const runBtn = document.getElementById('run-reports-btn');
    if (!runBtn) return;
    const errorBox = document.getElementById('reports-error');
    const fromInput = document.getElementById('report-from');
    const toInput = document.getElementById('report-to');
    const groupBySelect = document.getElementById('report-group-by');
    const csvLink = document.getElementById('download-csv-link');
    const money = window.BWMoney.formatCents;

    // Defaults to the current calendar year.
    const today = window.BWDate.todayDateInputValue();
    fromInput.value = `${today.slice(0, 4)}-01-01`;
    toInput.value = today;

    function showError(err) {
        errorBox.textContent = (err && err.message) || 'Something went wrong';
        errorBox.hidden = false;
    }
    function clearError() { errorBox.hidden = true; }

    const entitySelect = document.getElementById('report-entity');

    function query() {
        const params = new URLSearchParams();
        if (entitySelect.value) params.set('entity', entitySelect.value);
        if (fromInput.value) params.set('from', fromInput.value);
        if (toInput.value) params.set('to', toInput.value);
        return params;
    }

    function cell(text, className) {
        const td = document.createElement('td');
        td.textContent = text;
        if (className) td.className = className;
        return td;
    }
    function row(cells, className) {
        const tr = document.createElement('tr');
        if (className) tr.className = className;
        cells.forEach((c) => tr.appendChild(c));
        return tr;
    }
    function emptyRow(colSpan) {
        const td = cell('Nothing in this date range.', 'muted');
        td.colSpan = colSpan;
        return row([td]);
    }

    function renderProfitLoss(data) {
        const thead = document.getElementById('pl-thead');
        const tbody = document.getElementById('pl-tbody');
        thead.innerHTML = '';
        tbody.innerHTML = '';
        if (!data.periods.length) {
            tbody.appendChild(emptyRow(2));
            return;
        }
        const periods = data.periods.map((p) => p.period);

        const headRow = document.createElement('tr');
        const first = document.createElement('th');
        first.textContent = '';
        headRow.appendChild(first);
        periods.concat(['Total']).forEach((label) => {
            const th = document.createElement('th');
            th.className = 'num';
            th.textContent = label;
            headRow.appendChild(th);
        });
        thead.appendChild(headRow);

        function section(kind, title, totalKey) {
            tbody.appendChild(row([cell(title, 'strong')].concat(periods.map(() => cell('')), [cell('')]), 'report-section'));
            data.categories.filter((c) => c.kind === kind).forEach((c) => {
                tbody.appendChild(row(
                    [cell(c.category)].concat(
                        periods.map((p) => cell(money(c.byPeriod[p] || 0), 'num')),
                        [cell(money(c.totalCents), 'num')]
                    )
                ));
            });
            tbody.appendChild(row(
                [cell('Total ' + title.toLowerCase(), 'strong')].concat(
                    data.periods.map((p) => cell(money(p[totalKey]), 'num strong')),
                    [cell(money(data.totals[totalKey]), 'num strong')]
                ),
                'report-total'
            ));
        }
        section('income', 'Income', 'incomeCents');
        section('expense', 'Expenses', 'expenseCents');
        tbody.appendChild(row(
            [cell('Net', 'strong')].concat(
                data.periods.map((p) => cell(money(p.netCents), 'num strong')),
                [cell(money(data.totals.netCents), 'num strong')]
            ),
            'report-total'
        ));
    }

    function renderProjects(rows) {
        const tbody = document.getElementById('project-tbody');
        tbody.innerHTML = '';
        if (!rows.length) {
            tbody.appendChild(emptyRow(4));
            return;
        }
        rows.forEach((r) => {
            tbody.appendChild(row([
                cell(r.project ? r.project.name : 'No project'),
                cell(money(r.incomeCents), 'num'),
                cell(money(r.expenseCents), 'num'),
                cell(money(r.netCents), 'num')
            ]));
        });
    }

    function renderTaxLines(rows) {
        const tbody = document.getElementById('tax-tbody');
        tbody.innerHTML = '';
        if (!rows.length) {
            tbody.appendChild(emptyRow(3));
            return;
        }
        rows.forEach((r) => {
            tbody.appendChild(row([
                cell(r.taxLine),
                cell(r.categories.map((c) => `${c.category} (${money(c.totalCents)})`).join(', ')),
                cell(money(r.totalCents), 'num')
            ]));
        });
    }

    async function run() {
        clearError();
        const params = query();
        const plParams = new URLSearchParams(params);
        plParams.set('groupBy', groupBySelect.value);
        csvLink.href = `/api/business/reports/transactions.csv?${params}`;
        try {
            const [pl, projects, tax] = await Promise.all([
                window.BWApi.apiFetch(`/api/business/reports/profit-loss?${plParams}`),
                window.BWApi.apiFetch(`/api/business/reports/by-project?${params}`),
                window.BWApi.apiFetch(`/api/business/reports/tax-summary?${params}`)
            ]);
            renderProfitLoss(pl);
            renderProjects(projects.rows);
            renderTaxLines(tax.rows);
        } catch (err) {
            showError(err);
        }
    }

    async function loadEntities() {
        try {
            const { entities } = await window.BWApi.apiFetch('/api/entities');
            const all = document.createElement('option');
            all.value = '';
            all.textContent = 'All entities';
            entitySelect.appendChild(all);
            entities.forEach((e) => {
                const option = document.createElement('option');
                option.value = e.id;
                option.textContent = e.archived ? `${e.name} (archived)` : e.name;
                entitySelect.appendChild(option);
            });
            // One entity is the common case; start on it instead of the blend.
            const active = entities.filter((e) => !e.archived);
            if (active.length === 1) entitySelect.value = active[0].id;
        } catch (err) {
            showError(err);
        }
    }

    runBtn.addEventListener('click', run);
    entitySelect.addEventListener('change', run);
    loadEntities().then(run);
})();
