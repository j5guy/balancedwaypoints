(function () {
    const accountsBody = document.getElementById('accounts-tbody');
    if (!accountsBody) return;
    const errorBox = document.getElementById('setup-error');
    const entitiesBody = document.getElementById('entities-tbody');
    const taxBody = document.getElementById('tax-lines-tbody');

    // Starting points only: shown as autocomplete suggestions, never enforced.
    const BUSINESS_TAX_LINES = [
        'Sch C line 8 - Advertising', 'Sch C line 9 - Car and truck expenses', 'Sch C line 11 - Contract labor',
        'Sch C line 15 - Insurance', 'Sch C line 16 - Interest', 'Sch C line 17 - Legal and professional services',
        'Sch C line 18 - Office expense', 'Sch C line 22 - Supplies', 'Sch C line 23 - Taxes and licenses',
        'Sch C line 24 - Travel and meals', 'Sch C line 25 - Utilities', 'Sch C line 27a - Other expenses',
        'Sch C line 1 - Gross receipts'
    ];
    const RENTAL_TAX_LINES = [
        'Sch E line 3 - Rents received', 'Sch E line 5 - Advertising', 'Sch E line 6 - Auto and travel',
        'Sch E line 7 - Cleaning and maintenance', 'Sch E line 8 - Commissions', 'Sch E line 9 - Insurance',
        'Sch E line 10 - Legal and professional fees', 'Sch E line 11 - Management fees', 'Sch E line 12 - Mortgage interest',
        'Sch E line 14 - Repairs', 'Sch E line 15 - Supplies', 'Sch E line 16 - Taxes', 'Sch E line 17 - Utilities',
        'Sch E line 19 - Other'
    ];

    let entities = [];

    function showError(err) {
        errorBox.textContent = (err && err.message) || 'Something went wrong';
        errorBox.hidden = false;
    }
    function clearError() { errorBox.hidden = true; }

    function fillDatalist(id, values) {
        const list = document.getElementById(id);
        list.innerHTML = '';
        values.forEach((v) => {
            const option = document.createElement('option');
            option.value = v;
            list.appendChild(option);
        });
    }

    function button(label, className, onClick) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `btn ${className} btn-sm`;
        b.textContent = label;
        b.addEventListener('click', onClick);
        return b;
    }

    function kindLabel(kind) {
        return kind === 'rental' ? 'Rental property' : 'Business';
    }

    function renderEntities() {
        entitiesBody.innerHTML = '';
        if (!entities.length) {
            const tr = document.createElement('tr');
            const td = document.createElement('td');
            td.colSpan = 4;
            td.className = 'muted';
            td.textContent = 'No entities yet. Add one above.';
            tr.appendChild(td);
            entitiesBody.appendChild(tr);
            return;
        }
        entities.forEach((entity) => {
            const tr = document.createElement('tr');
            const nameTd = document.createElement('td');
            nameTd.textContent = entity.name;
            const kindTd = document.createElement('td');
            kindTd.textContent = kindLabel(entity.kind);
            const statusTd = document.createElement('td');
            statusTd.textContent = entity.archived ? 'Archived' : 'Active';
            const actionsTd = document.createElement('td');
            actionsTd.append(
                button('Rename', 'btn-secondary', async () => {
                    const name = prompt('New name:', entity.name);
                    if (!name || !name.trim() || name.trim() === entity.name) return;
                    await save(entity.id, { name: name.trim() });
                }),
                ' ',
                button(entity.archived ? 'Unarchive' : 'Archive', 'btn-secondary', () => save(entity.id, { archived: !entity.archived })),
                ' ',
                button('Delete', 'btn-danger', async () => {
                    if (!confirm(`Delete "${entity.name}"? Its accounts become personal again; no transactions are removed.`)) return;
                    clearError();
                    try {
                        await window.BWApi.apiFetch(`/api/entities/${entity.id}`, { method: 'DELETE' });
                        await load();
                    } catch (err) { showError(err); }
                })
            );
            tr.append(nameTd, kindTd, statusTd, actionsTd);
            entitiesBody.appendChild(tr);
        });
    }

    async function save(id, body) {
        clearError();
        try {
            await window.BWApi.apiFetch(`/api/entities/${id}`, { method: 'PUT', body });
            await load();
        } catch (err) { showError(err); }
    }

    function renderAccounts(accounts) {
        accountsBody.innerHTML = '';
        if (!accounts.length) {
            const tr = document.createElement('tr');
            const td = document.createElement('td');
            td.colSpan = 2;
            td.className = 'muted';
            td.textContent = 'You have no accounts yet.';
            tr.appendChild(td);
            accountsBody.appendChild(tr);
            return;
        }
        accounts.forEach((account) => {
            const tr = document.createElement('tr');
            const nameTd = document.createElement('td');
            nameTd.textContent = account.name;
            const selectTd = document.createElement('td');
            const select = document.createElement('select');
            const none = document.createElement('option');
            none.value = '';
            none.textContent = 'Personal';
            select.appendChild(none);
            entities.filter((e) => !e.archived || e.id === account.entity).forEach((e) => {
                const option = document.createElement('option');
                option.value = e.id;
                option.textContent = `${e.name} (${kindLabel(e.kind).toLowerCase()})`;
                select.appendChild(option);
            });
            select.value = account.entity || '';
            select.addEventListener('change', async () => {
                clearError();
                const previous = account.entity || '';
                try {
                    await window.BWApi.apiFetch(`/api/accounts/${account.id}`, { method: 'PUT', body: { entity: select.value || null } });
                    account.entity = select.value || null;
                } catch (err) {
                    select.value = previous;
                    showError(err);
                }
            });
            selectTd.appendChild(select);
            tr.append(nameTd, selectTd);
            accountsBody.appendChild(tr);
        });
    }

    function taxInput(category, field, listId, placeholder) {
        const td = document.createElement('td');
        const input = document.createElement('input');
        input.type = 'text';
        input.maxLength = 80;
        input.setAttribute('list', listId);
        input.value = category[field] || '';
        input.placeholder = placeholder;
        input.addEventListener('change', async () => {
            clearError();
            try {
                await window.BWApi.apiFetch(`/api/categories/${category.id}`, { method: 'PUT', body: { [field]: input.value } });
            } catch (err) {
                showError(err);
            }
        });
        td.appendChild(input);
        return td;
    }

    function renderTaxLines(categories, groupNames) {
        taxBody.innerHTML = '';
        categories.forEach((category) => {
            const tr = document.createElement('tr');
            const nameTd = document.createElement('td');
            nameTd.textContent = category.name;
            const groupTd = document.createElement('td');
            groupTd.textContent = groupNames.get(String(category.group)) || '';
            tr.append(
                nameTd,
                groupTd,
                taxInput(category, 'taxLine', 'business-tax-line-options', 'Business line'),
                taxInput(category, 'taxLineRental', 'rental-tax-line-options', 'Rental line')
            );
            taxBody.appendChild(tr);
        });
    }

    async function load() {
        try {
            const [{ entities: loadedEntities }, { accounts }, { categories }, { categoryGroups }] = await Promise.all([
                window.BWApi.apiFetch('/api/entities'),
                window.BWApi.apiFetch('/api/accounts'),
                window.BWApi.apiFetch('/api/categories'),
                window.BWApi.apiFetch('/api/category-groups')
            ]);
            entities = loadedEntities;
            renderEntities();
            renderAccounts(accounts);
            renderTaxLines(categories, new Map(categoryGroups.map((g) => [String(g.id), g.name])));
        } catch (err) {
            showError(err);
        }
    }

    document.getElementById('add-entity-btn').addEventListener('click', async () => {
        clearError();
        const nameInput = document.getElementById('entity-name');
        const name = nameInput.value.trim();
        if (!name) return showError(new Error('Enter a name'));
        try {
            await window.BWApi.apiFetch('/api/entities', { method: 'POST', body: { name, kind: document.getElementById('entity-kind').value } });
            nameInput.value = '';
            await load();
        } catch (err) {
            showError(err);
        }
    });

    fillDatalist('business-tax-line-options', BUSINESS_TAX_LINES);
    fillDatalist('rental-tax-line-options', RENTAL_TAX_LINES);
    load();
})();
