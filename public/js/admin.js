(function () {
    const tbody = document.getElementById('users-tbody');
    const errorBox = document.getElementById('users-error');
    if (!tbody) return;

    function showError(err) {
        errorBox.textContent = err.message || 'Something went wrong';
        errorBox.hidden = false;
    }

    function row(user) {
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td>${BWEscape.html(user.email)}</td>
            <td>${BWEscape.html(user.displayName || '')}</td>
            <td><input type="checkbox" data-admin-toggle ${user.isAdmin ? 'checked' : ''}></td>
            <td>${user.lastLoginAt ? new Date(user.lastLoginAt).toLocaleString() : 'Never'}</td>
            <td class="row-actions">
                <button type="button" class="btn btn-secondary btn-sm" data-edit>Edit</button>
                <button type="button" class="btn btn-danger btn-sm" data-delete>Delete</button>
            </td>
        `;
        tr.querySelector('[data-admin-toggle]').addEventListener('change', async (e) => {
            try {
                await window.BWApi.apiFetch(`/api/admin/users/${user.id}/admin`, { method: 'PUT', body: { isAdmin: e.target.checked } });
            } catch (err) {
                e.target.checked = !e.target.checked;
                showError(err);
            }
        });
        tr.querySelector('[data-edit]').addEventListener('click', () => openEditModal(user, tr));
        tr.querySelector('[data-delete]').addEventListener('click', async () => {
            if (!confirm(`Delete ${user.email}?`)) return;
            try {
                await window.BWApi.apiFetch(`/api/admin/users/${user.id}`, { method: 'DELETE' });
                tr.remove();
            } catch (err) {
                showError(err);
            }
        });
        return tr;
    }

    // ── Edit user modal ───────────────────────────────────────────
    const editOverlay = document.getElementById('edit-user-overlay');
    const editErrorBox = document.getElementById('edit-user-error');
    const editEmailInput = document.getElementById('edit-user-email');
    const editDisplayNameInput = document.getElementById('edit-user-display-name');
    const editLdapHint = document.getElementById('edit-user-ldap-hint');
    const passwordSection = document.getElementById('edit-user-password-section');
    const passwordErrorBox = document.getElementById('edit-user-password-error');
    const passwordInput = document.getElementById('edit-user-password');
    const passwordConfirmInput = document.getElementById('edit-user-password-confirm');
    let editingUser = null;
    let editingRow = null;

    function openEditModal(user, tr) {
        editingUser = user;
        editingRow = tr;
        editErrorBox.hidden = true;
        editEmailInput.value = user.email;
        editDisplayNameInput.value = user.displayName || '';
        editLdapHint.hidden = user.authSource !== 'ldap';
        // LDAP accounts have no local password to reset — see
        // controllers/adminController.js's resetUserPassword.
        passwordSection.hidden = user.authSource === 'ldap';
        passwordErrorBox.hidden = true;
        passwordInput.value = '';
        passwordConfirmInput.value = '';
        document.getElementById('reset-link-result').hidden = true;
        editOverlay.hidden = false;
        editEmailInput.focus();
    }

    function closeEditModal() {
        editOverlay.hidden = true;
        editingUser = null;
        editingRow = null;
    }

    document.getElementById('cancel-edit-user-btn').addEventListener('click', closeEditModal);
    editOverlay.addEventListener('click', (e) => {
        if (e.target === editOverlay) closeEditModal();
    });

    document.getElementById('save-edit-user-btn').addEventListener('click', async () => {
        if (!editingUser) return;
        try {
            const updated = await window.BWApi.apiFetch(`/api/admin/users/${editingUser.id}`, {
                method: 'PUT',
                body: { email: editEmailInput.value.trim(), displayName: editDisplayNameInput.value.trim() }
            });
            editingUser = updated;
            editingRow.replaceWith(row(updated));
            closeEditModal();
        } catch (err) {
            editErrorBox.textContent = err.message || 'Something went wrong';
            editErrorBox.hidden = false;
        }
    });

    document.getElementById('reset-password-btn').addEventListener('click', async () => {
        if (!editingUser) return;
        passwordErrorBox.hidden = true;
        const password = passwordInput.value;
        if (password.length < 8) {
            passwordErrorBox.textContent = 'Password must be at least 8 characters';
            passwordErrorBox.hidden = false;
            return;
        }
        if (password !== passwordConfirmInput.value) {
            passwordErrorBox.textContent = "Passwords don't match";
            passwordErrorBox.hidden = false;
            return;
        }
        if (!confirm(`Set a new password for ${editingUser.email}?`)) return;
        try {
            await window.BWApi.apiFetch(`/api/admin/users/${editingUser.id}/password`, { method: 'PUT', body: { password } });
            passwordInput.value = '';
            passwordConfirmInput.value = '';
            closeEditModal();
        } catch (err) {
            passwordErrorBox.textContent = err.message || 'Something went wrong';
            passwordErrorBox.hidden = false;
        }
    });

    const resetLinkResult = document.getElementById('reset-link-result');
    const resetLinkUrl = document.getElementById('reset-link-url');
    document.getElementById('reset-link-btn').addEventListener('click', async () => {
        if (!editingUser) return;
        passwordErrorBox.hidden = true;
        try {
            const { url } = await window.BWApi.apiFetch(`/api/admin/users/${editingUser.id}/reset-link`, { method: 'POST' });
            resetLinkUrl.value = url;
            resetLinkResult.hidden = false;
            resetLinkUrl.select();
        } catch (err) {
            passwordErrorBox.textContent = err.message || 'Something went wrong';
            passwordErrorBox.hidden = false;
        }
    });

    document.getElementById('sign-out-user-btn').addEventListener('click', async () => {
        if (!editingUser) return;
        editErrorBox.hidden = true;
        if (!confirm(`Sign ${editingUser.email} out of every session?`)) return;
        try {
            await window.BWApi.apiFetch(`/api/admin/users/${editingUser.id}/sign-out`, { method: 'POST' });
            closeEditModal();
        } catch (err) {
            editErrorBox.textContent = err.message || 'Something went wrong';
            editErrorBox.hidden = false;
        }
    });

    // ── Add user modal ────────────────────────────────────────────
    const addBtn = document.getElementById('add-user-btn');
    const addOverlay = document.getElementById('add-user-overlay');
    const addErrorBox = document.getElementById('add-user-error');
    const addFields = {
        email: document.getElementById('add-user-email'),
        displayName: document.getElementById('add-user-display-name'),
        password: document.getElementById('add-user-password'),
        confirm: document.getElementById('add-user-password-confirm'),
        isAdmin: document.getElementById('add-user-admin')
    };

    function closeAddModal() {
        addOverlay.hidden = true;
    }

    addBtn.addEventListener('click', () => {
        addErrorBox.hidden = true;
        addFields.email.value = '';
        addFields.displayName.value = '';
        addFields.password.value = '';
        addFields.confirm.value = '';
        addFields.isAdmin.checked = false;
        addOverlay.hidden = false;
        addFields.email.focus();
    });
    document.getElementById('cancel-add-user-btn').addEventListener('click', closeAddModal);
    addOverlay.addEventListener('click', (e) => {
        if (e.target === addOverlay) closeAddModal();
    });

    document.getElementById('save-add-user-btn').addEventListener('click', async () => {
        addErrorBox.hidden = true;
        const fail = (msg) => {
            addErrorBox.textContent = msg;
            addErrorBox.hidden = false;
        };
        if (addFields.password.value.length < 8) return fail('Password must be at least 8 characters');
        if (addFields.password.value !== addFields.confirm.value) return fail("Passwords don't match");
        try {
            await window.BWApi.apiFetch('/api/admin/users', {
                method: 'POST',
                body: {
                    email: addFields.email.value.trim(),
                    displayName: addFields.displayName.value.trim(),
                    password: addFields.password.value,
                    isAdmin: addFields.isAdmin.checked
                }
            });
            closeAddModal();
            await load();
        } catch (err) {
            fail(err.message || 'Something went wrong');
        }
    });

    async function load() {
        try {
            const { users, canCreate } = await window.BWApi.apiFetch('/api/admin/users');
            addBtn.hidden = !canCreate;
            tbody.innerHTML = '';
            users.forEach(u => tbody.appendChild(row(u)));
        } catch (err) {
            showError(err);
        }
    }

    load();
})();
