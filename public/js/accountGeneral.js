(function () {
    const errorBox = document.getElementById('account-error');
    if (!errorBox) return;
    const successBox = document.getElementById('account-success');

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

    async function load() {
        try {
            const account = await window.BWApi.apiFetch('/api/account');
            document.getElementById('home-dashboard').value = account.homeDashboard || 'budget';
            const businessBox = document.getElementById('business-mode');
            businessBox.checked = !!account.businessMode;
            if (!account.businessAvailable) {
                businessBox.disabled = true;
                document.getElementById('business-mode-hint').textContent = 'Business mode is a paid add-on, and this license does not include it.';
            }

            const tzSelect = document.getElementById('timezone');
            tzSelect.innerHTML = '';
            const defaultOption = document.createElement('option');
            defaultOption.value = '';
            defaultOption.textContent = `Default (${account.defaultTimezone})`;
            tzSelect.appendChild(defaultOption);
            const zones = account.timezones || [];
            // A saved zone this server's ICU data doesn't list still has to
            // show up, or saving would silently reset it.
            if (account.timezone && !zones.includes(account.timezone)) zones.unshift(account.timezone);
            zones.forEach((zone) => {
                const option = document.createElement('option');
                option.value = zone;
                option.textContent = zone.replace(/_/g, ' ');
                tzSelect.appendChild(option);
            });
            tzSelect.value = account.timezone || '';
        } catch (err) {
            showError(err);
        }
    }

    document.getElementById('save-general-btn').addEventListener('click', async () => {
        try {
            await window.BWApi.apiFetch('/api/auth/preferences', {
                method: 'PUT',
                body: {
                    homeDashboard: document.getElementById('home-dashboard').value,
                    // Omitted while the add-on isn't licensed (the box is
                    // disabled) so saving General never trips the server's
                    // entitlement check.
                    businessMode: document.getElementById('business-mode').disabled
                        ? undefined : document.getElementById('business-mode').checked,
                    timezone: document.getElementById('timezone').value
                }
            });
            showSuccess('General settings saved.');
        } catch (err) {
            showError(err);
        }
    });

    document.getElementById('sign-out-everywhere-btn').addEventListener('click', async () => {
        if (!confirm('Sign out of every other browser and device?')) return;
        try {
            await window.BWApi.apiFetch('/api/account/sign-out-everywhere', { method: 'POST' });
            showSuccess('Every other session has been signed out.');
        } catch (err) {
            showError(err);
        }
    });

    load();
})();
