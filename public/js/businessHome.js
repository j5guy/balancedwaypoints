(function () {
    const list = document.getElementById('business-accounts-list');
    if (!list) return;
    const errorBox = document.getElementById('business-home-error');
    const money = window.BWMoney.formatCents;

    function showError(err) {
        errorBox.textContent = (err && err.message) || 'Something went wrong';
        errorBox.hidden = false;
    }

    function note(text) {
        const p = document.createElement('p');
        p.className = 'muted';
        p.append(text + ' ');
        const link = document.createElement('a');
        link.href = '/business/setup';
        link.textContent = 'Business setup';
        p.appendChild(link);
        p.append('.');
        list.appendChild(p);
    }

    // One table per entity, each account linking straight to its register.
    function renderEntity(entity, accounts) {
        const heading = document.createElement('h3');
        heading.textContent = `${entity.name}${entity.archived ? ' (archived)' : ''}`;
        const kind = document.createElement('span');
        kind.className = 'muted';
        kind.textContent = entity.kind === 'rental' ? '  Rental property' : '  Business';
        heading.appendChild(kind);
        list.appendChild(heading);

        const wrap = document.createElement('div');
        wrap.className = 'table-wrap';
        const table = document.createElement('table');
        table.className = 'data-table';
        const tbody = document.createElement('tbody');

        let total = 0;
        accounts.forEach((account) => {
            total += account.balanceCents;
            const tr = document.createElement('tr');
            const nameTd = document.createElement('td');
            const link = document.createElement('a');
            link.href = `/accounts/${account.id}`;
            link.textContent = account.name;
            nameTd.appendChild(link);
            const balanceTd = document.createElement('td');
            balanceTd.className = 'num';
            balanceTd.textContent = money(account.balanceCents);
            tr.append(nameTd, balanceTd);
            tbody.appendChild(tr);
        });

        const totalRow = document.createElement('tr');
        const totalLabel = document.createElement('td');
        totalLabel.textContent = 'Total';
        totalLabel.className = 'strong';
        const totalValue = document.createElement('td');
        totalValue.className = 'num strong';
        totalValue.textContent = money(total);
        totalRow.append(totalLabel, totalValue);
        tbody.appendChild(totalRow);

        table.appendChild(tbody);
        wrap.appendChild(table);
        list.appendChild(wrap);
    }

    async function load() {
        try {
            const [{ entities }, { accounts }] = await Promise.all([
                window.BWApi.apiFetch('/api/entities'),
                window.BWApi.apiFetch('/api/accounts')
            ]);
            list.innerHTML = '';
            if (!entities.length) return note('No entities yet. Create one in');

            let shown = 0;
            entities.forEach((entity) => {
                const mine = accounts.filter((a) => a.entity === entity.id && !a.closed);
                if (!mine.length) return;
                shown += 1;
                renderEntity(entity, mine);
            });
            if (!shown) note('No accounts are assigned to an entity yet. Assign them in');
        } catch (err) {
            showError(err);
        }
    }

    load();
})();
