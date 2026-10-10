(function () {
    const loginForm = document.getElementById('login-form');
    if (loginForm) {
        loginForm.addEventListener('submit', async function (e) {
            e.preventDefault();
            const errorBox = document.getElementById('login-error');
            errorBox.hidden = true;
            const email = document.getElementById('email').value.trim();
            const password = document.getElementById('password').value;
            const redirect = new URLSearchParams(window.location.search).get('redirect') || '/';

            try {
                await window.BWApi.apiFetch('/api/auth/login', { method: 'POST', body: { email, password } });
                window.location.href = redirect;
            } catch (err) {
                errorBox.textContent = err.message || 'Login failed';
                errorBox.hidden = false;
            }
        });
    }

    const ldapToggleRow = document.getElementById('ldap-toggle-row');
    if (ldapToggleRow) {
        const toggleLink = document.getElementById('toggle-ldap-form-link');
        window.BWApi.apiFetch('/api/auth/ldap-status').then((status) => {
            ldapToggleRow.hidden = !status.enabled;
            // When an admin's turned LDAP on, it becomes the primary login
            // method (most likely how this household actually authenticates
            // day to day) — local email/password is still one click away
            // via the same toggle link, just no longer the default shown.
            if (status.enabled) {
                document.getElementById('login-form').hidden = true;
                document.getElementById('ldap-login-form').hidden = false;
                toggleLink.textContent = 'Log in with email instead';
            }
        }).catch(() => { /* leave hidden — no LDAP option shown if this fails */ });

        toggleLink.addEventListener('click', (e) => {
            e.preventDefault();
            document.getElementById('login-form').hidden = !document.getElementById('login-form').hidden;
            const ldapForm = document.getElementById('ldap-login-form');
            ldapForm.hidden = !ldapForm.hidden;
            e.target.textContent = ldapForm.hidden ? 'Log in with LDAP instead' : 'Log in with email instead';
        });

        document.getElementById('ldap-login-form').addEventListener('submit', async function (e) {
            e.preventDefault();
            const errorBox = document.getElementById('login-error');
            errorBox.hidden = true;
            const username = document.getElementById('ldap-username').value.trim();
            const password = document.getElementById('ldap-password').value;
            const redirect = new URLSearchParams(window.location.search).get('redirect') || '/';

            try {
                await window.BWApi.apiFetch('/api/auth/login-ldap', { method: 'POST', body: { username, password } });
                window.location.href = redirect;
            } catch (err) {
                errorBox.textContent = err.message || 'LDAP login failed';
                errorBox.hidden = false;
            }
        });
    }

    const forgotForm = document.getElementById('forgot-form');
    if (forgotForm) {
        forgotForm.addEventListener('submit', async function (e) {
            e.preventDefault();
            const errorBox = document.getElementById('forgot-error');
            errorBox.hidden = true;
            const email = document.getElementById('email').value.trim();
            try {
                await window.BWApi.apiFetch('/api/auth/forgot-password', { method: 'POST', body: { email } });
                forgotForm.hidden = true;
                document.getElementById('forgot-done').hidden = false;
            } catch (err) {
                errorBox.textContent = err.message || 'Something went wrong';
                errorBox.hidden = false;
            }
        });
    }

    const resetForm = document.getElementById('reset-form');
    if (resetForm) {
        const token = new URLSearchParams(window.location.search).get('token') || '';
        const errorBox = document.getElementById('reset-error');
        // Checked up front so a dead link is reported before a password is typed.
        window.BWApi.apiFetch('/api/auth/reset-token?token=' + encodeURIComponent(token)).then((r) => {
            if (r.valid) resetForm.hidden = false;
            else document.getElementById('reset-dead').hidden = false;
        }).catch(() => { document.getElementById('reset-dead').hidden = false; });

        resetForm.addEventListener('submit', async function (e) {
            e.preventDefault();
            errorBox.hidden = true;
            const password = document.getElementById('password').value;
            if (password !== document.getElementById('password-confirm').value) {
                errorBox.textContent = "Passwords don't match";
                errorBox.hidden = false;
                return;
            }
            try {
                await window.BWApi.apiFetch('/api/auth/reset-password', { method: 'POST', body: { token, password } });
                resetForm.hidden = true;
                document.getElementById('reset-done').hidden = false;
            } catch (err) {
                errorBox.textContent = err.message || 'Something went wrong';
                errorBox.hidden = false;
            }
        });
    }

    const signupForm = document.getElementById('signup-form');
    if (signupForm) {
        signupForm.addEventListener('submit', async function (e) {
            e.preventDefault();
            const errorBox = document.getElementById('signup-error');
            errorBox.hidden = true;
            const email = document.getElementById('email').value.trim();
            const password = document.getElementById('password').value;
            const displayName = document.getElementById('displayName').value.trim();

            try {
                await window.BWApi.apiFetch('/api/auth/signup', { method: 'POST', body: { email, password, displayName } });
                window.location.href = '/';
            } catch (err) {
                errorBox.textContent = err.message || 'Signup failed';
                errorBox.hidden = false;
            }
        });
    }
})();
