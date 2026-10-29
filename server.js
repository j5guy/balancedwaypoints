process.env.TZ = 'America/New_York';
require('dotenv').config();

const express = require('express');
const path = require('path');
const http = require('http');
const https = require('https');
const methodOverride = require('method-override');
const morgan = require('morgan');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const crypto = require('crypto');

global.appRoot = path.resolve(__dirname);

const app = express();
const { webFQDN, webPort, appName, demoMode, signupDisabled, protocol: webProtocol } = require('./config/config');
const tlsCerts = require('./services/settings/tlsCerts');
const logger = require('./utils/logger');
const ownerKeys = require('./utils/ownerKeys');
const mongooseConnect = require('./config/mongoose');
const sessionConfig = require('./middleware/session');
const buildInfo = require('./utils/buildInfo');
const themeColorFields = require('./utils/themeColorFields');
const startScheduler = require('./services/schedules/scheduler');
const backupScheduler = require('./services/backup/backupScheduler');
const updateCheckScheduler = require('./services/updates/updateCheckScheduler');
const timezoneSettings = require('./services/settings/timezone');
const { getUpdateStatus } = require('./services/updates/checkForUpdates');
const startSimplefinScheduler = require('./services/simplefin/simplefinScheduler');
const startStripeScheduler = require('./services/stripe/stripeScheduler');
const startLicenseScheduler = require('./services/licensing/scheduler');
const logExportSettingsStore = require('./services/settings/store');
const metricsMiddleware = require('./middleware/metrics');
const metricsRoute = require('./routes/metrics');
const exportTransports = require('./services/logging/exportTransports');
const pushgatewayService = require('./services/metrics/pushgateway');

// Independent of Mongo being up — logging/metrics export should keep working
// (or fail loudly on its own) even when the database connection hasn't
// resolved yet, unlike the schedulers below.
exportTransports.configure(logExportSettingsStore.get());
pushgatewayService.start(logExportSettingsStore.get());

// Database, then every person's encryption key (utils/ownerKeys.js). Jobs that
// read encrypted data wait for both, so none runs before the keys are loaded.
const dbReady = mongooseConnect()
    .then(() => ownerKeys.start())
    // With SETTINGS_IN_DATABASE=true the saved Admin > Settings come from the
    // database (services/settings/databaseCopy.js); what was set up from the file
    // at boot is then applied again with them.
    .then(() => logExportSettingsStore.hydrate())
    .then((result) => {
        if (result !== 'restored') return;
        exportTransports.configure(logExportSettingsStore.get());
        pushgatewayService.start(logExportSettingsStore.get());
    })
    .catch((err) => logger.error('Start-up after connecting to the database failed: ' + err.message));

// Background jobs (schedule auto-entry — see services/schedules/scheduler.js)
dbReady.then(() => startScheduler());

// Scheduled backups (Admin > Backups, and every user's own My Account >
// Backups) — reloaded again whenever settings are saved, see
// controllers/adminController.js/accountController.js.
dbReady.then(() => backupScheduler.reloadAll()).catch((err) => logger.error('Initial backup scheduler load failed: ' + err.message));

// Admin-set default timezone (Admin > Settings) — cached in memory since
// every page render reads it.
timezoneSettings.reload().catch((err) => logger.error('Initial timezone settings load failed: ' + err.message));

// Admin-set address that links in emails point at (Admin > Settings) —
// cached in memory, see services/settings/appUrl.js.
require('./services/settings/appUrl').reload().catch((err) => logger.error('Initial email link address load failed: ' + err.message));

// Update check (Admin > Updates, footer banner) — admin-configurable
// interval, reloaded again whenever the schedule is saved, see
// controllers/adminController.js.
updateCheckScheduler.reload().catch((err) => logger.error('Initial update check scheduler load failed: ' + err.message));

// Optional bank sync (My Account > Bank Sync) — no-op for anyone who hasn't
// connected a SimpleFIN bridge, see services/simplefin/.
dbReady.then(() => startSimplefinScheduler());
dbReady.then(() => startStripeScheduler());

// Re-validates the existing key at boot, then re-checks daily — see
// services/licensing/gate.js. A fresh install with no key stays gated at
// /license until a license key is entered there.
// middleware/license.js gates every route (including login/signup) on the
// result.
startLicenseScheduler();

