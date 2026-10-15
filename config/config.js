// Not a user-facing setting (removed from .env.example/the setup wizard) —
// defaults to production unless something in the environment already
// overrides it (e.g. a developer exporting NODE_ENV=development locally).
// Set as a side effect here, before session.js/csrf.js are required, so their
// own direct process.env.NODE_ENV reads see the same default.
process.env.NODE_ENV = process.env.NODE_ENV || 'production';

module.exports = {
    appName: 'Balanced Waypoints',
    webFQDN: process.env.WEB_FQDN || 'localhost',
    webPort: parseInt(process.env.PORT, 10) || 5570,
    // Plain HTTP by default — this app can terminate its own HTTPS if you
    // upload a cert/key pair from Admin > Settings (see
    // services/settings/tlsCerts.js), or you can put your own reverse proxy
    // in front of it. Set to "https" once either of those is actually true,
    // so links this app generates itself (see appBaseUrl below) use the
    // right scheme.
    protocol: process.env.WEB_PROTOCOL === 'https' ? 'https' : 'http',
    nodeEnv: process.env.NODE_ENV,

    // Set to the email address that should be granted admin on signup. Only
    // ever flips a boolean on that one account.
    adminEmail: (process.env.ADMIN_EMAIL || '').toLowerCase().trim() || null,

    // true: /auth/signup only works for the very first account; everyone else needs an
    // administrator-created account (scripts/createUser.js) or LDAP. Default: open sign-up.
    signupDisabled: process.env.DISABLE_SIGNUP === 'true',

    // Turns this instance into a public demo box: adds a /demo link that
    // generates a throwaway account with its own private starter dataset
    // (see services/demo/seedDemoUserData.js), and wipes the ENTIRE DATABASE
    // every night at 03:00 (services/demo/scheduler.js) — also once on
    // every process boot, not just nightly. Leave false for a real
    // self-hosted or cloud instance; there is no partial/safe way to run
    // this against data you want to keep.
    demoMode: process.env.DEMO_MODE === 'true',

    // All amounts are stored as integer cents internally — this is the only
    // symbol/format applied on top for display.
    currencySymbol: process.env.CURRENCY_SYMBOL || '$',

    // IANA timezone (e.g. "America/Chicago") used for every user who hasn't
    // picked their own under My Account > General, unless an admin has set
    // an instance-wide one under Admin > Settings (that wins over this —
    // see services/settings/timezone.js). Invalid values are ignored there.
    defaultTimezone: process.env.DEFAULT_TIMEZONE || 'America/New_York',

    // Identifies both the source repo and — since they share the same
    // owner/name — the ghcr.io image the update checker polls
    // (services/updates/checkForUpdates.js queries the GHCR registry API
    // directly, not the GitHub Releases API, since the repo itself is
    // private but the GHCR package is public).
    updateCheckRepoUrl: process.env.BALANCEDWAYPOINTS_REPO_URL || 'https://github.com/j5guy/balancedwaypoints.git',

    // The address links in emails point at. APP_BASE_URL (full URL, e.g.
    // "https://budget.example.com") wins outright — set it when a reverse
    // proxy is in front, since the port this container listens on isn't what
    // people reach it by. Otherwise it's scheme://WEB_FQDN:PORT: the port has
    // to be included or links go to :80/:443 instead of where the app is
    // actually published (5570 by default). Omitted when it's the scheme's
    // default port, or when WEB_FQDN already carries its own port.
    get appBaseUrl() {
        const override = (process.env.APP_BASE_URL || '').trim().replace(/\/+$/, '');
        if (override) return override;
        const protocol = process.env.WEB_PROTOCOL === 'https' ? 'https' : 'http';
        const host = process.env.WEB_FQDN || 'localhost';
        const port = parseInt(process.env.PORT, 10) || 5570;
        const isDefaultPort = (protocol === 'https' && port === 443) || (protocol === 'http' && port === 80);
        const hostHasPort = /:\d+$/.test(host);
        return `${protocol}://${host}${isDefaultPort || hostHasPort ? '' : ':' + port}`;
    }
};
