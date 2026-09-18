(function () {
    const trialForm = document.getElementById('trial-form');
    const keyForm = document.getElementById('license-form');
    const showKeyFormLink = document.getElementById('show-key-form');
    const trialSent = document.getElementById('trial-sent');

    if (showKeyFormLink && trialForm && keyForm) {
        showKeyFormLink.addEventListener('click', function (e) {
            e.preventDefault();
            trialForm.hidden = true;
            if (trialSent) trialSent.hidden = true;
            keyForm.hidden = false;
        });
    }

    if (trialForm) {
        trialForm.addEventListener('submit', async function (e) {
            e.preventDefault();
            const errorBox = document.getElementById('license-error');
            const submitBtn = document.getElementById('trial-submit');
            errorBox.hidden = true;
            const email = document.getElementById('email').value.trim();

            submitBtn.disabled = true;
            try {
                await window.BWApi.apiFetch('/api/license/trial', { method: 'POST', body: { email } });

                // The key was emailed, not returned here — swap to the
                // "check your email" state and reveal the activation form
                // so the user can paste it in once it arrives.
                trialForm.hidden = true;
                if (trialSent) trialSent.hidden = false;
                if (keyForm) keyForm.hidden = false;
            } catch (err) {
                errorBox.textContent = err.message || "Couldn't start a trial right now";
                errorBox.hidden = false;
            } finally {
                submitBtn.disabled = false;
            }
        });
    }

    if (keyForm) {
        keyForm.addEventListener('submit', async function (e) {
            e.preventDefault();
            const errorBox = document.getElementById('license-error');
            errorBox.hidden = true;
            const key = document.getElementById('key').value.trim();

            try {
                await window.BWApi.apiFetch('/api/license/activate', { method: 'POST', body: { key } });
                window.location.href = '/';
            } catch (err) {
                errorBox.textContent = err.message || 'Activation failed';
                errorBox.hidden = false;
            }
        });
    }
})();
