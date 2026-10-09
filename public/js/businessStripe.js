(function () {
    const list = document.getElementById('stripe-connections');
    if (!list) return;
    const errorBox = document.getElementById('stripe-error');
    const successBox = document.getElementById('stripe-success');
    const form = document.getElementById('stripe-form');
    const $ = (id) => document.getElementById(id);

    let accounts = [];
    let categories = [];
    let entities = [];
    let editing = null; // the connection being edited, or null when connecting a new one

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

    function option(value, label) {
        const o = document.createElement('option');
        o.value = value;
        o.textContent = label;
        return o;
    }
    function fill(select, items, { blank, extra, selected }) {
        select.innerHTML = '';
        if (blank !== undefined) select.appendChild(option('', blank));
        if (extra) select.appendChild(option(extra.value, extra.label));
        items.forEach((i) => select.appendChild(option(i.id, i.name)));
        select.value = selected || '';
    }
    function button(label, className, onClick) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `btn ${className} btn-sm`;
        b.textContent = label;
        b.addEventListener('click', onClick);
        return b;
    }

    // ── Form ───────────────────────────────────────────────────────
    function openForm(connection) {
        clearMessages();
        editing = connection || null;
        $('stripe-form-title').textContent = connection ? `Edit ${connection.label}` : 'Connect Stripe';
        $('stripe-key').value = '';
        $('stripe-key').placeholder = connection ? 'Leave blank to keep the key you saved' : 'rk_live_...';
        $('stripe-label').value = connection ? connection.label : 'Stripe';
        $('stripe-bank-imported').checked = connection ? connection.bankDepositsImported : true;

        const NEW = '__new__';
        fill($('stripe-account'), accounts, {
            extra: connection ? null : { value: NEW, label: 'Create a new account for it' },
            selected: connection ? connection.account.id : NEW
        });
        $('stripe-account').disabled = !!connection; // the mirror account is fixed once chosen
        fill($('stripe-new-entity'), entities.filter((e) => !e.archived), { blank: 'None' });
        if (entities.filter((e) => !e.archived).length === 1) $('stripe-new-entity').value = entities.find((e) => !e.archived).id;
        fill($('stripe-payout-account'), accounts, { blank: '(none, leave payouts as they are)', selected: connection && connection.payoutAccount ? connection.payoutAccount.id : '' });
        fill($('stripe-income-category'), categories, { blank: '(none)', selected: connection ? connection.incomeCategory : '' });
        fill($('stripe-fee-category'), categories, { blank: '(none)', selected: connection ? connection.feeCategory : '' });
        syncNewAccountRow();
        form.hidden = false;
        $('stripe-key').focus();
    }
    function closeForm() {
        form.hidden = true;
        editing = null;
    }
    function syncNewAccountRow() {
        $('stripe-new-account-row').hidden = !($('stripe-account').value === '__new__' && !editing);
    }
    $('stripe-account').addEventListener('change', syncNewAccountRow);

    $('save-stripe-btn').addEventListener('click', async () => {
        clearMessages();
        const saveBtn = $('save-stripe-btn');
        const body = {
            label: $('stripe-label').value.trim(),
            payoutAccount: $('stripe-payout-account').value || null,
            incomeCategory: $('stripe-income-category').value || null,
            feeCategory: $('stripe-fee-category').value || null,
            bankDepositsImported: $('stripe-bank-imported').checked
        };
        if ($('stripe-key').value.trim()) body.key = $('stripe-key').value.trim();
        if (!editing) {
            if ($('stripe-account').value === '__new__') {
                body.newAccount = { name: $('stripe-new-name').value.trim(), entity: $('stripe-new-entity').value || null };
            } else {
                body.account = $('stripe-account').value;
            }
        }
        saveBtn.disabled = true;
        try {
            if (editing) {
                await window.BWApi.apiFetch(`/api/stripe/${editing.id}`, { method: 'PUT', body });
                closeForm();
                showSuccess('Saved.');
            } else {
                const created = await window.BWApi.apiFetch('/api/stripe', { method: 'POST', body });
                closeForm();
                await load();
                await runSync(created.id, 'Connected.');
                return;
            }
            await load();
        } catch (err) {
            showError(err);
        } finally {
            saveBtn.disabled = false;
        }
    });
    $('cancel-stripe-btn').addEventListener('click', closeForm);
    $('connect-stripe-btn').addEventListener('click', () => openForm(null));

    // ── Connections ────────────────────────────────────────────────
    async function runSync(id, prefix) {
        clearMessages();
        try {
            const result = await window.BWApi.apiFetch(`/api/stripe/${id}/sync`, { method: 'POST' });
            const parts = [`${result.created} new entr${result.created === 1 ? 'y' : 'ies'} imported`];
            if (result.linkedPayouts) parts.push(`${result.linkedPayouts} payout${result.linkedPayouts === 1 ? '' : 's'} paired with a bank deposit`);
            showSuccess(`${prefix ? prefix + ' ' : ''}${parts.join(', ')}.${result.warnings.length ? ' Notes: ' + result.warnings.join('; ') : ''}`);
        } catch (err) {
            showError(err);
        }
        await load();
    }

    function render(connections) {
        list.innerHTML = '';
        if (!connections.length) {
            const p = document.createElement('p');
            p.className = 'muted';
            p.textContent = 'Stripe is not connected yet.';
            list.appendChild(p);
            return;
        }
        connections.forEach((c) => {
            const card = document.createElement('div');
            card.className = 'card';
            const title = document.createElement('h3');
            title.textContent = c.label;
            card.appendChild(title);

            const dl = document.createElement('dl');
            dl.className = 'detail-list';
            const row = (term, value) => {
                const dt = document.createElement('dt');
                dt.textContent = term;
                const dd = document.createElement('dd');
                if (value instanceof Node) dd.appendChild(value); else dd.textContent = value;
                dl.append(dt, dd);
            };
            const accountLink = (a) => {
                if (!a) return 'None';
                const link = document.createElement('a');
                link.href = `/accounts/${a.id}`;
                link.textContent = a.name || 'Account';
                return link;
            };
            row('Stripe balance account', accountLink(c.account));
            row('Payouts go to', accountLink(c.payoutAccount));
            row('Bank deposits', c.bankDepositsImported ? 'Imported separately, payouts are matched to them' : 'Added by Balanced when a payout is imported');
            row('Last sync', c.lastSyncAt ? `${new Date(c.lastSyncAt).toLocaleString()} (${c.lastSyncStatus === 'ok' ? 'ok' : 'failed'})` : 'Never');
            if (c.lastSyncError) row(c.lastSyncStatus === 'error' ? 'Error' : 'Notes', c.lastSyncError);
            card.appendChild(dl);

            const actions = document.createElement('div');
            actions.className = 'btn-row';
            actions.append(
                button('Sync now', 'btn-primary', () => runSync(c.id, '')),
                button('Edit', 'btn-secondary', () => openForm(c)),
                button('Disconnect', 'btn-danger', async () => {
                    if (!confirm('Disconnect Stripe? Everything already imported stays in your register; syncing just stops.')) return;
                    clearMessages();
                    try {
                        await window.BWApi.apiFetch(`/api/stripe/${c.id}`, { method: 'DELETE' });
                        await load();
                    } catch (err) { showError(err); }
                })
            );
            card.appendChild(actions);
            list.appendChild(card);
        });
    }

    async function load() {
        try {
            const [{ connections }, accountsRes, categoriesRes, entitiesRes] = await Promise.all([
                window.BWApi.apiFetch('/api/stripe'),
                window.BWApi.apiFetch('/api/accounts'),
                window.BWApi.apiFetch('/api/categories'),
                window.BWApi.apiFetch('/api/entities')
            ]);
            accounts = accountsRes.accounts.filter((a) => !a.closed);
            categories = categoriesRes.categories;
            entities = entitiesRes.entities;
            render(connections);
        } catch (err) {
            showError(err);
        }
    }

    load();
})();
