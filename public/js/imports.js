(function () {
    const previewBtn = document.getElementById('preview-btn');
    if (!previewBtn) return;
    const errorBox = document.getElementById('import-error');
    let categories = [];
    let previewRows = [];
    // The account the file was previewed for. Its rows carry import ids built for that account, so the commit has to go
    // into the same one: changing the account, the format or the file after a preview throws the preview away.
    let previewAccountId = null;

    function discardPreview() {
        previewRows = [];
        previewAccountId = null;
        document.getElementById('preview-section').hidden = true;
        document.getElementById('preview-summary').textContent = '';
        document.getElementById('preview-tbody').innerHTML = '';
    }

    function showError(err) {
        errorBox.textContent = err.message || 'Something went wrong';
        errorBox.hidden = false;
    }

    function categoryOptionsHtml(row) {
        const options = ['<option value="">— none —</option>'].concat(
            categories.map(c => `<option value="${c.id}" ${c.id === row.suggestedCategoryId ? 'selected' : ''}>${BWEscape.html(c.name)}</option>`)
        );
        // Rules/existing categories didn't match, but the CSV named one —
        // offer to create it (and its group) on commit.
        if (row.categoryName && !row.suggestedCategoryId) {
            const label = row.categoryGroupName ? `${row.categoryName} (${row.categoryGroupName})` : row.categoryName;
            options.push(`<option value="new" selected>+ Create "${BWEscape.html(label)}"</option>`);
        }
        return options.join('');
    }

    function previewRow(row, index) {
        const tr = document.createElement('tr');
        const amountClass = row.amountCents < 0 ? 'money-negative' : 'money-positive';
        tr.innerHTML = `
            <td><input type="checkbox" data-include checked></td>
            <td>${window.BWDate.formatDate(row.date)}</td>
            <td>${BWEscape.html(row.suggestedPayeeName || row.payeeName || '')}</td>
            <td class="money ${amountClass}">${window.BWMoney.formatCents(row.amountCents)}</td>
            <td class="wrap">${BWEscape.html(row.notes || '')}</td>
            <td><select class="preview-category">${categoryOptionsHtml(row)}</select></td>
        `;
        tr.dataset.index = index;
        if (row.categoryName) tr.dataset.categoryName = row.categoryName;
        if (row.categoryGroupName) tr.dataset.categoryGroupName = row.categoryGroupName;
        return tr;
    }

    // Sentinel option value for "+ Create a new account…" in the account
    // picker itself — picking it (rather than a separate always-visible
    // button) is what reveals the inline create-account row below, and
    // reselecting a real account hides it again (see the picker's 'change'
    // listener below).
    const NEW_ACCOUNT_VALUE = '__new_account__';

    async function loadAccounts() {
        const { accounts } = await window.BWApi.apiFetch('/api/accounts');
        const select = document.getElementById('import-account');
        // With zero accounts, the sentinel option below would be the ONLY
        // option — meaning the browser auto-selects it on load with no
        // 'change' event ever firing (nothing actually changed), so the
        // create-account form this listens for that event to reveal never
        // shows. A blank placeholder, selected by default instead, forces
        // an actual selection (and a real 'change' event) before anything
        // happens — same reasoning applies whenever the previously-selected
        // account no longer exists to fall back to (see selectFirstRealAccount).
        const placeholder = accounts.length === 0 ? '<option value="" selected disabled>— select an account —</option>' : '';
        select.innerHTML = placeholder + accounts.map(a => `<option value="${a.id}">${BWEscape.html(a.name)}</option>`).join('') +
            `<option value="${NEW_ACCOUNT_VALUE}">+ Create a new account…</option>`;
        return accounts;
    }

    function selectFirstRealAccount() {
        const select = document.getElementById('import-account');
        const firstReal = [...select.options].find(o => o.value && o.value !== NEW_ACCOUNT_VALUE);
        select.value = firstReal ? firstReal.value : '';
    }

    // Preview is disabled until there's actually something to preview: a
    // chosen file, and a real account selected (picking "+ Create a new
    // account…" isn't itself a valid account — it just opens the inline
    // form below, and shouldn't be actionable until that's actually been
    // submitted; the blank placeholder above isn't one either).
    function updatePreviewButtonState() {
        const hasFile = document.getElementById('import-file').files.length > 0;
        const accountValue = document.getElementById('import-account').value;
        const accountChosen = accountValue && accountValue !== NEW_ACCOUNT_VALUE;
        previewBtn.disabled = !hasFile || !accountChosen;
    }

    async function loadAccountsAndCategories() {
        const [accounts] = await Promise.all([
            loadAccounts(),
            refreshCategories()
        ]);

        // Deep-linked from an account register's "Import" button (see
        // accounts/show.ejs) — preselects that account instead of leaving
        // whichever one happened to sort first.
        const params = new URLSearchParams(window.location.search);
        const preselect = params.get('account');
        if (preselect && accounts.some(a => a.id === preselect)) {
            document.getElementById('import-account').value = preselect;
        }
        updatePreviewButtonState();
    }

    // Re-fetched fresh right before every preview (not just once on page
    // load) — otherwise a category created earlier in the same session (via
    // this page's own "+ Create" option on a prior import, or elsewhere)
    // would still be missing from `categories` here. previewRow's dropdown
    // only marks a <select> as pointing at an existing category when that
    // id is actually present in `categories`; if it's stale/missing, the
    // suggestion silently falls back to "— none —" AND skips the
    // "+ Create" fallback too (since the server-side suggestion already had
    // a matching id) — the category gets dropped from the import entirely
    // with no error. includeArchived matches what the server's own preview()
    // suggestion-matching considers (see controllers/importController.js),
    // so an archived category can't cause the same silent drop either.
    async function refreshCategories() {
        const { categories: fresh } = await window.BWApi.apiFetch('/api/categories?includeArchived=true');
        categories = fresh;
        return categories;
    }

    // ── Create a new account without leaving the import page ─────────
    // Minimal fields only (name + type) — starting balance defaults to 0
    // and onBudget to true, same defaults the full Accounts page's form
    // uses (see public/js/accounts.js's resetForm); anything more specific
    // can still be edited from the Accounts page afterward.
    document.getElementById('import-account').addEventListener('change', (e) => {
        discardPreview();
        const isNew = e.target.value === NEW_ACCOUNT_VALUE;
        document.getElementById('new-account-form').hidden = !isNew;
        if (isNew) document.getElementById('new-account-name').focus();
        updatePreviewButtonState();
    });
    document.getElementById('import-file').addEventListener('change', () => {
        discardPreview();
        updatePreviewButtonState();
    });
    document.getElementById('import-format').addEventListener('change', discardPreview);
    document.getElementById('new-account-cancel-btn').addEventListener('click', () => {
        discardPreview();
        document.getElementById('new-account-form').hidden = true;
        document.getElementById('new-account-name').value = '';
        selectFirstRealAccount();
        updatePreviewButtonState();
    });
    document.getElementById('new-account-save-btn').addEventListener('click', async () => {
        const name = document.getElementById('new-account-name').value.trim();
        if (!name) return showError(new Error('Account name is required'));
        try {
            const created = await window.BWApi.apiFetch('/api/accounts', {
                method: 'POST',
                body: { name, type: document.getElementById('new-account-type').value, startingBalanceCents: 0, onBudget: true }
            });
            await loadAccounts();
            discardPreview();
            document.getElementById('import-account').value = created.id;
            document.getElementById('new-account-form').hidden = true;
            document.getElementById('new-account-name').value = '';
            updatePreviewButtonState();
        } catch (err) {
            showError(err);
        }
    });

    previewBtn.addEventListener('click', async () => {
        errorBox.hidden = true;
        const fileInput = document.getElementById('import-file');
        if (!fileInput.files.length) return showError(new Error('Choose a file first'));
        if (document.getElementById('import-account').value === NEW_ACCOUNT_VALUE) {
            return showError(new Error('Finish creating the new account first (or pick an existing one)'));
        }

        await refreshCategories();
        const formData = new FormData();
        formData.append('file', fileInput.files[0]);
        formData.append('accountId', document.getElementById('import-account').value);
        formData.append('format', document.getElementById('import-format').value);

        try {
            const result = await window.BWApi.apiUpload('/api/imports/preview', formData);
            previewRows = result.rows;
            previewAccountId = document.getElementById('import-account').value;
            document.getElementById('preview-summary').textContent =
                `${result.rows.length} new transaction(s) found` +
                (result.duplicateCount ? `, ${result.duplicateCount} duplicate(s) skipped` : '') +
                (result.errors && result.errors.length ? ` — ${result.errors.length} row issue(s)` : '');
            const tbody = document.getElementById('preview-tbody');
            tbody.innerHTML = '';
            previewRows.forEach((row, i) => tbody.appendChild(previewRow(row, i)));
            document.getElementById('preview-section').hidden = false;
        } catch (err) {
            showError(err);
        }
    });

    const commitBtn = document.getElementById('commit-btn');
    commitBtn.addEventListener('click', async () => {
        if (commitBtn.disabled) return;
        if (!previewAccountId || document.getElementById('import-account').value !== previewAccountId) {
            discardPreview();
            return showError(new Error('The account changed after the preview. Preview the file again.'));
        }
        const rows = [];
        document.querySelectorAll('#preview-tbody tr').forEach(tr => {
            if (!tr.querySelector('[data-include]').checked) return;
            const row = previewRows[Number(tr.dataset.index)];
            const categoryValue = tr.querySelector('.preview-category').value;
            const creatingCategory = categoryValue === 'new';
            rows.push({
                date: row.date,
                payeeName: row.suggestedPayeeName || row.payeeName,
                amountCents: row.amountCents,
                notes: row.notes,
                importedId: row.importedId,
                categoryId: creatingCategory ? null : (categoryValue || null),
                categoryName: creatingCategory ? tr.dataset.categoryName : undefined,
                categoryGroupName: creatingCategory ? tr.dataset.categoryGroupName : undefined,
                projectId: row.suggestedProjectId || null,
                tagNames: row.suggestedTagNames || []
            });
        });
        if (rows.length === 0) return showError(new Error('No rows selected'));

        commitBtn.disabled = true;
        try {
            const result = await window.BWApi.apiFetch('/api/imports/commit', {
                method: 'POST',
                body: { accountId: previewAccountId, previewAccountId, rows }
            });
            document.getElementById('preview-section').hidden = true;
            document.getElementById('preview-summary').textContent = '';
            const notes = [...(result.errors || []), ...(result.warnings || [])];
            const skipped = result.duplicates ? ` ${result.duplicates} already imported row(s) were skipped.` : '';
            alert(`Imported ${result.created} transaction(s).${skipped}` + (notes.length ? `\n\nPlease check:\n${notes.join('\n')}` : ''));
            document.getElementById('import-file').value = '';
        } catch (err) {
            showError(err);
        } finally {
            commitBtn.disabled = false;
        }
    });

    loadAccountsAndCategories().catch(showError);
})();
