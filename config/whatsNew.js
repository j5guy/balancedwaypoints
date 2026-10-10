// Public, plain-language release notes shown at /whats-new. Newest first.
//
// This is the user-facing rewrite of RELEASE_NOTES (which is written for
// developers and stays the source of truth) — add an entry here whenever a
// release has something users would notice. Keep it a .js file: the Docker
// image's .dockerignore drops *.md, so a markdown file wouldn't ship.
//
// `highlights`: short bullets for the top of each release.
// `notes`: optional fuller write-up, [{ title, text }] — plain text, no HTML.
// The same entries are mirrored on the marketing site's updates page
// (allthewaypoints/astro/src/content/releases).
module.exports = [
    {
        version: 'v0.27.0',
        highlights: [
            'Business mode (paid add-on): entities, projects, customers, invoices, Stripe sync and business reports',
            'Track income and spending by project, including per-line projects on split transactions and schedules',
            'Invoices you can email, print or save as PDF, with payments matched to deposits already in your register',
            'Import Stripe charges, fees, refunds and payouts automatically'
        ],
        notes: [
            {
                title: 'New: Business mode, a paid add-on',
                text: 'When your license includes the Business add-on, My Account → General shows a "Business mode" switch that adds a Business section to the menu. Without the add-on the switch is greyed out and nothing else changes. Admin → License shows whether Business mode is covered, has a "Refresh license" button, and a button to buy the add-on onto your existing key.'
            },
            {
                title: 'Setup: entities and tax lines',
                text: 'Create entities (a company or a rental property) and assign each account to at most one. This is a label only and does not change balances or your envelope budget. Categories are shared by all entities and can carry optional tax lines, one for businesses and one for rentals (the setup page suggests common Schedule C and Schedule E lines).'
            },
            {
                title: 'Projects',
                text: 'A project is a product, client, service or rental unit to attribute income and spending to. The transaction form has a Project picker, and every line of a split has its own, so one bill can be broken out per service. Rules can set a project ("Set project to"), and schedules can now be split into categories with a project per line, so a monthly bill covering several services can be one schedule. Previously a split schedule could not be created from the Schedules page at all.'
            },
            {
                title: 'Business reports',
                text: 'Run reports for one entity or all together: profit & loss by month, quarter or year with per-category rows, income, expense and net by project, totals per tax line, and a CSV download with one row per split line for your accountant. Cash basis, by transaction date, transfers excluded.'
            },
            {
                title: 'Customers and invoices',
                text: 'Keep a customer list and create invoices with line items (each can carry a category and project). Mark them sent, email them through your own mail server, or print or save them as PDF. Invoices are numbered INV-0001 and up, and move through draft, sent, partly paid, overdue, paid or void. "Duplicate" makes a new draft from an existing invoice. Recording a payment lets you link the deposit it arrived as; it never creates, edits or deletes a register transaction, so no balance changes. Customer details, notes and line descriptions are encrypted at rest.'
            },
            {
                title: 'Stripe sync',
                text: 'Connect Stripe with a read-only restricted key and Balanced imports your balance activity every 4 hours (or on demand with "Sync now") into an account that mirrors your Stripe balance. Each charge is income at its full amount, Stripe\'s fee is a separate expense, refunds and disputes are negative entries, and every payout becomes a transfer to your bank account so deposits aren\'t counted twice. USD only for now.'
            },
            {
                title: 'Not in this release',
                text: 'Creating a deposit transaction from an invoice payment, recurring invoices, sales tax, vendor bills, receipt attachments, depreciation and security-deposit tracking, and splitting one transaction across entities.'
            }
        ]
    },
    {
        version: 'v0.26.0',
        highlights: [
            '"Forgot your password?" on the login page, with a one-time emailed reset link',
            'Download my data: a readable JSON copy of everything you own',
            'Each person\'s data is now encrypted under their own key',
            'Fixed: deleting a user now removes all of their data'
        ],
        notes: [
            {
                title: 'New: password reset',
                text: 'The login page has a "Forgot your password?" link. The emailed link works once and expires after an hour. It is sent through an optional site mail server (Admin → Mail Server, with a test-email button) or, failing that, the person\'s own mail server from My Account. With neither, an admin can generate a one-time reset link under Admin → Users to hand over. LDAP accounts are not affected.'
            },
            {
                title: 'New: Download my data',
                text: 'My Account → Backups → Download my data gives a readable JSON copy of everything you own: transactions with notes, accounts, categories, budgets, payees, tags, rules and schedules.'
            },
            {
                title: 'Per-user encryption',
                text: 'Each person\'s data is now encrypted under a key of their own instead of one key shared by everyone. Upgrading needs no action: existing data keeps working and new writes use the new keys. Admins can convert existing data with a migration script (see the Installation Guide, "Data at rest"). Your session secret is still required and still must be backed up.'
            },
            {
                title: 'Fixed: deleting a user',
                text: 'Deleting a user from Admin → Users now also deletes their accounts, transactions, budgets, payees, tags, rules, schedules, bank-sync connections and shares. Before, only the login was removed and the rest was left behind unreachable.'
            },
            {
                title: 'For admins',
                text: 'An optional SETTINGS_IN_DATABASE=true setting keeps a copy of saved Admin → Settings in MongoDB for hosts whose disk is replaced on every deploy (off by default). The container now also fixes ownership of the settings directory so it can be a mounted disk or volume, and there is a new optional TRUST_PROXY setting for installs behind a reverse proxy.'
            }
        ]
    },
    {
        version: 'v0.25.0b',
        highlights: [
            'Set your own timezone, so "today" and your weekly summary email match where you actually live',
            'Fixed: Reconcile now includes transactions dated on the statement date'
        ],
        notes: [
            {
                title: 'New: timezone setting',
                text: 'My Account → General has a new Timezone dropdown. It decides what counts as "today" for new transactions in the register and the dates in your weekly summary email. By default it follows an instance-wide timezone that an admin can set under Admin → Settings → Default timezone. Your own pick always wins. Background jobs (schedule auto-entry, backups, the weekly email send time) still run on server time.'
            },
            {
                title: 'Fixed: Reconcile left out transactions dated on the statement date',
                text: 'Bank-synced transactions that carry a time of day were being excluded on the statement date itself and showed up as a leftover difference. The statement date now includes the whole day.'
            }
        ]
    },
    {
        version: 'v0.24.0b',
        highlights: [
            'Forecast chart maximum: stop one huge balance from flattening the rest of the chart',
            'One-time schedules can now be created straight from the Schedules page'
        ],
        notes: [
            {
                title: 'New: forecast chart maximum',
                text: 'Accounts have an optional "Forecast chart maximum" in Account settings that caps the top of the register\'s Forecast chart. Points above the cap are drawn at the top edge, a note under the chart says how many were clipped, and hovering still shows the real balance. Leave it blank for the old fit-to-data behavior.'
            },
            {
                title: 'New: one-time schedules from the Schedules page',
                text: 'The "Repeats" dropdown now includes "Doesn\'t repeat (one-time)". Once its single occurrence is posted or deleted, the schedule is marked completed and drops off the list; tick "Show completed one-time schedules (archive)" to see them again and clear them out for good.'
            }
        ]
    },
    {
        version: 'v0.23.0b',
        highlights: [
            'Apply rules: run your rules over transactions you already have, and approve each change first',
            'Future-dated entries become one-off scheduled transactions that auto-post on their date'
        ],
        notes: [
            {
                title: 'New: Apply rules',
                text: 'The account register has an "Apply rules" button that runs your active rules over the transactions already in that account and shows every proposed payee, category and tag change (old → new) in a confirmation popup. Only the rows you check are written. By default only uncategorized transactions get a category; a checkbox lets rules overwrite existing ones. Transfers and split transactions are skipped, and amounts, dates and cleared status are never touched, so your balances don\'t change. The Rules page also has a "Run rules now" card and a per-rule "Run" button to preview a single rule, even an inactive one.'
            },
            {
                title: 'New: one-off scheduled transactions',
                text: 'A new register entry dated in the future is now saved as a one-time schedule instead of a real transaction. It shows up in the register\'s upcoming rows with the running balance projected through it, and posts automatically on its date, or you can edit or post it early from the row\'s "⋯" menu.'
            }
        ]
    },
    {
        version: 'v0.22.2b',
        highlights: [
            'Drag to resize register columns; widths follow you across devices',
            'Sticky register header and more compact leading columns'
        ],
        notes: [
            {
                title: 'Adjustable register column widths',
                text: 'Drag the right edge of any column header to resize it (Notes is the flexible column and fills the leftover space). Widths save to your account, so they follow you across devices. Double-click a header edge to reset that column, or use "Reset column widths to default" in Table settings to clear them all.'
            },
            {
                title: 'Sticky header and tighter layout',
                text: 'The register\'s header row now stays pinned while you scroll, with the quick-add row pinned just below it. The bulk-select checkbox, drag handle and Cleared columns are more compact, leaving more room for the columns you actually read.'
            }
        ]
    },
    {
        version: 'v0.22.1b',
        highlights: ['Start a free trial from the license page on a fresh install'],
        notes: [
            {
                title: 'Free trial from the license page',
                text: 'A fresh install can now start a free trial directly: enter a valid email address and the license key is sent there, then paste it into the activation form.'
            }
        ]
    },
    {
        version: 'v0.22.0b',
        highlights: [
            'Tags on scheduled transactions, carried through to the posted transaction',
            'Docker image now runs on Raspberry Pi 4 and 5 (arm64)',
            'Fixed: plain-HTTP installs rendering completely unstyled',
            'Fixed: CSV import rejecting bank exports with "Posting Date" / "Effective Date" columns'
        ],
        notes: [
            {
                title: 'Schedules support tags',
                text: 'Add tags when creating a schedule or editing an occurrence. They carry through to the posted transaction however it\'s posted (by hand, auto-entered, or autopay) and show as badges on the register\'s upcoming rows.'
            },
            {
                title: 'Raspberry Pi support',
                text: 'The published Docker image is now multi-arch (amd64 + arm64), so it runs on a Raspberry Pi 4 or 5 with a 64-bit OS. Pi 4 and earlier need MongoDB 4.4.18; the install docs have a one-line change for it.'
            },
            {
                title: 'Easier moves between servers',
                text: 'New UPLOADS_HOST_DIR and SECRETS_HOST_DIR settings join the other host-directory overrides, so every stateful directory can live in one place you copy to a new host.'
            },
            {
                title: 'Fixes',
                text: 'A plain-HTTP install no longer renders unstyled (the browser was being told to upgrade asset requests to HTTPS). CSV import now recognizes "Posting Date" and "Effective Date" columns instead of reporting "No usable rows found".'
            }
        ]
    }
];
