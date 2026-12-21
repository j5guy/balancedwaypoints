(function () {
    const tbody = document.getElementById('accounts-tbody');
    if (!tbody) return;
    const errorBox = document.getElementById('accounts-error');
    const form = document.getElementById('account-form');
    let editingId = null;
    let accountGroups = [];
    let currentAccounts = [];

    // Which groups are collapsed, persisted across visits (localStorage,
    // not a server preference — purely a per-browser display convenience,
    // same reasoning as public/js/theme.js's stored choice). The pseudo-
    // group "ungrouped" (accounts with no group set) can collapse too.
    const COLLAPSE_KEY = 'bw-account-groups-collapsed';
    function loadCollapsedSet() {
        try {
            return new Set(JSON.parse(localStorage.getItem(COLLAPSE_KEY) || '[]'));
        } catch (err) {
            return new Set();
        }
    }
    let collapsedGroups = loadCollapsedSet();
    function saveCollapsedSet() {
        localStorage.setItem(COLLAPSE_KEY, JSON.stringify([...collapsedGroups]));
    }

    // Live column filters — narrows the rendered table with no re-fetch,
    // same pattern as the register's own filter row (public/js/register.js).
    let filterState = { name: '', type: '', balance: '', onbudget: '' };
    function isFiltering() {
        return Object.values(filterState).some(v => v);
    }
    function matchesFilters(account) {
        const f = filterState;
        if (f.name && !account.name.toLowerCase().includes(f.name)) return false;
        if (f.type && !account.type.toLowerCase().includes(f.type)) return false;
        if (f.balance && !(account.balanceCents / 100).toFixed(2).includes(f.balance)) return false;
        if (f.onbudget && !(account.onBudget ? 'yes' : 'no').includes(f.onbudget)) return false;
        return true;
    }

    function showError(err) {
        errorBox.textContent = err.message || 'Something went wrong';
        errorBox.hidden = false;
    }

    // The pairing is stored one-directionally (see models/account.js's
    // linkedAccounts) but shown from either side — a Loan account itself
    // doesn't set linkedAccounts, but should still show up as a partner on
    // its paired Home account's row (and vice versa), so this checks both
    // directions and de-dupes. A Home with both a mortgage and a HELOC
    // lists both here, combined equity = its own balance plus every
    // partner's.
    function findLinkedPartners(account) {
        const own = (account.linkedAccounts || []).map(id => currentAccounts.find(a => a.id === id)).filter(Boolean);
        const reverse = currentAccounts.filter(a => (a.linkedAccounts || []).includes(account.id));
        return [...new Map([...own, ...reverse].map(a => [a.id, a])).values()];
    }

    function accountRow(account) {
        const tr = document.createElement('tr');
        const balanceClass = account.balanceCents < 0 ? 'money-negative' : 'money-positive';
        const syncBadge = account.simplefinAccountId
            ? ' <span class="badge" title="Synced via SimpleFIN — new transactions import automatically">🔄</span>'
            : '';
        const partners = findLinkedPartners(account);
        const linkNote = partners.length
            ? `<div class="muted" style="font-size:0.8rem;">🔗 ${partners.map(p => BWEscape.html(p.name)).join(', ')} — equity ${window.BWMoney.formatCents(account.balanceCents + partners.reduce((sum, p) => sum + p.balanceCents, 0))}</div>`
            : '';
        tr.innerHTML = `
            <td><a href="/accounts/${account.id}" class="link-plain">${BWEscape.html(account.name)}${account.closed ? ' (closed)' : ''}</a>${syncBadge}${linkNote}</td>
            <td style="text-transform:capitalize;">${account.type}</td>
            <td class="money ${balanceClass}">${window.BWMoney.formatCents(account.balanceCents)}</td>
            <td>${account.onBudget ? 'Yes' : 'No'}</td>
            <td class="row-actions">
                ${account.simplefinAccountId ? '<button type="button" class="btn btn-secondary btn-sm icon-btn" data-sync-account title="Sync this account now">🔄</button>' : ''}
                ${account.simplefinAccountId ? '<button type="button" class="btn btn-secondary btn-sm icon-btn" data-unlink-sync title="Stop syncing this account">🔌</button>' : ''}
                <button type="button" class="btn btn-secondary btn-sm icon-btn" data-share title="Share">🔗</button>
                <button type="button" class="btn btn-secondary btn-sm icon-btn" data-edit title="Edit">✎</button>
                <button type="button" class="btn btn-danger btn-sm icon-btn" data-delete title="Delete">🗑</button>
            </td>
        `;
        tr.querySelector('[data-edit]').addEventListener('click', () => startEdit(account));
        tr.querySelector('[data-delete]').addEventListener('click', () => openDeleteModal(account));
        tr.querySelector('[data-share]').addEventListener('click', () => openShareModal(account));
        const unlinkBtn = tr.querySelector('[data-unlink-sync]');
        if (unlinkBtn) unlinkBtn.addEventListener('click', () => unlinkSync(account));
        const syncBtn = tr.querySelector('[data-sync-account]');
        if (syncBtn) syncBtn.addEventListener('click', () => syncOneAccount(account, syncBtn));
        return tr;
    }

    // One header row per group (plus a trailing "Ungrouped" pseudo-group for
    // accounts with no group set) — click anywhere on it to expand/collapse.
    // Skipped entirely (flat list, no headers) when no group exists yet and
    // nothing is assigned to one, so accounts that never touch this feature
    // see no change from before it existed.
    function groupHeaderRow(group, count) {
        const tr = document.createElement('tr');
        tr.className = 'account-group-header';
        const collapsed = collapsedGroups.has(group.id);
        const isReal = group.id !== 'ungrouped';
        tr.innerHTML = `
            <td colspan="5" style="cursor:pointer;background:var(--bg-hover);font-weight:600;">
                <span data-toggle>${collapsed ? '▸' : '▾'}</span> ${BWEscape.html(group.name)} <span class="muted">(${count})</span>
                ${isReal ? `
                    <button type="button" class="icon-btn" data-rename-group title="Rename group" style="border:none;background:none;cursor:pointer;float:right;">✎</button>
                    <button type="button" class="icon-btn" data-delete-group title="Delete group" style="border:none;background:none;cursor:pointer;float:right;">🗑</button>
                ` : ''}
            </td>
        `;
        tr.addEventListener('click', (e) => {
            if (e.target.closest('[data-rename-group],[data-delete-group]')) return;
            if (collapsedGroups.has(group.id)) collapsedGroups.delete(group.id);
            else collapsedGroups.add(group.id);
            saveCollapsedSet();
            renderAccounts();
        });
        if (isReal) {
            tr.querySelector('[data-rename-group]').addEventListener('click', () => renameGroup(group));
            tr.querySelector('[data-delete-group]').addEventListener('click', () => deleteGroup(group));
        }
        return tr;
    }

    async function renameGroup(group) {
        const name = prompt('Rename group:', group.name);
        if (!name || !name.trim() || name.trim() === group.name) return;
        try {
            await window.BWApi.apiFetch(`/api/account-groups/${group.id}`, { method: 'PUT', body: { name: name.trim() } });
            await loadGroups();
            renderAccounts();
        } catch (err) {
            showError(err);
        }
    }

    // No confirmation modal (unlike deleting an account) — deleting a group
    // just un-groups its accounts server-side (see
    // services/database/accountGroups.js's remove), nothing is lost.
    async function deleteGroup(group) {
        if (!confirm(`Delete the group "${group.name}"? Its accounts stay — they just become ungrouped.`)) return;
        try {
            await window.BWApi.apiFetch(`/api/account-groups/${group.id}`, { method: 'DELETE' });
            collapsedGroups.delete(group.id);
            saveCollapsedSet();
            await loadGroups();
            load();
        } catch (err) {
            showError(err);
        }
    }

    // Renders currentAccounts (already loaded from the server) into
    // #accounts-tbody, applying the live column filters and, once at least
    // one group exists or an account is assigned to one, splitting into
    // collapsible per-group sections with a trailing "Ungrouped" section.
    function renderAccounts() {
        tbody.innerHTML = '';
        const visible = currentAccounts.filter(matchesFilters);

        if (currentAccounts.length === 0) {
            tbody.innerHTML = '<tr><td colspan="5" class="empty-state">No accounts yet — add one above.</td></tr>';
            return;
        }
        if (visible.length === 0) {
            tbody.innerHTML = '<tr><td colspan="5" class="empty-state">No accounts match these filters.</td></tr>';
            return;
        }

        const useGroups = accountGroups.length > 0 || currentAccounts.some(a => a.group);
        if (!useGroups) {
            visible.sort((a, b) => a.name.localeCompare(b.name)).forEach(a => tbody.appendChild(accountRow(a)));
            return;
        }

        const byGroupId = new Map(visible.map(a => [a, a.group || 'ungrouped']));
        const sections = accountGroups.map(g => ({ group: g, accounts: [] }));
        const sectionById = new Map(sections.map(s => [s.group.id, s]));
        const ungrouped = { group: { id: 'ungrouped', name: 'Ungrouped' }, accounts: [] };

        visible.forEach((a) => {
            const gid = byGroupId.get(a);
            const section = sectionById.get(gid);
            (section || ungrouped).accounts.push(a);
        });

        [...sections, ungrouped].forEach(({ group, accounts }) => {
            // An empty real group still gets a header (so it doesn't look
            // like it vanished) unless a filter is what emptied it — the
            // "Ungrouped" pseudo-group only ever shows when it has rows.
            if (accounts.length === 0 && (isFiltering() || group.id === 'ungrouped')) return;
            tbody.appendChild(groupHeaderRow(group, accounts.length));
            if (!collapsedGroups.has(group.id)) {
                accounts.sort((a, b) => a.name.localeCompare(b.name)).forEach(a => tbody.appendChild(accountRow(a)));
            }
        });
    }

    // Manage > Bank Sync (public/js/accountBankSync.js) is where a sync
    // connection/link first gets set up — this is just the quick "stop
    // syncing this one account" escape hatch from the Accounts table itself.
    async function unlinkSync(account) {
        if (!confirm(`Stop syncing "${account.name}"? Its transaction history stays — it just goes back to manual entry.`)) return;
        try {
            await window.BWApi.apiFetch(`/api/accounts/${account.id}/simplefin/unlink`, { method: 'POST' });
            load();
        } catch (err) {
            showError(err);
        }
    }

    // Syncs just this one account (services/simplefin/syncService.js's
    // syncAccount) — distinct from the page-level "Sync All" button below,
    // which runs every connection's every linked account at once.
    async function syncOneAccount(account, btn) {
        const original = btn.textContent;
        btn.disabled = true;
        btn.textContent = '…';
        try {
            const result = await window.BWApi.apiFetch(`/api/accounts/${account.id}/simplefin/sync`, { method: 'POST' });
            await load();
            if (result.alreadyRunning) alert(result.warnings[0]);
            else if (result.warnings.length) console.warn(`SimpleFIN sync warnings for "${account.name}":`, result.warnings);
        } catch (err) {
            showError(err);
            btn.disabled = false;
            btn.textContent = original;
        }
    }

    // Hidden until we know this user actually has at least one SimpleFIN
    // connection (see controllers/simplefinController.js's syncAll) — most
    // installs never touch bank sync, so this checks quietly on page load
    // rather than the server baking it into every response's locals.
    const syncAllBtn = document.getElementById('sync-all-btn');
    if (syncAllBtn) {
        window.BWApi.apiFetch('/api/simplefin/connections')
            .then(({ connections }) => {
                if (connections && connections.length) syncAllBtn.hidden = false;
            })
            .catch(() => { /* leave it hidden — not worth surfacing an error for */ });

        syncAllBtn.addEventListener('click', async () => {
            const original = syncAllBtn.textContent;
            syncAllBtn.disabled = true;
            syncAllBtn.textContent = '🔄 Syncing…';
            try {
                const result = await window.BWApi.apiFetch('/api/simplefin/sync-all', { method: 'POST' });
                await load();
                alert(`Synced ${result.connectionsSynced} connection${result.connectionsSynced === 1 ? '' : 's'} — imported ${result.created} new transaction${result.created === 1 ? '' : 's'}.${result.warnings.length ? '\n\nWarnings:\n' + result.warnings.join('\n') : ''}`);
            } catch (err) {
                showError(err);
            } finally {
                syncAllBtn.disabled = false;
                syncAllBtn.textContent = original;
            }
        });
    }

    async function load() {
        try {
            const { accounts } = await window.BWApi.apiFetch('/api/accounts');
            currentAccounts = accounts;
            renderAccounts();
        } catch (err) {
            showError(err);
        }
    }

    async function loadGroups() {
        try {
            const { accountGroups: groups } = await window.BWApi.apiFetch('/api/account-groups');
            accountGroups = groups;
            const select = document.getElementById('acct-group');
            const current = select.value;
            select.innerHTML = '<option value="">— no group —</option>' +
                accountGroups.map(g => `<option value="${g.id}">${BWEscape.html(g.name)}</option>`).join('');
            select.value = current;
        } catch (err) {
            showError(err);
        }
    }

    document.getElementById('acct-new-group-btn').addEventListener('click', async () => {
        const name = prompt('New group name:');
        if (!name || !name.trim()) return;
        try {
            const group = await window.BWApi.apiFetch('/api/account-groups', { method: 'POST', body: { name: name.trim() } });
            await loadGroups();
            document.getElementById('acct-group').value = group.id;
        } catch (err) {
            showError(err);
        }
    });

    // ── "Shared with me" — a distinct, non-owned list; no edit/delete/share
    // actions since a collaborator can't manage the account itself.
    async function loadSharedWithMe() {
        const section = document.getElementById('shared-with-me-section');
        const sharedTbody = document.getElementById('shared-with-me-tbody');
        try {
            const { accounts } = await window.BWApi.apiFetch('/api/accounts/shared-with-me');
            if (accounts.length === 0) {
                section.hidden = true;
                return;
            }
            section.hidden = false;
            sharedTbody.innerHTML = '';
            accounts.forEach((a) => {
                const balanceClass = a.balanceCents < 0 ? 'money-negative' : 'money-positive';
                const tr = document.createElement('tr');
                tr.innerHTML = `
                    <td><a href="/accounts/${a.id}" class="link-plain">${BWEscape.html(a.name)}</a></td>
                    <td>${BWEscape.html(a.ownerName)}</td>
                    <td style="text-transform:capitalize;">${a.role === 'readwrite' ? 'Read-write' : 'Read-only'}</td>
                    <td class="money ${balanceClass}">${window.BWMoney.formatCents(a.balanceCents)}</td>
                    <td></td>
                `;
                sharedTbody.appendChild(tr);
            });
        } catch (err) {
            section.hidden = true;
        }
    }

    // Excludes the account being edited (if any) — an account can't be
    // linked to itself, same rule the server enforces (see
    // controllers/accountsController.js's resolveLinkedAccountIds).
    // Checkboxes rather than a select — a Home might reasonably link to
    // both a mortgage and a HELOC, so this needs to support picking more
    // than one.
    function populateLinkedAccountsCheckboxes(excludeId, checkedIds) {
        const container = document.getElementById('acct-linked-accounts');
        const others = currentAccounts.filter(a => a.id !== excludeId);
        if (others.length === 0) {
            container.innerHTML = '<p class="muted" style="margin:0;">No other accounts to link yet.</p>';
            return;
        }
        const checked = new Set(checkedIds || []);
        container.innerHTML = others.map(a => `
            <label class="checkbox-row" style="font-weight:normal;">
                <input type="checkbox" class="linked-account-checkbox" value="${a.id}" ${checked.has(a.id) ? 'checked' : ''}>
                ${BWEscape.html(a.name)}
            </label>
        `).join('');
    }

    // Address/City/State/ZIP only mean anything for a Home account, and
    // Year/Make/Model/Trim/VIN only for a Vehicle one (see register.js's
    // KBB/Zillow deep-links) — each group shown only when its matching type
    // is selected, toggled live as the Type select changes.
    function syncAddressFieldsVisibility() {
        const type = document.getElementById('acct-type').value;
        document.getElementById('acct-address-group').hidden = type !== 'home';
        document.getElementById('acct-vehicle-group').hidden = type !== 'vehicle';
    }
    document.getElementById('acct-type').addEventListener('change', syncAddressFieldsVisibility);

    function startEdit(account) {
        editingId = account.id;
        document.getElementById('account-form-title').textContent = `Edit ${account.name}`;
        document.getElementById('acct-name').value = account.name;
        document.getElementById('acct-type').value = account.type;
        document.getElementById('acct-balance').value = (account.startingBalanceCents / 100).toFixed(2);
        document.getElementById('acct-balance-hint').hidden = false;
        document.getElementById('acct-on-budget').checked = account.onBudget;
        document.getElementById('acct-closed-group').hidden = false;
        document.getElementById('acct-closed').checked = account.closed;
        document.getElementById('acct-forecast-threshold').value = account.forecastThresholdCents != null ? (account.forecastThresholdCents / 100).toFixed(2) : '';
        document.getElementById('acct-forecast-max').value = account.forecastMaxCents != null ? (account.forecastMaxCents / 100).toFixed(2) : '';
        document.getElementById('acct-forecast-color').value = account.forecastThresholdColor || '#B5433A';
        document.getElementById('acct-forecast-expanded').checked = account.forecastExpandedByDefault !== false;
        document.getElementById('acct-group').value = account.group || '';
        populateLinkedAccountsCheckboxes(account.id, account.linkedAccounts);
        document.getElementById('acct-address').value = account.address || '';
        document.getElementById('acct-city').value = account.city || '';
        document.getElementById('acct-state').value = account.state || '';
        document.getElementById('acct-zip').value = account.zip || '';
        document.getElementById('acct-vehicle-year').value = account.vehicleYear || '';
        document.getElementById('acct-vehicle-make').value = account.vehicleMake || '';
        document.getElementById('acct-vehicle-model').value = account.vehicleModel || '';
        document.getElementById('acct-vehicle-trim').value = account.vehicleTrim || '';
        document.getElementById('acct-vehicle-vin').value = account.vehicleVin || '';
        syncAddressFieldsVisibility();
        form.hidden = false;
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    function resetForm() {
        editingId = null;
        document.getElementById('account-form-title').textContent = 'New account';
        document.getElementById('acct-name').value = '';
        document.getElementById('acct-type').value = 'checking';
        document.getElementById('acct-balance').value = '0';
        document.getElementById('acct-balance-hint').hidden = true;
        document.getElementById('acct-on-budget').checked = true;
        document.getElementById('acct-closed-group').hidden = true;
        document.getElementById('acct-closed').checked = false;
        document.getElementById('acct-forecast-threshold').value = '';
        document.getElementById('acct-forecast-max').value = '';
        document.getElementById('acct-forecast-color').value = '#B5433A';
        document.getElementById('acct-forecast-expanded').checked = true;
        document.getElementById('acct-group').value = '';
        populateLinkedAccountsCheckboxes(null, []);
        document.getElementById('acct-address').value = '';
        document.getElementById('acct-city').value = '';
        document.getElementById('acct-state').value = '';
        document.getElementById('acct-zip').value = '';
        document.getElementById('acct-vehicle-year').value = '';
        document.getElementById('acct-vehicle-make').value = '';
        document.getElementById('acct-vehicle-model').value = '';
        document.getElementById('acct-vehicle-trim').value = '';
        document.getElementById('acct-vehicle-vin').value = '';
        syncAddressFieldsVisibility();
        form.hidden = true;
    }

    document.getElementById('new-account-btn').addEventListener('click', () => {
        if (!form.hidden && !editingId) { resetForm(); return; }
        resetForm();
        form.hidden = false;
    });
    document.getElementById('cancel-account-btn').addEventListener('click', resetForm);

    // A blank warning threshold means the register's Forecast chart won't
    // show one at all, distinct from an explicit $0.
    function optionalCents(inputId) {
        const raw = document.getElementById(inputId).value.trim();
        return raw === '' ? null : window.BWMoney.toCents(raw);
    }

    document.getElementById('save-account-btn').addEventListener('click', async () => {
        const name = document.getElementById('acct-name').value.trim();
        if (!name) return;
        const body = {
            name,
            type: document.getElementById('acct-type').value,
            startingBalanceCents: window.BWMoney.toCents(document.getElementById('acct-balance').value || 0),
            forecastThresholdCents: optionalCents('acct-forecast-threshold'),
            forecastMaxCents: optionalCents('acct-forecast-max'),
            forecastThresholdColor: document.getElementById('acct-forecast-color').value,
            forecastExpandedByDefault: document.getElementById('acct-forecast-expanded').checked,
            onBudget: document.getElementById('acct-on-budget').checked,
            group: document.getElementById('acct-group').value || null,
            linkedAccounts: [...document.querySelectorAll('.linked-account-checkbox:checked')].map(cb => cb.value),
            address: document.getElementById('acct-address').value.trim(),
            city: document.getElementById('acct-city').value.trim(),
            state: document.getElementById('acct-state').value.trim(),
            zip: document.getElementById('acct-zip').value.trim(),
            vehicleYear: document.getElementById('acct-vehicle-year').value.trim(),
            vehicleMake: document.getElementById('acct-vehicle-make').value.trim(),
            vehicleModel: document.getElementById('acct-vehicle-model').value.trim(),
            vehicleTrim: document.getElementById('acct-vehicle-trim').value.trim(),
            vehicleVin: document.getElementById('acct-vehicle-vin').value.trim()
        };
        if (editingId) body.closed = document.getElementById('acct-closed').checked;

        try {
            if (editingId) {
                const saved = await window.BWApi.apiFetch(`/api/accounts/${editingId}`, { method: 'PUT', body });
                const paused = saved.pausedSchedules;
                if (paused) alert(`${paused} schedule${paused === 1 ? '' : 's'} on or into this account ${paused === 1 ? 'was' : 'were'} paused. See the Schedules page.`);
            } else {
                await window.BWApi.apiFetch('/api/accounts', { method: 'POST', body });
            }
            resetForm();
            load();
        } catch (err) {
            showError(err);
        }
    });

    // ── Delete confirmation — requires typing the account's exact name,
    // since deleting one is permanent (and blocked server-side anyway if it
    // still has transactions — see the 409 handling below).
    let pendingDeleteAccount = null;
    const overlay = document.getElementById('delete-account-overlay');
    const confirmInput = document.getElementById('delete-account-confirm-input');
    const confirmBtn = document.getElementById('delete-account-confirm-btn');
    const forceSection = document.getElementById('delete-account-force-section');
    const forceBtn = document.getElementById('delete-account-force-btn');

    function openDeleteModal(account) {
        pendingDeleteAccount = account;
        document.getElementById('delete-account-warning').textContent =
            `You are about to permanently delete "${account.name}".`;
        document.getElementById('delete-account-name-hint').textContent = account.name;
        confirmInput.value = '';
        confirmBtn.disabled = true;
        // Force-delete is only ever offered for accounts already marked
        // closed — matches the server-side check in
        // services/database/accounts.js's forceRemove.
        forceSection.hidden = !account.closed;
        forceBtn.disabled = true;
        overlay.hidden = false;
        confirmInput.focus();
    }

    function closeDeleteModal() {
        pendingDeleteAccount = null;
        overlay.hidden = true;
    }

    // Account names created from a SimpleFIN link come straight from the
    // bank's own label (see public/js/accountBankSync.js), which can carry
    // a non-breaking space or other whitespace that's visually identical to
    // a regular space but fails a strict ===. Collapsing all whitespace
    // (including NBSP) before comparing means what the user sees is what
    // gets matched, not the raw bytes underneath.
    function normalizeForCompare(s) {
        return String(s || '').replace(/ /g, ' ').trim();
    }
    function inputMatchesPendingAccount() {
        return !!pendingDeleteAccount && normalizeForCompare(confirmInput.value) === normalizeForCompare(pendingDeleteAccount.name);
    }

    confirmInput.addEventListener('input', () => {
        const matches = inputMatchesPendingAccount();
        confirmBtn.disabled = !matches;
        forceBtn.disabled = !matches;
    });

    document.getElementById('delete-account-cancel-btn').addEventListener('click', closeDeleteModal);
    overlay.addEventListener('click', (e) => {
        if (e.target === overlay) closeDeleteModal();
    });

    confirmBtn.addEventListener('click', async () => {
        if (!inputMatchesPendingAccount()) return;
        try {
            await window.BWApi.apiFetch(`/api/accounts/${pendingDeleteAccount.id}`, { method: 'DELETE' });
            closeDeleteModal();
            load();
        } catch (err) {
            document.getElementById('delete-account-warning').textContent = err.message || 'Could not delete this account.';
        }
    });

    forceBtn.addEventListener('click', async () => {
        if (!inputMatchesPendingAccount()) return;
        try {
            await window.BWApi.apiFetch(`/api/accounts/${pendingDeleteAccount.id}/force`, { method: 'DELETE' });
            closeDeleteModal();
            load();
        } catch (err) {
            document.getElementById('delete-account-warning').textContent = err.message || 'Could not force-delete this account.';
        }
    });

    // ── Sharing — owner-only. Mirrors the delete modal's overlay pattern;
    // the share list re-fetches from the server after every add/remove/
    // permission change rather than patching the DOM in place, since this
    // modal is opened rarely enough that the extra round trip doesn't matter.
    let sharingAccount = null;
    const shareOverlay = document.getElementById('share-account-overlay');
    const shareError = document.getElementById('share-account-error');
    const shareListTbody = document.getElementById('share-list-tbody');
    const shareAddEmail = document.getElementById('share-add-email');
    const shareAddPermission = document.getElementById('share-add-permission');

    function showShareError(err) {
        shareError.textContent = err.message || 'Something went wrong';
        shareError.hidden = false;
    }

    function shareRow(share) {
        const tr = document.createElement('tr');
        const person = share.sharedWith ? (share.sharedWith.displayName || share.sharedWith.email) : 'Unknown';
        tr.innerHTML = `
            <td>${BWEscape.html(person)}</td>
            <td>
                <select data-permission>
                    <option value="readonly"${share.permission === 'readonly' ? ' selected' : ''}>Read-only</option>
                    <option value="readwrite"${share.permission === 'readwrite' ? ' selected' : ''}>Read-write</option>
                </select>
            </td>
            <td class="row-actions"><button type="button" class="btn btn-danger btn-sm icon-btn" data-remove title="Remove">🗑</button></td>
        `;
        tr.querySelector('[data-permission]').addEventListener('change', async (e) => {
            try {
                await window.BWApi.apiFetch(`/api/accounts/${sharingAccount.id}/shares/${share.id}`, { method: 'PUT', body: { permission: e.target.value } });
            } catch (err) {
                showShareError(err);
                loadShares();
            }
        });
        tr.querySelector('[data-remove]').addEventListener('click', async () => {
            try {
                await window.BWApi.apiFetch(`/api/accounts/${sharingAccount.id}/shares/${share.id}`, { method: 'DELETE' });
                loadShares();
            } catch (err) {
                showShareError(err);
            }
        });
        return tr;
    }

    async function loadShares() {
        try {
            const { shares } = await window.BWApi.apiFetch(`/api/accounts/${sharingAccount.id}/shares`);
            shareListTbody.innerHTML = '';
            if (shares.length === 0) {
                shareListTbody.innerHTML = '<tr><td colspan="3" class="empty-state">Not shared with anyone yet.</td></tr>';
                return;
            }
            shares.forEach(s => shareListTbody.appendChild(shareRow(s)));
        } catch (err) {
            showShareError(err);
        }
    }

    function openShareModal(account) {
        sharingAccount = account;
        document.getElementById('share-account-name').textContent = account.name;
        shareError.hidden = true;
        shareAddEmail.value = '';
        shareAddPermission.value = 'readonly';
        shareOverlay.hidden = false;
        loadShares();
    }

    function closeShareModal() {
        sharingAccount = null;
        shareOverlay.hidden = true;
        load();
    }

    document.getElementById('share-close-btn').addEventListener('click', closeShareModal);
    shareOverlay.addEventListener('click', (e) => {
        if (e.target === shareOverlay) closeShareModal();
    });

    document.getElementById('share-add-btn').addEventListener('click', async () => {
        const email = shareAddEmail.value.trim();
        if (!email) return;
        shareError.hidden = true;
        try {
            await window.BWApi.apiFetch(`/api/accounts/${sharingAccount.id}/shares`, {
                method: 'POST',
                body: { email, permission: shareAddPermission.value }
            });
            shareAddEmail.value = '';
            loadShares();
        } catch (err) {
            showShareError(err);
        }
    });

    // Deep-link from the register page's "Account settings" button
    // (views/accounts/show.ejs), same ?account=-style pattern as the
    // Import link — opens straight into edit mode for that account instead
    // of making the user find it in the table. Fetched directly by id
    // rather than waiting on load()'s list, and the query param is
    // stripped afterward so a later refresh of this page doesn't re-open it.
    async function openEditFromQueryParam() {
        const params = new URLSearchParams(window.location.search);
        const editId = params.get('edit');
        if (!editId) return;
        history.replaceState(null, '', window.location.pathname);
        try {
            const account = await window.BWApi.apiFetch(`/api/accounts/${editId}`);
            startEdit(account);
        } catch (err) {
            showError(err);
        }
    }

    // ── Live column filters — narrows #accounts-tbody as you type, no
    // re-fetch (see matchesFilters/renderAccounts above).
    const FILTER_FIELDS = ['name', 'type', 'balance', 'onbudget'];
    FILTER_FIELDS.forEach((field) => {
        document.getElementById(`filter-${field}`).addEventListener('input', (e) => {
            filterState[field] = e.target.value.trim().toLowerCase();
            renderAccounts();
        });
    });
    document.getElementById('filter-clear-btn').addEventListener('click', () => {
        FILTER_FIELDS.forEach((field) => {
            filterState[field] = '';
            document.getElementById(`filter-${field}`).value = '';
        });
        renderAccounts();
    });

    // loadGroups() before load()/openEditFromQueryParam() — both populate
    // #acct-group's selected value, which only sticks once its <option>s
    // from loadGroups() actually exist. load() is also awaited (not just
    // fired) before openEditFromQueryParam() — the deep-link edit flow
    // (register page's "Account settings" button, ?edit=<id>) calls
    // startEdit() straight away, which needs currentAccounts already
    // populated to list every other account in the Linked accounts
    // checkboxes; without this await it was a race that usually lost,
    // showing "No other accounts to link yet" even with plenty on hand.
    (async () => {
        await loadGroups();
        await load();
        loadSharedWithMe();
        openEditFromQueryParam();
    })();
})();
