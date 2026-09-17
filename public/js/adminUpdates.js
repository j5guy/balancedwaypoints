(function () {
    const checkBtn = document.getElementById('updates-check-btn');
    if (!checkBtn) return;

    const errorEl = document.getElementById('updates-error');
    const installedEl = document.getElementById('updates-installed-version');
    const latestEl = document.getElementById('updates-latest-version');
    const statusEl = document.getElementById('updates-status-badge');
    const checkedAtEl = document.getElementById('updates-checked-at');
    const instructionsEl = document.getElementById('updates-instructions');
    const releaseLinkEl = document.getElementById('updates-release-link');
    const intervalInput = document.getElementById('updates-interval-hours');
    const saveScheduleBtn = document.getElementById('updates-save-schedule-btn');

    function applyStatus(status) {
        installedEl.textContent = 'v' + status.installedVersion;
        latestEl.textContent = status.latestVersion ? 'v' + status.latestVersion : '—';
        checkedAtEl.textContent = status.checkedAt ? new Date(status.checkedAt).toLocaleString() : 'Never';

        statusEl.className = '';
        if (status.checking) {
            statusEl.textContent = 'Checking…';
        } else if (!status.ok) {
            statusEl.textContent = status.error ? 'Check failed: ' + status.error : 'Check failed';
            statusEl.className = 'updates-status-down';
        } else if (status.updateAvailable) {
            statusEl.textContent = 'Update available';
            statusEl.className = 'updates-status-warn';
        } else {
            statusEl.textContent = 'Up to date';
            statusEl.className = 'updates-status-ok';
        }

        if (status.updateAvailable && status.latestUrl) {
            releaseLinkEl.href = status.latestUrl;
            instructionsEl.hidden = false;
        } else {
            instructionsEl.hidden = true;
        }
    }

    async function loadStatus() {
        errorEl.hidden = true;
        try {
            const status = await window.BWApi.apiFetch('/api/admin/updates');
            applyStatus(status);
        } catch (err) {
            errorEl.textContent = err.message || 'Could not load update status.';
            errorEl.hidden = false;
        }
    }

    async function loadSchedule() {
        try {
            const settings = await window.BWApi.apiFetch('/api/admin/settings/updates');
            intervalInput.value = settings.intervalHours;
        } catch (err) {
            errorEl.textContent = err.message || 'Could not load the check schedule.';
            errorEl.hidden = false;
        }
    }

    checkBtn.addEventListener('click', async function () {
        errorEl.hidden = true;
        checkBtn.disabled = true;
        checkBtn.textContent = 'Checking…';
        try {
            const status = await window.BWApi.apiFetch('/api/admin/updates/check', { method: 'POST' });
            applyStatus(status);
        } catch (err) {
            errorEl.textContent = err.message || 'Could not check for updates.';
            errorEl.hidden = false;
        } finally {
            checkBtn.disabled = false;
            checkBtn.textContent = 'Check now';
        }
    });

    saveScheduleBtn.addEventListener('click', async function () {
        errorEl.hidden = true;
        const intervalHours = parseInt(intervalInput.value, 10);
        try {
            const settings = await window.BWApi.apiFetch('/api/admin/settings/updates', { method: 'PUT', body: { intervalHours } });
            intervalInput.value = settings.intervalHours;
        } catch (err) {
            errorEl.textContent = err.message || 'Could not save the check schedule.';
            errorEl.hidden = false;
        }
    });

    loadStatus();
    loadSchedule();
})();