// Demo mode: wipes the entire database nightly and reseeds a persistent
// admin login — see services/demo/scheduler.js. Never on for a real
// self-hosted or cloud instance.
if (demoMode) {
    const startDemoScheduler = require('./services/demo/scheduler');
    startDemoScheduler();
}

// View engine
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
// TRUST_PROXY decides whose X-Forwarded-For / -Proto is believed (see utils/trustProxy.js). Unset trusts only a proxy
// on a private network, so a visitor reaching Balanced directly can't fake their address to get around the per-IP
// limits, and a proxy on the same host, LAN or Docker network works as before.
const trustProxy = require('./utils/trustProxy').parseTrustProxy(process.env.TRUST_PROXY);
try {
    app.set('trust proxy', trustProxy.value);
} catch (err) {
    logger.warn(`TRUST_PROXY="${process.env.TRUST_PROXY}" is not valid (${err.message}); using the default.`);
    app.set('trust proxy', require('./utils/trustProxy').DEFAULT_TRUSTED);
}
if (!trustProxy.explicit) {
    logger.warn('TRUST_PROXY is not set: X-Forwarded-For is believed only from proxies on a private network. If a proxy with a public address sits in front, set TRUST_PROXY to the number of proxies (usually 1), or every visitor shares one rate limit.');
}

// Answers anything that must come before the session, body parsing and the
// routes — see middleware/requestContext.js (empty unless a hosted build
// replaces it).
// Health check for Render and the demo launcher: answers before sessions,
// auth and redirects so a plain GET always gets a fast 200.
app.get('/healthz', (req, res) => res.set('Cache-Control', 'no-store').type('text/plain').send('ok'));

app.use(require('./middleware/requestContext'));

// Security headers. CSP is nonce-based: no inline scripts, no eval.
app.use((req, res, next) => {
    res.locals.cspNonce = crypto.randomBytes(16).toString('base64');
    next();
});
const helmetMiddleware = helmet({
    contentSecurityPolicy: {
        directives: {
            defaultSrc: ["'self'"],
            scriptSrc: ["'self'", (req, res) => `'nonce-${res.locals.cspNonce}'`],
            styleSrc: ["'self'", (req, res) => `'nonce-${res.locals.cspNonce}'`],
            imgSrc: ["'self'", 'data:'],
            connectSrc: ["'self'"],
            objectSrc: ["'none'"],
            baseUri: ["'none'"],
            frameAncestors: ["'none'"],
            // Only when this install is actually reachable over HTTPS
            // (self-service TLS or a reverse proxy in front — see
            // config/config.js's own `protocol`/WEB_PROTOCOL comment) —
            // NOT just NODE_ENV. Every Docker deployment defaults NODE_ENV
            // to 'production' (see config/config.js) regardless of whether
            // TLS is actually configured, and this app's own default is
            // plain HTTP with no TLS at all. Sending this directive there
            // makes the browser rewrite every same-origin asset request
            // (CSS/JS/images) from http: to https: — which this server
            // never answers on, since it isn't listening for TLS — silently
            // breaking the entire page (no styling, no scripts, nothing in
            // the console beyond failed asset loads).
            upgradeInsecureRequests: webProtocol === 'https' ? [] : null
        }
    }
});
app.use(helmetMiddleware);

// Static assets
app.use(express.static(path.join(__dirname, 'public')));

// Unconditionally mounted — see routes/metrics.js for how exposure itself
// is gated by settings, independent of anything above.
app.use(metricsMiddleware);
app.use('/metrics', metricsRoute);

// Body parsing & method override
app.use(express.urlencoded({ extended: true }));
app.use(express.json({ limit: '2mb' }));
app.use(methodOverride('_method'));
app.use(cookieParser());
// Refuse $-operator and prototype-pollution keys in the body and query (see middleware/rejectOperators.js).
app.use(require('./middleware/rejectOperators'));
// Backstop for text fields no route checks: no single string over 20,000 characters (see middleware/limitStrings.js).
app.use(require('./middleware/limitStrings'));

// HTTP logging
app.use(morgan('combined', { stream: { write: msg => logger.info(msg.trim()) } }));

// Session
app.use(sessionConfig);
// Ends sessions that began before the account's "valid after" time, or whose account was deleted.
app.use(require('./middleware/sessionGuard').sessionGuard);

