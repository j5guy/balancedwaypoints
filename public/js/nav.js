(function () {
    // Hamburger nav (views/components/nav.ejs) — the link list is a
    // collapsed dropdown on every screen size, not just mobile, toggled by
    // this one button. Closes on an outside click or Escape.
    const menuToggle = document.getElementById('nav-menu-toggle');
    const menu = document.getElementById('nav-menu');
    if (menuToggle && menu) {
        function closeMenu() {
            menu.hidden = true;
            menuToggle.setAttribute('aria-expanded', 'false');
        }
        function openMenu() {
            menu.hidden = false;
            menuToggle.setAttribute('aria-expanded', 'true');
        }
        menuToggle.addEventListener('click', (e) => {
            e.stopPropagation();
            if (menu.hidden) openMenu(); else closeMenu();
        });
        document.addEventListener('click', (e) => {
            if (!menu.hidden && !menu.contains(e.target) && e.target !== menuToggle) closeMenu();
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && !menu.hidden) closeMenu();
        });
    }

    const form = document.getElementById('logout-form');
    if (!form) return;

    form.addEventListener('submit', async function (e) {
        e.preventDefault();
        try {
            await window.BWApi.apiFetch('/api/auth/logout', { method: 'POST' });
        } catch (err) {
            // Log out client-side regardless — worst case the server session
            // lingers until it expires on its own (see middleware/session.js).
        }
        window.location.href = '/';
    });
})();
