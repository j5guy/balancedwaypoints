(function () {
    const tbody = document.getElementById('rules-tbody');
    if (!tbody) return;
    const errorBox = document.getElementById('rules-error');
    const newForm = document.getElementById('new-rule-form');
    let categories = [];
    // Business mode (views/components/head.ejs): adds a "Set project to" action.
    const businessEnabled = !!document.querySelector('meta[name="bw-business"]');
    let projects = [];
    let ownerSwitcher = { forOwnerId: () => null };
    // Live per-column filter (see the "Filter…" row in views/rules/index.ejs,
    // same pattern as the register's — see public/js/register.js's
    // filterState/matchesFilters/renderRegisterRows). Purely client-side
    // over whatever load() last fetched, so typing never re-fetches.
    let currentRules = [];
    let filterState = { priority: '', name: '', conditions: '', actions: '' };
    let editingId = null;

    function showError(err) {
        errorBox.textContent = err.message || 'Something went wrong';
        errorBox.hidden = false;
    }

    // See public/js/payees.js's identical helper.
    function forQuery() {
        const id = ownerSwitcher.forOwnerId();
        return id ? `?for=${id}` : '';
    }

    function conditionRow(field, operator, value) {
        const div = document.createElement('div');
        div.className = 'split-row';
        div.innerHTML = `
            <select class="cond-field">
                <option value="payee">Payee</option>
                <option value="notes">Notes</option>
                <option value="amountCents">Amount (cents)</option>
            </select>
            <select class="cond-operator">
                <option value="contains">contains</option>
                <option value="equals">equals</option>
                <option value="startsWith">starts with</option>
                <option value="greaterThan">greater than</option>
                <option value="lessThan">less than</option>
            </select>
            <input type="text" class="cond-value" placeholder="value">
            <button type="button" class="btn btn-danger btn-sm" data-remove>&times;</button>
        `;
        if (field) div.querySelector('.cond-field').value = field;
        if (operator) div.querySelector('.cond-operator').value = operator;
        if (value !== undefined) div.querySelector('.cond-value').value = value;
        div.querySelector('[data-remove]').addEventListener('click', () => div.remove());
        return div;
    }

    function actionRow(type, value) {
        const div = document.createElement('div');
        div.className = 'split-row';
        div.innerHTML = `
            <select class="action-type">
                <option value="setCategory">Set category to</option>
                <option value="renamePayee">Rename payee to</option>
                <option value="addTag">Add tag</option>
                ${businessEnabled ? '<option value="setProject">Set project to</option>' : ''}
            </select>
            <select class="action-value-category">${categories.map(c => `<option value="${c.id}">${BWEscape.html(c.name)}</option>`).join('')}</select>
            <select class="action-value-project" hidden>${projects.filter(p => !p.archived || p.id === value).map(p => `<option value="${p.id}">${BWEscape.html(p.name)}</option>`).join('')}</select>
            <input type="text" class="action-value-text" placeholder="value" hidden>
            <button type="button" class="btn btn-danger btn-sm" data-remove>&times;</button>
        `;
        const typeSelect = div.querySelector('.action-type');
        const categorySelect = div.querySelector('.action-value-category');
        const projectSelect = div.querySelector('.action-value-project');
        const textInput = div.querySelector('.action-value-text');
        function syncVisibility() {
            const isCategory = typeSelect.value === 'setCategory';
            const isProject = typeSelect.value === 'setProject';
            categorySelect.hidden = !isCategory;
            projectSelect.hidden = !isProject;
            textInput.hidden = isCategory || isProject;
            // A tag name is at most 40 characters, as on the Tags page (the server refuses a longer one).
            textInput.placeholder = typeSelect.value === 'addTag' ? 'tag name' : 'value';
            if (typeSelect.value === 'addTag') textInput.maxLength = 40;
            else textInput.removeAttribute('maxlength');
        }
        typeSelect.addEventListener('change', syncVisibility);
        if (type) typeSelect.value = type;
        syncVisibility();
        if (value !== undefined) {
            if (typeSelect.value === 'setCategory') categorySelect.value = value;
            else if (typeSelect.value === 'setProject') projectSelect.value = value;
            else textInput.value = value;
        }
        div.querySelector('[data-remove]').addEventListener('click', () => div.remove());
        return div;
    }

    document.getElementById('add-condition-btn').addEventListener('click', () => {
        document.getElementById('conditions-list').appendChild(conditionRow());
    });
    document.getElementById('add-action-btn').addEventListener('click', () => {
        document.getElementById('actions-list').appendChild(actionRow());
    });

    function resetForm() {
        editingId = null;
        document.getElementById('rule-form-title').textContent = 'New rule';
        document.getElementById('rule-name').value = '';
        document.getElementById('rule-priority').value = '0';
        document.getElementById('rule-stop').checked = false;
        document.getElementById('conditions-list').innerHTML = '';
        document.getElementById('actions-list').innerHTML = '';
    }

    function startEdit(rule) {
        editingId = rule.id;
        document.getElementById('rule-form-title').textContent = `Edit ${rule.name}`;
        document.getElementById('rule-name').value = rule.name;
        document.getElementById('rule-priority').value = rule.priority;
        document.getElementById('rule-stop').checked = !!rule.stopProcessing;
        const conditionsList = document.getElementById('conditions-list');
        const actionsList = document.getElementById('actions-list');
        conditionsList.innerHTML = '';
        actionsList.innerHTML = '';
        rule.conditions.forEach((c) => conditionsList.appendChild(conditionRow(c.field, c.operator, c.value)));
        rule.actions.forEach((a) => actionsList.appendChild(actionRow(a.type, a.value)));
        newForm.hidden = false;
        newForm.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    document.getElementById('new-rule-btn').addEventListener('click', () => {
        if (!newForm.hidden && !editingId) { newForm.hidden = true; return; }
        resetForm();
        newForm.hidden = false;
    });
    document.getElementById('cancel-rule-btn').addEventListener('click', () => {
        resetForm();
        newForm.hidden = true;
    });

    function readConditions() {
        return [...document.querySelectorAll('#conditions-list .split-row')].map(row => ({
            field: row.querySelector('.cond-field').value,
            operator: row.querySelector('.cond-operator').value,
            value: row.querySelector('.cond-value').value
        })).filter(c => c.value !== '');
    }

    function readActions() {
        return [...document.querySelectorAll('#actions-list .split-row')].map(row => {
            const type = row.querySelector('.action-type').value;
            const value = type === 'setCategory' ? row.querySelector('.action-value-category').value
                : type === 'setProject' ? row.querySelector('.action-value-project').value
                : row.querySelector('.action-value-text').value;
            return { type, value };
        }).filter(a => a.value);
    }

    function describeConditions(conditions) {
        return conditions.map(c => `${c.field} ${c.operator} "${c.value}"`).join(' AND ');
    }
    function describeActions(actions) {
        return actions.map(a => {
            if (a.type === 'setCategory') {
                const cat = categories.find(c => c.id === a.value);
                return `set category → ${cat ? cat.name : a.value}`;
            }
            if (a.type === 'setProject') {
                const project = projects.find(p => p.id === a.value);
                return `set project → ${project ? project.name : a.value}`;
            }
            if (a.type === 'renamePayee') return `rename payee → "${a.value}"`;
            return `add tag "${a.value}"`;
        }).join(', ');
    }

    function row(rule) {
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td>${rule.priority}</td>
            <td>${BWEscape.html(rule.name)}</td>
            <td class="wrap">${BWEscape.html(describeConditions(rule.conditions))}</td>
            <td class="wrap">${BWEscape.html(describeActions(rule.actions))}</td>
            <td><input type="checkbox" data-active-toggle ${rule.active ? 'checked' : ''}></td>
            <td class="row-actions">
                <button type="button" class="btn btn-secondary btn-sm" data-run title="Preview what this rule alone would change on the account chosen under Run rules now">Run</button>
                <button type="button" class="btn btn-secondary btn-sm" data-edit>Edit</button>
                <button type="button" class="btn btn-danger btn-sm" data-delete>Delete</button>
            </td>
        `;
        tr.querySelector('[data-active-toggle]').addEventListener('change', async (e) => {
            try {
                await window.BWApi.apiFetch(`/api/rules/${rule.id}${forQuery()}`, { method: 'PUT', body: { active: e.target.checked } });
            } catch (err) {
                e.target.checked = !e.target.checked;
                showError(err);
            }
        });
        tr.querySelector('[data-run]').addEventListener('click', () => runRules(rule.id));
        tr.querySelector('[data-edit]').addEventListener('click', () => startEdit(rule));
        tr.querySelector('[data-delete]').addEventListener('click', async () => {
            if (!confirm(`Delete rule "${rule.name}"?`)) return;
            try {
                await window.BWApi.apiFetch(`/api/rules/${rule.id}${forQuery()}`, { method: 'DELETE' });
                load();
            } catch (err) {
                showError(err);
            }
        });
        return tr;
    }

    // Matches against the same describeConditions()/describeActions() text
    // the table cells themselves show, so what you type lines up with what
    // you're reading.
    function matchesFilters(rule) {
        const f = filterState;
        if (f.priority && !String(rule.priority).includes(f.priority)) return false;
        if (f.name && !rule.name.toLowerCase().includes(f.name)) return false;
        if (f.conditions && !describeConditions(rule.conditions).toLowerCase().includes(f.conditions)) return false;
        if (f.actions && !describeActions(rule.actions).toLowerCase().includes(f.actions)) return false;
        return true;
    }

    function renderRulesTable() {
        tbody.innerHTML = '';
        if (currentRules.length === 0) {
            tbody.innerHTML = '<tr><td colspan="6" class="empty-state">No rules yet.</td></tr>';
            return;
        }
        const filtered = currentRules.filter(matchesFilters);
        if (filtered.length === 0) {
            tbody.innerHTML = '<tr><td colspan="6" class="empty-state">No rules match your filters.</td></tr>';
            return;
        }
        filtered.forEach(r => tbody.appendChild(row(r)));
    }

    // ── Run rules now — hands off to the account's register, which owns the
    // preview/confirm popup (register.js's Apply rules), via ?applyRules=1.
    // Only your own accounts: shared ones need write access checked per
    // account, which the register's button already handles.
    const runAccountSelect = document.getElementById('run-rules-account');
    const runRulesBtn = document.getElementById('run-rules-btn');
    async function loadRunRulesAccounts() {
        try {
            const { accounts } = await window.BWApi.apiFetch('/api/accounts');
            const eligible = accounts.filter(a => !a.closed && !['home', 'vehicle'].includes(a.type) && (!a.role || a.role === 'owner' || a.role === 'readwrite'));
            runAccountSelect.innerHTML = eligible.map(a => `<option value="${a.id}">${a.name.replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]))}</option>`).join('');
            runRulesBtn.disabled = eligible.length === 0;
        } catch (err) {
            showError(err);
        }
    }
    // ruleId omitted = every active rule; given = just that rule.
    function runRules(ruleId) {
        if (!runAccountSelect.value) {
            showError(new Error('Pick an account under "Run rules now" first'));
            return;
        }
        window.location.href = `/accounts/${runAccountSelect.value}?applyRules=1` + (ruleId ? `&rule=${ruleId}` : '');
    }
    runRulesBtn.addEventListener('click', () => runRules(null));
    loadRunRulesAccounts();

    async function load() {
        try {
            const [rulesRes, categoriesRes] = await Promise.all([
                window.BWApi.apiFetch(`/api/rules${forQuery()}`),
                window.BWApi.apiFetch(`/api/categories${forQuery()}`)
            ]);
            categories = categoriesRes.categories;
            if (businessEnabled) projects = (await window.BWApi.apiFetch(`/api/projects${forQuery()}${forQuery() ? '&' : '?'}includeArchived=true`)).projects;
            currentRules = rulesRes.rules.sort((a, b) => a.priority - b.priority);
            renderRulesTable();
        } catch (err) {
            showError(err);
        }
    }

    // ── Live filter row — narrows #rules-tbody as you type, no re-fetch.
    const RULE_FILTER_FIELDS = ['priority', 'name', 'conditions', 'actions'];
    RULE_FILTER_FIELDS.forEach((field) => {
        document.getElementById(`rule-filter-${field}`).addEventListener('input', (e) => {
            filterState[field] = e.target.value.trim().toLowerCase();
            renderRulesTable();
        });
    });
    document.getElementById('rule-filter-clear-btn').addEventListener('click', () => {
        RULE_FILTER_FIELDS.forEach((field) => {
            filterState[field] = '';
            document.getElementById(`rule-filter-${field}`).value = '';
        });
        renderRulesTable();
    });

    document.getElementById('save-rule-btn').addEventListener('click', async () => {
        const name = document.getElementById('rule-name').value.trim();
        if (!name) return showError(new Error('Name is required'));
        const body = {
            name,
            priority: Number(document.getElementById('rule-priority').value) || 0,
            stopProcessing: document.getElementById('rule-stop').checked,
            conditions: readConditions(),
            actions: readActions()
        };
        try {
            if (editingId) {
                await window.BWApi.apiFetch(`/api/rules/${editingId}${forQuery()}`, { method: 'PUT', body });
            } else {
                await window.BWApi.apiFetch(`/api/rules${forQuery()}`, { method: 'POST', body });
            }
            resetForm();
            newForm.hidden = true;
            load();
        } catch (err) {
            showError(err);
        }
    });

    (async function init() {
        ownerSwitcher = await window.BWOwnerSwitcher.init(() => {
            resetForm();
            newForm.hidden = true;
            load();
        });
        load();
    })();
})();
