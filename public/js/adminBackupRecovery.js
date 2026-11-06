// Admin > Backups > Disaster recovery: sets the recovery passphrase that site backups are sealed with
// (services/backup/recoveryEnvelope.js) and says whether one is in place.
(function () {
    const statusEl = document.getElementById('recovery-status');
    if (!statusEl) return;
    const errorBox = document.getElementById('backup-error');
    const successBox = document.getElementById('backup-success');
    const passInput = document.getElementById('recovery-passphrase');
    const confirmInput = document.getElementById('recovery-confirm');

    function showStatus(recovery) {
        statusEl.classList.remove('form-error');
        if (!recovery.configured) {
            statusEl.textContent = 'Not set. Without it, a backup can only be restored on this install or one with a copy of this server\'s session secret.';
            statusEl.classList.add('form-error');
        } else if (!recovery.current) {
            statusEl.textContent = 'Out of date: the passphrase was set for a different session secret, so backups are not carrying it. Set it again.';
            statusEl.classList.add('form-error');
        } else {
            statusEl.textContent = `Set on ${window.BWDate.formatDate(recovery.setAt)}. New site backups carry the session secret, locked with it.`;
        }
    }

    function fail(err) {
        successBox.hidden = true;
        errorBox.textContent = (err && err.message) || 'Something went wrong';
        errorBox.hidden = false;
    }

    async function load() {
        try {
            const cfg = await window.BWApi.apiFetch('/api/admin/settings/backup');
            showStatus(cfg.recovery);
        } catch (err) {
            fail(err);
        }
    }

    document.getElementById('recovery-save-btn').addEventListener('click', async () => {
        errorBox.hidden = true;
        try {
            const recovery = await window.BWApi.apiFetch('/api/admin/settings/backup/recovery', {
                method: 'PUT',
                body: { passphrase: passInput.value, confirm: confirmInput.value }
            });
            passInput.value = '';
            confirmInput.value = '';
            showStatus(recovery);
            successBox.textContent = 'Recovery passphrase set. Run a backup now to include it, and keep the passphrase somewhere safe, away from this server.';
            successBox.hidden = false;
        } catch (err) {
            fail(err);
        }
    });

    load();
})();
