// Shared behind Admin > Backups (site-wide) and My Account > Backups
// (personal) — both pages render the identical set of element ids
// (backup-frequency, etc.), just against a different
// API prefix and status-message elements. See public/js/adminBackups.js /
// accountBackups.js for the two one-line callers.
(function (root) {
    function formatBytes(bytes) {
        if (!Number.isFinite(bytes)) return '—';
        const units = ['B', 'KB', 'MB', 'GB'];
        let value = bytes;
        let i = 0;
        while (value >= 1024 && i < units.length - 1) {
            value /= 1024;
            i++;
        }
        return `${value.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
    }

    function init(apiPrefix, opts) {
        const options = Object.assign({ errorId: 'backup-error', successId: 'backup-success', scopeLabel: 'all current data' }, opts);
        const errorBox = document.getElementById(options.errorId);
        if (!errorBox) return;
        const successBox = document.getElementById(options.successId);

        function showError(err) {
            successBox.hidden = true;
            errorBox.textContent = (err && err.message) || 'Something went wrong';
            errorBox.hidden = false;
        }
        function showSuccess(msg) {
            errorBox.hidden = true;
            successBox.textContent = msg;
            successBox.hidden = false;
        }

        const dayOfWeekGroup = document.getElementById('backup-day-of-week-group');
        function syncFrequencyUi() {
            dayOfWeekGroup.style.display = document.getElementById('backup-frequency').value === 'weekly' ? '' : 'none';
        }
        document.getElementById('backup-frequency').addEventListener('change', syncFrequencyUi);

        function applySettings(cfg) {
            document.getElementById('backup-default-destination').textContent = cfg.defaultDestination;
            document.getElementById('backup-frequency').value = cfg.frequency;
            document.getElementById('backup-time').value = cfg.time;
            document.getElementById('backup-day-of-week').value = String(cfg.dayOfWeek);
            document.getElementById('backup-retention').value = cfg.retentionCount;
            syncFrequencyUi();
        }

        function readSettingsForm() {
            return {
                frequency: document.getElementById('backup-frequency').value,
                time: document.getElementById('backup-time').value,
                dayOfWeek: parseInt(document.getElementById('backup-day-of-week').value, 10),
                retentionCount: parseInt(document.getElementById('backup-retention').value, 10)
            };
        }

        async function loadSettings() {
            try {
                const cfg = await window.BWApi.apiFetch(`${apiPrefix}/settings/backup`);
                applySettings(cfg);
            } catch (err) {
                showError(err);
            }
        }

        async function saveSettings() {
            try {
                const cfg = await window.BWApi.apiFetch(`${apiPrefix}/settings/backup`, { method: 'PUT', body: readSettingsForm() });
                applySettings(cfg);
                showSuccess('Backup settings saved.');
            } catch (err) {
                showError(err);
            }
        }
        document.getElementById('save-backup-settings-btn').addEventListener('click', saveSettings);

        document.getElementById('check-destination-btn').addEventListener('click', async () => {
            const statusEl = document.getElementById('destination-check-status');
            statusEl.textContent = 'Checking…';
            try {
                const result = await window.BWApi.apiFetch(`${apiPrefix}/settings/backup/check`, { method: 'POST' });
                statusEl.textContent = `${result.ok ? '✓' : '✗'} ${result.message} (${result.destination})`;
            } catch (err) {
                statusEl.textContent = `✗ ${err.message || 'Check failed'}`;
            }
        });

        document.getElementById('run-backup-btn').addEventListener('click', async () => {
            const btn = document.getElementById('run-backup-btn');
            btn.disabled = true;
            try {
                const result = await window.BWApi.apiFetch(`${apiPrefix}/backup/run`, { method: 'POST' });
                showSuccess(`Backup complete: ${result.file} (${formatBytes(result.sizeBytes)}).`);
                await Promise.all([loadFiles(), loadRuns()]);
            } catch (err) {
                showError(err);
            } finally {
                btn.disabled = false;
            }
        });

        // Admin > Backups only: the recovery passphrase, shown once a backup turns out to need it (a backup from
        // another server is read with the secret locked inside it). Personal backups have no such field.
        const passphraseRow = document.getElementById('restore-passphrase-row');
        const passphraseInput = document.getElementById('restore-passphrase');
        const passphrase = () => (passphraseInput ? passphraseInput.value : '');

        function restoreDone(result, what) {
            if (passphraseInput) passphraseInput.value = '';
            if (result.secretRestored) {
                // Everyone's session ended with the secret change, this one too.
                showSuccess(`Restored ${result.restoredCollections} collection(s) from ${what}, including the original session secret. Taking you to the login page: sign in with your existing account.`);
                setTimeout(() => { window.location.href = '/auth/login'; }, 2500);
                return;
            }
            showSuccess(`Restored ${result.restoredCollections} collection(s) from ${what}.`);
        }

        function restoreFailed(err) {
            if (passphraseRow && err.data && (err.data.needsPassphrase || err.data.wrongPassphrase)) {
                passphraseRow.hidden = false;
                passphraseInput.focus();
            }
            showError(err);
        }

        function fileRow(file) {
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td>${BWEscape.html(file.name)}</td>
                <td>${formatBytes(file.sizeBytes)}</td>
                <td>${new Date(file.modifiedAt).toLocaleString()}</td>
                <td class="row-actions">
                    <a class="btn btn-secondary btn-sm" href="${apiPrefix}/backup/files/${encodeURIComponent(file.name)}/download">Download</a>
                    <button type="button" class="btn btn-danger btn-sm" data-restore>Restore</button>
                    <button type="button" class="btn btn-danger btn-sm" data-delete>Delete</button>
                </td>
            `;
            tr.querySelector('[data-restore]').addEventListener('click', async () => {
                if (!confirm(`Restore from "${file.name}"? This replaces ${options.scopeLabel} and can't be undone.`)) return;
                try {
                    const result = await window.BWApi.apiFetch(`${apiPrefix}/backup/files/${encodeURIComponent(file.name)}/restore`, { method: 'POST', body: { passphrase: passphrase() } });
                    restoreDone(result, file.name);
                    await loadRuns();
                } catch (err) {
                    restoreFailed(err);
                }
            });
            tr.querySelector('[data-delete]').addEventListener('click', async () => {
                if (!confirm(`Delete backup file "${file.name}"?`)) return;
                try {
                    await window.BWApi.apiFetch(`${apiPrefix}/backup/files/${encodeURIComponent(file.name)}`, { method: 'DELETE' });
                    tr.remove();
                } catch (err) {
                    showError(err);
                }
            });
            return tr;
        }

        async function loadFiles() {
            try {
                const result = await window.BWApi.apiFetch(`${apiPrefix}/backup/files`);
                document.getElementById('files-destination').textContent = result.destination;
                const tbody = document.getElementById('files-tbody');
                tbody.innerHTML = '';
                result.files.forEach((f) => tbody.appendChild(fileRow(f)));
            } catch (err) {
                showError(err);
            }
        }

        function runRow(run) {
            const tr = document.createElement('tr');
            const detail = run.status === 'error' ? run.error : (run.file || `${run.action} ok`);
            tr.innerHTML = `
                <td>${new Date(run.startedAt).toLocaleString()}</td>
                <td>${BWEscape.html(run.action)}</td>
                <td>${BWEscape.html(run.trigger)}</td>
                <td>${run.status === 'success' ? '✓ success' : '✗ error'}</td>
                <td>${BWEscape.html(detail)}</td>
            `;
            return tr;
        }

        async function loadRuns() {
            try {
                const { runs } = await window.BWApi.apiFetch(`${apiPrefix}/backup/runs`);
                const tbody = document.getElementById('runs-tbody');
                tbody.innerHTML = '';
                runs.forEach((r) => tbody.appendChild(runRow(r)));
            } catch (err) {
                showError(err);
            }
        }

        document.getElementById('restore-upload-btn').addEventListener('click', async () => {
            const input = document.getElementById('restore-upload-input');
            if (!input.files.length) return showError(new Error('Choose a backup file first'));
            if (!confirm(`Restore from this file? This replaces ${options.scopeLabel} and can't be undone.`)) return;

            const formData = new FormData();
            formData.append('passphrase', passphrase());
            formData.append('file', input.files[0]);
            try {
                const result = await window.BWApi.apiUpload(`${apiPrefix}/backup/restore-upload`, formData);
                restoreDone(result, 'the uploaded file');
                input.value = '';
                await loadRuns();
            } catch (err) {
                restoreFailed(err);
            }
        });

        loadSettings();
        loadFiles();
        loadRuns();
    }

    root.BWBackupPanel = { init };
})(window);
