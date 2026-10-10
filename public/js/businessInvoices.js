(function () {
    const tbody = document.getElementById('invoices-tbody');
    if (!tbody) return;
    const errorBox = document.getElementById('invoices-error');
    const entitySelect = document.getElementById('invoice-filter-entity');
    const statusSelect = document.getElementById('invoice-filter-status');
    const summary = document.getElementById('invoice-summary');
    const money = window.BWMoney.formatCents;

    const STATUS_LABELS = { draft: 'Draft', sent: 'Sent', partial: 'Partly paid', overdue: 'Overdue', paid: 'Paid', void: 'Void' };
    const day = (d) => (d ? String(d).slice(0, 10) : '');

    function showError(err) {
        errorBox.textContent = (err && err.message) || 'Something went wrong';
        errorBox.hidden = false;
    }

    function cell(text, className) {
        const td = document.createElement('td');
        td.textContent = text;
        if (className) td.className = className;
        return td;
    }

    function render(invoices) {
        tbody.innerHTML = '';
        if (!invoices.length) {
            const tr = document.createElement('tr');
            const td = cell('No invoices.', 'muted');
            td.colSpan = 7;
            tr.appendChild(td);
            tbody.appendChild(tr);
        }
        invoices.forEach((inv) => {
            const tr = document.createElement('tr');
            const numberTd = document.createElement('td');
            const link = document.createElement('a');
            link.href = `/business/invoices/${inv.id}`;
            link.textContent = inv.number;
            numberTd.appendChild(link);
            const open = inv.status !== 'void' && inv.status !== 'draft';
            tr.append(
                numberTd,
                cell(inv.customer ? inv.customer.name : ''),
                cell(day(inv.issueDate)),
                cell(day(inv.dueDate)),
                cell(STATUS_LABELS[inv.status] || inv.status),
                cell(money(inv.totalCents), 'num'),
                cell(open ? money(inv.balanceCents) : '', 'num')
            );
            tbody.appendChild(tr);
        });

        // What's still owed on invoices that have actually gone out, split out
        // so overdue stands apart.
        const outstanding = invoices.filter((i) => ['sent', 'partial', 'overdue'].includes(i.status));
        const owed = outstanding.reduce((s, i) => s + i.balanceCents, 0);
        const overdue = invoices.filter((i) => i.status === 'overdue').reduce((s, i) => s + i.balanceCents, 0);
        summary.textContent = outstanding.length
            ? `Outstanding: ${money(owed)} across ${outstanding.length} invoice${outstanding.length === 1 ? '' : 's'}${overdue ? `, of which ${money(overdue)} is overdue` : ''}.`
            : '';
    }

    async function load() {
        errorBox.hidden = true;
        const params = new URLSearchParams();
        if (entitySelect.value) params.set('entity', entitySelect.value);
        if (statusSelect.value) params.set('status', statusSelect.value);
        try {
            const { invoices } = await window.BWApi.apiFetch(`/api/invoices?${params}`);
            render(invoices);
        } catch (err) {
            showError(err);
        }
    }

    async function init() {
        try {
            const { entities } = await window.BWApi.apiFetch('/api/entities');
            entities.forEach((e) => {
                const option = document.createElement('option');
                option.value = e.id;
                option.textContent = e.name;
                entitySelect.appendChild(option);
            });
        } catch (err) {
            showError(err);
        }
        entitySelect.addEventListener('change', load);
        statusSelect.addEventListener('change', load);
        load();
    }

    init();
})();
