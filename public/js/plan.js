// The Plan page: a live worksheet of income, transfers and expenses. Every edit updates the totals straight away in the
// browser (public/js/planMath.js does the arithmetic) and is saved in the background a moment later.
(function () {
    const root = document.getElementById('plan-root');
    if (!root) return;
    const Math2 = window.BWPlanMath;
    const { apiFetch } = window.BWApi;
    const fmt = (cents) => window.BWMoney.formatCents(cents);
    const esc = (text) => window.BWEscape.html(text);

    const SECTIONS = ['income', 'transfer', 'expense'];
    const SECTION_LABELS = { income: 'Income', transfer: 'Transfer', expense: 'Expense' };
    const PERIOD_LABELS = { daily: 'Daily', weekly: 'Weekly', biweekly: 'Bi-weekly', monthly: 'Monthly', quarterly: 'Quarterly', yearly: 'Yearly' };
    const SAVE_DELAY_MS = 350;

    const errorBox = document.getElementById('plan-error');
    const errorTimer = { id: null };

    let items = [];
    let suggestions = null;
    let ownerSwitcher = { forOwnerId: () => null };
    let period = remembered('bw-plan-period', Math2.PERIODS, 'monthly');
    let sortMode = remembered('bw-plan-sort', ['added', 'name', 'largest'], 'added');

    function remembered(key, allowed, fallback) {
        try {
            const value = window.localStorage.getItem(key);
            return allowed.includes(value) ? value : fallback;
        } catch (err) { return fallback; }
    }
    function remember(key, value) {
        try { window.localStorage.setItem(key, value); } catch (err) { /* private mode: the choice just is not kept */ }
    }

    function showError(err) {
        errorBox.textContent = (err && err.message) || 'Something went wrong';
        errorBox.hidden = false;
        clearTimeout(errorTimer.id);
        errorTimer.id = setTimeout(() => { errorBox.hidden = true; }, 8000);
    }

    // "?for=<owner>" when managing someone else's plan (see public/js/ownerSwitcher.js).
    function forQuery() {
        const id = ownerSwitcher.forOwnerId();
        return id ? `?for=${id}` : '';
    }

    const dollars = (cents) => (cents / 100).toFixed(2);
    function parseCents(text) {
        const n = Number(String(text).replace(/[$,\s]/g, ''));
        return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : 0;
    }

    // ---- Totals -----------------------------------------------------------------------------------------------

    function refreshTotals() {
        const sum = Math2.summarize(items);

        SECTIONS.forEach((section) => {
            const row = document.getElementById(`plan-total-${section}`);
            row.innerHTML = `<td></td><td colspan="3">Total ${esc(SECTION_LABELS[section].toLowerCase())}</td>` +
                Math2.PERIODS.map((p) => `<td class="plan-num${p === period ? ' is-selected' : ''}">${fmt(sum[section][p])}</td>`).join('') +
                '<td></td><td></td>';
        });

        const left = document.getElementById('plan-left-row');
        left.innerHTML = '<td>Left over</td>' + Math2.PERIODS.map((p) => {
            const cls = sum.left[p] < 0 ? ' is-short' : '';
            return `<td class="plan-num${p === period ? ' is-selected' : ''}${cls}">${fmt(sum.left[p])}</td>`;
        }).join('');

        document.getElementById('sum-income').textContent = fmt(sum.income[period]);
        document.getElementById('sum-transfer').textContent = fmt(sum.transfer[period]);
        document.getElementById('sum-expense').textContent = fmt(sum.expense[period]);
        const value = sum.left[period];
        document.getElementById('sum-left').textContent = fmt(Math.abs(value));
        document.getElementById('sum-left-label').textContent = `${value < 0 ? 'Short by' : 'Left over'} (${PERIOD_LABELS[period].toLowerCase()})`;
        document.getElementById('sum-left-cell').classList.toggle('is-short', value < 0);

        const committed = sum.transfer[period] + sum.expense[period];
        const income = sum.income[period];
        const pct = income > 0 ? (committed / income) * 100 : (committed > 0 ? 100 : 0);
        const bar = document.getElementById('plan-usage-bar');
        bar.value = Math.min(100, pct);
        bar.classList.toggle('is-over', pct > 100);
        document.getElementById('plan-usage-text').textContent = income > 0
            ? `${Math.round(pct)}% of income is committed to transfers and expenses`
            : (committed > 0 ? 'There is no income counted yet' : '');

        // The "% of income" cells and the highlighted column follow the selected period.
        document.querySelectorAll('.plan-row').forEach((tr) => refreshRow(tr, itemFor(tr), income));
        root.querySelectorAll('th[data-period]').forEach((th) => th.classList.toggle('is-selected', th.dataset.period === period));
        root.querySelectorAll('.plan-period [data-period]').forEach((btn) => {
            const on = btn.dataset.period === period;
            btn.classList.toggle('btn-primary', on);
            btn.classList.toggle('btn-secondary', !on);
            btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
    }

    // ---- Rows -------------------------------------------------------------------------------------------------

    const itemFor = (tr) => items.find((item) => String(item.id) === tr.dataset.id);

    function refreshRow(tr, item, incomeForPeriod) {
        if (!item) return;
        tr.classList.toggle('is-off', !item.included);
        const row = Math2.breakdown(item.amountCents, item.frequency);
        Math2.PERIODS.forEach((p) => {
            const cell = tr.querySelector(`[data-cell="${p}"]`);
            cell.textContent = fmt(row[p]);
            cell.classList.toggle('is-selected', p === period);
        });
        const pct = tr.querySelector('[data-cell="pct"]');
        if (pct) pct.textContent = incomeForPeriod > 0 ? `${((row[period] / incomeForPeriod) * 100).toFixed(1)}%` : '';
    }

    function driftHtml(item) {
        const d = item.drift;
        if (!d) return '';
        if (d.missing) return '<div class="plan-drift">Its schedule has ended or was removed.</div>';
        return `<div class="plan-drift">Schedule now: ${fmt(d.amountCents)} ${esc(Math2.FREQUENCY_LABELS[d.frequency].toLowerCase())}` +
            ' <button type="button" class="btn btn-link btn-sm" data-use-schedule>Use it</button></div>';
    }

    function buildRow(item, section) {
        const tr = document.createElement('tr');
        tr.className = 'plan-row';
        tr.dataset.id = item.id;
        const freqOptions = Math2.FREQUENCIES.map((f) => `<option value="${f}"${f === item.frequency ? ' selected' : ''}>${esc(Math2.FREQUENCY_LABELS[f])}</option>`).join('');
        tr.innerHTML =
            `<td class="plan-col-on"><input type="checkbox" data-field="included" aria-label="Count this line in the totals"${item.included ? ' checked' : ''}></td>` +
            `<td class="plan-col-name"><input type="text" data-field="name" maxlength="150" aria-label="Name" value="${esc(item.name)}">${driftHtml(item)}</td>` +
            `<td><input type="number" data-field="amount" class="plan-amount" min="0" step="0.01" inputmode="decimal" aria-label="Amount" value="${dollars(item.amountCents)}"></td>` +
            `<td><select data-field="frequency" aria-label="How often">${freqOptions}</select></td>` +
            Math2.PERIODS.map((p) => `<td class="plan-num" data-cell="${p}"></td>`).join('') +
            (section === 'income' ? '<td></td>' : '<td class="plan-num plan-col-pct" data-cell="pct"></td>') +
            '<td class="row-actions"><button type="button" class="btn btn-danger btn-sm" data-delete aria-label="Delete this line">Delete</button></td>';
        return tr;
    }

    function sorted(list) {
        const copy = [...list];
        if (sortMode === 'name') copy.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
        else if (sortMode === 'largest') copy.sort((a, b) => Math2.yearlyCents(b.amountCents, b.frequency) - Math2.yearlyCents(a.amountCents, a.frequency));
        return copy;
    }

    function renderSections() {
        SECTIONS.forEach((section) => {
            const tbody = document.getElementById(`plan-body-${section}`);
            tbody.innerHTML = '';
            const list = sorted(items.filter((item) => item.section === section));
            if (list.length === 0) {
                const tr = document.createElement('tr');
                tr.innerHTML = '<td colspan="12" class="form-hint">Nothing here yet.</td>';
                tbody.appendChild(tr);
            }
            list.forEach((item) => tbody.appendChild(buildRow(item, section)));
        });
        refreshTotals();
    }

    // ---- Saving -----------------------------------------------------------------------------------------------

    // Edits are sent a moment after the last keystroke, one request per line, carrying everything changed since.
    const pending = new Map();
    function queueSave(item, fields) {
        const entry = pending.get(item.id) || { fields: {}, timer: null };
        Object.assign(entry.fields, fields);
        clearTimeout(entry.timer);
        entry.timer = setTimeout(() => flush(item.id), SAVE_DELAY_MS);
        pending.set(item.id, entry);
    }
    async function flush(id) {
        const entry = pending.get(id);
        if (!entry) return;
        pending.delete(id);
        try {
            await apiFetch(`/api/plan/${id}${forQuery()}`, { method: 'PUT', body: entry.fields });
        } catch (err) {
            showError(err);
        }
    }
    function flushAll() { [...pending.keys()].forEach((id) => { clearTimeout(pending.get(id).timer); flush(id); }); }

    function onEdit(tr, target) {
        const item = itemFor(tr);
        if (!item) return;
        const field = target.dataset.field;
        if (field === 'included') { item.included = target.checked; queueSave(item, { included: item.included }); }
        else if (field === 'name') {
            item.name = target.value;
            // A blank name is not saved (the server refuses it); the last good name stays until one is typed.
            if (item.name.trim()) queueSave(item, { name: item.name.trim() });
        } else if (field === 'amount') { item.amountCents = parseCents(target.value); queueSave(item, { amountCents: item.amountCents }); }
        else if (field === 'frequency') { item.frequency = target.value; queueSave(item, { frequency: item.frequency }); }
        refreshTotals();
    }

    async function addLine(section) {
        try {
            const created = await apiFetch(`/api/plan${forQuery()}`, { method: 'POST', body: { section, name: `New ${section}`, amountCents: 0, frequency: 'monthly' } });
            items.push({ ...created, drift: null });
            renderSections();
            const input = document.querySelector(`.plan-row[data-id="${created.id}"] [data-field="name"]`);
            if (input) { input.focus(); input.select(); }
        } catch (err) { showError(err); }
    }

    async function deleteLine(tr) {
        const item = itemFor(tr);
        if (!item) return;
        if (!window.confirm(`Delete "${item.name}" from the plan?`)) return;
        try {
            const entry = pending.get(item.id);
            if (entry) { clearTimeout(entry.timer); pending.delete(item.id); }
            await apiFetch(`/api/plan/${item.id}${forQuery()}`, { method: 'DELETE' });
            items = items.filter((i) => i !== item);
            renderSections();
            loadSuggestions();
        } catch (err) { showError(err); }
    }

    async function useSchedule(tr) {
        const item = itemFor(tr);
        if (!item || !item.drift || item.drift.missing) return;
        const fields = { amountCents: item.drift.amountCents, frequency: item.drift.frequency, section: item.drift.section };
        try {
            await apiFetch(`/api/plan/${item.id}${forQuery()}`, { method: 'PUT', body: fields });
            Object.assign(item, fields, { drift: null });
            renderSections();
        } catch (err) { showError(err); }
    }

    // ---- Suggestions ------------------------------------------------------------------------------------------

    function suggestionRow(s, { dismissable }) {
        const approx = s.variable ? '<span class="plan-approx" title="This amount changes from one payment to the next; this is the recent average">about </span>' : '';
        return `<tr data-key="${esc(s.sourceKey)}">` +
            `<td><span class="plan-tag plan-tag-${esc(s.section)}">${esc(SECTION_LABELS[s.section])}</span></td>` +
            `<td>${esc(s.name)}${s.basis ? `<div class="form-hint">${esc(s.basis)}</div>` : ''}</td>` +
            `<td class="plan-num">${approx}${fmt(s.amountCents)}</td>` +
            `<td>${esc(Math2.FREQUENCY_LABELS[s.frequency])}</td>` +
            '<td class="row-actions">' +
            '<button type="button" class="btn btn-secondary btn-sm" data-sug-add>Add</button>' +
            (dismissable ? '<button type="button" class="btn btn-secondary btn-sm" data-sug-dismiss>Not for me</button>' : '') +
            '</td></tr>';
    }

    function suggestionTable(title, list, { dismissable, addAll }) {
        if (list.length === 0) return '';
        return `<div class="plan-sug-group"><div class="plan-section-header"><h3>${esc(title)}</h3>` +
            (addAll ? `<button type="button" class="btn btn-secondary btn-sm" data-sug-add-all="${esc(addAll)}">Add all ${list.length}</button>` : '') +
            '</div><div class="table-wrap"><table class="data-table"><tbody>' +
            list.map((s) => suggestionRow(s, { dismissable })).join('') +
            '</tbody></table></div></div>';
    }

    function renderSuggestions() {
        const body = document.getElementById('plan-sug-body');
        if (!suggestions) return;
        const { schedules, register, dismissed } = suggestions;
        let html = suggestionTable('From your schedules', schedules, { dismissable: true, addAll: 'schedules' }) +
            suggestionTable('Repeating in your register', register, { dismissable: true, addAll: 'register' });
        if (!html) html = `<p class="form-hint">${items.length ? 'Nothing else to suggest right now.' : 'No active schedules or repeating payments were found. Use the Add buttons above to build the plan by hand.'}</p>`;
        if (dismissed.length) {
            html += '<details class="plan-dismissed"><summary>Turned down (' + dismissed.length + ')</summary><ul>' +
                dismissed.map((d) => `<li data-dismissed-id="${esc(d.id)}">${esc(d.name)} <button type="button" class="btn btn-link btn-sm" data-sug-restore>Suggest again</button></li>`).join('') +
                '</ul></details>';
        }
        body.innerHTML = html;
    }

    async function loadSuggestions() {
        try {
            suggestions = await apiFetch(`/api/plan/suggestions${forQuery()}`);
            renderSuggestions();
        } catch (err) {
            document.getElementById('plan-sug-body').innerHTML = '<p class="form-hint">Suggestions could not be loaded.</p>';
            showError(err);
        }
    }

    async function importKeys(keys) {
        if (keys.length === 0) return;
        try {
            const { items: created } = await apiFetch(`/api/plan/import${forQuery()}`, { method: 'POST', body: { sourceKeys: keys } });
            created.forEach((item) => items.push({ ...item, drift: null }));
            renderSections();
            await loadSuggestions();
        } catch (err) { showError(err); }
    }

    async function dismissKey(key) {
        try {
            await apiFetch(`/api/plan/dismiss${forQuery()}`, { method: 'POST', body: { sourceKeys: [key] } });
            await loadSuggestions();
        } catch (err) { showError(err); }
    }

    async function restore(id) {
        try {
            await apiFetch(`/api/plan/${id}${forQuery()}`, { method: 'DELETE' });
            await loadSuggestions();
        } catch (err) { showError(err); }
    }

    // ---- Loading and wiring -----------------------------------------------------------------------------------

    async function load() {
        try {
            const data = await apiFetch(`/api/plan${forQuery()}`);
            items = data.items;
            renderSections();
        } catch (err) { showError(err); }
        loadSuggestions();
    }

    root.addEventListener('input', (event) => {
        const tr = event.target.closest('.plan-row');
        if (tr && event.target.dataset.field && event.target.dataset.field !== 'frequency' && event.target.dataset.field !== 'included') onEdit(tr, event.target);
    });
    root.addEventListener('change', (event) => {
        const tr = event.target.closest('.plan-row');
        if (tr && (event.target.dataset.field === 'frequency' || event.target.dataset.field === 'included')) onEdit(tr, event.target);
    });
    root.addEventListener('click', (event) => {
        const el = event.target.closest('button');
        if (!el) return;
        const tr = el.closest('.plan-row');
        if (el.dataset.add) addLine(el.dataset.add);
        else if (el.dataset.period) { period = el.dataset.period; remember('bw-plan-period', period); refreshTotals(); }
        else if (el.hasAttribute('data-delete') && tr) deleteLine(tr);
        else if (el.hasAttribute('data-use-schedule') && tr) useSchedule(tr);
        else if (el.hasAttribute('data-sug-add')) importKeys([el.closest('tr').dataset.key]);
        else if (el.hasAttribute('data-sug-dismiss')) dismissKey(el.closest('tr').dataset.key);
        else if (el.hasAttribute('data-sug-add-all')) {
            const list = suggestions && suggestions[el.dataset.sugAddAll];
            if (list) importKeys(list.map((s) => s.sourceKey));
        } else if (el.hasAttribute('data-sug-restore')) restore(el.closest('li').dataset.dismissedId);
    });

    const sortSelect = document.getElementById('plan-sort');
    sortSelect.value = sortMode;
    sortSelect.addEventListener('change', () => { sortMode = sortSelect.value; remember('bw-plan-sort', sortMode); renderSections(); });

    window.addEventListener('pagehide', flushAll);

    (async function init() {
        ownerSwitcher = await window.BWOwnerSwitcher.init(() => { suggestions = null; load(); });
        load();
    })();
})();
