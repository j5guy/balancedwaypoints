(function () {
    const errorBox = document.getElementById('mail-error');
    if (!errorBox) return;
    const successBox = document.getElementById('mail-success');
    const names = ['host', 'port', 'secure', 'user', 'pass', 'from'];
    const field = (name) => document.getElementById('mail-' + name);

    function showError(err) {
        successBox.hidden = true;
        errorBox.textContent = err.message || 'Something went wrong';
        errorBox.hidden = false;
    }
    function showSuccess(msg) {
        errorBox.hidden = true;
        successBox.textContent = msg;
        successBox.hidden = false;
    }

    function readForm() {
        return {
            host: field('host').value.trim(),
            port: field('port').value === '' ? null : Number(field('port').value),
            secure: field('secure').checked,
            user: field('user').value.trim(),
            pass: field('pass').value,
            from: field('from').value.trim()
        };
    }

    function applySettings(cfg) {
        field('host').value = cfg.host || '';
        field('port').value = cfg.port || '';
        field('secure').checked = !!cfg.secure;
        field('user').value = cfg.user || '';
        field('pass').value = '';
        field('from').value = cfg.from || '';
        document.getElementById('mail-pass-hint').hidden = !cfg.hasPassword;
        const locked = cfg.managedBy === 'env';
        document.getElementById('mail-env-note').hidden = !locked;
        names.forEach((n) => { field(n).disabled = locked; });
        document.getElementById('save-mail-btn').disabled = locked;
        document.getElementById('clear-mail-btn').disabled = locked;
    }

    async function load() {
        try { applySettings(await window.BWApi.apiFetch('/api/admin/settings/mail')); } catch (err) { showError(err); }
    }

    document.getElementById('save-mail-btn').addEventListener('click', async () => {
        try {
            applySettings(await window.BWApi.apiFetch('/api/admin/settings/mail', { method: 'PUT', body: readForm() }));
            showSuccess('Mail server saved.');
        } catch (err) { showError(err); }
    });

    document.getElementById('test-mail-btn').addEventListener('click', async () => {
        const statusEl = document.getElementById('mail-test-status');
        statusEl.textContent = 'Sending…';
        try {
            const form = readForm();
            // Environment-managed (locked) or empty form: test whatever is active.
            const body = field('host').disabled || !form.host ? {} : form;
            const result = await window.BWApi.apiFetch('/api/admin/settings/mail/test', { method: 'POST', body });
            statusEl.textContent = result.ok ? '✓ ' + result.message : '✗ ' + (result.message || 'Sending failed');
        } catch (err) {
            statusEl.textContent = '✗ ' + (err.message || 'Sending failed');
        }
    });

    document.getElementById('clear-mail-btn').addEventListener('click', async () => {
        if (!confirm('Clear the saved mail server? Password-reset emails will stop until one is set again.')) return;
        try {
            applySettings(await window.BWApi.apiFetch('/api/admin/settings/mail', { method: 'DELETE' }));
            document.getElementById('mail-test-status').textContent = '';
            showSuccess('Mail server cleared.');
        } catch (err) { showError(err); }
    });

    load();
})();
