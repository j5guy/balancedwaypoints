(function () {
    const page = document.querySelector('.page-register');
    if (!page) return;
    const accountId = page.dataset.accountId;
    const errorBox = document.getElementById('register-error');

    let accounts = [];
    let categories = [];
    let categoryGroups = [];
    let payees = [];
    // Business mode (set by views/components/head.ejs): adds a Project picker
    // to the transaction form and to each split line. Without it nothing here
    // reads or writes a project, so a transaction edited with business mode
    // off keeps whatever project it already had (see splitRow's dataset.project
    // and transactionsController.js's update()).
    const businessEnabled = !!document.querySelector('meta[name="bw-business"]');
    let projects = [];
    // Set from the account itself in loadReferenceData — null unless this
    // account is linked to a SimpleFIN connection (see models/account.js),
    // in which case it powers the "Sync Now" button next to Import above.
    let simplefinConnectionId = null;
    let editingId = null;
    // Set in startEdit()/resetForm() — the save handler branches on this
    // rather than re-deriving it from anything in the DOM, since a
    // transfer's edit form hides most of the fields a plain transaction's
    // save path reads.
    let editingIsTransfer = false;
    let currentBalanceCents = 0;
    let transactionsById = new Map();
    let preferences = null;
    // Bulk category selection — ids of currently-checked rows. Cleared on
    // every loadTransactions() reload rather than tracked across reloads,
    // since the set of rendered rows (and which are even selectable) can
    // change with the sort/filter/history-window preferences.
    let selectedIds = new Set();

    // Live per-column register filter (see the "⌕" row in accounts/show.ejs,
    // just below the quick-add row). Purely client-side over whatever's
    // already loaded — typing never re-fetches, it just re-renders the
    // cached transactions/balances/upcoming rows below (see
    // renderRegisterRows). Balances are computed once from the FULL
    // unfiltered list (loadTransactions) and just looked up per row here, so
    // filtering never shifts a shown balance away from its real value.
    let filterState = { date: '', payee: '', category: '', notes: '', tags: '', amount: '' };
    let currentTransactions = [];
    let currentBalanceById = new Map();
    let currentUpcomingRows = [];
    // Collapsed by default — the register's own row list stays focused on
    // actual transactions, while the Forecast chart above (a separate fetch
    // in loadForecastChart, not fed by these rows) keeps showing the
    // projection regardless of this. Session-only, not persisted — reset to
    // collapsed on every fresh page load.
    let upcomingCollapsed = true;
    // 'owner' unless this register belongs to an account someone else
    // shared with us (see accountsController.js's serialize) — gates every
    // write control below. Every reference-data fetch always carries
    // ?account=<accountId> too, which is a harmless no-op when it resolves
    // to yourself (see services/authz/actingOwner.js's resolveActingOwner).
    let accountRole = 'owner';
    let accountType = 'checking';
    // Only set (and only meaningful) for a "home" account — used to build a
    // direct Zillow search link in applyAccessControls below instead of just
    // linking Zillow's homepage.
    let accountAddress = '', accountCity = '', accountState = '', accountZip = '';
    // Vehicle-only, same idea as the address fields above but for the KBB
    // deep-link — VIN is the most precise identifier when present.
    let accountVehicleYear = '', accountVehicleMake = '', accountVehicleModel = '', accountVehicleTrim = '', accountVehicleVin = '';
    // Set from the account itself (see loadReferenceData) rather than a
    // register/user preference — same idea as the Dashboard's per-widget
    // forecast threshold, just one persistent value per account (see
    // models/account.js) instead of one per widget instance. null = no
    // warning threshold configured — the chart just shows the balance
    // line, no danger zone/crossing warnings.
    let forecastThresholdCents = null;
    let forecastThresholdColor = '#B5433A';
    let forecastMaxCents = null;
    // Credit/loan/other accounts routinely sit negative (that's debt, not
    // trouble) — a low-balance warning doesn't mean anything there, so it's
    // suppressed regardless of whether a threshold is configured, same as
    // if none were set at all.
    const SUPPRESS_WARNING_TYPES = ['credit', 'loan', 'other'];
    // Home/Vehicle accounts (models/account.js) track an estimated value,
    // not real bank activity — Payee/Category/Tags/Cleared don't mean
    // anything for "the house is now worth $410k", so they're force-hidden
    // here regardless of the user's own saved column preferences (which
    // stay untouched — see applyColumnPreferences). Balance is hidden too:
    // since Amount is entered as the new value itself (not a change — see
    // the qa-add-btn handler), the running Balance column would just be a
    // duplicate of what's already in Amount on every row. What's left
    // (Date, Notes, Amount) is exactly what an occasional value-update
    // entry needs: when, why, and the new value.
    const ASSET_TYPES = ['home', 'vehicle'];
    const ASSET_HIDDEN_COLUMNS = ['payee', 'category', 'tags', 'cleared', 'balance'];
    // Where to suggest checking a current estimate from — shown as a link
    // in the instructions card above the table (see applyAccessControls
    // below and accounts/show.ejs's #asset-instructions-card). A Home
    // account with any address info set (models/account.js) gets a direct
    // Zillow search link for that specific property, built the same way
    // typing the address into Zillow's own search box would; otherwise
    // (no address yet, or a Vehicle account) falls back to a generic page.
    function assetValueSource() {
        if (accountType === 'home') {
            const query = [accountAddress, accountCity, accountState, accountZip].filter(Boolean).join(', ');
            return query
                ? { label: 'Zillow', url: `https://www.zillow.com/homes/${encodeURIComponent(query)}_rb/` }
                : { label: 'Zillow', url: 'https://www.zillow.com/' };
        }
        if (accountType === 'vehicle') {
            // KBB has no public/documented way to deep-link straight to a
            // specific vehicle's value from a URL — always the same generic
            // entry point regardless of what Year/Make/Model/Trim/VIN is on
            // file (see accountVehicle* above). Those fields are still
            // useful to have on hand — see the instructions card's caveat
            // below — just not as URL parameters.
            return { label: 'KBB', url: 'https://www.kbb.com/whats-my-car-worth/' };
        }
        return null;
    }

    // Zillow's search-query URL trick (assetValueSource above) reliably
    // lands on the right property. KBB has nothing equivalent, so a Vehicle
    // account needs an explicit heads-up that the link is just KBB's front
    // door — the VIN/year/make/model/trim on file (Accounts page) has to be
    // typed into their own form by hand, there's no auto-fill. Surfacing
    // whatever's actually on file here (rather than just saying "enter your
    // VIN") gives something to copy straight into KBB's form instead of
    // having to go look it up a second time on the Accounts page.
    function assetInstructionsCaveat() {
        if (accountType !== 'vehicle') return '';
        const vehicleDetails = [accountVehicleYear, accountVehicleMake, accountVehicleModel, accountVehicleTrim].filter(Boolean).join(' ');
        const onFile = accountVehicleVin
            ? `VIN: ${accountVehicleVin}`
            : (vehicleDetails || 'your VIN or vehicle details');
        return `KBB doesn't support linking straight to a specific vehicle — enter ${onFile} on their site yourself.`;
    }

    const COLUMN_LABELS = {
        date: 'Date', payee: 'Payee', category: 'Category', notes: 'Notes',
        tags: 'Tags', amount: 'Amount', balance: 'Balance', cleared: 'Cleared'
    };
    const DEFAULT_COLUMN_ORDER = ['date', 'payee', 'category', 'notes', 'tags', 'amount', 'balance', 'cleared'];
    const DEFAULT_PREFERENCES = {
        registerSort: 'newest',
        registerMask: { amount: false, balance: false },
        registerColumns: { date: true, payee: true, category: true, notes: true, tags: true, amount: true, balance: true, cleared: true },
        registerColumnOrder: DEFAULT_COLUMN_ORDER.slice(),
        registerColumnWidths: {},
        upcomingSchedules: { enabled: false, amount: 14, unit: 'days' },
        registerHistory: { enabled: false, amount: 3, unit: 'months' },
        badgeColors: { scheduled: null, due: null, autopay: null },
        quickAccountLinks: {}
    };

    function showError(err) {
        errorBox.textContent = err.message || 'Something went wrong';
        errorBox.hidden = false;
    }
    function clearError() { errorBox.hidden = true; }

    // Only used by the splits editor now — the main category field is a
    // text input + datalist (see resolveCategory) so a new category can be
    // created directly from the transaction form.
    function categoryOptionsHtml() {
        return '<option value="">— none —</option>' + categories.map(c => `<option value="${c.id}">${BWEscape.html(c.name)}</option>`).join('');
    }

    // Active projects, plus the currently selected one if it has since been
    // archived (so editing an old transaction doesn't silently drop it).
    function projectOptionsHtml(selectedId) {
        return '<option value="">— none —</option>' + projects
            .filter(p => !p.archived || p.id === selectedId)
            .map(p => `<option value="${p.id}">${BWEscape.html(p.name)}${p.archived ? ' (archived)' : ''}</option>`).join('');
    }

    // Shared by loadReferenceData (initial load) and the mask toggle
    // (instant re-render, no re-fetch needed since currentBalanceCents is
    // already known).
    function renderAccountBalance() {
        const masked = preferences.registerMask && preferences.registerMask.balance;
        const balEl = document.getElementById('account-balance');
        balEl.textContent = window.BWMoney.formatCents(currentBalanceCents, masked);
        balEl.classList.remove('money-positive', 'money-negative', 'money-masked');
        balEl.classList.add(masked ? 'money-masked' : (currentBalanceCents < 0 ? 'money-negative' : 'money-positive'));
    }

    async function loadReferenceData() {
        // Fetched by id (not the owned-only /api/accounts list) since this
        // register may belong to an account someone else shared with us —
        // GET /api/accounts/:id resolves access via any share role and
        // reports back which one (see accountsController.js's get()).
        const [account, accountsRes, categoriesRes, categoryGroupsRes, payeesRes] = await Promise.all([
            window.BWApi.apiFetch(`/api/accounts/${accountId}`),
            window.BWApi.apiFetch('/api/accounts'),
            window.BWApi.apiFetch(`/api/categories?account=${accountId}`),
            window.BWApi.apiFetch(`/api/category-groups?account=${accountId}`),
            window.BWApi.apiFetch(`/api/payees?account=${accountId}`)
        ]);
        accountRole = account.role;
        accountType = account.type;
        accountAddress = account.address || '';
        accountCity = account.city || '';
        accountState = account.state || '';
        accountZip = account.zip || '';
        accountVehicleYear = account.vehicleYear || '';
        accountVehicleMake = account.vehicleMake || '';
        accountVehicleModel = account.vehicleModel || '';
        accountVehicleTrim = account.vehicleTrim || '';
        accountVehicleVin = account.vehicleVin || '';
        forecastThresholdCents = account.forecastThresholdCents != null ? account.forecastThresholdCents : null;
        forecastThresholdColor = account.forecastThresholdColor || '#B5433A';
        forecastMaxCents = account.forecastMaxCents != null ? account.forecastMaxCents : null;
        // Only applied on the very first load — loadReferenceData() re-runs
        // after every write (add/edit/delete a transaction, etc.), and this
        // account-level default shouldn't keep overriding a manual Hide/Show
        // click made earlier in the same session.
        if (!forecastInitialized) {
            forecastExpanded = account.forecastExpandedByDefault !== false;
            document.getElementById('register-forecast-chart').hidden = !forecastExpanded;
            document.getElementById('toggle-forecast-btn').textContent = forecastExpanded ? 'Hide' : 'Show';
            forecastInitialized = true;
        }
        accounts = accountsRes.accounts;
        categories = categoriesRes.categories;
        categoryGroups = categoryGroupsRes.categoryGroups;
        payees = payeesRes.payees;
        if (businessEnabled) {
            projects = (await window.BWApi.apiFetch(`/api/projects?account=${accountId}&includeArchived=true`)).projects;
            document.getElementById('txn-project').innerHTML = projectOptionsHtml();
            document.getElementById('txn-project-group').hidden = false;
        }

        document.getElementById('account-name').textContent = account.name;
        document.getElementById('last-reconciled-info').textContent = account.lastReconciledDate
            ? `Last reconciled ${window.BWDate.formatDate(account.lastReconciledDate)}`
            : '';
        currentBalanceCents = account.balanceCents;
        renderAccountBalance();

        simplefinConnectionId = account.simplefinConnection || null;

        document.getElementById('category-options').innerHTML = categories.map(c => `<option value="${BWEscape.html(c.name)}">`).join('');
        document.getElementById('bulk-category-select').innerHTML = '<option value="">— choose category —</option>' +
            categories.map(c => `<option value="${c.id}">${BWEscape.html(c.name)}</option>`).join('');
        const groupOptionsHtml = '<option value="">— pick a group —</option>' +
            categoryGroups.map(g => `<option value="${g.id}">${BWEscape.html(g.name)}</option>`).join('');
        document.getElementById('txn-category-new-group').innerHTML = groupOptionsHtml;
        // Transfers are only offered between your own accounts — a shared
        // account's owner may have other accounts we can't see or transfer
        // to/from (no cross-owner transfers at all, per
        // transactionsController.js's createTransfer), so the transfer
        // option is hidden entirely for a shared register (see
        // applyAccessControls below).
        document.getElementById('txn-transfer-account').innerHTML = accounts
            .filter(a => a.id !== accountId)
            .map(a => `<option value="${a.id}">${BWEscape.html(a.name)}</option>`).join('');
        document.getElementById('payee-options').innerHTML = payees.map(p => `<option value="${BWEscape.html(p.name)}">`).join('');
        renderQuickLinks();
        applyAccessControls();
    }

    // Hides every write control when we only have read-only access to this
    // account's register — a readwrite share still gets the full editing
    // UI (per the Phase 2 access tiers), just scoped to this one account.
    // Adds a page-level class (.register-readonly, see
    // public/scss/components/_tables.scss) that CSS uses to hide each row's
    // edit/delete buttons and disable click-to-edit cells, since those are
    // generated per-row in transactionRow() rather than being fixed
    // elements this function could grab once.
    function applyAccessControls() {
        const readonly = accountRole === 'readonly';
        const isShared = accountRole !== 'owner';
        // Home/Vehicle accounts (see ASSET_TYPES above) don't do transfers
        // or splits — there's only ever one "account" involved in a value
        // update — so the full form's whole reason to exist doesn't apply;
        // hiding the entry point avoids offering a form that's just
        // confusing/irrelevant for what this account actually tracks.
        const isAsset = ASSET_TYPES.includes(accountType);
        document.getElementById('toggle-advanced-form-link').parentElement.style.display = (readonly || isAsset) ? 'none' : '';
        document.getElementById('qa-full-form-btn').hidden = isAsset;
        document.querySelector('.quick-add-row').style.display = readonly ? 'none' : '';
        document.getElementById('txn-is-transfer').parentElement.style.display = isShared ? 'none' : '';
        // Same reasoning as the "is transfer" checkbox above — #accounts
        // only ever lists accounts you own, so the "transfer to/from"
        // picker would offer nothing usable (and the server would reject a
        // cross-owner pick anyway) while managing a shared account.
        document.getElementById('convert-to-transfer-btn').style.display = isShared ? 'none' : '';
        document.querySelector('.page-register').classList.toggle('register-readonly', readonly);
        document.getElementById('select-all-checkbox').closest('th').style.display = readonly ? 'none' : '';
        if (readonly) document.getElementById('bulk-actions-bar').hidden = true;
        // The Import page's account picker only ever lists accounts you own
        // (see /api/accounts — accountsController.js's list()), so linking
        // there from a shared account's register would just land on the
        // picker showing none of the accounts you meant, silently defaulted
        // to whichever owned account sorts first. Owner-only avoids that
        // dead end rather than trying to teach imports about shared access.
        document.getElementById('import-link').style.display = isShared ? 'none' : '';
        // Same owner-only reasoning as Import above — the SimpleFIN
        // connection belongs to the account's owner, and syncing writes
        // transactions the same way a collaborator can't via a shared
        // register's own write controls.
        document.getElementById('sync-now-btn').hidden = !simplefinConnectionId || isShared;
        // Same "no single account balance to match a statement against"
        // reasoning as the asset-type checks above.
        document.getElementById('reconcile-btn').hidden = readonly || isAsset;
        document.getElementById('apply-rules-btn').hidden = readonly || isAsset;

        // ── Simplified view for Home/Vehicle accounts — Import (CSV/OFX
        // bank exports don't apply to a house) is hidden; "Balance" is
        // relabeled since it's really an estimated value; and an
        // instructions card offers a jumping-off point to look up a current
        // estimate. The Forecast card is repurposed rather than hidden —
        // projecting a value that only moves via occasional manual updates
        // isn't meaningful, but the actual value-over-time history is (see
        // loadForecastChart's isAsset branch below). Column hiding itself is
        // applyColumnPreferences' job (called again here since accountType
        // has just become known).
        document.getElementById('import-link').hidden = isAsset;
        document.querySelector('#register-forecast-card h3').textContent = isAsset ? 'Value History' : 'Forecast';
        document.getElementById('account-balance-label').textContent = isAsset ? 'Estimated value' : 'Balance';
        // Amount means "the new estimated value" here, not a change to
        // apply — see the qa-add-btn handler, which derives the actual
        // signed transaction delta from this. Relabeled to "Value" in the
        // header for the same reason (Balance is hidden entirely on an
        // asset register — see ASSET_HIDDEN_COLUMNS — since it'd just
        // duplicate this column on every row).
        // Only the header's leading text node is replaced — assigning
        // .textContent would also delete its child .col-resize-handle (see
        // "Resizable column widths" below), and this runs on every load.
        const amountLabelNode = document.querySelector('th[data-col="amount"]').firstChild;
        amountLabelNode.nodeValue = isAsset ? 'Value' : 'Amount';
        const qaAmount = document.getElementById('qa-amount');
        qaAmount.placeholder = isAsset ? '17,882.00' : '-45.00';
        qaAmount.title = isAsset ? 'The new estimated value — not a change amount' : '';
        const instructionsCard = document.getElementById('asset-instructions-card');
        const source = assetValueSource();
        if (isAsset && source) {
            document.getElementById('asset-instructions-link').href = source.url;
            document.getElementById('asset-instructions-link').textContent = source.label;
            document.getElementById('asset-instructions-caveat').textContent = assetInstructionsCaveat();
            instructionsCard.hidden = false;
        } else {
            instructionsCard.hidden = true;
        }
        applyColumnPreferences();
    }

    // Resolves a typed category name to an id, creating the category (in the
    // group picked in the "new category" select) if it doesn't exist yet —
    // same pattern as resolvePayee/resolveTags below.
    async function resolveCategory(name, groupId) {
        if (!name) return null;
        const existing = categories.find(c => c.name.toLowerCase() === name.toLowerCase());
        if (existing) return existing.id;
        if (!groupId) throw new Error(`"${name}" isn't an existing category — pick a group to create it in`);
        const created = await window.BWApi.apiFetch(`/api/categories?account=${accountId}`, { method: 'POST', body: { name, group: groupId } });
        categories.push(created);
        return created.id;
    }

    // Walks `orderedTransactions` newest-first, seeded from the account's
    // real CURRENT balance and subtracting each transaction's own amount to
    // step to the balance just before it — rather than seeding from the
    // starting balance and walking the other way — so this stays correct
    // even when the register's history is limited to a rolling window (see
    // the registerHistory preference) and the oldest loaded row isn't
    // actually the account's first-ever transaction. Callers decide what
    // "newest-first" means for the input order: for the 'manual' sort mode
    // that's the drag-and-drop DISPLAY order (so dragging a row recalculates
    // every balance between its old and new spot, same as physically
    // re-ordering entries in a paper ledger would); for date-based sort
    // modes it's always by date regardless of how rows are displayed — see
    // loadTransactions' balanceOrder.
    function computeRunningBalances(orderedTransactions) {
        let running = currentBalanceCents;
        const balanceById = new Map();
        for (let i = 0; i < orderedTransactions.length; i++) {
            const t = orderedTransactions[i];
            balanceById.set(t.id, running);
            running -= t.amountCents;
        }
        return balanceById;
    }

    // The sort the rows on screen were loaded with. A drag reads its direction from this rather than from
    // preferences.registerSort, which changes to 'manual' before the rows are redrawn.
    let renderedSort = 'newest';

    // Re-derives balances from the register's current on-screen row order
    // (after a drag-and-drop reorder) and patches each row's balance cell in
    // place — no re-fetch needed, since a drag already leaves the DOM in the
    // new order (see dragReorder.js's live insertBefore during dragover).
    function refreshBalanceDisplay() {
        const tbody = document.getElementById('register-tbody');
        const rows = [...tbody.querySelectorAll('tr[data-drag-id]')];
        const orderedTransactions = rows.map(tr => transactionsById.get(tr.dataset.dragId)).filter(Boolean);
        const balanceById = computeRunningBalances(window.BWDragReorder.newestFirst(orderedTransactions, renderedSort));
        rows.forEach(tr => {
            const t = transactionsById.get(tr.dataset.dragId);
            if (!t) return;
            const cell = tr.querySelector('.js-balance-cell');
            const balanceCents = balanceById.get(t.id);
            const masked = preferences.registerMask && preferences.registerMask.balance;
            cell.textContent = window.BWMoney.formatCents(balanceCents, masked);
            cell.classList.remove('money-positive', 'money-negative', 'money-masked');
            cell.classList.add(masked ? 'money-masked' : (balanceCents < 0 ? 'money-negative' : 'money-positive'));
        });
    }

    function isFiltering() {
        return Object.values(filterState).some(v => v);
    }

    // ── Asset value history ──────────────────────────────────────────
    // Home/Vehicle entries are stored as signed changes (every balance and
    // net-worth sum adds them up), but the register shows and edits the value
    // itself. Each helper below keeps every OTHER entry's value, and so the
    // account's latest value, exactly as it was: the entry just newer than
    // the one being added, edited or deleted absorbs the difference.
    let currentBalanceOrder = [];

    function isAssetAccount() {
        return ASSET_TYPES.includes(accountType);
    }

    function assetNewerEntry(t) {
        const i = currentBalanceOrder.findIndex(x => x.id === t.id);
        return i > 0 ? currentBalanceOrder[i - 1] : null;
    }

    async function assetSaveValue(t, valueCents, extraBody) {
        const priorValue = currentBalanceById.get(t.id) - t.amountCents;
        const amountCents = valueCents - priorValue;
        const newer = assetNewerEntry(t);
        await window.BWApi.apiFetch(`/api/transactions/${t.id}`, { method: 'PUT', body: { ...extraBody, amountCents } });
        if (newer && amountCents !== t.amountCents) {
            await window.BWApi.apiFetch(`/api/transactions/${newer.id}`, {
                method: 'PUT', body: { amountCents: newer.amountCents - (amountCents - t.amountCents) }
            });
        }
    }

    async function assetCreateValue(date, valueCents, body) {
        const at = new Date(date).getTime();
        const olderIdx = currentBalanceOrder.findIndex(x => new Date(x.date).getTime() <= at);
        let priorValue;
        let newer = null;
        if (olderIdx >= 0) {
            priorValue = currentBalanceById.get(currentBalanceOrder[olderIdx].id);
            newer = olderIdx > 0 ? currentBalanceOrder[olderIdx - 1] : null;
        } else if (currentBalanceOrder.length) {
            const oldest = currentBalanceOrder[currentBalanceOrder.length - 1];
            priorValue = currentBalanceById.get(oldest.id) - oldest.amountCents;
            newer = oldest;
        } else {
            priorValue = currentBalanceCents;
        }
        const amountCents = valueCents - priorValue;
        await window.BWApi.apiFetch('/api/transactions', { method: 'POST', body: { ...body, amountCents } });
        if (newer && amountCents) {
            await window.BWApi.apiFetch(`/api/transactions/${newer.id}`, { method: 'PUT', body: { amountCents: newer.amountCents - amountCents } });
        }
    }

    function transactionRow(t, balanceCents) {
        const tr = document.createElement('tr');
        // Dragging works regardless of sort mode — see the reorder handler
        // in init() below, which switches the sort preference to 'manual'
        // the moment a row actually gets dragged, so the new position
        // sticks instead of snapping back to date order on next load.
        // Disabled while a filter narrows the list: the drop would be made
        // between rows that aren't neighbors, so where it lands among the
        // hidden ones isn't what it looks like. (The history window is fine:
        // reorder() only rearranges the posted rows among themselves.)
        tr.draggable = accountRole !== 'readonly' && !isFiltering();
        tr.dataset.dragId = t.id;
        const category = BWEscape.html(t.category ? t.category.name : (t.splits && t.splits.length ? 'Split' : (t.transferAccount ? 'Transfer' : '')));
        // Autopay is denormalized onto the transaction at posting time (see
        // models/transaction.js) — no schedule lookup needed here. When the
        // schedule had a source account, this leg's own transferAccount IS
        // that source (see services/database/transactions.js's
        // createAutopayOccurrence), so it doubles as the "drafted from"
        // account for the tooltip; on the source account's OWN register the
        // draft leg shows this same badge next to its "Transfer" category text.
        const autopayFromName = t.transferAccount ? (accounts.find(a => a.id === t.transferAccount)?.name || null) : null;
        const autopayColor = window.BWBadgeColor.badgeStyle(preferences.badgeColors && preferences.badgeColors.autopay);
        const autopayBadge = t.autopay
            ? ` <span class="badge" style="${autopayColor}" title="Autopay${autopayFromName ? ' — drafted from ' + BWEscape.html(autopayFromName) : ''}">⟳ Autopay</span>`
            : '';
        const maskAmount = preferences.registerMask && preferences.registerMask.amount;
        const maskBalance = preferences.registerMask && preferences.registerMask.balance;
        // An asset register is a value history: its Value column shows the
        // value as of that entry (the running balance), not the stored change.
        const shownAmountCents = isAssetAccount() ? balanceCents : t.amountCents;
        const amountClass = maskAmount ? 'money-masked' : (shownAmountCents < 0 ? 'money-negative' : 'money-positive');
        const balanceClass = maskBalance ? 'money-masked' : (balanceCents < 0 ? 'money-negative' : 'money-positive');
        const isCleared = t.cleared !== 'pending';
        const isReconciled = t.cleared === 'reconciled';
        // Bulk category selection is offered for plain transactions only —
        // a transfer has no category at all, and a split transaction's
        // category lives per-split (see startCellEdit's identical guard on
        // the category cell), so both get a disabled, unchecked checkbox
        // rather than being silently skipped by a bulk apply.
        const hasSplits = !!(t.splits && t.splits.length > 0);
        const bulkDisabled = accountRole === 'readonly' || !!t.transferId || hasSplits;
        const bulkTitle = t.transferId ? "Transfers can't be bulk-edited"
            : (t.splits && t.splits.length ? 'Split transactions must be edited individually' : 'Select for bulk actions');
        tr.innerHTML = `
            <td class="row-select-cell" style="text-align:center;">
                <input type="checkbox" class="row-select-checkbox" data-select-id="${t.id}" title="${bulkTitle}" ${bulkDisabled ? 'disabled' : ''}>
            </td>
            <td class="drag-handle" title="${isFiltering() ? 'Clear filters to reorder' : 'Drag to reorder'}">⠿</td>
            <td class="editable-cell" data-col="date">${window.BWDate.formatDate(t.date)}</td>
            <td class="editable-cell" data-col="payee">${BWEscape.html(t.payee ? t.payee.name : '')}${autopayBadge}</td>
            <td class="editable-cell" data-col="category">${category}</td>
            <td class="editable-cell" data-col="notes" title="${escapeAttr(t.notes || '')}">${BWEscape.html(t.notes || '')}</td>
            <td class="editable-cell" data-col="tags">${(t.tags || []).map(tag => `<span class="badge">${BWEscape.html(tag.name)}</span>`).join(' ')}</td>
            <td class="money editable-cell ${amountClass}" data-col="amount">${window.BWMoney.formatCents(shownAmountCents, maskAmount)}</td>
            <td class="money js-balance-cell ${balanceClass}" data-col="balance">${window.BWMoney.formatCents(balanceCents, maskBalance)}</td>
            <td data-col="cleared">
                <button type="button" class="cleared-toggle ${isReconciled ? 'cleared-toggle-reconciled' : (isCleared ? 'cleared-toggle-on' : 'cleared-toggle-off')}"
                        data-cleared-toggle
                        ${(t.transferId && !isReconciled && isCleared) ? 'disabled' : ''}
                        title="${isReconciled ? 'Reconciled — click to unreconcile'
                            : (t.transferId && isCleared ? 'A transfer moves money between your own accounts, so it\'s cleared automatically'
                                : (isCleared ? 'Cleared — click to mark pending' : 'Pending — click to mark cleared'))}">${isReconciled ? '🔒' : (isCleared ? '✓' : '✕')}</button>
            </td>
            <td class="row-actions">
                <button type="button" class="btn btn-secondary btn-sm icon-btn" data-edit title="Edit">✎</button>
                <button type="button" class="btn btn-secondary btn-sm icon-btn" data-create-schedule ${hasSplits ? 'disabled' : ''} title="${hasSplits ? "Split transactions can't be turned into a schedule yet" : 'Create a schedule from this entry'}">📅</button>
                <button type="button" class="btn btn-danger btn-sm icon-btn" data-delete title="Delete">🗑</button>
            </td>
        `;
        tr.querySelector('[data-edit]').addEventListener('click', () => startEdit(t));
        if (!hasSplits) tr.querySelector('[data-create-schedule]').addEventListener('click', () => createScheduleFromTransaction(t));
        tr.querySelector('[data-delete]').addEventListener('click', () => deleteTransaction(t.id));
        tr.querySelector('[data-cleared-toggle]').addEventListener('click', () => toggleCleared(t));
        const selectCb = tr.querySelector('.row-select-checkbox');
        if (!bulkDisabled) {
            selectCb.checked = selectedIds.has(t.id);
            selectCb.addEventListener('change', () => {
                if (selectCb.checked) selectedIds.add(t.id); else selectedIds.delete(t.id);
                updateBulkBar();
            });
        }
        tr.querySelectorAll('.editable-cell').forEach((td) => {
            td.addEventListener('click', () => startCellEdit(tr, td, t));
        });
        applyColumnOrder(tr, normalizedColumnOrder());
        return tr;
    }

    // ── Click-to-edit register cells ─────────────────────────────────
    // Click any editable cell (date/payee/category/notes/tags/amount) to
    // turn it into an inline input, spreadsheet-style — commits on Enter or
    // blur, cancels on Escape. Payee/category reuse the same #payee-options
    // / #category-options <datalist> the quick-add row and full form use,
    // for live suggestions from past entries.
    let editingCell = null;

    // Field values land in an HTML attribute (value="...") below, unlike
    // the rest of this file which sets .value as a DOM property — a stray
    // `"` in a note or payee name (plausible from a CSV import) could
    // otherwise break out of the attribute and inject markup.
    function escapeAttr(str) {
        return String(str).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
    }

    function cellInputHtml(col, t) {
        switch (col) {
            case 'date': return `<input type="date" value="${window.BWDate.toDateInputValue(t.date)}">`;
            case 'payee': return `<input type="text" list="payee-options" value="${escapeAttr(t.payee ? t.payee.name : '')}">`;
            case 'category': return `<input type="text" list="category-options" value="${escapeAttr(t.category ? t.category.name : '')}">`;
            case 'notes': return `<input type="text" value="${escapeAttr(t.notes || '')}">`;
            case 'tags': return `<input type="text" value="${escapeAttr((t.tags || []).map(tag => tag.name).join(', '))}">`;
            case 'amount': return `<input type="number" step="0.01" value="${((isAssetAccount() ? currentBalanceById.get(t.id) : t.amountCents) / 100).toFixed(2)}">`;
            default: return null;
        }
    }

    // Resolves the input's raw value to the partial PUT body for this
    // column — same name-to-id resolution (creating a payee/tag if it's
    // new) the full form and quick-add row use. Category is deliberately
    // NOT auto-created here — there's no room in a single cell to also pick
    // a category group, so an unrecognized name throws (same message
    // resolveCategory always gives), same as if you'd left the group picker
    // blank in the full form.
    async function resolveCellValue(col, rawValue) {
        switch (col) {
            case 'date': {
                if (!rawValue) throw new Error('Date is required');
                return { date: rawValue };
            }
            case 'payee': return { payee: await resolvePayee(rawValue.trim()) };
            case 'category': return { category: await resolveCategory(rawValue.trim(), null) };
            case 'notes': return { notes: rawValue };
            case 'tags': return { tags: await resolveTags(rawValue) };
            case 'amount': {
                const amountCents = window.BWMoney.toCents(rawValue || 0);
                if (!amountCents) throw new Error('Amount is required');
                return { amountCents };
            }
            default: return {};
        }
    }

    function startCellEdit(tr, td, t) {
        if (editingCell) return;
        if (accountRole === 'readonly') return;
        if (t.transferId) {
            alert("Transfers can't be edited directly — delete and recreate the transfer instead.");
            return;
        }
        const col = td.dataset.col;
        if (col === 'category' && t.splits && t.splits.length) {
            alert('This transaction uses split categories — use the full form (✎) to edit them.');
            return;
        }
        const html = cellInputHtml(col, t);
        if (!html) return;

        const originalHtml = td.innerHTML;
        // Dragging is only wired up in manual sort mode (see transactionRow),
        // but an ancestor's draggable="true" still intercepts mousedown
        // inside a plain text input and breaks click-to-place-cursor/select —
        // suspend it for the duration of this edit.
        const wasDraggable = tr.draggable;
        tr.draggable = false;
        td.innerHTML = html;
        const input = td.querySelector('input');
        input.focus();
        if (input.type !== 'date') input.select();

        // Clears editingCell (so the blur commit() fires below can't re-enter)
        // BEFORE touching the DOM — replacing td's innerHTML destroys the
        // still-focused input, which fires a synchronous blur, which would
        // otherwise re-invoke commit() with editingCell still truthy.
        function exit() {
            editingCell = null;
            tr.draggable = wasDraggable;
        }
        function cancel() {
            if (!editingCell) return;
            exit();
            td.innerHTML = originalHtml;
        }
        async function commit() {
            if (!editingCell) return;
            const rawValue = input.value;
            try {
                if (col === 'amount' && isAssetAccount()) {
                    if (rawValue === '') throw new Error('Estimated value is required');
                    exit();
                    await assetSaveValue(t, window.BWMoney.toCents(rawValue), {});
                    await loadReferenceData();
                    await loadTransactions();
                    return;
                }
                const body = await resolveCellValue(col, rawValue);
                exit(); // resolveCellValue's own network calls shouldn't re-enter commit/cancel
                await window.BWApi.apiFetch(`/api/transactions/${t.id}`, { method: 'PUT', body });
                await loadReferenceData();
                await loadTransactions();
            } catch (err) {
                exit();
                td.innerHTML = originalHtml;
                showError(err);
            }
        }

        editingCell = { cancel, commit };
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') { e.preventDefault(); commit(); }
            else if (e.key === 'Escape') { e.preventDefault(); cancel(); }
        });
        input.addEventListener('blur', () => commit());
    }

    // Clicking toggles between 'pending' and 'cleared' as before. A
    // 'reconciled' transaction is locked in by a finished reconcile session
    // (see the Reconcile modal below) — clicking it still allows breaking
    // that lock, but only after an explicit confirmation, through the
    // dedicated unreconcile endpoint (services/database/transactions.js's
    // unreconcile() — it also backs this transaction's amount out of the
    // account's reconcile checkpoint; a plain PUT no longer accepts moving a
    // transaction OUT of 'reconciled' at all, precisely so that can't be
    // skipped). Updates the button in place rather than reloading the whole
    // register.
    async function toggleCleared(t) {
        if (accountRole === 'readonly') return;
        if (t.cleared === 'reconciled') {
            const ok = confirm('This transaction is reconciled and locked in from a past statement. Unreconciling it will reappear as a candidate next time you reconcile this account — unreconcile it anyway?');
            if (!ok) return;
            try {
                const updated = await window.BWApi.apiFetch(`/api/transactions/${t.id}/unreconcile`, { method: 'POST' });
                t.cleared = updated.cleared;
                const btn = document.querySelector(`tr[data-drag-id="${t.id}"] [data-cleared-toggle]`);
                btn.textContent = '✓';
                btn.title = 'Cleared — click to mark pending';
                btn.classList.remove('cleared-toggle-reconciled');
                btn.classList.add('cleared-toggle-on');
            } catch (err) {
                showError(err);
            }
            return;
        }
        // Plain pending<->cleared toggle. A transfer only reaches here while
        // pending (converted from a pending entry); once cleared it is disabled.
        const next = t.cleared === 'cleared' ? 'pending' : 'cleared';
        try {
            const updated = await window.BWApi.apiFetch(`/api/transactions/${t.id}`, { method: 'PUT', body: { cleared: next } });
            t.cleared = updated.cleared;
            const btn = document.querySelector(`tr[data-drag-id="${t.id}"] [data-cleared-toggle]`);
            const isCleared = t.cleared !== 'pending';
            btn.textContent = isCleared ? '✓' : '✕';
            btn.title = isCleared ? 'Cleared — click to mark pending' : 'Pending — click to mark cleared';
            btn.classList.remove('cleared-toggle-reconciled');
            btn.classList.toggle('cleared-toggle-on', isCleared);
            btn.classList.toggle('cleared-toggle-off', !isCleared);
        } catch (err) {
            showError(err);
        }
    }

    // ── Register preferences (columns shown, upcoming schedules) ────
    // Persisted on the logged-in user (see /api/auth/preferences) so they
    // follow the account across devices, not just this browser.
    async function loadPreferences() {
        try {
            preferences = await window.BWApi.apiFetch('/api/auth/preferences');
        } catch (err) {
            preferences = DEFAULT_PREFERENCES;
        }
        applyColumnPreferences();
    }

    // Tolerates a stored order that doesn't exactly match DEFAULT_COLUMN_ORDER
    // (missing a key — e.g. a column added in a later release — or carrying
    // an unknown one) rather than discarding the whole thing: known keys
    // keep the saved order, anything missing gets appended at the end in
    // its default position. controllers/authController.js's
    // sanitizeColumnOrder rejects genuinely malformed input at save time, so
    // this is just a soft self-heal for the one legitimate way a stored
    // order can drift out of sync with the app.
    function normalizedColumnOrder() {
        const stored = Array.isArray(preferences.registerColumnOrder) ? preferences.registerColumnOrder : [];
        const known = stored.filter((key) => DEFAULT_COLUMN_ORDER.includes(key));
        const missing = DEFAULT_COLUMN_ORDER.filter((key) => !known.includes(key));
        return [...known, ...missing];
    }

    // Reorders `parent`'s own [data-col] children (a <colgroup>, a <thead>
    // row, the filter/quick-add rows, or one register <tr>) to match `order`
    // — moving each one, in order, to just before whichever child ISN'T a
    // data column (the trailing row-actions cell/col, always last — see
    // views/accounts/show.ejs's table markup). Leading fixed cells (the
    // checkbox/drag-handle columns) are never touched since they have no
    // data-col to match. Safe to call repeatedly/on an already-ordered
    // parent — inserting an element already in the right place is a no-op.
    function applyColumnOrder(parent, order) {
        if (!parent) return;
        const anchor = parent.lastElementChild;
        order.forEach((key) => {
            const cell = parent.querySelector(`:scope > [data-col="${key}"]`);
            if (cell) parent.insertBefore(cell, anchor);
        });
    }

    function applyColumnPreferences() {
        const table = document.querySelector('.register-table');
        const isAsset = ASSET_TYPES.includes(accountType);
        // Switches the table off fixed layout for an asset register (see
        // public/scss/components/_tables.scss's .asset-register) — fixed
        // layout's column-width math broke down once 4 of 8 toggleable
        // columns were hidden at once, overlapping headers and squeezing
        // the Amount input/Add button into an unusable sliver.
        table.classList.toggle('asset-register', isAsset);
        Object.keys(COLUMN_LABELS).forEach((key) => {
            const forceHidden = isAsset && ASSET_HIDDEN_COLUMNS.includes(key);
            // Notes is the only column with no fixed width in the colgroup
            // (accounts/show.ejs) — it's the flexible one table-layout:fixed
            // relies on to take up whatever space the fixed-width columns
            // don't. Force it visible on an asset account regardless of the
            // user's own saved preference (they may have hidden it globally
            // on an unrelated account): losing it here doesn't just remove
            // the one place to note *why* a value changed, it also breaks
            // the whole row layout with no flexible column left at all.
            const forceVisible = isAsset && key === 'notes';
            table.classList.toggle(`hide-col-${key}`, !forceVisible && (forceHidden || !preferences.registerColumns[key]));
        });
        const order = normalizedColumnOrder();
        applyColumnOrder(table.querySelector('colgroup'), order);
        applyColumnOrder(table.querySelector('thead tr'), order);
        applyColumnOrder(document.querySelector('.filter-row'), order);
        applyColumnOrder(document.querySelector('.quick-add-row'), order);
        applyColumnWidths();
        updateStickyOffset();
    }

    // The quick-add row is sticky too (see _tables.scss) and has to sit just
    // below the sticky header instead of overlapping it, but the header's
    // height depends on font/zoom so it's measured rather than hardcoded.
    // Set via CSSOM (a custom property on the table), which the CSP allows.
    function updateStickyOffset() {
        const table = document.querySelector('.register-table');
        const head = table && table.querySelector('thead');
        if (head) table.style.setProperty('--register-head-height', `${head.offsetHeight}px`);
    }
    window.addEventListener('resize', updateStickyOffset);

    // ── Resizable column widths ──────────────────────────────────────
    // The stock widths are whatever accounts/show.ejs's <colgroup> declares
    // inline, captured once up front so "reset" can put them back without
    // this file duplicating (and drifting from) those numbers. Notes has no
    // width there — it's the flexible column — so it's neither resizable nor
    // captured. A user's dragged widths live in preferences.registerColumnWidths
    // ({ colKey: px }, only for columns they've actually resized).
    // Parsed from the attribute's TEXT rather than read via col.style.width:
    // the CSP (server.js's styleSrc — nonce, no 'unsafe-inline') makes the
    // browser ignore inline style="" attributes, so col.style.width comes
    // back empty even though the attribute is right there in the DOM.
    // Setting .style.width from script (applyColumnWidths below) is CSSOM,
    // which the CSP allows.
    const DEFAULT_COLUMN_WIDTHS = {};
    document.querySelectorAll('.register-table colgroup col[data-col]').forEach((col) => {
        const match = /width\s*:\s*(\d+(?:\.\d+)?px)/i.exec(col.getAttribute('style') || '');
        if (match) DEFAULT_COLUMN_WIDTHS[col.dataset.col] = match[1];
    });
    const MIN_COLUMN_WIDTH_PX = 20;
    const MAX_COLUMN_WIDTH_PX = 500;

    function clampColumnWidth(px) {
        return Math.min(MAX_COLUMN_WIDTH_PX, Math.max(MIN_COLUMN_WIDTH_PX, Math.round(px)));
    }

    function savedColumnWidths() {
        return (preferences && preferences.registerColumnWidths) || {};
    }

    // Sets each resizable <col>'s inline width to the saved value, or back to
    // its stock one. Skipped for a Home/Vehicle account: its register uses
    // auto layout with its own CSS widths (see _tables.scss's .asset-register
    // and applyColumnPreferences), where a <col> width is only a hint and
    // dragging would appear to do nothing — the handles are hidden there too.
    function applyColumnWidths() {
        const isAsset = ASSET_TYPES.includes(accountType);
        const widths = savedColumnWidths();
        Object.keys(DEFAULT_COLUMN_WIDTHS).forEach((key) => {
            const col = document.querySelector(`.register-table colgroup col[data-col="${key}"]`);
            if (!col) return;
            col.style.width = (!isAsset && widths[key]) ? `${widths[key]}px` : DEFAULT_COLUMN_WIDTHS[key];
        });
    }

    async function saveColumnWidths(registerColumnWidths) {
        try {
            preferences = await window.BWApi.apiFetch('/api/auth/preferences', { method: 'PUT', body: { registerColumnWidths } });
            applyColumnWidths();
        } catch (err) {
            showError(err);
        }
    }

    // One grab-handle per resizable header cell, appended once — the handle
    // is a child of its <th>, so applyColumnOrder's moving of the <th>s
    // carries it along for free. Pointer events + capture (rather than
    // mouse events) so a drag keeps tracking after the pointer leaves the
    // thin handle, and works for touch too. The new width is applied live
    // to the <col> while dragging and only saved on release, so a drag is
    // one PUT rather than one per pixel. A double-click resets just that
    // column to its stock width.
    document.querySelectorAll('.register-table thead th[data-col]').forEach((th) => {
        const key = th.dataset.col;
        if (!DEFAULT_COLUMN_WIDTHS[key]) return;
        const col = document.querySelector(`.register-table colgroup col[data-col="${key}"]`);
        const handle = document.createElement('span');
        handle.className = 'col-resize-handle';
        handle.title = 'Drag to resize — double-click to reset this column';
        th.appendChild(handle);

        handle.addEventListener('pointerdown', (e) => {
            e.preventDefault();
            handle.setPointerCapture(e.pointerId);
            const startX = e.clientX;
            const startWidth = th.getBoundingClientRect().width;
            let width = startWidth;
            handle.classList.add('col-resize-active');
            const onMove = (ev) => {
                width = clampColumnWidth(startWidth + (ev.clientX - startX));
                col.style.width = `${width}px`;
            };
            const onUp = () => {
                handle.removeEventListener('pointermove', onMove);
                handle.removeEventListener('pointerup', onUp);
                handle.removeEventListener('pointercancel', onUp);
                handle.classList.remove('col-resize-active');
                if (width !== startWidth) saveColumnWidths({ ...savedColumnWidths(), [key]: width });
            };
            handle.addEventListener('pointermove', onMove);
            handle.addEventListener('pointerup', onUp);
            handle.addEventListener('pointercancel', onUp);
        });
        handle.addEventListener('dblclick', () => {
            const next = { ...savedColumnWidths() };
            delete next[key];
            saveColumnWidths(next);
        });
        // A click on the handle must never bubble into anything header-level.
        handle.addEventListener('click', (e) => e.stopPropagation());
    });

    document.getElementById('reset-widths-btn').addEventListener('click', () => saveColumnWidths({}));

    // `order`/`columns` are passed explicitly (rather than always reading
    // `preferences`) so the "Reset to default" button can render the
    // default layout into this same list without touching saved
    // preferences until "Save settings" is actually clicked — same
    // stage-then-save convention the rest of this panel already follows.
    function renderColumnToggles(order, columns) {
        // Payee/Category/Tags/Cleared are force-hidden on a Home/Vehicle
        // account regardless of this checkbox (see applyColumnPreferences),
        // and Notes is force-shown the same way — offering toggles for any
        // of them here would just be lying about what checking/unchecking
        // actually does. Trimmed down to the ones that genuinely still
        // respond to this preference on an asset account: Date, Amount,
        // Balance.
        const isAsset = ASSET_TYPES.includes(accountType);
        const shown = isAsset ? order.filter((key) => !ASSET_HIDDEN_COLUMNS.includes(key) && key !== 'notes') : order;
        document.getElementById('column-toggle-list').innerHTML = shown.map((key) => `
            <label class="checkbox-row col-toggle-row" draggable="true" data-drag-id="${key}" style="width:auto;">
                <span class="drag-handle" title="Drag to reorder">⠿</span>
                <input type="checkbox" class="col-toggle-checkbox" data-col-key="${key}" ${columns[key] ? 'checked' : ''}>
                ${COLUMN_LABELS[key]}
            </label>
        `).join('');
    }

    // ── Refresh — re-fetches this account's balance/transactions and
    // re-renders just the register table, no full page reload. Same two
    // calls loadReferenceData()/loadTransactions() every write handler in
    // this file already makes after its own change — this just exposes
    // that pair as its own button for "someone else may have changed
    // something, show me current data" without a real edit to trigger it.
    document.getElementById('refresh-register-btn').addEventListener('click', async () => {
        const btn = document.getElementById('refresh-register-btn');
        btn.disabled = true;
        try {
            await loadReferenceData();
            await loadTransactions();
        } catch (err) {
            showError(err);
        } finally {
            btn.disabled = false;
        }
    });

    // ── Sync Now — pulls new transactions for just this account's own
    // SimpleFIN connection (see controllers/simplefinController.js's
    // syncNow), same endpoint the Bank Sync page's own button hits. Hidden
    // entirely unless this account is actually linked (applyAccessControls
    // above).
    document.getElementById('sync-now-btn').addEventListener('click', async () => {
        if (!simplefinConnectionId) return;
        const btn = document.getElementById('sync-now-btn');
        const original = btn.textContent;
        btn.disabled = true;
        btn.textContent = '🔄 Syncing…';
        try {
            const result = await window.BWApi.apiFetch(`/api/simplefin/connections/${simplefinConnectionId}/sync`, { method: 'POST' });
            if (result.alreadyRunning) { alert(result.warnings[0]); return; }
            await loadReferenceData();
            await loadTransactions();
            alert(`Synced — imported ${result.created} new transaction${result.created === 1 ? '' : 's'}.${result.warnings.length ? '\n\nWarnings:\n' + result.warnings.join('\n') : ''}`);
        } catch (err) {
            showError(err);
        } finally {
            btn.disabled = false;
            btn.textContent = original;
        }
    });

    // ── Mask amounts/balances (privacy toggle) ───────────────────────
    document.getElementById('toggle-mask-btn').addEventListener('click', () => {
        const panel = document.getElementById('mask-panel');
        if (!panel.hidden) { panel.hidden = true; return; }
        document.getElementById('settings-panel').hidden = true;
        document.getElementById('mask-amount').checked = !!(preferences.registerMask && preferences.registerMask.amount);
        document.getElementById('mask-balance').checked = !!(preferences.registerMask && preferences.registerMask.balance);
        panel.hidden = false;
    });

    async function saveMaskPreference() {
        const registerMask = {
            amount: document.getElementById('mask-amount').checked,
            balance: document.getElementById('mask-balance').checked
        };
        try {
            preferences = await window.BWApi.apiFetch('/api/auth/preferences', { method: 'PUT', body: { registerMask } });
            renderAccountBalance();
            await loadTransactions();
        } catch (err) {
            showError(err);
        }
    }
    document.getElementById('mask-amount').addEventListener('change', saveMaskPreference);
    document.getElementById('mask-balance').addEventListener('change', saveMaskPreference);

    document.getElementById('toggle-settings-btn').addEventListener('click', () => {
        const panel = document.getElementById('settings-panel');
        if (!panel.hidden) { panel.hidden = true; return; }
        document.getElementById('mask-panel').hidden = true;
        renderColumnToggles(normalizedColumnOrder(), preferences.registerColumns);
        document.getElementById('pref-register-sort').value = preferences.registerSort || 'newest';
        document.getElementById('pref-show-upcoming').checked = preferences.upcomingSchedules.enabled;
        document.getElementById('pref-upcoming-amount').value = preferences.upcomingSchedules.amount;
        document.getElementById('pref-upcoming-unit').value = preferences.upcomingSchedules.unit;
        document.getElementById('pref-limit-history').checked = preferences.registerHistory.enabled;
        document.getElementById('pref-history-amount').value = preferences.registerHistory.amount;
        document.getElementById('pref-history-unit').value = preferences.registerHistory.unit;
        // Scheduled transactions (bills, autopay, etc.) don't apply to a
        // Home/Vehicle account, so the "show upcoming" section has nothing
        // to offer there — see ASSET_TYPES above.
        document.getElementById('upcoming-schedule-fields').hidden = ASSET_TYPES.includes(accountType);
        panel.hidden = false;
    });
    document.getElementById('cancel-settings-btn').addEventListener('click', () => {
        document.getElementById('settings-panel').hidden = true;
    });
    document.getElementById('reset-columns-btn').addEventListener('click', () => {
        // Only re-renders the toggle list with the default layout — doesn't
        // touch saved preferences (or the live register) until "Save
        // settings" is clicked, same staged-until-save convention as every
        // other field in this panel.
        renderColumnToggles(DEFAULT_COLUMN_ORDER, DEFAULT_PREFERENCES.registerColumns);
    });
    // Wired once against the list container itself (its identity never
    // changes — only its innerHTML is replaced by renderColumnToggles),
    // same reasoning as the register-tbody row reorder in init() below.
    // makeSortable already live-reorders the DOM as you drag, so
    // save-settings-btn's handler can just read the current DOM order at
    // save time — no need to track the reorder callback's own `ids` here.
    window.BWDragReorder.makeSortable(document.getElementById('column-toggle-list'), () => {});
    document.getElementById('save-settings-btn').addEventListener('click', async () => {
        const registerSort = document.getElementById('pref-register-sort').value;
        const registerColumns = {};
        document.querySelectorAll('.col-toggle-checkbox').forEach((cb) => { registerColumns[cb.dataset.colKey] = cb.checked; });
        const registerColumnOrder = [...document.querySelectorAll('#column-toggle-list [data-drag-id]')].map((el) => el.dataset.dragId);
        const upcomingSchedules = {
            enabled: document.getElementById('pref-show-upcoming').checked,
            amount: Math.max(1, Number(document.getElementById('pref-upcoming-amount').value) || 1),
            unit: document.getElementById('pref-upcoming-unit').value
        };
        const registerHistory = {
            enabled: document.getElementById('pref-limit-history').checked,
            amount: Math.max(1, Number(document.getElementById('pref-history-amount').value) || 1),
            unit: document.getElementById('pref-history-unit').value
        };
        try {
            preferences = await window.BWApi.apiFetch('/api/auth/preferences', { method: 'PUT', body: { registerSort, registerColumns, registerColumnOrder, upcomingSchedules, registerHistory } });
            applyColumnPreferences();
            document.getElementById('settings-panel').hidden = true;
            await loadTransactions();
        } catch (err) {
            showError(err);
        }
    });

    // ── Quick account links card ──────────────────────────────────────
    // Per-account (see models/user.js's preferences.quickAccountLinks) list
    // of other accounts to jump straight to from this one's register page —
    // e.g. Checking → its linked Savings and Credit Card. Only offers your
    // own accounts (the `accounts` array from loadReferenceData), same
    // owner-only scope as the transfer picker above.
    function renderQuickLinks() {
        const links = (preferences.quickAccountLinks && preferences.quickAccountLinks[accountId]) || [];
        const list = document.getElementById('quick-links-list');
        const byId = new Map(accounts.map(a => [a.id, a]));
        const html = links
            .map(id => byId.get(id))
            .filter(Boolean)
            .map(a => `<a href="/accounts/${a.id}">${BWEscape.html(a.name)}</a>`)
            .join('');
        list.innerHTML = html;
        document.getElementById('quick-links-empty').hidden = !!html;
    }

    document.getElementById('edit-quick-links-btn').addEventListener('click', () => {
        const links = new Set((preferences.quickAccountLinks && preferences.quickAccountLinks[accountId]) || []);
        const picker = document.getElementById('quick-links-picker');
        picker.innerHTML = accounts
            .filter(a => a.id !== accountId)
            .map(a => `
                <div class="checkbox-row">
                    <input type="checkbox" id="quick-link-${a.id}" data-account-id="${a.id}" ${links.has(a.id) ? 'checked' : ''}>
                    <label for="quick-link-${a.id}">${BWEscape.html(a.name)}</label>
                </div>
            `).join('') || '<p class="muted">No other accounts to link to yet.</p>';
        document.getElementById('quick-links-overlay').hidden = false;
    });
    document.getElementById('cancel-quick-links-btn').addEventListener('click', () => {
        document.getElementById('quick-links-overlay').hidden = true;
    });
    document.getElementById('save-quick-links-btn').addEventListener('click', async () => {
        const selected = [...document.querySelectorAll('#quick-links-picker input:checked')].map(cb => cb.dataset.accountId);
        try {
            preferences = await window.BWApi.apiFetch('/api/auth/preferences', {
                method: 'PUT',
                body: { quickAccountLinks: { [accountId]: selected } }
            });
            renderQuickLinks();
            document.getElementById('quick-links-overlay').hidden = true;
        } catch (err) {
            showError(err);
        }
    });

    // ── Upcoming (scheduled) transaction rows ────────────────────────
    // Read-only preview rows, not real Transactions — no drag id, no
    // edit/delete. Their Balance is a projection (see loadUpcomingRows),
    // marked as an estimate via the cell's title tooltip rather than an
    // inline character, since a "~" read like a stray minus sign at a glance.
    // The "⋯" button opens a modal to edit this occurrence (just this one /
    // this and the next N / this and every one after) or post it into a
    // real Transaction — see openOccurrenceModal below.
    function upcomingRow(occurrence) {
        const s = occurrence.schedule;
        const tr = document.createElement('tr');
        tr.className = 'upcoming-row';
        // Due (today or earlier, not yet posted) rows stay visible even when the upcoming list is collapsed.
        if (occurrence.isDue) tr.dataset.due = '1';
        // Mirrors transactionRow()'s own transfer handling — a transfer
        // schedule has no payee/category (server clears them, see
        // controllers/schedulesController.js), so the Payee column shows
        // the other side of the transfer and Category just reads "Transfer".
        // s.transferAccount is already the CONTEXTUAL counterparty (the
        // other account, whichever register you're viewing this from — see
        // schedulesController.js's serializeOccurrence), with its own
        // direction so the arrow points the right way either side.
        const category = BWEscape.html(s.category ? s.category.name : (s.splits && s.splits.length ? 'Split' : (s.transferAccount ? 'Transfer' : '')));
        const payeeCell = BWEscape.html(s.transferAccount ? `${s.transferAccount.direction === 'in' ? '←' : '→'} ${s.transferAccount.name}` : (s.payee ? s.payee.name : ''));
        const maskAmount = preferences.registerMask && preferences.registerMask.amount;
        const maskBalance = preferences.registerMask && preferences.registerMask.balance;
        const amountClass = maskAmount ? 'money-masked' : (s.amountCents < 0 ? 'money-negative' : 'money-positive');
        const balanceClass = maskBalance ? 'money-masked' : (occurrence.projectedBalanceCents < 0 ? 'money-negative' : 'money-positive');
        const badgeColors = preferences.badgeColors || {};
        const dueBadgeColor = window.BWBadgeColor.badgeStyle(occurrence.isDue ? badgeColors.due : badgeColors.scheduled);
        const autopayBadgeColor = window.BWBadgeColor.badgeStyle(badgeColors.autopay);
        tr.innerHTML = `
            <td></td>
            <td></td>
            <td data-col="date">${window.BWDate.formatDate(occurrence.date)}</td>
            <td data-col="payee">${payeeCell}</td>
            <td data-col="category">${category}</td>
            <td data-col="notes" title="${escapeAttr(s.notes || '')}">${BWEscape.html(s.notes || '')}</td>
            <td data-col="tags">${(s.tags || []).map(tag => `<span class="badge">${BWEscape.html(tag.name)}</span>`).join(' ')}</td>
            <td class="money ${amountClass}" data-col="amount">${window.BWMoney.formatCents(s.amountCents, maskAmount)}</td>
            <td class="money ${balanceClass}" data-col="balance" title="Estimated — assumes every scheduled item between now and here happens on time">${window.BWMoney.formatCents(occurrence.projectedBalanceCents, maskBalance)}</td>
            <td data-col="cleared"></td>
            <td class="row-actions">
                <span class="badge ${occurrence.isDue ? 'badge-warn' : ''}" style="${dueBadgeColor}" title="From schedule &quot;${BWEscape.html(s.name)}&quot; — projected, not a real transaction yet">${occurrence.isDue ? 'Due' : 'Scheduled'}</span>
                ${s.autopay ? `<span class="badge" style="${autopayBadgeColor}" title="Autopay${s.autopayFromAccount ? ' — drafted from ' + BWEscape.html(s.autopayFromAccount.name) : ''}">⟳</span>` : ''}
                ${accountRole === 'readonly' ? '' : '<button type="button" class="btn btn-secondary btn-sm icon-btn" data-occ-actions title="Edit or post this occurrence">⋯</button>'}
            </td>
        `;
        // Readonly access can still see upcoming occurrences (the access
        // table's "view upcoming only") but not open the edit/post modal —
        // matching schedulesController.js's requireAccountAccess({write:true})
        // on setOccurrenceOverride/postOccurrence.
        const actionsBtn = tr.querySelector('[data-occ-actions]');
        if (actionsBtn) actionsBtn.addEventListener('click', () => openOccurrenceModal(occurrence));
        applyColumnOrder(tr, normalizedColumnOrder());
        return tr;
    }

    // `sort` matches the register's own display sort ('newest'/'oldest'/
    // 'manual') so renderRegisterRows can place these rows to actually read
    // in chronological order alongside the real transactions — 'oldest'
    // flips the display pass below to soonest-first and gets rendered
    // AFTER the real transactions instead of pinned above them; 'manual'
    // has no inherent chronological direction (nothing here participates
    // in drag-and-drop) so it's treated the same as 'newest'.
    async function loadUpcomingRows(sort) {
        try {
            // With upcoming display off, the horizon collapses to "now" — only
            // one-off scheduled entries (always shown, see below) come back.
            const { enabled, amount, unit } = preferences.upcomingSchedules;
            const cutoff = new Date();
            if (enabled) {
                if (unit === 'years') cutoff.setFullYear(cutoff.getFullYear() + amount);
                else if (unit === 'months') cutoff.setMonth(cutoff.getMonth() + amount);
                else cutoff.setDate(cutoff.getDate() + amount);
            }

            // Projection now lives server-side (services/schedules/occurrenceProjection.js)
            // since it has to cross-reference which occurrences are already
            // posted (models/transaction.js's scheduleOccurrenceDate) and
            // merge in any per-occurrence overrides — data only the server
            // can efficiently query.
            const { occurrences: raw } = await window.BWApi.apiFetch(
                `/api/schedules/upcoming?account=${accountId}&cutoff=${cutoff.toISOString()}`
            );
            let occurrences = raw.map(o => ({ ...o, date: new Date(o.date), occurrenceDate: new Date(o.occurrenceDate) }));

            // Nearest-first to accumulate a projected balance outward from
            // the account's real current balance...
            occurrences.sort((a, b) => a.date - b.date);
            let running = currentBalanceCents;
            occurrences.forEach((o) => {
                running += o.schedule.amountCents;
                o.projectedBalanceCents = running;
            });
            // One-off scheduled entries can sit past the horizon (the server
            // projects out far enough to reach them, so the running balance
            // above already counts everything before them) — hide everything
            // else outside the horizon, and everything recurring when
            // upcoming display is off, but keep every one-off.
            occurrences = occurrences.filter(o => o.oneOff || o.isDue || (enabled && o.date <= cutoff));

            // ...then re-sorted for display to match the chosen direction —
            // furthest-first for 'newest'/'manual' (reads top-to-bottom the
            // same way the register does, landing right above today's real
            // transactions), soonest-first for 'oldest' (continues on from
            // the newest real transaction, which sits at the bottom there).
            // Reversed rather than re-sorted by date: several occurrences
            // usually share a day, and a date-only comparator leaves those
            // in accumulation order, so their running balances would read
            // backwards within the day while reading forwards across days.
            if (sort !== 'oldest') occurrences.reverse();
            return occurrences.map(upcomingRow);
        } catch (err) {
            showError(err);
            return [];
        }
    }

    // ── Edit / post an upcoming occurrence ───────────────────────────
    let occurrenceContext = null;

    function openOccurrenceModal(occurrence) {
        occurrenceContext = occurrence;
        const s = occurrence.schedule;
        document.getElementById('occ-modal-subtitle').textContent = `${s.name} — ${window.BWDate.formatDate(occurrence.date)}`;

        const hasSplits = s.splits && s.splits.length > 0;
        const isTransfer = !!s.transferAccount;
        document.getElementById('occ-edit-fields').hidden = hasSplits;
        document.getElementById('occ-edit-splits-note').hidden = !hasSplits;
        // Amount/notes still apply per-occurrence for a transfer schedule —
        // only payee/category don't (the server clears them, see
        // controllers/schedulesController.js), and which account it
        // transfers to isn't something an occurrence override can change
        // (see models/schedule.js).
        document.getElementById('occ-edit-transfer-note').hidden = hasSplits || !isTransfer;
        document.getElementById('occ-payee-group').hidden = isTransfer;
        document.getElementById('occ-category-group').hidden = isTransfer;
        // Same "doesn't apply to a transfer leg" exclusion as payee/category
        // above — see models/schedule.js's own tags field comment.
        document.getElementById('occ-tags-group').hidden = isTransfer;

        document.getElementById('occ-date').value = window.BWDate.toDateInputValue(occurrence.date);
        document.getElementById('occ-amount').value = (s.amountCents / 100).toFixed(2);
        document.getElementById('occ-payee').value = s.payee ? s.payee.name : '';
        document.getElementById('occ-category').value = s.category ? s.category.name : '';
        document.getElementById('occ-tags').value = (s.tags || []).map(tag => tag.name).join(', ');
        document.getElementById('occ-notes').value = s.notes || '';
        document.querySelector('input[name="occ-scope"][value="single"]').checked = true;
        document.getElementById('occ-scope-count-row').hidden = true;
        document.getElementById('occ-scope-count-input').value = 3;

        document.querySelector('input[name="occ-post-to"][value="scheduled"]').checked = true;
        document.getElementById('occ-post-custom-row').hidden = true;
        document.getElementById('occ-post-custom-date').value = window.BWDate.todayDateInputValue();

        document.getElementById('occurrence-overlay').hidden = false;
    }

    function closeOccurrenceModal() {
        document.getElementById('occurrence-overlay').hidden = true;
        occurrenceContext = null;
    }

    document.getElementById('occ-modal-cancel-btn').addEventListener('click', closeOccurrenceModal);

    document.querySelectorAll('input[name="occ-scope"]').forEach((radio) => {
        radio.addEventListener('change', () => {
            const scope = document.querySelector('input[name="occ-scope"]:checked').value;
            document.getElementById('occ-scope-count-row').hidden = scope !== 'count';
        });
    });
    document.querySelectorAll('input[name="occ-post-to"]').forEach((radio) => {
        radio.addEventListener('change', () => {
            const postTo = document.querySelector('input[name="occ-post-to"]:checked').value;
            document.getElementById('occ-post-custom-row').hidden = postTo !== 'custom';
        });
    });

    document.getElementById('occ-save-edit-btn').addEventListener('click', async () => {
        if (!occurrenceContext) return;
        try {
            const amountCents = window.BWMoney.toCents(document.getElementById('occ-amount').value || 0);
            const isTransfer = !!occurrenceContext.schedule.transferAccount;
            let payeeId = null;
            let categoryId = null;
            if (!isTransfer) {
                payeeId = await resolvePayee(document.getElementById('occ-payee').value.trim());
                const categoryName = document.getElementById('occ-category').value.trim();
                if (categoryName) {
                    const existing = categories.find(c => c.name.toLowerCase() === categoryName.toLowerCase());
                    if (!existing) throw new Error(`"${categoryName}" isn't an existing category — pick one from the list`);
                    categoryId = existing.id;
                }
            }
            const tagIds = isTransfer ? [] : await resolveTags(document.getElementById('occ-tags').value);
            const scope = document.querySelector('input[name="occ-scope"]:checked').value;
            await window.BWApi.apiFetch(`/api/schedules/${occurrenceContext.schedule.id}/occurrence`, {
                method: 'PUT',
                body: {
                    occurrenceDate: occurrenceContext.occurrenceDate.toISOString(),
                    date: document.getElementById('occ-date').value,
                    scope,
                    count: Number(document.getElementById('occ-scope-count-input').value) || 1,
                    amountCents,
                    category: categoryId,
                    payee: payeeId,
                    tags: tagIds,
                    notes: document.getElementById('occ-notes').value.trim()
                }
            });
            closeOccurrenceModal();
            await loadTransactions();
        } catch (err) {
            showError(err);
        }
    });

    function occScopeDescription() {
        const scope = document.querySelector('input[name="occ-scope"]:checked').value;
        if (scope === 'single') return 'this occurrence';
        if (scope === 'forever') return 'this and every occurrence after it';
        return `this and the next ${Number(document.getElementById('occ-scope-count-input').value) || 1} occurrences`;
    }

    document.getElementById('occ-delete-occ-btn').addEventListener('click', async () => {
        if (!occurrenceContext) return;
        if (!confirm(`Delete ${occScopeDescription()}? This can't be undone — they'll never be posted or shown as upcoming again.`)) return;
        try {
            const scope = document.querySelector('input[name="occ-scope"]:checked').value;
            await window.BWApi.apiFetch(`/api/schedules/${occurrenceContext.schedule.id}/occurrence`, {
                method: 'PUT',
                body: {
                    occurrenceDate: occurrenceContext.occurrenceDate.toISOString(),
                    scope,
                    count: Number(document.getElementById('occ-scope-count-input').value) || 1,
                    skip: true
                }
            });
            closeOccurrenceModal();
            await loadTransactions();
        } catch (err) {
            showError(err);
        }
    });

    document.getElementById('occ-delete-schedule-btn').addEventListener('click', async () => {
        if (!occurrenceContext) return;
        if (!confirm(`Delete the schedule "${occurrenceContext.schedule.name}" entirely? This can't be undone — every future occurrence goes with it (past posted transactions are unaffected).`)) return;
        try {
            await window.BWApi.apiFetch(`/api/schedules/${occurrenceContext.schedule.id}`, { method: 'DELETE' });
            closeOccurrenceModal();
            await loadTransactions();
        } catch (err) {
            showError(err);
        }
    });

    document.getElementById('occ-post-btn').addEventListener('click', async () => {
        if (!occurrenceContext) return;
        try {
            const postTo = document.querySelector('input[name="occ-post-to"]:checked').value;
            await window.BWApi.apiFetch(`/api/schedules/${occurrenceContext.schedule.id}/post`, {
                method: 'POST',
                body: {
                    occurrenceDate: occurrenceContext.occurrenceDate.toISOString(),
                    postTo,
                    customDate: postTo === 'custom' ? document.getElementById('occ-post-custom-date').value : undefined
                }
            });
            closeOccurrenceModal();
            // Posting an occurrence creates a real transaction, which
            // changes the account's stored balance — currentBalanceCents
            // has to be re-fetched (same as the quick-add handler above)
            // before loadTransactions() re-derives running balances from
            // it, or every balance in the register stays off-by-one-
            // occurrence until the next full page load.
            await loadReferenceData();
            await loadTransactions();
        } catch (err) {
            showError(err);
        }
    });

    // ── Forecast chart (collapsible, at the top of the register) ────────
    // Reuses the same projection the Dashboard's Account Balance forecast
    // widget is built from (services/reports/forecast.js via GET
    // /api/reports/forecast) — just rendered bigger/full-width here, with
    // an explicit "today" marker, and its past/future window sourced from
    // the register's OWN registerHistory/upcomingSchedules preferences
    // (Table settings) rather than a separate widget config, so it always
    // matches whatever window the register itself is showing. Its initial
    // value is a placeholder overwritten on first load from the account's
    // own forecastExpandedByDefault setting (Account settings) — see
    // loadReferenceData's forecastInitialized guard below.
    let forecastExpanded = true;
    let forecastInitialized = false;

    // Same "nice" (1/2/5 × 10^n) rounding as the Dashboard's forecast
    // widget (public/js/dashboard.js's niceStepCents) — each page keeps
    // its own small copy rather than sharing a module, matching this app's
    // existing convention.
    function niceStepCents(rangeCents, targetLines) {
        const roughDollars = Math.max(1, (rangeCents / 100) / targetLines);
        const magnitude = Math.pow(10, Math.floor(Math.log10(roughDollars)));
        const residual = roughDollars / magnitude;
        let niceResidual;
        if (residual < 1.5) niceResidual = 1;
        else if (residual < 3.5) niceResidual = 2;
        else if (residual < 7.5) niceResidual = 5;
        else niceResidual = 10;
        return niceResidual * magnitude * 100;
    }

    function forecastAxisLabelIndexes(count) {
        if (count <= 2) return [0, count - 1];
        return [0, Math.floor((count - 1) / 2), count - 1];
    }

    // Same "nice" as dashboard.js's identical findThresholdCrossings —
    // every distinct FUTURE dip below the threshold, not just the first
    // match in `rows` overall (past-then-future, so a historical dip could
    // otherwise hide every actually-upcoming one) and not one row per day
    // of a multi-day dip, just the moment each one starts. `wasBelow`
    // resets the moment the projected segment starts, so an account
    // already under threshold today still gets its first projected day
    // flagged.
    function findThresholdCrossings(rows, thresholdCents) {
        const crossings = [];
        let inProjected = false;
        let wasBelow = false;
        rows.forEach((r, i) => {
            if (r.projected && !inProjected) { inProjected = true; wasBelow = false; }
            if (!inProjected) return;
            const isBelow = r.balanceCents < thresholdCents;
            if (isBelow && !wasBelow) crossings.push({ ...r, index: i });
            wasBelow = isBelow;
        });
        return crossings;
    }

    // Same as dashboard.js's identical findThresholdDays — every individual
    // FUTURE calendar day below the threshold, not just the moment each dip
    // starts (that's findThresholdCrossings above, still used for the
    // chart's dots since the x-axis only has one position per occurrence).
    // Rows are sparse in the future segment (one point per schedule
    // occurrence, balance flat in between — see forecast.js), so each
    // below-threshold row's balance is expanded across every day up to (not
    // including) the next row's date. The final row has no following row to
    // bound it, so it only contributes its own day.
    function findThresholdDays(rows, thresholdCents) {
        const days = [];
        let inProjected = false;
        rows.forEach((r, i) => {
            if (r.projected && !inProjected) inProjected = true;
            if (!inProjected) return;
            if (r.balanceCents >= thresholdCents) return;
            const start = new Date(`${r.date}T00:00:00Z`);
            const next = rows[i + 1];
            const end = next ? new Date(`${next.date}T00:00:00Z`) : new Date(start.getTime() + 86400000);
            for (let d = new Date(start); d < end; d.setUTCDate(d.getUTCDate() + 1)) {
                days.push({ date: d.toISOString().slice(0, 10), balanceCents: r.balanceCents });
            }
        });
        return days;
    }

    // Same shape/mark classes as dashboard.js's buildForecastSvg, just a
    // much wider virtual canvas (full register width instead of one grid
    // cell) and an explicit "today" line — at this size the solid/dashed
    // line-style change alone is easy to miss as the past/projected
    // boundary. thresholdCents comes from the account itself (its warning color is applied separately, see
    // loadForecastChart: never as text in this markup)
    // (models/account.js's forecastThresholdCents/Color, see
    // loadReferenceData) rather than a per-widget-instance setting — one
    // persistent value per account. thresholdCents is null when no warning
    // threshold is configured, OR when the account is a type where a
    // negative balance is normal (see loadForecastChart's
    // SUPPRESS_WARNING_TYPES check) — either way, the chart just shows the
    // balance line with no danger zone/line/crossing warnings.
    function buildRegisterForecastSvg(rows, thresholdCents, maxCents = null) {
        if (rows.length < 2) return { html: '<div class="empty-state">Not enough data yet.</div>', columns: [] };
        const width = 1400, height = 280;
        const padLeft = 72, padRight = 12, padTop = 16, padBottom = 28;
        const chartW = width - padLeft - padRight;
        const chartH = height - padTop - padBottom;
        const values = rows.map(r => r.balanceCents);
        const min = thresholdCents != null ? Math.min(0, thresholdCents, ...values) : Math.min(0, ...values);
        const fitMax = thresholdCents != null ? Math.max(0, thresholdCents, ...values) : Math.max(0, ...values);
        // A configured maximum replaces the fit-to-data ceiling (never below
        // the threshold/zero baseline, or the chart would have no height) —
        // anything above it is clamped to the top edge by yAt below.
        const floorForMax = thresholdCents != null ? Math.max(0, thresholdCents) : 0;
        const max = maxCents != null && maxCents > Math.max(min, floorForMax) ? maxCents : fitMax;
        const range = Math.max(1, max - min);
        const stepX = chartW / (rows.length - 1);
        const xAt = (i) => padLeft + i * stepX;
        const yAt = (v) => padTop + chartH - ((Math.min(Math.max(v, min), max) - min) / range) * chartH;
        const clippedCount = rows.filter(r => r.balanceCents > max).length;

        const firstProjected = rows.findIndex(r => r.projected);
        const pastEnd = firstProjected === -1 ? rows.length - 1 : firstProjected;
        const pastCoords = rows.slice(0, pastEnd + 1).map((r, i) => `${xAt(i)},${yAt(r.balanceCents)}`);
        const futureCoords = rows.slice(pastEnd).map((r, i) => `${xAt(pastEnd + i)},${yAt(r.balanceCents)}`);

        const dangerBottom = padTop + chartH;
        const thresholdY = thresholdCents != null ? yAt(thresholdCents) : null;
        const dangerHeight = thresholdCents != null ? dangerBottom - thresholdY : 0;

        const gridStep = niceStepCents(range, 5);
        const gridLines = [];
        for (let v = Math.ceil(min / gridStep) * gridStep; v <= max; v += gridStep) {
            const y = yAt(v);
            gridLines.push(`
                <line class="forecast-grid-line" x1="${padLeft}" y1="${y}" x2="${width - padRight}" y2="${y}"></line>
                <text class="trend-axis-label" x="${padLeft - 8}" y="${y + 4}" text-anchor="end">${window.BWMoney.formatCents(v)}</text>
            `);
        }

        // "Today" sits at the same junction where the solid past line
        // meets the dashed projected one — meaningless (and skipped below)
        // when there's no projected segment at all, e.g. a Home/Vehicle
        // account's pure value-history chart (loadForecastChart's isAsset
        // branch), which never has a `projected` row to begin with.
        const hasProjection = firstProjected !== -1;
        const todayX = xAt(pastEnd);

        // The first/last labels sit right at the chart's own edges — anchor
        // them start/end (growing inward) instead of middle (growing both
        // ways), or the last one in particular overflows past the right
        // edge of the viewBox and gets clipped.
        const labelIndexes = forecastAxisLabelIndexes(rows.length);
        const xLabels = labelIndexes.map((i, pos) => {
            const anchor = pos === 0 ? 'start' : pos === labelIndexes.length - 1 ? 'end' : 'middle';
            return `<text class="trend-axis-label" x="${xAt(i)}" y="${height - 8}" text-anchor="${anchor}">${window.BWDate.formatDate(rows[i].date)}</text>`;
        }).join('');

        // Chart dots mark just the moment each FUTURE dip starts (one per
        // occurrence-spaced row). The text list below is every individual
        // day below the threshold instead, so a multi-day dip reads as a
        // full day-by-day list. Both skipped entirely when there's no
        // active threshold.
        const crossings = thresholdCents != null ? findThresholdCrossings(rows, thresholdCents) : [];
        const markers = crossings.map(c => `<circle class="forecast-threshold-marker" cx="${xAt(c.index)}" cy="${yAt(c.balanceCents)}" r="5"></circle>`).join('');
        const belowDays = thresholdCents != null ? findThresholdDays(rows, thresholdCents) : [];
        const callouts = belowDays.map(d => `<div class="forecast-warning">⚠ Below ${window.BWMoney.formatCents(thresholdCents)} on ${window.BWDate.formatDate(d.date)} — projected balance ${window.BWMoney.formatCents(d.balanceCents)}</div>`).join('');

        const html = `
            <svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMinYMid meet" role="img" aria-label="Account forecast">
                ${gridLines.join('')}
                ${dangerHeight > 0 ? `<rect class="forecast-danger-zone" x="${padLeft}" y="${thresholdY}" width="${chartW}" height="${dangerHeight}"></rect>` : ''}
                ${dangerHeight > 0 ? `<line class="forecast-threshold-line" x1="${padLeft}" y1="${thresholdY}" x2="${width - padRight}" y2="${thresholdY}"></line>` : ''}
                ${hasProjection ? `<line class="forecast-today-line" x1="${todayX}" y1="${padTop}" x2="${todayX}" y2="${dangerBottom}"></line>` : ''}
                ${hasProjection ? `<text class="trend-axis-label" x="${todayX}" y="${padTop - 4}" text-anchor="middle">Today</text>` : ''}
                <polyline class="forecast-line" points="${pastCoords.join(' ')}"></polyline>
                ${hasProjection ? `<polyline class="forecast-line forecast-line-projected" points="${futureCoords.join(' ')}"></polyline>` : ''}
                ${markers}
                ${xLabels}
            </svg>
            ${clippedCount ? `<div class="form-hint">Chart capped at ${window.BWMoney.formatCents(max)} — ${clippedCount} point${clippedCount === 1 ? '' : 's'} above it drawn at the top edge (hover for the real balance). Change it in Account settings.</div>` : ''}
            ${callouts}
        `;
        const columns = rows.map((r, i) => ({
            x: xAt(i),
            label: window.BWDate.formatDate(r.date) + (r.projected ? ' (projected)' : ''),
            series: [{ name: 'Balance', value: r.balanceCents, y: yAt(r.balanceCents), colorClass: 'forecast-line', formattedValue: window.BWMoney.formatCents(r.balanceCents) }]
        }));
        return { html, columns, bounds: { xLeft: padLeft, xRight: width - padRight, yTop: padTop, yBottom: padTop + chartH } };
    }

    // Past/future window comes from the register's own Table settings
    // (registerHistory/upcomingSchedules) rather than a separate config, so
    // the chart always matches whatever window the register itself is
    // showing — using the stored amount/unit regardless of that setting's
    // own enabled/disabled toggle (which only controls whether upcoming-
    // schedule rows show in the transaction list, not whether the number
    // is a meaningful forecast horizon).
    async function loadForecastChart() {
        if (!forecastExpanded) return;
        const chartEl = document.getElementById('register-forecast-chart');
        try {
            let rows;
            if (ASSET_TYPES.includes(accountType)) {
                // A Home/Vehicle account has nothing to project — it only
                // ever moves via a manual value entry (see the quick-add
                // handler above), never a schedule or a forecast horizon.
                // What's actually useful here is the history of estimates
                // already sitting in currentTransactions/currentBalanceById
                // (populated by loadTransactions, no separate fetch needed)
                // — reusing the same SVG renderer below with no `projected`
                // rows at all, which it already handles as a plain past-only
                // line (see buildRegisterForecastSvg's pastEnd/futureCoords).
                rows = [...currentTransactions]
                    .sort((a, b) => new Date(a.date) - new Date(b.date))
                    .map(t => ({ date: t.date, balanceCents: currentBalanceById.get(t.id) }));
            } else {
                const hist = preferences.registerHistory || {};
                const upcoming = preferences.upcomingSchedules || {};
                const params = new URLSearchParams({
                    account: accountId,
                    pastAmount: hist.amount || 3,
                    pastUnit: hist.unit || 'months',
                    futureAmount: upcoming.amount || 14,
                    futureUnit: upcoming.unit || 'days'
                });
                ({ rows } = await window.BWApi.apiFetch(`/api/reports/forecast?${params.toString()}`));
            }
            const effectiveThresholdCents = SUPPRESS_WARNING_TYPES.includes(accountType) ? null : forecastThresholdCents;
            const { html, columns, bounds } = buildRegisterForecastSvg(rows, effectiveThresholdCents, forecastMaxCents);
            chartEl.innerHTML = html;
            // The warning color reaches the chart as a CSS custom property set through the DOM, never as text inside
            // the markup (see #register-forecast-chart in _tables.scss), and only if it is a plain #rrggbb.
            chartEl.style.setProperty('--forecast-threshold', /^#[0-9a-fA-F]{6}$/.test(forecastThresholdColor) ? forecastThresholdColor : '#B5433A');
            // #register-forecast-chart is a static element from the EJS
            // (always in the DOM), unlike the Dashboard's widgets — no need
            // to defer this past an append step.
            if (columns.length) window.BWChartHover.attach(chartEl.querySelector('svg'), chartEl, columns, bounds);
        } catch (err) {
            chartEl.innerHTML = '<div class="empty-state">Could not load the forecast.</div>';
        }
    }

    document.getElementById('toggle-forecast-btn').addEventListener('click', () => {
        forecastExpanded = !forecastExpanded;
        document.getElementById('register-forecast-chart').hidden = !forecastExpanded;
        document.getElementById('toggle-forecast-btn').textContent = forecastExpanded ? 'Hide' : 'Show';
        if (forecastExpanded) loadForecastChart();
    });

    // null means "no limit" — the default, so existing registers keep
    // showing full history until a user opts into a rolling window.
    function historyFromDate() {
        const { enabled, amount, unit } = preferences.registerHistory;
        if (!enabled) return null;
        const from = new Date();
        if (unit === 'years') from.setFullYear(from.getFullYear() - amount);
        else if (unit === 'months') from.setMonth(from.getMonth() - amount);
        else from.setDate(from.getDate() - amount);
        return from;
    }

    // ── Bulk category edit ────────────────────────────────────────────
    // Reflects selectedIds into the bar's count/visibility and the header
    // "select all" checkbox's checked/indeterminate state. Called on every
    // row checkbox change and after each register reload.
    function updateBulkBar() {
        const bar = document.getElementById('bulk-actions-bar');
        document.getElementById('bulk-selected-count').textContent = `${selectedIds.size} selected`;
        bar.hidden = selectedIds.size === 0;
        const selectAll = document.getElementById('select-all-checkbox');
        const boxes = [...document.querySelectorAll('#register-tbody .row-select-checkbox:not(:disabled)')];
        selectAll.checked = boxes.length > 0 && boxes.every(cb => cb.checked);
        selectAll.indeterminate = selectedIds.size > 0 && !selectAll.checked;
    }

    document.getElementById('select-all-checkbox').addEventListener('change', (e) => {
        const checked = e.target.checked;
        document.querySelectorAll('#register-tbody .row-select-checkbox:not(:disabled)').forEach((cb) => {
            cb.checked = checked;
            if (checked) selectedIds.add(cb.dataset.selectId);
            else selectedIds.delete(cb.dataset.selectId);
        });
        updateBulkBar();
    });

    document.getElementById('bulk-clear-btn').addEventListener('click', () => {
        selectedIds.clear();
        document.querySelectorAll('#register-tbody .row-select-checkbox').forEach((cb) => { cb.checked = false; });
        updateBulkBar();
    });

    document.getElementById('bulk-apply-category-btn').addEventListener('click', async () => {
        const select = document.getElementById('bulk-category-select');
        const categoryId = select.value;
        if (!categoryId || selectedIds.size === 0) return;
        const categoryName = select.options[select.selectedIndex].text;
        if (!confirm(`Set category to "${categoryName}" for ${selectedIds.size} transaction(s)?`)) return;
        clearError();
        try {
            await Promise.all([...selectedIds].map(id =>
                window.BWApi.apiFetch(`/api/transactions/${id}`, { method: 'PUT', body: { category: categoryId } })
            ));
            select.value = '';
            await loadReferenceData();
            await loadTransactions();
        } catch (err) {
            showError(err);
            await loadTransactions();
        }
    });

    // Substring match, case-insensitive — empty filter fields always match.
    // Amount compares against the same "-45.00" string the cell displays
    // (not cents), so typing "45" or "-45" both find it without needing to
    // know how the app stores money internally.
    function matchesFilters(t) {
        const f = filterState;
        if (f.date && !window.BWDate.formatDate(t.date).toLowerCase().includes(f.date)) return false;
        if (f.payee && !(t.payee ? t.payee.name : '').toLowerCase().includes(f.payee)) return false;
        if (f.category) {
            const categoryName = t.category ? t.category.name : (t.splits && t.splits.length ? 'split' : (t.transferAccount ? 'transfer' : ''));
            if (!categoryName.toLowerCase().includes(f.category)) return false;
        }
        if (f.notes && !(t.notes || '').toLowerCase().includes(f.notes)) return false;
        if (f.tags && !(t.tags || []).some(tag => tag.name.toLowerCase().includes(f.tags))) return false;
        if (f.amount && !(t.amountCents / 100).toFixed(2).includes(f.amount)) return false;
        return true;
    }

    // Divider row marking the start of the upcoming-schedule preview rows —
    // collapsed by default (see upcomingCollapsed) so the register reads as
    // just your actual transactions, with a click to expand back to the
    // full previous behavior. Independent of the Forecast chart above
    // (loadForecastChart's own fetch), which always shows the projection
    // regardless of this collapsed state.
    function upcomingDividerRow() {
        const tr = document.createElement('tr');
        tr.className = 'upcoming-divider-row';
        const count = currentUpcomingRows.filter(r => !r.dataset.due).length;
        const label = `${upcomingCollapsed ? '▸' : '▾'} ${count} upcoming transaction${count === 1 ? '' : 's'} — click to ${upcomingCollapsed ? 'show' : 'hide'}`;
        tr.innerHTML = `<td colspan="11"><button type="button" class="upcoming-toggle-btn" id="toggle-upcoming-rows-btn">${label}</button></td>`;
        tr.querySelector('#toggle-upcoming-rows-btn').addEventListener('click', () => {
            upcomingCollapsed = !upcomingCollapsed;
            renderRegisterRows();
        });
        return tr;
    }

    function appendUpcomingRows(tbody) {
        if (currentUpcomingRows.length === 0) return;
        const dueRows = currentUpcomingRows.filter(r => r.dataset.due);
        const futureRows = currentUpcomingRows.filter(r => !r.dataset.due);
        // Newest-first: future rows (collapsible) on top, due rows next to the real transactions.
        // Oldest-first: due rows first, then the collapsible future rows at the bottom.
        const newestFirst = (preferences.registerSort || 'newest') !== 'oldest';
        const appendFuture = () => {
            if (futureRows.length === 0) return;
            tbody.appendChild(upcomingDividerRow());
            if (!upcomingCollapsed) futureRows.forEach(row => tbody.appendChild(row));
        };
        const appendDue = () => dueRows.forEach(row => tbody.appendChild(row));
        if (newestFirst) { appendFuture(); appendDue(); } else { appendDue(); appendFuture(); }
    }

    // Re-renders #register-tbody from the cached currentTransactions /
    // currentBalanceById / currentUpcomingRows — no network call, so typing
    // in a filter box stays instant. loadTransactions() populates the cache;
    // filter input handlers just call this directly.
    function renderRegisterRows() {
        const tbody = document.getElementById('register-tbody');
        tbody.innerHTML = '';
        // 'oldest' reads top-to-bottom from the past toward today, so
        // upcoming (future) rows continue on AFTER the real transactions
        // instead of being pinned above them, and in soonest-first order —
        // see loadUpcomingRows' own sort, called with this same direction.
        const upcomingAtBottom = (preferences.registerSort || 'newest') === 'oldest';
        if (!upcomingAtBottom) appendUpcomingRows(tbody);

        if (currentTransactions.length === 0 && currentUpcomingRows.length === 0) {
            const from = historyFromDate();
            tbody.innerHTML = `<tr><td colspan="11" class="empty-state">${from ? 'No transactions in this time window.' : 'No transactions yet.'}</td></tr>`;
            updateBulkBar();
            return;
        }

        if (currentTransactions.length > 0) {
            const filtered = currentTransactions.filter(matchesFilters);
            if (filtered.length === 0) {
                const tr = document.createElement('tr');
                tr.innerHTML = '<td colspan="11" class="empty-state">No transactions match your filters.</td>';
                tbody.appendChild(tr);
            } else {
                filtered.forEach(t => tbody.appendChild(transactionRow(t, currentBalanceById.get(t.id))));
            }
        }

        if (upcomingAtBottom) appendUpcomingRows(tbody);
        updateBulkBar();
    }

    async function loadTransactions() {
        selectedIds.clear();
        try {
            const from = historyFromDate();
            const sort = preferences.registerSort || 'newest';
            const url = `/api/transactions?account=${accountId}&sort=${sort}` + (from ? `&from=${from.toISOString()}` : '');
            const { transactions } = await window.BWApi.apiFetch(url);
            transactionsById = new Map(transactions.map(t => [t.id, t]));
            currentTransactions = transactions;
            document.getElementById('register-hint').hidden = transactions.length < 2;

            currentUpcomingRows = await loadUpcomingRows(sort);

            // Balance math always walks newest-to-oldest by date regardless
            // of display order — 'manual' is the one exception, where the
            // drag-and-drop order itself defines the running balance (see
            // computeRunningBalances' doc comment). Computed from the FULL
            // list even though a filter might be active, so balances stay
            // correct — see renderRegisterRows.
            const balanceOrder = sort === 'manual' ? transactions : [...transactions].sort((a, b) => new Date(b.date) - new Date(a.date));
            currentBalanceById = computeRunningBalances(balanceOrder);
            currentBalanceOrder = balanceOrder;
            renderedSort = sort;
            renderRegisterRows();
            await loadForecastChart();
        } catch (err) {
            showError(err);
        }
    }

    // ── Splits editor ──────────────────────────────────────────────
    function splitRow(categoryId, amount, notes, projectId) {
        const div = document.createElement('div');
        div.className = 'split-row';
        // With business mode off there is no picker, so the line's existing
        // project rides along in the dataset and readSplits() sends it back
        // unchanged.
        div.dataset.project = projectId || '';
        div.innerHTML = `
            <select class="split-category">${categoryOptionsHtml()}</select>
            ${businessEnabled ? `<select class="split-project" title="Project">${projectOptionsHtml(projectId)}</select>` : ''}
            <input type="number" class="split-amount" step="0.01" placeholder="0.00">
            <input type="text" class="split-notes" placeholder="Notes">
            <button type="button" class="btn btn-danger btn-sm" data-remove-split>&times;</button>
        `;
        if (categoryId) div.querySelector('.split-category').value = categoryId;
        if (businessEnabled && projectId) div.querySelector('.split-project').value = projectId;
        if (amount !== undefined) div.querySelector('.split-amount').value = (amount / 100).toFixed(2);
        if (notes) div.querySelector('.split-notes').value = notes;
        div.querySelector('[data-remove-split]').addEventListener('click', () => div.remove());
        return div;
    }

    document.getElementById('add-split-btn').addEventListener('click', () => {
        document.getElementById('splits-list').appendChild(splitRow());
    });

    document.getElementById('toggle-splits-btn').addEventListener('click', () => {
        const editor = document.getElementById('splits-editor');
        const categoryGroup = document.getElementById('txn-category-group');
        editor.hidden = !editor.hidden;
        categoryGroup.hidden = !editor.hidden;
        if (!editor.hidden && document.getElementById('splits-list').children.length === 0) {
            document.getElementById('splits-list').appendChild(splitRow());
            document.getElementById('splits-list').appendChild(splitRow());
        }
    });

    document.getElementById('txn-is-transfer').addEventListener('change', (e) => {
        document.getElementById('txn-transfer-group').hidden = !e.target.checked;
        document.getElementById('txn-category-group').hidden = e.target.checked;
    });

    // "From" flips which side this register is: money comes INTO this account
    // from the one picked, and the matching entry is made in that account.
    function transferDirection() {
        return document.getElementById('txn-transfer-direction').value === 'from' ? 'from' : 'to';
    }

    function updateTransferDirectionLabels() {
        const from = transferDirection() === 'from';
        document.getElementById('txn-transfer-account-label').textContent = from ? 'Transfer from' : 'Transfer to';
        document.getElementById('txn-transfer-hint').textContent = from
            ? 'Money comes into this account from the other one, and is entered there automatically.'
            : 'Money leaves this account and is entered in the other one automatically.';
    }
    document.getElementById('txn-transfer-direction').addEventListener('change', updateTransferDirectionLabels);

    function readSplits() {
        return [...document.querySelectorAll('#splits-list .split-row')].map(row => ({
            category: row.querySelector('.split-category').value,
            project: (businessEnabled ? row.querySelector('.split-project').value : row.dataset.project) || null,
            amountCents: window.BWMoney.toCents(row.querySelector('.split-amount').value || 0),
            notes: row.querySelector('.split-notes').value
        })).filter(s => s.category);
    }

    // ── Rule suggestions ────────────────────────────────────────────
    document.getElementById('suggest-rules-btn').addEventListener('click', async () => {
        const payeeName = document.getElementById('txn-payee').value.trim();
        const amountCents = window.BWMoney.toCents(document.getElementById('txn-amount').value || 0);
        try {
            const suggestion = await window.BWApi.apiFetch('/api/transactions/preview-rules', {
                method: 'POST',
                body: { payee: payeeName, notes: document.getElementById('txn-notes').value, amountCents, account: accountId }
            });
            // The category box takes a category NAME (resolveCategory looks it up by name), not an id.
            const suggestedCategory = suggestion.categoryId && categories.find(c => String(c.id) === String(suggestion.categoryId));
            if (suggestedCategory) document.getElementById('txn-category').value = suggestedCategory.name;
            if (suggestion.payeeName) document.getElementById('txn-payee').value = suggestion.payeeName;
            if (suggestion.tagNames && suggestion.tagNames.length) document.getElementById('txn-tags').value = suggestion.tagNames.join(', ');
        } catch (err) {
            showError(err);
        }
    });

    // ── Resolve payee/tag names to ids, creating them if needed ─────
    async function resolvePayee(name) {
        if (!name) return null;
        const existing = payees.find(p => p.name.toLowerCase() === name.toLowerCase());
        if (existing) return existing.id;
        try {
            const created = await window.BWApi.apiFetch(`/api/payees?account=${accountId}`, { method: 'POST', body: { name } });
            payees.push(created);
            return created.id;
        } catch (err) {
            const refreshed = await window.BWApi.apiFetch(`/api/payees?account=${accountId}`);
            payees = refreshed.payees;
            const match = payees.find(p => p.name.toLowerCase() === name.toLowerCase());
            return match ? match.id : null;
        }
    }

    async function resolveTags(namesStr) {
        const names = (namesStr || '').split(',').map(s => s.trim()).filter(Boolean);
        const ids = [];
        for (const name of names) {
            try {
                const created = await window.BWApi.apiFetch(`/api/tags?account=${accountId}`, { method: 'POST', body: { name } });
                ids.push(created.id);
            } catch (err) {
                const { tags } = await window.BWApi.apiFetch(`/api/tags?account=${accountId}`);
                const match = tags.find(t => t.name.toLowerCase() === name.toLowerCase());
                if (match) ids.push(match.id);
            }
        }
        return ids;
    }

    // ── Save / edit / delete ─────────────────────────────────────────
    function startEdit(t) {
        if (accountRole === 'readonly') return;
        editingId = t.id;
        document.getElementById('txn-form-card').hidden = false;
        document.getElementById('txn-date').value = window.BWDate.toDateInputValue(t.date);
        document.getElementById('txn-amount').value = ((isAssetAccount() ? currentBalanceById.get(t.id) : t.amountCents) / 100).toFixed(2);
        document.getElementById('txn-notes').value = t.notes || '';
        document.getElementById('cancel-txn-btn').hidden = false;

        const isTransfer = !!t.transferId;
        editingIsTransfer = isTransfer;
        document.getElementById('txn-transfer-warning').hidden = !isTransfer;

        if (isTransfer) {
            // Only date/amount/notes/cleared are editable here — see
            // controllers/transactionsController.js's update(): date/amount/
            // notes get kept in sync across both legs of the pair, while
            // cleared applies to only this leg (reconciling is a per-account
            // concept). Everything else below either doesn't apply to a
            // transfer leg at all (payee/category/splits/tags), or would
            // mean moving which two accounts are involved, which isn't
            // supported here — "Convert to transfer"/delete-and-recreate
            // cover changing that instead.
            document.getElementById('txn-form-title').textContent = 'Edit transfer';
            document.getElementById('txn-is-transfer').checked = false;
            const otherAccount = accounts.find(a => a.id === t.transferAccount);
            document.getElementById('txn-transfer-to-value').value = otherAccount ? otherAccount.name : 'another account';
            // The leg being edited decides the wording: money in = "from", out = "to".
            document.getElementById('txn-transfer-to-label').textContent = t.amountCents > 0 ? 'Transfers from' : 'Transfers to';
            document.getElementById('txn-transfer-to-display').hidden = false;
            document.getElementById('txn-payee-group').hidden = true;
            document.getElementById('txn-category-group').hidden = true;
            document.getElementById('txn-tags-group').hidden = true;
            document.getElementById('txn-cleared').checked = t.cleared !== 'pending';
            // Reconciled is locked in from a finished statement — unreconcile
            // it via the register's own lock-icon click (with its confirm
            // dialog), not silently through a plain form save.
            document.getElementById('txn-cleared').disabled = t.cleared === 'reconciled';
            document.getElementById('txn-cleared').parentElement.title = t.cleared === 'reconciled'
                ? 'Reconciled — unreconcile it from the register\'s 🔒 icon instead' : '';
            document.getElementById('txn-cleared').parentElement.hidden = false;
            document.getElementById('txn-splits-actions-group').hidden = true;
            document.getElementById('splits-editor').hidden = true;
            document.getElementById('txn-is-transfer').parentElement.hidden = true;
            document.getElementById('txn-transfer-group').hidden = true;
            document.getElementById('convert-to-transfer-btn').hidden = true;
            document.getElementById('convert-to-transfer-form').hidden = true;
            // createRuleFromTransaction's field/value prefill falls back to
            // "notes" when there's no payee (see its own comment) — still
            // useful on a transfer, so only the schedule button (which
            // already has its own transferAccount branch) stays offered
            // alongside it, not hidden.
            document.getElementById('txn-create-schedule-btn').hidden = false;
            document.getElementById('txn-create-rule-btn').hidden = false;
            window.scrollTo({ top: 0, behavior: 'smooth' });
            return;
        }

        document.getElementById('txn-form-title').textContent = 'Edit transaction';
        document.getElementById('txn-payee').value = t.payee ? t.payee.name : '';
        document.getElementById('txn-tags').value = (t.tags || []).map(tag => tag.name).join(', ');
        document.getElementById('txn-cleared').checked = t.cleared !== 'pending';
        // Same reconciled-lock treatment as the transfer branch above —
        // unreconcile via the register's 🔒 icon (with its confirm dialog),
        // not silently through a plain form save.
        document.getElementById('txn-cleared').disabled = t.cleared === 'reconciled';
        document.getElementById('txn-cleared').parentElement.title = t.cleared === 'reconciled'
            ? 'Reconciled — unreconcile it from the register\'s 🔒 icon instead' : '';
        document.getElementById('txn-cleared').parentElement.hidden = false;
        document.getElementById('txn-transfer-to-display').hidden = true;
        document.getElementById('txn-payee-group').hidden = false;
        document.getElementById('txn-tags-group').hidden = false;
        document.getElementById('txn-splits-actions-group').hidden = false;

        // Converting an existing transaction into a transfer isn't
        // supported — transfers are their own paired-transaction flow (see
        // createTransfer in transactionsController.js), and update() has no
        // path to it, so leaving this checkbox live during an edit let you
        // check it, hit Save, and have it silently do a normal update
        // instead. Force it off and hide it for the duration of this edit.
        document.getElementById('txn-is-transfer').checked = false;
        document.getElementById('txn-is-transfer').parentElement.hidden = true;
        document.getElementById('txn-transfer-group').hidden = true;

        // "Convert to transfer" covers the same gap — offered instead,
        // since it actually works (it keeps this row and adds the other side;
        // see convertToTransfer in transactionsController.js). Not for
        // splits — the backend rejects those (a split has no single "this
        // account's side" to make into a transfer).
        document.getElementById('convert-to-transfer-btn').hidden = !!(t.splits && t.splits.length);
        document.getElementById('convert-to-transfer-form').hidden = true;

        // Same "no split UI to receive it" restriction as the row-level 📅
        // button (see hasSplits in transactionRow) — Create rule has no such
        // restriction, since a rule's conditions/actions work off the
        // transaction's own top-level payee/notes/amountCents regardless of
        // whether it's split by category underneath.
        document.getElementById('txn-create-schedule-btn').hidden = !!(t.splits && t.splits.length);
        document.getElementById('txn-create-rule-btn').hidden = false;

        if (t.splits && t.splits.length) {
            document.getElementById('splits-editor').hidden = false;
            document.getElementById('txn-category-group').hidden = true;
            const list = document.getElementById('splits-list');
            list.innerHTML = '';
            t.splits.forEach(s => list.appendChild(splitRow(s.category.id || s.category, s.amountCents, s.notes, s.project && (s.project.id || s.project))));
        } else {
            document.getElementById('splits-editor').hidden = true;
            document.getElementById('txn-category-group').hidden = false;
            if (businessEnabled) {
                const projectId = t.project ? (t.project.id || t.project) : '';
                document.getElementById('txn-project').innerHTML = projectOptionsHtml(projectId);
                document.getElementById('txn-project').value = projectId;
            }
            document.getElementById('txn-category').value = t.category ? t.category.name : '';
            document.getElementById('txn-category-new-group').value = '';
        }
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    function resetForm() {
        editingId = null;
        editingIsTransfer = false;
        document.getElementById('txn-form-title').textContent = 'New transaction';
        document.getElementById('txn-transfer-warning').hidden = true;
        document.getElementById('txn-transfer-to-display').hidden = true;
        document.getElementById('txn-payee-group').hidden = false;
        document.getElementById('txn-tags-group').hidden = false;
        document.getElementById('txn-splits-actions-group').hidden = false;
        document.getElementById('txn-cleared').parentElement.hidden = false;
        document.getElementById('txn-date').value = '';
        document.getElementById('txn-payee').value = '';
        document.getElementById('txn-amount').value = '';
        document.getElementById('txn-notes').value = '';
        document.getElementById('txn-tags').value = '';
        document.getElementById('txn-cleared').checked = false;
        document.getElementById('txn-cleared').disabled = false;
        document.getElementById('txn-cleared').parentElement.title = '';
        document.getElementById('txn-category').value = '';
        document.getElementById('txn-category-new-group').value = '';
        if (businessEnabled) {
            document.getElementById('txn-project').innerHTML = projectOptionsHtml();
            document.getElementById('txn-project').value = '';
        }
        document.getElementById('txn-is-transfer').checked = false;
        document.getElementById('txn-is-transfer').parentElement.hidden = false;
        document.getElementById('txn-transfer-group').hidden = true;
        document.getElementById('txn-transfer-direction').value = 'to';
        updateTransferDirectionLabels();
        document.getElementById('txn-category-group').hidden = false;
        document.getElementById('splits-editor').hidden = true;
        document.getElementById('splits-list').innerHTML = '';
        document.getElementById('cancel-txn-btn').hidden = true;
        document.getElementById('convert-to-transfer-btn').hidden = true;
        document.getElementById('convert-to-transfer-form').hidden = true;
        document.getElementById('txn-create-schedule-btn').hidden = true;
        document.getElementById('txn-create-rule-btn').hidden = true;
        document.getElementById('txn-form-card').hidden = true;
    }

    document.getElementById('cancel-txn-btn').addEventListener('click', resetForm);

    // ── Convert an existing transaction to a transfer ────────────────
    document.getElementById('convert-to-transfer-btn').addEventListener('click', () => {
        const form = document.getElementById('convert-to-transfer-form');
        form.hidden = !form.hidden;
        if (!form.hidden) {
            document.getElementById('convert-transfer-account').innerHTML = accounts
                .filter(a => a.id !== accountId)
                .map(a => `<option value="${a.id}">${BWEscape.html(a.name)}</option>`).join('');
        }
    });
    document.getElementById('convert-to-transfer-cancel-btn').addEventListener('click', () => {
        document.getElementById('convert-to-transfer-form').hidden = true;
    });
    document.getElementById('convert-to-transfer-confirm-btn').addEventListener('click', async () => {
        if (!editingId) return;
        const toAccount = document.getElementById('convert-transfer-account').value;
        if (!toAccount) return showError(new Error('Pick an account to transfer to/from'));
        if (!confirm('This turns the entry into a transfer and adds the other side. Its payee, category and tags are removed. Continue?')) return;
        try {
            await window.BWApi.apiFetch(`/api/transactions/${editingId}/convert-to-transfer`, { method: 'POST', body: { toAccount } });
            resetForm();
            await loadReferenceData();
            await loadTransactions();
        } catch (err) {
            showError(err);
        }
    });

    // The full form (transfers/splits/edit) is collapsed by default — the
    // quick-add row below the table handles the common case instead.
    // Shared by the text link above the table and the quick-add row's own
    // ⛶ button — the latter matters once the quick-add row is sticky and
    // scrolled well past the link above, so the card itself is scrolled
    // into view too rather than just silently un-hidden off-screen.
    function openFullForm() {
        const card = document.getElementById('txn-form-card');
        resetForm();
        card.hidden = false;
        // resetForm() hides this too (it's shared with the close/reset
        // path) — startEdit() re-shows it for the edit case, this covers
        // the fresh-add case so there's always a way to back out of the
        // form once it's open, not just when editing an existing row.
        document.getElementById('cancel-txn-btn').hidden = false;
        card.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    document.getElementById('toggle-advanced-form-link').addEventListener('click', (e) => {
        e.preventDefault();
        const card = document.getElementById('txn-form-card');
        if (card.hidden) {
            openFullForm();
        } else {
            resetForm();
        }
    });
    document.getElementById('qa-full-form-btn').addEventListener('click', openFullForm);

    // ── One-off scheduled transactions ──────────────────────────────
    // A NEW entry dated after today isn't a real transaction yet — it's saved
    // as a non-repeating schedule (endDate = its own date, so it only ever
    // produces the one occurrence) and shows in the register's upcoming rows
    // like any other scheduled item, auto-posting on its date. Everything
    // else about it (edit/post early/delete) then works through the existing
    // upcoming-occurrence tools. `entry` is a transaction-shaped body.
    function isFutureDate(date) {
        return date > window.BWDate.todayDateInputValue();
    }

    function oneOffScheduleBody(entry, label) {
        return {
            name: label || 'One-time transaction',
            account: entry.account || accountId,
            amountCents: entry.amountCents,
            nextDate: entry.date,
            endDate: entry.date,
            oneOff: true,
            frequency: { kind: 'interval', interval: 1, unit: 'days' },
            autoEnter: true,
            reminderDaysBefore: 0,
            notes: entry.notes || '',
            ...(entry.transferAccount
                ? { transferAccount: entry.transferAccount }
                : { payee: entry.payee || null, category: entry.category || null, splits: entry.splits || [], tags: entry.tags || [] })
        };
    }

    async function saveOneOffSchedule(entry, label) {
        // One-off schedules are always shown in the upcoming rows (see
        // loadUpcomingRows), regardless of the table-settings horizon.
        await window.BWApi.apiFetch('/api/schedules', { method: 'POST', body: oneOffScheduleBody(entry, label) });
    }

    document.getElementById('save-txn-btn').addEventListener('click', async () => {
        clearError();
        const date = document.getElementById('txn-date').value;
        const amountCents = window.BWMoney.toCents(document.getElementById('txn-amount').value || 0);
        if (!date) return showError(new Error('Date is required'));
        if (!amountCents) return showError(new Error('Amount is required'));
        if (editingId && document.getElementById('txn-is-transfer').checked) {
            return showError(new Error("Can't turn an existing transaction into a transfer — delete it and create the transfer fresh instead"));
        }

        try {
            if (document.getElementById('txn-is-transfer').checked && !editingId && isFutureDate(date) && !ASSET_TYPES.includes(accountType)) {
                // A schedule's account is the money's SOURCE, so a "from" transfer
                // is saved on the other account, pointing at this one.
                const otherAccount = document.getElementById('txn-transfer-account').value;
                const incoming = transferDirection() === 'from';
                await saveOneOffSchedule({
                    date, amountCents: Math.abs(amountCents),
                    account: incoming ? otherAccount : accountId,
                    transferAccount: incoming ? accountId : otherAccount,
                    notes: document.getElementById('txn-notes').value
                }, 'One-time transfer');
            } else if (document.getElementById('txn-is-transfer').checked && !editingId) {
                await window.BWApi.apiFetch('/api/transactions/transfer', {
                    method: 'POST',
                    body: {
                        fromAccount: transferDirection() === 'from' ? document.getElementById('txn-transfer-account').value : accountId,
                        toAccount: transferDirection() === 'from' ? accountId : document.getElementById('txn-transfer-account').value,
                        date, amountCents,
                        notes: document.getElementById('txn-notes').value
                    }
                });
            } else if (editingIsTransfer) {
                // date/amount/notes get kept in sync across both legs of the
                // pair; cleared applies to only this one leg (reconciling is
                // a per-account concept) — see controllers/transactionsController.js's
                // update(), which rejects anything else for a transfer leg.
                // The checkbox is disabled (and thus omitted here) when
                // already reconciled — an unrelated edit (date/amount/notes)
                // must never silently downgrade it back to plain 'cleared'.
                await window.BWApi.apiFetch(`/api/transactions/${editingId}`, {
                    method: 'PUT',
                    body: {
                        date, amountCents,
                        notes: document.getElementById('txn-notes').value,
                        cleared: document.getElementById('txn-cleared').disabled
                            ? undefined : (document.getElementById('txn-cleared').checked ? 'cleared' : 'pending')
                    }
                });
            } else {
                const splits = document.getElementById('splits-editor').hidden ? [] : readSplits();
                const payeeId = await resolvePayee(document.getElementById('txn-payee').value.trim());
                const tagIds = await resolveTags(document.getElementById('txn-tags').value);
                const categoryId = splits.length ? null : await resolveCategory(
                    document.getElementById('txn-category').value.trim(),
                    document.getElementById('txn-category-new-group').value
                );
                // Same reconciled-lock omission as the transfer branch above
                // — disabled means already reconciled, so an unrelated field
                // edit must never silently downgrade it back to 'cleared'.
                const body = {
                    account: accountId, date, amountCents,
                    payee: payeeId,
                    category: categoryId,
                    splits,
                    cleared: document.getElementById('txn-cleared').disabled
                        ? undefined : (document.getElementById('txn-cleared').checked ? 'cleared' : 'pending'),
                    tags: tagIds,
                    notes: document.getElementById('txn-notes').value
                };
                // Only with business mode on — omitted otherwise so an
                // existing project is left alone (see transactionsController.js).
                if (businessEnabled && !splits.length) body.project = document.getElementById('txn-project').value || null;
                if (editingId && isAssetAccount() && transactionsById.has(editingId)) {
                    await assetSaveValue(transactionsById.get(editingId), amountCents, body);
                } else if (editingId) {
                    await window.BWApi.apiFetch(`/api/transactions/${editingId}`, { method: 'PUT', body });
                } else if (isFutureDate(date) && !ASSET_TYPES.includes(accountType)) {
                    const payeeName = document.getElementById('txn-payee').value.trim();
                    await saveOneOffSchedule(body, payeeName || 'One-time transaction');
                } else {
                    await window.BWApi.apiFetch('/api/transactions', { method: 'POST', body });
                }
            }
            resetForm();
            await loadReferenceData();
            await loadTransactions();
        } catch (err) {
            showError(err);
        }
    });

    async function deleteTransaction(id) {
        if (accountRole === 'readonly') return;
        if (!confirm('Delete this transaction?')) return;
        try {
            const gone = transactionsById.get(id);
            const newer = gone && isAssetAccount() ? assetNewerEntry(gone) : null;
            await window.BWApi.apiFetch(`/api/transactions/${id}`, { method: 'DELETE' });
            // Deleting a value entry must not move the entries after it.
            if (newer && gone.amountCents) {
                await window.BWApi.apiFetch(`/api/transactions/${newer.id}`, { method: 'PUT', body: { amountCents: newer.amountCents + gone.amountCents } });
            }
            await loadReferenceData();
            await loadTransactions();
        } catch (err) {
            showError(err);
        }
    }

    // ── Create a schedule from a register entry ─────────────────────
    // A quick-add modal right on the register, rather than sending people
    // off to the Schedules page — prefilled from the transaction, with only
    // the fields common enough to matter here (a fixed-interval repeat, not
    // the ordinalWeekday/dayOfMonth/autopay options the full Schedules page
    // has). Only offered for non-split transactions (see hasSplits above) —
    // a split's category lives per-split, and this dialog has no split UI
    // to receive it.
    let quickSchedTransaction = null;

    function populateQuickSchedTransferAccountOptions() {
        document.getElementById('quick-sched-transfer-account').innerHTML = accounts
            .filter(a => a.id !== accountId)
            .map(a => `<option value="${a.id}">${BWEscape.html(a.name)}</option>`).join('');
    }

    function createScheduleFromTransaction(t) {
        quickSchedTransaction = t;
        document.getElementById('quick-sched-warning').hidden = true;
        document.getElementById('quick-sched-amount').value = (t.amountCents / 100).toFixed(2);
        document.getElementById('quick-sched-next-date').value = '';
        document.getElementById('quick-sched-interval').value = '1';
        document.getElementById('quick-sched-unit').value = 'months';
        document.getElementById('quick-sched-auto-enter').checked = false;
        document.getElementById('quick-sched-notes').value = t.notes || '';

        const isTransfer = !!t.transferAccount;
        document.getElementById('quick-sched-transfer-group').hidden = !isTransfer;
        document.getElementById('quick-sched-category-group').hidden = isTransfer;
        if (isTransfer) {
            populateQuickSchedTransferAccountOptions();
            document.getElementById('quick-sched-transfer-account').value = t.transferAccount;
            document.getElementById('quick-sched-name').value = 'Transfer';
            document.getElementById('quick-sched-payee').value = '';
            document.getElementById('quick-sched-category').value = '';
        } else {
            document.getElementById('quick-sched-payee').value = t.payee ? t.payee.name : '';
            document.getElementById('quick-sched-category').value = t.category ? t.category.name : '';
            document.getElementById('quick-sched-name').value = t.payee ? t.payee.name : 'New schedule';
        }

        document.getElementById('quick-schedule-overlay').hidden = false;
    }

    function closeQuickScheduleModal() {
        document.getElementById('quick-schedule-overlay').hidden = true;
        quickSchedTransaction = null;
    }
    document.getElementById('quick-sched-cancel-btn').addEventListener('click', closeQuickScheduleModal);

    // Warns (rather than blocks) when an existing schedule on this same
    // account already looks like it's for the same recurring thing — same
    // transfer destination, or same payee name and same money direction
    // (amounts on a real bill drift month to month, so an exact match would
    // miss the common case). A second click on Create proceeds anyway.
    async function findSimilarSchedule(t) {
        const { schedules } = await window.BWApi.apiFetch(`/api/schedules?account=${accountId}`);
        return schedules.find((s) => {
            if (String(s.account) !== String(accountId)) return false;
            if (t.transferAccount) return s.transferAccount && String(s.transferAccount.id) === String(t.transferAccount);
            if (!t.payee || !s.payee) return false;
            const sameDirection = (s.amountCents < 0) === (t.amountCents < 0);
            return sameDirection && s.payee.name.toLowerCase() === t.payee.name.toLowerCase();
        }) || null;
    }

    document.getElementById('quick-sched-save-btn').addEventListener('click', async () => {
        const t = quickSchedTransaction;
        if (!t) return;
        const warningBox = document.getElementById('quick-sched-warning');
        const name = document.getElementById('quick-sched-name').value.trim();
        const amountCents = window.BWMoney.toCents(document.getElementById('quick-sched-amount').value || 0);
        const nextDate = document.getElementById('quick-sched-next-date').value;
        if (!name || !amountCents || !nextDate) {
            warningBox.textContent = 'Name, amount, and next date are required';
            warningBox.hidden = false;
            return;
        }
        const isTransfer = !!t.transferAccount;

        // First click checks for a likely duplicate and stops there instead
        // of saving — the warning box itself doubles as the "are you sure"
        // prompt; a second click on Create (warning already showing, same
        // transaction) goes ahead and saves.
        if (warningBox.hidden) {
            try {
                const similar = await findSimilarSchedule(t);
                if (similar) {
                    warningBox.textContent = `This looks similar to the existing schedule "${similar.name}" (next due ${window.BWDate.formatDate(similar.nextDate)}). Click Create again to add this one anyway.`;
                    warningBox.hidden = false;
                    return;
                }
            } catch (err) {
                // A failed duplicate-check shouldn't block creating the
                // schedule outright — fall through and save normally.
            }
        }

        try {
            const body = {
                name,
                account: accountId,
                amountCents,
                nextDate,
                frequency: {
                    kind: 'interval',
                    interval: Number(document.getElementById('quick-sched-interval').value) || 1,
                    unit: document.getElementById('quick-sched-unit').value
                },
                autoEnter: document.getElementById('quick-sched-auto-enter').checked,
                notes: document.getElementById('quick-sched-notes').value
            };
            if (isTransfer) {
                body.transferAccount = document.getElementById('quick-sched-transfer-account').value;
            } else {
                const payeeName = document.getElementById('quick-sched-payee').value.trim();
                const categoryName = document.getElementById('quick-sched-category').value.trim();
                body.payee = await resolvePayee(payeeName);
                const category = categories.find(c => c.name.toLowerCase() === categoryName.toLowerCase());
                body.category = category ? category.id : null;
            }
            await window.BWApi.apiFetch('/api/schedules', { method: 'POST', body });
            closeQuickScheduleModal();
        } catch (err) {
            warningBox.textContent = err.message || 'Something went wrong';
            warningBox.hidden = false;
        }
    });

    // Both buttons live in the "extended" edit-transaction form
    // (#txn-form-card) rather than being rebuilt per-row like the register's
    // own 📅 button — one static listener here, looking up the transaction
    // currently being edited by id, rather than rebinding on every
    // startEdit() call (which would stack duplicate listeners on this
    // never-replaced element).
    document.getElementById('txn-create-schedule-btn').addEventListener('click', () => {
        const t = transactionsById.get(editingId);
        if (t) createScheduleFromTransaction(t);
    });
    document.getElementById('txn-create-rule-btn').addEventListener('click', () => {
        const t = transactionsById.get(editingId);
        if (t) createRuleFromTransaction(t);
    });

    // ── Create a rule from a register entry ──────────────────────────
    // Same quick-add-modal idea as createScheduleFromTransaction above, one
    // condition and one action rather than the Rules page's full multi-row
    // builder — prefilled from whichever field this transaction actually
    // has (payee, falling back to notes when there's no payee to match on).
    let quickRuleTransaction = null;

    function populateQuickRuleCategoryOptions() {
        document.getElementById('quick-rule-action-category').innerHTML =
            categories.map(c => `<option value="${c.id}">${BWEscape.html(c.name)}</option>`).join('');
    }

    function syncQuickRuleActionVisibility() {
        const isCategory = document.getElementById('quick-rule-action-type').value === 'setCategory';
        document.getElementById('quick-rule-action-category-group').hidden = !isCategory;
        document.getElementById('quick-rule-action-text-group').hidden = isCategory;
    }
    document.getElementById('quick-rule-action-type').addEventListener('change', syncQuickRuleActionVisibility);

    function createRuleFromTransaction(t) {
        quickRuleTransaction = t;
        document.getElementById('quick-rule-warning').hidden = true;
        document.getElementById('quick-rule-priority').value = '0';
        populateQuickRuleCategoryOptions();

        if (t.payee) {
            document.getElementById('quick-rule-name').value = t.category ? `${t.payee.name} → ${t.category.name}` : t.payee.name;
            document.getElementById('quick-rule-cond-field').value = 'payee';
            document.getElementById('quick-rule-cond-value').value = t.payee.name;
        } else {
            document.getElementById('quick-rule-name').value = 'New rule';
            document.getElementById('quick-rule-cond-field').value = 'notes';
            document.getElementById('quick-rule-cond-value').value = t.notes || '';
        }
        document.getElementById('quick-rule-cond-operator').value = 'contains';

        if (t.category) {
            document.getElementById('quick-rule-action-type').value = 'setCategory';
            document.getElementById('quick-rule-action-category').value = t.category.id;
        } else {
            document.getElementById('quick-rule-action-type').value = 'setCategory';
            document.getElementById('quick-rule-action-category').value = '';
        }
        syncQuickRuleActionVisibility();

        document.getElementById('quick-rule-overlay').hidden = false;
    }

    function closeQuickRuleModal() {
        document.getElementById('quick-rule-overlay').hidden = true;
        quickRuleTransaction = null;
    }
    document.getElementById('quick-rule-cancel-btn').addEventListener('click', closeQuickRuleModal);

    // Warns rather than blocks, same two-click pattern as the schedule
    // modal — a rule already matching the same field/operator/value would
    // just run redundantly alongside the new one (whichever has the lower
    // priority number runs first), which is easy to do by accident when
    // you don't remember exactly what you already have.
    async function findSimilarRule(field, operator, value) {
        const { rules } = await window.BWApi.apiFetch(`/api/rules?account=${accountId}`);
        return rules.find((r) => r.conditions.some((c) => (
            c.field === field && c.operator === operator && c.value.toLowerCase() === value.toLowerCase()
        ))) || null;
    }

    document.getElementById('quick-rule-save-btn').addEventListener('click', async () => {
        if (!quickRuleTransaction) return;
        const warningBox = document.getElementById('quick-rule-warning');
        const name = document.getElementById('quick-rule-name').value.trim();
        const field = document.getElementById('quick-rule-cond-field').value;
        const operator = document.getElementById('quick-rule-cond-operator').value;
        const value = document.getElementById('quick-rule-cond-value').value.trim();
        const actionType = document.getElementById('quick-rule-action-type').value;
        const actionValue = actionType === 'setCategory'
            ? document.getElementById('quick-rule-action-category').value
            : document.getElementById('quick-rule-action-text').value.trim();
        if (!name || !value || !actionValue) {
            warningBox.textContent = 'Name, condition value, and action value are all required';
            warningBox.hidden = false;
            return;
        }

        if (warningBox.hidden) {
            try {
                const similar = await findSimilarRule(field, operator, value);
                if (similar) {
                    warningBox.textContent = `This looks similar to the existing rule "${similar.name}" (same condition). Click Create again to add this one anyway.`;
                    warningBox.hidden = false;
                    return;
                }
            } catch (err) {
                // A failed duplicate-check shouldn't block creating the rule.
            }
        }

        try {
            await window.BWApi.apiFetch(`/api/rules?account=${accountId}`, {
                method: 'POST',
                body: {
                    name,
                    priority: Number(document.getElementById('quick-rule-priority').value) || 0,
                    conditions: [{ field, operator, value }],
                    actions: [{ type: actionType, value: actionValue }]
                }
            });
            closeQuickRuleModal();
        } catch (err) {
            warningBox.textContent = err.message || 'Something went wrong';
            warningBox.hidden = false;
        }
    });

    // ── Reconcile (Quicken/Actual Budget-style statement reconciliation) ─
    // Two steps: enter the statement's date/ending balance, then check off
    // everything that actually appears on it. Finish stays disabled until
    // the checked total exactly matches the statement, same as those apps —
    // see GET /api/transactions/reconcile/candidates and POST
    // /api/transactions/reconcile/finish in controllers/transactionsController.js.
    let reconcileCandidates = [];
    let reconcileStartingBalanceCents = 0;

    function reconcileTransactionLabel(t) {
        if (t.transferAccount) {
            const other = accounts.find(a => a.id === t.transferAccount);
            return `${t.amountCents < 0 ? '→' : '←'} ${other ? other.name : 'Transfer'}`;
        }
        return t.payee ? t.payee.name : (t.category ? t.category.name : (t.splits && t.splits.length ? 'Split' : ''));
    }

    function reconcileCheckedTotalCents() {
        return [...document.querySelectorAll('#reconcile-tbody input[type="checkbox"]:checked')]
            .reduce((sum, cb) => sum + reconcileCandidates.find(t => t.id === cb.dataset.id).amountCents, 0);
    }

    function updateReconcileSummary() {
        const target = window.BWMoney.toCents(document.getElementById('reconcile-statement-balance').value || 0);
        const checkedTotal = reconcileCheckedTotalCents();
        const newBalance = reconcileStartingBalanceCents + checkedTotal;
        const difference = target - newBalance;
        document.getElementById('reconcile-starting').textContent = window.BWMoney.formatCents(reconcileStartingBalanceCents);
        document.getElementById('reconcile-checked-total').textContent = window.BWMoney.formatCents(checkedTotal);
        document.getElementById('reconcile-new-balance').textContent = window.BWMoney.formatCents(newBalance);
        document.getElementById('reconcile-target').textContent = window.BWMoney.formatCents(target);
        const diffEl = document.getElementById('reconcile-difference');
        diffEl.textContent = window.BWMoney.formatCents(difference);
        diffEl.classList.toggle('money-positive', difference === 0);
        diffEl.classList.toggle('money-negative', difference !== 0);
        document.getElementById('reconcile-finish-btn').disabled = difference !== 0 || checkedTotal === 0;
    }

    function reconcileRow(t) {
        const tr = document.createElement('tr');
        const amountClass = t.amountCents < 0 ? 'money-negative' : 'money-positive';
        tr.innerHTML = `
            <td style="text-align:center;"><input type="checkbox" data-id="${t.id}" ${t.cleared === 'cleared' ? 'checked' : ''}></td>
            <td>${window.BWDate.formatDate(t.date)}</td>
            <td>${BWEscape.html(reconcileTransactionLabel(t))}</td>
            <td class="money ${amountClass}">${window.BWMoney.formatCents(t.amountCents)}</td>
        `;
        tr.querySelector('input').addEventListener('change', updateReconcileSummary);
        return tr;
    }

    function resetReconcileModal() {
        document.getElementById('reconcile-error').hidden = true;
        document.getElementById('reconcile-setup').hidden = false;
        document.getElementById('reconcile-checklist').hidden = true;
        document.getElementById('reconcile-start-btn').hidden = false;
        document.getElementById('reconcile-finish-btn').hidden = true;
        document.getElementById('reconcile-back-btn').hidden = true;
        document.getElementById('reconcile-statement-date').value = window.BWDate.todayDateInputValue();
        document.getElementById('reconcile-statement-balance').value = '';
        reconcileCandidates = [];
    }

    document.getElementById('reconcile-btn').addEventListener('click', () => {
        resetReconcileModal();
        const info = document.getElementById('reconcile-last-info');
        info.textContent = 'Enter your statement date and ending balance to get started.';
        document.getElementById('reconcile-overlay').hidden = false;
    });
    document.getElementById('reconcile-cancel-btn').addEventListener('click', () => {
        document.getElementById('reconcile-overlay').hidden = true;
    });
    document.getElementById('reconcile-back-btn').addEventListener('click', () => {
        document.getElementById('reconcile-setup').hidden = false;
        document.getElementById('reconcile-checklist').hidden = true;
        document.getElementById('reconcile-start-btn').hidden = false;
        document.getElementById('reconcile-finish-btn').hidden = true;
        document.getElementById('reconcile-back-btn').hidden = true;
    });

    document.getElementById('reconcile-start-btn').addEventListener('click', async () => {
        const errorBox = document.getElementById('reconcile-error');
        errorBox.hidden = true;
        const statementDate = document.getElementById('reconcile-statement-date').value;
        const statementBalanceCents = window.BWMoney.toCents(document.getElementById('reconcile-statement-balance').value || 0);
        if (!statementDate) {
            errorBox.textContent = 'Statement date is required';
            errorBox.hidden = false;
            return;
        }
        try {
            const data = await window.BWApi.apiFetch(`/api/transactions/reconcile/candidates?account=${accountId}&through=${statementDate}`);
            reconcileCandidates = data.transactions;
            reconcileStartingBalanceCents = data.startingBalanceCents;
            const tbody = document.getElementById('reconcile-tbody');
            tbody.innerHTML = '';
            if (reconcileCandidates.length === 0) {
                tbody.innerHTML = '<tr><td colspan="4" class="empty-state">Nothing to reconcile through this date.</td></tr>';
            } else {
                reconcileCandidates.forEach(t => tbody.appendChild(reconcileRow(t)));
            }
            document.getElementById('reconcile-last-info').textContent = data.lastReconciledDate
                ? `Last reconciled ${window.BWDate.formatDate(data.lastReconciledDate)} at ${window.BWMoney.formatCents(reconcileStartingBalanceCents)}.`
                : 'Never reconciled before — starting from this account’s opening balance.';
            document.getElementById('reconcile-setup').hidden = true;
            document.getElementById('reconcile-checklist').hidden = false;
            document.getElementById('reconcile-start-btn').hidden = true;
            document.getElementById('reconcile-finish-btn').hidden = false;
            document.getElementById('reconcile-back-btn').hidden = false;
            updateReconcileSummary();
        } catch (err) {
            errorBox.textContent = err.message || 'Something went wrong';
            errorBox.hidden = false;
        }
    });
    document.getElementById('reconcile-statement-balance').addEventListener('input', () => {
        if (!document.getElementById('reconcile-checklist').hidden) updateReconcileSummary();
    });

    document.getElementById('reconcile-finish-btn').addEventListener('click', async () => {
        const errorBox = document.getElementById('reconcile-error');
        errorBox.hidden = true;
        const transactionIds = [...document.querySelectorAll('#reconcile-tbody input[type="checkbox"]:checked')].map(cb => cb.dataset.id);
        try {
            await window.BWApi.apiFetch('/api/transactions/reconcile/finish', {
                method: 'POST',
                body: {
                    account: accountId,
                    statementDate: document.getElementById('reconcile-statement-date').value,
                    statementBalanceCents: window.BWMoney.toCents(document.getElementById('reconcile-statement-balance').value || 0),
                    transactionIds
                }
            });
            document.getElementById('reconcile-overlay').hidden = true;
            await loadReferenceData();
            await loadTransactions();
        } catch (err) {
            errorBox.textContent = err.message || 'Something went wrong';
            errorBox.hidden = false;
        }
    });

    // ── Apply rules to existing transactions (manual, confirm first) ────
    // Rules only run at import/sync time, so this previews what they'd change
    // on what's already in this register and writes only the checked rows —
    // see GET /api/transactions/apply-rules/preview and POST .../commit.
    // null = every active rule; an id = just that one rule (set by
    // openApplyRules, from the Rules page's per-rule "Run" button).
    let applyRulesRuleId = null;

    function escapeHtml(str) {
        return String(str).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    }

    function updateApplyRulesConfirm() {
        const checked = document.querySelectorAll('#apply-rules-tbody input[type="checkbox"]:checked').length;
        const btn = document.getElementById('apply-rules-confirm-btn');
        btn.disabled = checked === 0;
        btn.textContent = checked ? `Apply to ${checked} transaction${checked === 1 ? '' : 's'}` : 'Apply selected';
    }

    async function loadApplyRulesPreview() {
        const errorBox = document.getElementById('apply-rules-error');
        const info = document.getElementById('apply-rules-info');
        const tbody = document.getElementById('apply-rules-tbody');
        errorBox.hidden = true;
        tbody.innerHTML = '';
        document.getElementById('apply-rules-all').checked = true;
        try {
            const includeCategorized = document.getElementById('apply-rules-include-categorized').checked;
            const data = await window.BWApi.apiFetch(`/api/transactions/apply-rules/preview?account=${accountId}&includeCategorized=${includeCategorized}` + (applyRulesRuleId ? `&rule=${applyRulesRuleId}` : ''));
            const scope = data.ruleName ? `Rule “${data.ruleName}”` : `${data.ruleCount} active rule${data.ruleCount === 1 ? '' : 's'}`;
            if (data.ruleCount === 0) {
                info.textContent = applyRulesRuleId ? 'That rule no longer exists.' : 'You have no active rules — create some on the Rules page first.';
            } else if (data.changes.length === 0) {
                info.textContent = `${scope} checked — nothing in this account would change.`;
            } else {
                info.textContent = `${scope}: ${data.changes.length} transaction${data.changes.length === 1 ? '' : 's'} would change. Uncheck any you don’t want touched.`;
            }
            const cell = (from, to) => to ? `${from ? `<span class="muted">${escapeHtml(from)}</span> → ` : ''}<strong>${escapeHtml(to)}</strong>` : escapeHtml(from || '');
            data.changes.forEach((c) => {
                const tr = document.createElement('tr');
                const amountClass = c.amountCents < 0 ? 'money-negative' : 'money-positive';
                tr.innerHTML = `
                    <td style="text-align:center;"><input type="checkbox" data-id="${c.id}" checked></td>
                    <td>${window.BWDate.formatDate(c.date)}</td>
                    <td class="money ${amountClass}">${window.BWMoney.formatCents(c.amountCents)}</td>
                    <td>${cell(c.currentPayee, c.payeeName)}</td>
                    <td>${cell(c.currentCategory, c.category && c.category.name)}</td>
                    <td>${cell(c.currentProject, c.project && c.project.name)}</td>
                    <td>${c.tagNames ? `<strong>+ ${escapeHtml(c.tagNames.join(', '))}</strong>` : ''}</td>
                `;
                tr.querySelector('input').addEventListener('change', updateApplyRulesConfirm);
                tbody.appendChild(tr);
            });
            updateApplyRulesConfirm();
        } catch (err) {
            errorBox.textContent = err.message || 'Something went wrong';
            errorBox.hidden = false;
        }
    }

    function openApplyRules(ruleId) {
        applyRulesRuleId = ruleId || null;
        document.getElementById('apply-rules-include-categorized').checked = false;
        document.getElementById('apply-rules-info').textContent = 'Checking your rules against this account…';
        document.getElementById('apply-rules-overlay').hidden = false;
        loadApplyRulesPreview();
    }
    document.getElementById('apply-rules-btn').addEventListener('click', () => openApplyRules(null));
    document.getElementById('apply-rules-include-categorized').addEventListener('change', loadApplyRulesPreview);
    document.getElementById('apply-rules-all').addEventListener('change', (e) => {
        document.querySelectorAll('#apply-rules-tbody input[type="checkbox"]').forEach((cb) => { cb.checked = e.target.checked; });
        updateApplyRulesConfirm();
    });
    document.getElementById('apply-rules-cancel-btn').addEventListener('click', () => {
        document.getElementById('apply-rules-overlay').hidden = true;
    });
    document.getElementById('apply-rules-confirm-btn').addEventListener('click', async () => {
        const errorBox = document.getElementById('apply-rules-error');
        errorBox.hidden = true;
        const ids = [...document.querySelectorAll('#apply-rules-tbody input[type="checkbox"]:checked')].map(cb => cb.dataset.id);
        try {
            await window.BWApi.apiFetch('/api/transactions/apply-rules/commit', {
                method: 'POST',
                body: { account: accountId, ids, ruleId: applyRulesRuleId, includeCategorized: document.getElementById('apply-rules-include-categorized').checked }
            });
            document.getElementById('apply-rules-overlay').hidden = true;
            await loadReferenceData();
            await loadTransactions();
        } catch (err) {
            errorBox.textContent = err.message || 'Something went wrong';
            errorBox.hidden = false;
        }
    });

    // ── Live filter row — narrows #register-tbody as you type, no re-fetch
    // (see matchesFilters/renderRegisterRows above). Stays in its own tbody
    // (see accounts/show.ejs), same as the quick-add row, so it survives
    // loadTransactions()'s innerHTML wipe of #register-tbody.
    const FILTER_FIELDS = ['date', 'payee', 'category', 'notes', 'tags', 'amount'];
    FILTER_FIELDS.forEach((field) => {
        document.getElementById(`filter-${field}`).addEventListener('input', (e) => {
            filterState[field] = e.target.value.trim().toLowerCase();
            renderRegisterRows();
        });
    });
    document.getElementById('filter-clear-btn').addEventListener('click', () => {
        FILTER_FIELDS.forEach((field) => {
            filterState[field] = '';
            document.getElementById(`filter-${field}`).value = '';
        });
        renderRegisterRows();
    });

    // ── Quick-add row — a live "type straight into the table" entry point
    // for the common case (no transfer, no split). Stays in its own tbody
    // (see accounts/show.ejs) so loadTransactions()'s innerHTML wipe of
    // #register-tbody never touches it.
    document.getElementById('qa-add-btn').addEventListener('click', async () => {
        clearError();
        const date = document.getElementById('qa-date').value;
        const rawAmount = document.getElementById('qa-amount').value.trim();
        if (!date) return showError(new Error('Date is required'));
        if (!rawAmount) return showError(new Error(ASSET_TYPES.includes(accountType) ? 'Estimated value is required' : 'Amount is required'));

        // On a Home/Vehicle account, what's typed here is the new estimated
        // value itself, not a change to apply — "$16,999" replaces the
        // previous estimate rather than adding to it. The underlying
        // transaction still has to carry a signed delta (that's what every
        // balance calculation in the app sums), so it's derived here:
        // exactly enough change from the current balance to land on the
        // value actually typed. A $0 delta (re-confirming the same
        // estimate) is allowed for an asset entry, unlike a real
        // transaction where that would just be a no-op.
        const isAsset = ASSET_TYPES.includes(accountType);
        // For an asset the stored change is worked out from the entry just
        // before this date (assetCreateValue below), not the current balance.
        const amountCents = isAsset ? 0 : window.BWMoney.toCents(rawAmount);
        if (!isAsset && !amountCents) return showError(new Error('Amount is required'));

        try {
            const payeeId = await resolvePayee(document.getElementById('qa-payee').value.trim());
            const tagIds = await resolveTags(document.getElementById('qa-tags').value);
            // No group picker on the quick-add row (see views/accounts/show.ejs) —
            // a category typed here that doesn't exist yet lands in the
            // first category group (categoryGroups is already sorted by
            // sortOrder/name, same order as every group dropdown). Picking a
            // specific group for a new category still needs the full form.
            const categoryId = await resolveCategory(
                document.getElementById('qa-category').value.trim(),
                (categoryGroups.find(g => !g.isIncome) || categoryGroups[0] || {}).id || null
            );

            const qaBody = {
                account: accountId, date, amountCents,
                payee: payeeId,
                category: categoryId,
                cleared: document.getElementById('qa-cleared').checked ? 'cleared' : 'pending',
                tags: tagIds,
                notes: document.getElementById('qa-notes').value
            };
            if (!isAsset && isFutureDate(date)) {
                await saveOneOffSchedule(qaBody, document.getElementById('qa-payee').value.trim() || 'One-time transaction');
            } else if (isAsset) {
                await assetCreateValue(date, window.BWMoney.toCents(rawAmount), qaBody);
            } else {
                await window.BWApi.apiFetch('/api/transactions', { method: 'POST', body: qaBody });
            }

            // Left in place (not removed) — clear it out and leave the date
            // as-is so entering several same-day transactions stays fast.
            document.getElementById('qa-payee').value = '';
            document.getElementById('qa-category').value = '';
            document.getElementById('qa-notes').value = '';
            document.getElementById('qa-tags').value = '';
            document.getElementById('qa-amount').value = '';
            document.getElementById('qa-cleared').checked = true;
            document.getElementById('qa-payee').focus();

            await loadReferenceData();
            await loadTransactions();
        } catch (err) {
            showError(err);
        }
    });

    // When a known payee with a default category is typed and the category box is
    // still empty, fill the category in (the Payees page's "Default category").
    function applyPayeeDefaultCategory(payeeInputId, categoryInputId) {
        document.getElementById(payeeInputId).addEventListener('change', (e) => {
            const categoryInput = document.getElementById(categoryInputId);
            if (categoryInput.value.trim()) return;
            const name = e.target.value.trim().toLowerCase();
            const payee = name && payees.find(p => p.name.toLowerCase() === name);
            const category = payee && payee.defaultCategory && categories.find(c => String(c.id) === String(payee.defaultCategory));
            if (category) categoryInput.value = category.name;
        });
    }
    applyPayeeDefaultCategory('qa-payee', 'qa-category');
    applyPayeeDefaultCategory('txn-payee', 'txn-category');

    (async function init() {
        document.getElementById('qa-date').value = window.BWDate.todayDateInputValue();

        await loadPreferences();
        await loadReferenceData();
        await loadTransactions();

        // Arrived from the Rules page's "Run rules now" — open the preview
        // straight away, then drop the flag so a refresh doesn't reopen it.
        const params = new URLSearchParams(window.location.search);
        if (params.get('applyRules') === '1') {
            const applyBtn = document.getElementById('apply-rules-btn');
            if (!applyBtn.hidden) openApplyRules(params.get('rule'));
            window.history.replaceState(null, '', window.location.pathname);
        }

        // Registered once against the tbody element itself (its identity
        // never changes across reloads — only its innerHTML is replaced),
        // so this doesn't stack a duplicate listener on every reload.
        const tbody = document.getElementById('register-tbody');
        window.BWDragReorder.makeSortable(tbody, async (ids) => {
            const fromOldestFirst = renderedSort === 'oldest';
            refreshBalanceDisplay();
            try {
                await window.BWApi.apiFetch('/api/transactions/reorder', { method: 'POST', body: { ids: window.BWDragReorder.newestFirst(ids, renderedSort), account: accountId } });
                // A drag only "sticks" under manual sort (see
                // services/database/transactions.js's SORTS) — date modes
                // ignore sortOrder entirely, so without this the very next
                // reload would snap the row straight back to its date
                // position. Switching here, the moment a row actually gets
                // dragged, is what lets drag-and-drop work from any sort mode.
                if (preferences.registerSort !== 'manual') {
                    preferences = await window.BWApi.apiFetch('/api/auth/preferences', { method: 'PUT', body: { registerSort: 'manual' } });
                    const sortSelect = document.getElementById('pref-register-sort');
                    if (sortSelect) sortSelect.value = 'manual';
                }
                // Manual shows newest on top, so the rows (and the upcoming ones) have to be redrawn the other way up
                if (fromOldestFirst) await loadTransactions();
            } catch (err) {
                showError(err);
            }
        });

        // Enter submits the quick-add row from any of its text/number
        // fields, like filling out a spreadsheet row.
        document.querySelectorAll('.quick-add-row input').forEach((input) => {
            input.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    document.getElementById('qa-add-btn').click();
                }
            });
        });
    })();
})();
