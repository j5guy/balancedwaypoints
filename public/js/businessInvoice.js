(function () {
    const page = document.querySelector('.page-business-invoice');
    if (!page) return;
    const invoiceId = page.dataset.invoiceId || '';
    const errorBox = document.getElementById('invoice-error');
    const successBox = document.getElementById('invoice-success');
    const money = window.BWMoney.formatCents;
    const day = (d) => (d ? String(d).slice(0, 10) : '');
    const $ = (id) => document.getElementById(id);

    const STATUS_LABELS = { draft: 'Draft', sent: 'Sent', partial: 'Partly paid', overdue: 'Overdue', paid: 'Paid', void: 'Void' };

    let invoice = null; // null while creating a new one
    let customers = [];
    let entities = [];
    let categories = [];
    let projects = [];
    // Editable line state, kept in the DOM rows; this only remembers what the
    // rows are initialised from.
    let lines = [];

    function showError(err) {
        successBox.hidden = true;
        errorBox.textContent = (err && err.message) || 'Something went wrong';
        errorBox.hidden = false;
    }
    function showSuccess(message) {
        errorBox.hidden = true;
        successBox.textContent = message;
        successBox.hidden = false;
    }
    function clearMessages() {
        errorBox.hidden = true;
        successBox.hidden = true;
    }

    const hasPayments = () => !!(invoice && invoice.payments.length);

    function option(value, label) {
        const o = document.createElement('option');
        o.value = value;
        o.textContent = label;
        return o;
    }

    function fillSelect(select, items, { blank, selected, labelOf = (i) => i.name }) {
        select.innerHTML = '';
        if (blank !== undefined) select.appendChild(option('', blank));
        items.forEach((item) => select.appendChild(option(item.id, labelOf(item))));
        select.value = selected || '';
    }

    // ── Lines ──────────────────────────────────────────────────────
    function lineTotalCents(row) {
        const qty = Number(row.querySelector('.line-qty').value);
        const price = window.BWMoney.toCents(row.querySelector('.line-price').value || 0);
        return Number.isFinite(qty) ? Math.round(qty * price) : 0;
    }

    function updateTotals() {
        let total = 0;
        document.querySelectorAll('#inv-lines tr').forEach((row) => {
            const cents = lineTotalCents(row);
            row.querySelector('.line-amount').textContent = money(cents);
            total += cents;
        });
        $('inv-totals').textContent = `Total ${money(total)}`;
    }

    function addLine(line) {
        const tr = document.createElement('tr');
        const cellOf = (el, className) => {
            const td = document.createElement('td');
            if (className) td.className = className;
            td.appendChild(el);
            return td;
        };

        const desc = document.createElement('input');
        desc.type = 'text';
        desc.className = 'line-desc';
        desc.maxLength = 200;
        desc.value = line ? line.description : '';

        const qty = document.createElement('input');
        qty.type = 'number';
        qty.className = 'line-qty';
        qty.step = 'any';
        qty.min = '0';
        qty.value = line ? line.quantity : 1;

        const price = document.createElement('input');
        price.type = 'number';
        price.className = 'line-price';
        price.step = '0.01';
        price.value = line ? (line.unitPriceCents / 100).toFixed(2) : '';

        const category = document.createElement('select');
        category.className = 'line-category';
        fillSelect(category, categories, { blank: '(none)', selected: line && line.category ? line.category.id : '' });

        const project = document.createElement('select');
        project.className = 'line-project';
        fillSelect(project, projects.filter((p) => !p.archived || (line && line.project && line.project.id === p.id)), {
            blank: '(none)',
            selected: line && line.project ? line.project.id : ''
        });

        const amount = document.createElement('span');
        amount.className = 'line-amount';

        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'btn btn-danger btn-sm';
        remove.textContent = '×';
        remove.addEventListener('click', () => {
            tr.remove();
            updateTotals();
        });

        [qty, price].forEach((el) => el.addEventListener('input', updateTotals));
        tr.append(cellOf(desc), cellOf(qty), cellOf(price), cellOf(category), cellOf(project), cellOf(amount, 'num'), cellOf(remove));
        $('inv-lines').appendChild(tr);
        updateTotals();
    }

    function renderLines() {
        $('inv-lines').innerHTML = '';
        (lines.length ? lines : [null]).forEach(addLine);
    }

    function readLines() {
        return [...document.querySelectorAll('#inv-lines tr')].map((row) => ({
            description: row.querySelector('.line-desc').value.trim(),
            quantity: Number(row.querySelector('.line-qty').value),
            unitPriceCents: window.BWMoney.toCents(row.querySelector('.line-price').value || 0),
            category: row.querySelector('.line-category').value || null,
            project: row.querySelector('.line-project').value || null
        }));
    }

    // ── Page state ─────────────────────────────────────────────────
    function setLocked(locked) {
        $('inv-lines-locked').hidden = !locked;
        document.querySelectorAll('#inv-lines input, #inv-lines select, #inv-lines button').forEach((el) => { el.disabled = locked; });
        $('inv-add-line-btn').disabled = locked;
        $('inv-customer').disabled = locked;
        $('inv-entity').disabled = locked;
    }

    function applyInvoice() {
        const stored = invoice ? invoice.storedStatus : 'new';
        const isVoid = stored === 'void';

        $('invoice-heading').textContent = invoice ? `Invoice ${invoice.number}` : 'New invoice';
        const badge = $('invoice-status-badge');
        badge.textContent = invoice ? (STATUS_LABELS[invoice.status] || invoice.status) : '';
        badge.hidden = !invoice;

        fillSelect($('inv-customer'), customers.filter((c) => !c.archived || (invoice && invoice.customer && invoice.customer.id === c.id)), {
            blank: '(choose)', selected: invoice && invoice.customer ? invoice.customer.id : ''
        });
        fillSelect($('inv-entity'), entities.filter((e) => !e.archived || (invoice && invoice.entity && invoice.entity.id === e.id)), {
            blank: 'None', selected: invoice && invoice.entity ? invoice.entity.id : ''
        });
        $('inv-number').value = invoice ? invoice.number : $('inv-number').value;
        $('inv-issue').value = invoice ? day(invoice.issueDate) : (day(invoice) || window.BWDate.todayDateInputValue());
        $('inv-due').value = invoice ? day(invoice.dueDate) : '';
        $('inv-notes').value = invoice ? invoice.notes : '';

        lines = invoice ? invoice.lines : [];
        renderLines();
        setLocked(isVoid || hasPayments());
        [$('inv-number'), $('inv-issue'), $('inv-due'), $('inv-notes')].forEach((el) => { el.disabled = isVoid; });

        $('inv-save-btn').hidden = isVoid;
        $('inv-send-btn').hidden = stored !== 'draft';
        $('inv-email-btn').hidden = !(stored === 'draft' || stored === 'sent');
        $('inv-email-btn').textContent = stored === 'draft' ? 'Send by email' : 'Email to customer again';
        $('inv-print-link').hidden = !invoice;
        if (invoice) $('inv-print-link').href = `/business/invoices/${invoice.id}/print`;
        $('inv-duplicate-btn').hidden = !invoice;
        $('inv-void-btn').hidden = !(stored === 'sent' && !hasPayments());
        $('inv-delete-btn').hidden = !(invoice && stored !== 'sent' && !hasPayments());

        renderPayments();
    }

    // ── Payments ───────────────────────────────────────────────────
    function renderPayments() {
        const section = $('inv-payments-section');
        const show = invoice && (invoice.storedStatus === 'sent' || invoice.payments.length);
        section.hidden = !show;
        if (!show) return;

        const tbody = $('inv-payments');
        tbody.innerHTML = '';
        if (!invoice.payments.length) {
            const tr = document.createElement('tr');
            const td = document.createElement('td');
            td.colSpan = 5;
            td.className = 'muted';
            td.textContent = 'No payments yet.';
            tr.appendChild(td);
            tbody.appendChild(tr);
        }
        invoice.payments.forEach((p) => {
            const tr = document.createElement('tr');
            const text = (value, className) => {
                const td = document.createElement('td');
                td.textContent = value;
                if (className) td.className = className;
                return td;
            };
            let matched = 'Not matched';
            if (p.transaction) matched = `${day(p.transaction.date)}, ${money(p.transaction.amountCents)}`;
            else if (p.transactionRemoved) matched = 'Deposit was deleted';
            const actions = document.createElement('td');
            if (invoice.storedStatus !== 'void') {
                const remove = document.createElement('button');
                remove.type = 'button';
                remove.className = 'btn btn-danger btn-sm';
                remove.textContent = 'Remove';
                remove.addEventListener('click', async () => {
                    if (!confirm('Remove this payment from the invoice? Any matched register deposit is not changed.')) return;
                    clearMessages();
                    try {
                        invoice = await window.BWApi.apiFetch(`/api/invoices/${invoice.id}/payments/${p.id}`, { method: 'DELETE' });
                        applyInvoice();
                        await loadCandidates();
                    } catch (err) { showError(err); }
                });
                actions.appendChild(remove);
            }
            tr.append(text(day(p.date)), text(p.method), text(matched), text(money(p.amountCents), 'num'), actions);
            tbody.appendChild(tr);
        });
        $('inv-balance').textContent = `Paid ${money(invoice.paidCents)}  ·  Balance due ${money(invoice.balanceCents)}`;

        const canRecord = invoice.storedStatus === 'sent' && invoice.balanceCents > 0;
        $('inv-payment-form').hidden = !canRecord;
        if (canRecord) {
            $('pay-date').value = $('pay-date').value || window.BWDate.todayDateInputValue();
            $('pay-amount').value = (invoice.balanceCents / 100).toFixed(2);
        }
    }

    let candidates = [];
    async function loadCandidates() {
        const select = $('pay-deposit');
        select.innerHTML = '';
        select.appendChild(option('', 'No match (record on this invoice only)'));
        candidates = [];
        if (!invoice || invoice.storedStatus !== 'sent' || invoice.balanceCents <= 0) return;
        try {
            ({ candidates } = await window.BWApi.apiFetch(`/api/invoices/${invoice.id}/payment-candidates`));
            candidates.forEach((c) => {
                const label = `${day(c.date)}  ${c.payee || '(no payee)'}  ${c.account}  ${money(c.remainingCents)}`;
                select.appendChild(option(c.id, label));
            });
        } catch (err) {
            showError(err);
        }
    }

    $('pay-deposit').addEventListener('change', () => {
        const picked = candidates.find((c) => String(c.id) === $('pay-deposit').value);
        if (!picked) return;
        $('pay-date').value = day(picked.date);
        $('pay-amount').value = (Math.min(picked.remainingCents, invoice.balanceCents) / 100).toFixed(2);
    });

    $('pay-save-btn').addEventListener('click', async () => {
        clearMessages();
        try {
            invoice = await window.BWApi.apiFetch(`/api/invoices/${invoice.id}/payments`, {
                method: 'POST',
                body: {
                    date: $('pay-date').value,
                    amountCents: window.BWMoney.toCents($('pay-amount').value || 0),
                    method: $('pay-method').value,
                    transaction: $('pay-deposit').value || undefined
                }
            });
            applyInvoice();
            await loadCandidates();
            showSuccess('Payment recorded.');
        } catch (err) {
            showError(err);
        }
    });

    // ── Save and actions ───────────────────────────────────────────
    function buildBody() {
        const body = {
            number: $('inv-number').value.trim() || undefined,
            issueDate: $('inv-issue').value,
            dueDate: $('inv-due').value || null,
            notes: $('inv-notes').value
        };
        // With payments recorded the server refuses changes to these, so don't
        // send them.
        if (!hasPayments()) {
            body.customer = $('inv-customer').value;
            body.entity = $('inv-entity').value || null;
            body.lines = readLines();
        }
        return body;
    }

    async function save() {
        const body = buildBody();
        if (invoice) {
            invoice = await window.BWApi.apiFetch(`/api/invoices/${invoice.id}`, { method: 'PUT', body });
        } else {
            invoice = await window.BWApi.apiFetch('/api/invoices', { method: 'POST', body });
            window.history.replaceState(null, '', `/business/invoices/${invoice.id}`);
        }
        applyInvoice();
        return invoice;
    }

    $('inv-save-btn').addEventListener('click', async () => {
        clearMessages();
        try {
            await save();
            await loadCandidates();
            showSuccess('Saved.');
        } catch (err) { showError(err); }
    });

    async function sendInvoice(email) {
        clearMessages();
        try {
            if (!invoice || invoice.storedStatus !== 'void') await save();
            const result = await window.BWApi.apiFetch(`/api/invoices/${invoice.id}/send`, { method: 'POST', body: { email } });
            invoice = result.invoice;
            applyInvoice();
            await loadCandidates();
            if (email && result.emailed) showSuccess('Sent, and emailed to the customer.');
            else if (email) showError(new Error(`Marked as sent, but not emailed. ${result.emailError || ''}`));
            else showSuccess('Marked as sent.');
        } catch (err) { showError(err); }
    }

    $('inv-send-btn').addEventListener('click', () => sendInvoice(false));
    $('inv-email-btn').addEventListener('click', () => sendInvoice(true));

    $('inv-void-btn').addEventListener('click', async () => {
        if (!confirm('Void this invoice? It stays on record but no longer counts as owed.')) return;
        clearMessages();
        try {
            invoice = await window.BWApi.apiFetch(`/api/invoices/${invoice.id}/void`, { method: 'POST' });
            applyInvoice();
        } catch (err) { showError(err); }
    });

    $('inv-delete-btn').addEventListener('click', async () => {
        if (!confirm('Delete this invoice permanently?')) return;
        clearMessages();
        try {
            await window.BWApi.apiFetch(`/api/invoices/${invoice.id}`, { method: 'DELETE' });
            window.location.href = '/business/invoices';
        } catch (err) { showError(err); }
    });

    $('inv-duplicate-btn').addEventListener('click', async () => {
        clearMessages();
        try {
            const copy = await window.BWApi.apiFetch(`/api/invoices/${invoice.id}/duplicate`, { method: 'POST' });
            window.location.href = `/business/invoices/${copy.id}`;
        } catch (err) { showError(err); }
    });

    $('inv-add-line-btn').addEventListener('click', () => addLine(null));

    async function init() {
        try {
            const requests = [
                window.BWApi.apiFetch('/api/customers'),
                window.BWApi.apiFetch('/api/entities'),
                window.BWApi.apiFetch('/api/categories'),
                window.BWApi.apiFetch('/api/projects?includeArchived=true')
            ];
            if (invoiceId) requests.push(window.BWApi.apiFetch(`/api/invoices/${invoiceId}`));
            const results = await Promise.all(requests);
            customers = results[0].customers;
            entities = results[1].entities;
            categories = results[2].categories;
            projects = results[3].projects;
            invoice = invoiceId ? results[4] : null;
            if (!invoice) {
                const { number } = await window.BWApi.apiFetch('/api/invoices/next-number');
                $('inv-number').value = number;
                // A new invoice for the only active entity needs no picking.
                const active = entities.filter((e) => !e.archived);
                applyInvoice();
                if (active.length === 1) $('inv-entity').value = active[0].id;
            } else {
                applyInvoice();
                await loadCandidates();
            }
        } catch (err) {
            showError(err);
        }
    }

    init();
})();