// Expose common view locals
app.use((req, res, next) => {
    // For plain HTML forms that post outside /api: <input type="hidden" name="_csrf" value="<%= csrfToken() %>">.
    // Called only by the pages that need it, since each call (re)sets the CSRF cookie.
    res.locals.csrfToken = () => require('./middleware/csrf').generateCsrfToken(req, res);
    res.locals.appName = appName;
    res.locals.path = req.path;
    res.locals.buildInfo = buildInfo;
    res.locals.xUrl = require('./config/community').xUrl;
    res.locals.updateStatus = getUpdateStatus();
    res.locals.isAuthenticated = !!req.session.userId;
    res.locals.isAdmin = !!req.session.isAdmin;
    // Problems found at startup that an administrator should fix (services/health/startupIssues.js); admins only.
    res.locals.startupIssues = req.session.isAdmin ? require('./services/health/startupIssues').list() : [];
    res.locals.themeColors = req.session.themeColors || null;
    // Effective timezone for this request: the user's own pick, else the
    // admin/env instance default. Surfaced to the client via head.ejs.
    res.locals.timezone = timezoneSettings.resolveTimezone(req.session.timezone);
    res.locals.themeColorFields = themeColorFields;
    res.locals.demoMode = demoMode;
    res.locals.signupDisabled = signupDisabled;
    res.locals.currencySymbol = require('./config/config').currencySymbol;
    // One-shot — set by controllers/demoController.js right after a demo
    // account is created, meant to surface exactly once on whatever page
    // the post-signup redirect eventually lands on (see components/nav.ejs).
    // routes/pages.js's '/' handler redirects again (to /dashboard, /budget,
    // or /accounts depending on the user's homeDashboard preference) without
    // ever rendering a template — clearing the session flag unconditionally
    // right here, on that intermediate hop, deleted it before the page that
    // actually shows the banner ever got a chance to read it. Wrapping
    // res.render instead defers the clear until a page actually renders, so
    // it survives any number of redirect hops first and still only shows
    // once overall.
    res.locals.demoCredentials = req.session.demoCredentials || null;
    const render = res.render.bind(res);
    res.render = (view, options, callback) => {
        delete req.session.demoCredentials;
        render(view, options, callback);
    };
    next();
});

// Access gate — before every route below, so an unlicensed/expired install
// (self-hosted) or an inactive subscription (cloud) redirects instead of
// exposing app functionality. This is the one file that differs between the
// self-hosted and cloud-hosted builds — see middleware/accessGate.js.
const { accessGate } = require('./middleware/accessGate');
app.use(accessGate);

// Business-mode flags for views and routes (needs the session, so after it).
const { attachBusiness } = require('./middleware/business');
app.use(attachBusiness);

// Routes
const { doubleCsrfProtection } = require('./middleware/csrf');
const { apiBaselineLimiter } = require('./middleware/rateLimit');
const licensePagesRoutes = require('./routes/licensePages');
const licenseApiRoutes = require('./routes/api/license');
const pagesRoutes = require('./routes/pages');
const authPagesRoutes = require('./routes/authPages');
const adminPagesRoutes = require('./routes/admin');
const authApiRoutes = require('./routes/api/auth');
const accountApiRoutes = require('./routes/api/account');
const accountsApiRoutes = require('./routes/api/accounts');
const accountGroupsApiRoutes = require('./routes/api/accountGroups');
const accountSharesApiRoutes = require('./routes/api/accountShares');
const payeesApiRoutes = require('./routes/api/payees');
const categoriesApiRoutes = require('./routes/api/categories');
const categoryGroupsApiRoutes = require('./routes/api/categoryGroups');
const tagsApiRoutes = require('./routes/api/tags');
const transactionsApiRoutes = require('./routes/api/transactions');
const budgetsApiRoutes = require('./routes/api/budgets');
const rulesApiRoutes = require('./routes/api/rules');
const schedulesApiRoutes = require('./routes/api/schedules');
const importsApiRoutes = require('./routes/api/imports');
const reportsApiRoutes = require('./routes/api/reports');
const adminApiRoutes = require('./routes/api/admin');
const simplefinApiRoutes = require('./routes/api/simplefin');
const projectsApiRoutes = require('./routes/api/projects');
const businessApiRoutes = require('./routes/api/business');
const entitiesApiRoutes = require('./routes/api/entities');
const customersApiRoutes = require('./routes/api/customers');
const invoicesApiRoutes = require('./routes/api/invoices');
const stripeApiRoutes = require('./routes/api/stripe');

