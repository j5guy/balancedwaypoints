// First-run "Restore from a backup" page (views/auth/restore.ejs): sends the chosen file (or one found in the
// server's backups folder) and the recovery passphrase to /api/auth/setup-restore, then goes to the login page.
(function () {
    const form = document.getElementById('restore-form');
    if (!form) return;

    const errorBox = document.getElementById('restore-error');
    const successBox = document.getElementById('restore-success');
    const submit = document.getElementById('restore-submit');
    const fileInput = document.getElementById('restore-file');
    const select = document.getElementById('restore-server-select');
    const passphrase = document.getElementById('restore-passphrase');

    function showError(message) {
        successBox.hidden = true;
        errorBox.textContent = message;
        errorBox.hidden = false;
    }

    window.BWApi.apiFetch('/api/auth/setup-restore/files').then((data) => {
        if (!data.files.length) return;
        data.files.forEach((file) => {
            const option = document.createElement('option');
            option.value = file.name;
            option.textContent = `${file.name} (${(file.sizeBytes / 1048576).toFixed(1)} MB)`;
            select.appendChild(option);
        });
        document.getElementById('restore-server-files').hidden = false;
    }).catch(() => { /* no list: upload still works */ });

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        errorBox.hidden = true;
        const upload = fileInput.files[0];
        if (!upload && !select.value) return showError('Choose a backup file first.');

        submit.disabled = true;
        submit.textContent = 'Restoring... this can take a minute';
        try {
            let result;
            if (upload) {
                const body = new FormData();
                body.append('passphrase', passphrase.value);
                body.append('file', upload);
                result = await window.BWApi.apiUpload('/api/auth/setup-restore/upload', body);
            } else {
                result = await window.BWApi.apiFetch('/api/auth/setup-restore/file', { method: 'POST', body: { name: select.value, passphrase: passphrase.value } });
            }
            successBox.textContent = `Restored. Taking you to the login page: sign in with your existing account.`;
            successBox.hidden = false;
            form.hidden = true;
            setTimeout(() => { window.location.href = '/auth/login'; }, 1500);
        } catch (err) {
            let message = err.message || 'The restore failed.';
            if (err.data && err.data.needsPassphrase) message += ' Type your recovery passphrase in the box above.';
            showError(message);
            submit.disabled = false;
            submit.textContent = 'Restore';
        }
    });
})();
