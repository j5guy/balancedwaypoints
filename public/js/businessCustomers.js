(function () {
    const tbody = document.getElementById('customers-tbody');
    if (!tbody) return;
    const errorBox = document.getElementById('customers-error');
    const form = document.getElementById('customer-form');
    const FIELDS = ['name', 'email', 'phone', 'address', 'notes'];
    let editingId = null;

    function showError(err) {
        errorBox.textContent = (err && err.message) || 'Something went wrong';
        errorBox.hidden = false;
    }
    function clearError() { errorBox.hidden = true; }
    const input = (field) => document.getElementById(`customer-${field}`);

    function openForm(customer) {
        editingId = customer ? customer.id : null;
        FIELDS.forEach((f) => { input(f).value = customer ? (customer[f] || '') : ''; });
        form.hidden = false;
        input('name').focus();
    }
    function closeForm() {
        editingId = null;
        form.hidden = true;
    }

    function button(label, className, onClick) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `btn ${className} btn-sm`;
        b.textContent = label;
        b.addEventListener('click', onClick);
        return b;
    }
    function cell(text) {
        const td = document.createElement('td');
        td.textContent = text;
        return td;
    }

    function render(customers) {
        tbody.innerHTML = '';
        if (!customers.length) {
            const tr = document.createElement('tr');
            const td = cell('No customers yet.');
            td.colSpan = 5;
            td.className = 'muted';
            tr.appendChild(td);
            tbody.appendChild(tr);
            return;
        }
        customers.forEach((customer) => {
            const tr = document.createElement('tr');
            const actions = document.createElement('td');
            actions.append(
                button('Edit', 'btn-secondary', () => openForm(customer)),
                ' ',
                button(customer.archived ? 'Unarchive' : 'Archive', 'btn-secondary', async () => {
                    clearError();
                    try {
                        await window.BWApi.apiFetch(`/api/customers/${customer.id}`, { method: 'PUT', body: { archived: !customer.archived } });
                        await load();
                    } catch (err) { showError(err); }
                }),
                ' ',
                button('Delete', 'btn-danger', async () => {
                    if (!confirm(`Delete "${customer.name}"?`)) return;
                    clearError();
                    try {
                        await window.BWApi.apiFetch(`/api/customers/${customer.id}`, { method: 'DELETE' });
                        await load();
                    } catch (err) { showError(err); }
                })
            );
            tr.append(cell(customer.name), cell(customer.email), cell(customer.phone), cell(customer.archived ? 'Archived' : 'Active'), actions);
            tbody.appendChild(tr);
        });
    }

    async function load() {
        try {
            const { customers } = await window.BWApi.apiFetch('/api/customers');
            render(customers);
        } catch (err) {
            showError(err);
        }
    }

    document.getElementById('new-customer-btn').addEventListener('click', () => openForm(null));
    document.getElementById('cancel-customer-btn').addEventListener('click', closeForm);
    document.getElementById('save-customer-btn').addEventListener('click', async () => {
        clearError();
        const body = {};
        FIELDS.forEach((f) => { body[f] = input(f).value.trim(); });
        if (!body.name) return showError(new Error('Enter a name'));
        try {
            if (editingId) {
                await window.BWApi.apiFetch(`/api/customers/${editingId}`, { method: 'PUT', body });
            } else {
                await window.BWApi.apiFetch('/api/customers', { method: 'POST', body });
            }
            closeForm();
            await load();
        } catch (err) {
            showError(err);
        }
    });

    load();
})();