const apiRouter = express.Router();
apiRouter.use(apiBaselineLimiter);
apiRouter.use(doubleCsrfProtection);
apiRouter.use('/auth', authApiRoutes);
apiRouter.use('/account', accountApiRoutes);
apiRouter.use('/accounts', accountsApiRoutes);
apiRouter.use('/account-groups', accountGroupsApiRoutes);
apiRouter.use('/account-shares', accountSharesApiRoutes);
apiRouter.use('/payees', payeesApiRoutes);
apiRouter.use('/categories', categoriesApiRoutes);
apiRouter.use('/category-groups', categoryGroupsApiRoutes);
apiRouter.use('/tags', tagsApiRoutes);
apiRouter.use('/transactions', transactionsApiRoutes);
apiRouter.use('/budgets', budgetsApiRoutes);
apiRouter.use('/rules', rulesApiRoutes);
apiRouter.use('/schedules', schedulesApiRoutes);
apiRouter.use('/imports', importsApiRoutes);
apiRouter.use('/reports', reportsApiRoutes);
apiRouter.use('/admin', adminApiRoutes);
apiRouter.use('/simplefin', simplefinApiRoutes);
apiRouter.use('/projects', projectsApiRoutes);
apiRouter.use('/business', businessApiRoutes);
apiRouter.use('/entities', entitiesApiRoutes);
apiRouter.use('/customers', customersApiRoutes);
apiRouter.use('/invoices', invoicesApiRoutes);
apiRouter.use('/stripe', stripeApiRoutes);
apiRouter.use('/license', licenseApiRoutes);

app.use('/license', licensePagesRoutes);
app.use('/', pagesRoutes);
app.use('/auth', authPagesRoutes);
app.use('/admin', adminPagesRoutes);
app.use('/help', require('./routes/help'));
if (demoMode) app.use('/demo', require('./routes/demo'));
app.use('/api', apiRouter);

// 404
app.use((req, res) => {
    res.status(404).render('error', { message: 'Page not found' });
});

// Error handler
app.use((err, req, res, next) => {
    if (err && err.code === 'EBADCSRFTOKEN') {
        if (req.path.startsWith('/api/')) return res.status(403).json({ error: 'Invalid or missing CSRF token' });
        return res.status(403).render('error', { message: 'Your session expired or this page was open too long. Please go back, refresh the page and try again.' });
    }
    if (err && err.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({ error: 'File is too large (limits: 10MB bank files, 250MB backup restores, 64KB certificates)' });
    }
    // A value the schema rejects (too long, not a whole number, not a date, a malformed id) is the caller's
    // mistake, not a server fault: answer 400 with a plain sentence instead of a generic 500.
    if (err && (err.name === 'ValidationError' || err.name === 'CastError')) {
        const message = require('./utils/validate').friendlyError(err);
        if (req.path.startsWith('/api/')) return res.status(400).json({ error: message });
        return res.status(400).render('error', { message });
    }
    logger.error('Unhandled error: ' + err.message);
    if (req.path.startsWith('/api/')) {
        return res.status(500).json({ error: 'An unexpected error occurred' });
    }
    res.status(500).render('error', { message: 'An unexpected error occurred' });
});

// Plain HTTP by default; self-terminates HTTPS instead if an admin has
// uploaded a cert/key pair (Admin > Settings) and enabled it — see
// services/settings/tlsCerts.js/store.js and controllers/adminController.js's
// enableTls/disableTls. restartServer() lets that toggle take effect without
// a container restart: it swaps this in-process listener for a fresh one on
// the same port.
let server = null;

const startServer = () => {
    const settings = logExportSettingsStore.get();
    const tls = settings.tls.enabled ? tlsCerts.load() : null;
    const protocol = tls ? 'https' : 'http';

    server = tls ? https.createServer({ cert: tls.cert, key: tls.key }, app) : http.createServer(app);

    server.listen(webPort, () => {
        const url = `${protocol}://${webFQDN}:${webPort}`;
        logger.info(`Balanced Waypoints server running at ${url}`);
        console.log(`Balanced Waypoints server running at ${url}`);
    });
};

const restartServer = () => new Promise((resolve) => {
    if (!server) {
        startServer();
        return resolve();
    }
    const old = server;
    old.closeAllConnections();
    old.close(() => {
        startServer();
        resolve();
    });
});

// Listen only once the database is connected, owner keys are loaded and any saved
// settings have been restored, so no request (and no TLS choice) is handled too early.
dbReady.then(startServer);

module.exports = { restartServer };
