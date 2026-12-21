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
        version: 'v1.11.7',
        highlights: [
            'Closing an account now pauses the schedules that use it and stops its bank sync. Check closed accounts for transactions posted after you closed them'
        ]
    },
    {
        version: 'v1.11.6',
        highlights: [
            'Converting a synced or imported entry to a transfer no longer brings it back at the next sync. If you already have a second copy, delete the plain one'
        ]
    },
    {
        version: 'v1.11.5',
        highlights: [
            'Dragging a row while sorted oldest first no longer gets the running balances wrong. The register switches to Manual, which shows newest first'
        ]
    },
    {
        version: 'v1.11.4',
        highlights: [
            'Monthly and yearly schedules on the 29th, 30th or 31st no longer slide into the next month. If one already has, set its next date again'
        ]
    },
    {
        version: 'v1.11.3',
        highlights: [
            'Dragging a row while only recent history is shown no longer moves older history above it. If that already happened, show full history, sort by Newest first, then drag a row and drag it back'
        ]
    },
    {
        version: 'v1.11.2',
        highlights: [
            'Changing or deleting a transfer or autopay schedule on a shared account now needs read-write access to both accounts'
        ]
    },
    {
        version: 'v1.11.1',
        highlights: [
            'Deleting an occurrence and every one after it now ends the schedule, instead of pushing its next date years ahead'
        ]
    },
    {
        version: 'v1.11.0',
        highlights: [
            'Keep several plans on tabs: duplicate one to try a change, and rename the tabs',
            'Compare plans side by side while you edit, and line by line',
            'Print a report or export a spreadsheet of one plan, or of all of them'
        ],
        notes: [
            {
                title: 'Plan tabs and comparison',
                text: 'Click Duplicate on the Plan page to copy a plan to a new tab, then change the copy and see what it saves. Pick another plan under Compare with to see how far each total is from it as you type, or open the Compare tab for totals, what is left in every period, and every line that differs. Report opens a printable report of one plan, the comparison, or all plans, and Export CSV downloads a plan (or every plan with a comparison) as a spreadsheet. Your existing lines are on a plan called My plan.'
            }
        ]
    },
    {
        version: 'v1.10.0',
        highlights: [
            'New Plan page: a live worksheet that shows whether your income covers your transfers and expenses',
            'Pre-filled from your schedules and from payments that repeat in your register',
            'Change an amount, how often it repeats, or switch a line off, and every total updates at once'
        ],
        notes: [
            {
                title: 'Plan',
                text: 'Open Plan from the menu to see income, transfers and expenses side by side, each worked out per day, week, bi-week, month, quarter and year, with what is left over (or how far you are short). Edit any line, add or delete lines, or untick one to see the plan without it; the totals change as you type. Balanced can suggest lines from your active schedules and from bills, paychecks and transfers it finds repeating in your register. Plan lines are your own working copies, so trying a different amount never changes a real schedule or transaction.'
            }
        ]
    },
    {
        version: 'v1.9.31',
        highlights: [
            'A failed sign-in now takes about the same time whether or not the account exists',
            'Housekeeping for releases'
        ],
        notes: [
            {
                title: 'Release housekeeping',
                text: 'Housekeeping for the public release of the source code and the published Docker image. Nothing changes in how the app works.'
            }
        ]
    },
    {
        version: 'v1.9.30',
        highlights: [
            'A business that has invoices can no longer be deleted; archive it instead'
        ],
        notes: [
            {
                title: 'Deleting a business',
                text: 'Deleting a business (entity) used to leave its invoices without an issuer. An invoice that had already been sent could then show your own name instead of the business name when you printed or sent it again, and it no longer appeared under that business. Balanced now refuses to delete a business that has invoices, the same way it does for a customer, and suggests archiving it. A business without invoices can still be deleted. Deleting a project now also clears it from invoice lines that used it.'
            }
        ]
    },
    {
        version: 'v1.9.29',
        highlights: [
            'Autopay bills: changing the amount now keeps the split lines in step'
        ],
        notes: [
            {
                title: 'Editing an autopay bill\'s amount',
                text: 'If an autopay bill (a schedule drafted from another account) was split between categories and you changed its amount because the real bill was different, both account balances changed but the split lines kept the old total. Your budget and Ready to Assign then drifted from the real balance, and the lines could not be fixed. Changing the amount now rescales the split lines in the same proportions, to the cent, so they always add up. Bills that were already edited this way are not repaired; edit the amount once more to bring the lines back in step.'
            }
        ]
    },
    {
        version: 'v1.9.28',
        highlights: [
            'Rules: a bad "Add tag" value no longer makes bank transactions disappear, and renaming or deleting a tag updates your rules'
        ],
        notes: [
            {
                title: 'Rules and tags',
                text: 'A rule\'s Add tag name can now be at most 40 characters, like tags made on the Tags page. Before, a longer one could be saved, and then every bank sync or import that matched the rule failed to save the transaction, over and over, so it never reached your register. Balanced now saves such a transaction anyway (without the tag, with a warning) and skips tag names that cannot work. Also, rules remember tags by their name, so deleting a tag or renaming it used to leave the rule creating the old tag again at the next sync. Renaming a tag now renames it in your rules too, and deleting a tag removes the rule actions that add it.'
            }
        ]
    },
    {
        version: 'v1.9.27',
        highlights: [
            'Split schedules: the lines must add up to the amount when you edit one, and an out-of-step schedule no longer posts skewed transactions'
        ],
        notes: [
            {
                title: 'Split schedules',
                text: 'If you changed the amount of a split schedule without changing its split lines, Balanced saved it, and every transaction the schedule posted afterwards had an amount that did not match its split lines. The account balance followed the amount while your budget and reports followed the lines, so part of each payment went missing from category spending. Saving a schedule now refuses amounts and split lines that do not add up, and says how much is left. A schedule that was already saved that way no longer posts by itself: it becomes a reminder until you fix its split lines or amount, and posting one by hand is refused with a message. Transactions that were already posted keep what was posted. Remind days before must now be a whole number from 0 to 365.'
            }
        ]
    },
    {
        version: 'v1.9.26',
        highlights: [
            'CSV import: a pair of identical purchases you imported before 1.9.23 is no longer imported a third time'
        ]
    },
    {
        version: 'v1.9.25',
        highlights: [
            'An invoice due today is no longer shown as overdue in the evening: overdue is judged by your own time zone',
            'Invoice dates that don\'t exist, such as February 30, are refused instead of saved as another day'
        ]
    },
    {
        version: 'v1.9.24',
        highlights: [
            'An account\'s forecast warning color is now restricted to a plain color, closing a way to put content on a shared person\'s register page',
            'The forecast chart\'s warning color no longer depends on inline styles'
        ]
    },
    {
        version: 'v1.9.23',
        highlights: [
            'CSV import: two identical purchases are no longer lost when you import overlapping files'
        ],
        notes: [
            {
                title: 'Identical purchases in CSV imports',
                text: 'Two genuinely identical rows, such as two $5.00 coffees at the same shop on the same day, were both imported the first time. But if you had imported a file taken before the second one posted, a later overlapping file made Balanced think both were already there, and the second purchase was never imported, leaving the account off from the bank by that amount. Balanced now tells repeated rows in a file apart (as it already did for OFX), so the missing one is imported and nothing is added twice. The first import of such an overlapping file after this update will add the purchase that was missed.'
            }
        ]
    },
    {
        version: 'v1.9.22',
        highlights: [
            'Import: changing the account after a preview can no longer send the transactions to the wrong place or hide duplicates'
        ],
        notes: [
            {
                title: 'Importing into the right account',
                text: 'If you previewed a file for one account, then switched the Account drop-down to another before clicking Import, the preview stayed on screen but its duplicate check was for the first account, and the transactions were saved with markers belonging to it. Importing the same file into the first account later then looked as if everything was already there, and importing it into the second added a second copy. Changing the account, the file type or the file now clears the preview so you have to preview again, and Balanced checks this on the server too. Transactions already imported this way are not changed; if you find them in the wrong account, delete them there and import the file again.'
            }
        ]
    },
    {
        version: 'v1.9.21',
        highlights: [
            'Security: changing someone\'s email now cancels their pending password reset links and signs them out'
        ],
        notes: [
            {
                title: 'Changing a login email',
                text: 'People often get their email changed because they no longer control the old mailbox. A Forgot your password link already sent to that old address kept working for up to an hour, so whoever could read it could set a new password and take over the account. Changing a user\'s email in Admin > Users now cancels their pending reset links and signs them out everywhere, so they sign in again with the new address. Changing only the display name does not.'
            }
        ]
    },
    {
        version: 'v1.9.20',
        highlights: [
            'Security: signing up with the ADMIN_EMAIL address no longer makes someone an administrator once one exists'
        ],
        notes: [
            {
                title: 'Administrator sign-up',
                text: 'Setting ADMIN_EMAIL used to make whoever signed up with that address an administrator, even though sign-up never checks that the address is theirs. That is now only honored while the server has no administrator at all, so it cannot be claimed after the administrator changes their email, or alongside a directory account, or before the operator has signed up. The administrator account that is created at start-up from ADMIN_EMAIL and ADMIN_PASSWORD is unchanged, and it is no longer made an administrator again at every restart if you demoted it on purpose. Two people signing up at the same moment on a new server can no longer both become administrators. If you relied on signing up with ADMIN_EMAIL on a server that already has an administrator, set ADMIN_PASSWORD too, or tick Admin for that person in Admin > Users.'
            }
        ]
    },
    {
        version: 'v1.9.19',
        highlights: [
            'The first-run restore page can no longer be used to make a set-up server hold large uploads in memory'
        ]
    },
    {
        version: 'v1.9.18',
        highlights: [
            'LDAP: Test connection now checks the search base'
        ],
        notes: [
            {
                title: 'LDAP Test connection',
                text: 'On Admin > LDAP, Test connection only checked that the server could be reached and the service account could sign in. A mistake in the search base, easy to make with Active Directory, still showed as a success and then nobody could sign in. It now also looks up the search base and tells you if it is not there. If the service account may not read the base itself, you get a warning instead of a failure, since sign-in can still work.'
            }
        ]
    },
    {
        version: 'v1.9.17',
        highlights: [
            'Email reminders and weekly summaries are more reliable: one problem no longer stops everyone else\'s emails'
        ],
        notes: [
            {
                title: 'Reliable reminder and summary emails',
                text: 'If something went wrong while preparing one person\'s email, the people after them in the list could miss theirs, and a schedule with a problem could keep blocking the reminders behind it. Each email is now handled on its own and the problem is written to the log. When a mail server was slow or not answering, Balanced could wait for minutes and then start a second round that sent the same reminders again; it now gives up on an unresponsive server after about ten seconds and never runs two rounds at once.'
            }
        ]
    },
    {
        version: 'v1.9.16',
        highlights: [
            'Deleting a category into another now moves its budget amounts too'
        ],
        notes: [
            {
                title: 'Deleting a category and moving its transactions',
                text: 'When you deleted a category and chose another one to move its transactions to, the money you had assigned to the deleted category was thrown away. The category you moved to then looked overspent by everything the old one had spent, and Ready to Assign went up by everything that had been assigned to it, although no money had moved. Deleting now works like Clean up categories: assigned amounts move to the other category month by month (added to its own), along with payee defaults, rules, schedules and dashboard charts, so your budget stays the same. Choosing no category still removes the assigned amounts. Budgets changed by an earlier delete are not restored.'
            }
        ]
    },
    {
        version: 'v1.9.15',
        highlights: [
            'Categories can only be placed in your own category groups'
        ],
        notes: [
            {
                title: 'Category groups',
                text: 'Creating or moving a category now checks that the group is one of yours, and answers with a clear message otherwise. Before, a category could be put into someone else\'s group through the API or while managing another person\'s budget, where it would show that group\'s name in Clean up categories and hold budget money that appeared nowhere on your Budget page. A category can also no longer be renamed to a blank name. Categories already in the wrong group are not changed; move them into one of yours.'
            }
        ]
    },
    {
        version: 'v1.9.14',
        highlights: [
            'Payees and tags used by a schedule are now protected from deletion mix-ups'
        ],
        notes: [
            {
                title: 'Deleting payees and tags used by schedules',
                text: 'A payee that only a schedule used (a new recurring bill that has not posted yet, say) could be deleted without a warning, and the schedule then lost its payee. Balanced now refuses, the same way it does for a payee used by transactions. Deleting a tag now removes it from your schedules too, instead of leaving them to put a tag that no longer exists on every new transaction. If a schedule already has a payee or tag that was deleted before this update, new transactions it posts leave it out instead of keeping the broken link.'
            }
        ]
    },
    {
        version: 'v1.9.13',
        highlights: [
            'LDAP sign-in: a directory problem is no longer reported as a wrong password'
        ],
        notes: [
            {
                title: 'When the directory is down',
                text: 'If the directory server could not be reached, its service account could no longer sign in, or the LDAP search was set up in a way that cannot work, everyone signing in with LDAP was told their username or password was wrong and was made to wait longer after each try. Balanced now says the directory is not working right now and suggests signing in with your email, logs the cause as an error for the administrator, and does not count it as a failed sign-in. A genuinely wrong password still gets the usual message.'
            }
        ]
    },
    {
        version: 'v1.9.12',
        highlights: [
            'Rules: a \'Set category to\' action is checked, and bank sync no longer fails on a bad one'
        ],
        notes: [
            {
                title: 'Rule categories',
                text: 'A rule\'s Set category to action must now be one of your own categories when you save it. Bank sync also checks it, so a rule pointing at a category that is not yours, or that is not a category at all, no longer puts someone else\'s category on a transaction or stops that bank transaction from being imported: it is imported without a category instead. A backup you restore is checked the same way. Rules saved earlier are not changed; open a rule that looks wrong and pick its category again.'
            }
        ]
    },
    {
        version: 'v1.9.11',
        highlights: [
            'Payees: a default category or account must be yours, and a payee can no longer be renamed to nothing'
        ],
        notes: [
            {
                title: 'Payee checks',
                text: 'Saving a payee now checks that its default category and account really are yours, and answers with a clear message instead of an error or a confusing failure later in the register. A payee can also no longer be renamed to a blank name, which used to leave an empty row on the Payees page and an empty payee on its transactions. Payees saved before this update are not changed.'
            }
        ]
    },
    {
        version: 'v1.9.10',
        highlights: [
            'Schedule email reminders are no longer lost when the mail server is down or not set up yet'
        ],
        notes: [
            {
                title: 'Reminders that could not be sent',
                text: 'Balanced counted a schedule\'s email reminder as sent even when the mail server refused it or there was no mail server yet, so that bill never got a reminder. A reminder is now only counted once it has really gone out. If the mail server fails it is tried again about once an hour until the due date, and if no mail server is set up it is sent as soon as one is. Reminders already missed before this update are not re-sent.'
            }
        ]
    },
    {
        version: 'v1.9.9',
        highlights: [
            'Schedules: \'Repeat every\' must now be a whole number within a sensible limit'
        ],
        notes: [
            {
                title: 'Repeat every',
                text: 'A schedule\'s Repeat every number used to accept values like 1.5 or 1,000,000,000. A fraction was quietly rounded down, and a huge number made the date impossible, which stopped the schedule from posting without telling you. It must now be a whole number: up to 3650 days, 520 weeks, 120 months or 100 years. If a schedule ever cannot work out its next date, it is switched off and a message is written to the log, instead of trying again every night. Edit it and turn it back on.'
            }
        ]
    },
    {
        version: 'v1.9.8',
        highlights: [
            'Schedule reminder emails and the Schedules table now show an amount changed in the register for "this and every occurrence after"'
        ],
        notes: [
            {
                title: 'Changed amounts in reminders',
                text: 'When you changed an upcoming scheduled row in the register and chose "This and every occurrence after" (or "This and the next N"), the register showed the new amount but the reminder email and the Schedules table kept the old one. The email now shows the amount, payee and notes the next occurrence will really post with, and the Schedules table shows that amount too (hover it to see the schedule\'s own amount). Nothing is sent for a next occurrence you deleted. The schedule\'s own amount, shown when you click Edit, is unchanged.'
            }
        ]
    },
    {
        version: 'v1.9.7',
        highlights: [
            'Deleting a shared account now ends the sharing, so the other person can no longer manage your categories, payees and budget'
        ],
        notes: [
            {
                title: 'Sharing after an account is deleted',
                text: 'Sharing one account with Read & write also lets that person manage your categories, payees, rules and budget. If you deleted the only account you had shared, the sharing used to stay in place with nothing left on screen to turn it off. Deleting an account now removes its shares, and any left over from before are cleaned up when the server starts. Schedules that transfer to, or pay automatically from, a deleted account are now switched off for you to review instead of failing later, and a schedule on a deleted account is removed with it.'
            }
        ]
    },
    {
        version: 'v1.9.6',
        highlights: [
            'OFX/QFX import: files without transaction ids are now checked for duplicates too'
        ],
        notes: [
            {
                title: 'Re-importing a bank file without ids',
                text: 'Some banks leave the transaction id (FITID) out of their OFX/QFX files, and Balanced then had nothing to compare, so importing the same statement again added every transaction a second time. It now recognizes a transaction by its account, date, amount and payee, so a repeat import (or an overlapping date range) skips what you already have. Two identical purchases on the same day are both kept. The first re-import after this update will add the transactions from such a file once more, because the earlier copies were saved without ids; delete that extra copy. Very long payee names and memos are shortened instead of causing the row to fail.'
            }
        ]
    },
    {
        version: 'v1.9.5',
        highlights: [
            'Schedules: "This and the next N occurrences" now accepts a whole number from 1 to 1000, and a huge number no longer freezes the server'
        ],
        notes: [
            {
                title: 'Editing the next N occurrences',
                text: 'When you edit or delete "this and the next N occurrences" of a recurring schedule, N must be a whole number from 1 to 1000. A very large or fractional number used to be accepted and could make the server stop responding while it worked through it; it is now refused with a clear message, and a value like that already saved can no longer cause a freeze.'
            }
        ]
    },
    {
        version: 'v1.9.4',
        highlights: [
            'Reports: transactions from bank sync on the last day of the month are now counted',
            'Bank sync dates a purchase by the day it happened in your time zone, not in UTC'
        ],
        notes: [
            {
                title: 'Month-end bank transactions',
                text: 'Spending by Category, Income vs Expense and the dashboard totals used to leave out bank-synced transactions made on the last day of the chosen range, so month-end paychecks and bills made the monthly numbers differ from the register and the Budget page. They are counted now. New bank-synced transactions are also dated by the calendar day they happened in your time zone, so an evening purchase on the last day of a month stays in that month. Transactions synced before this update keep their old dates; your administrator can correct them with the command-line tool described in the Administering Balanced documentation.'
            }
        ]
    },
    {
        version: 'v1.9.3',
        highlights: [
            'Forecast chart: a bill you post ahead of its date now changes the balance on its own date, not today'
        ],
        notes: [
            {
                title: 'Forecast with bills posted early',
                text: 'If you posted an upcoming bill early, or entered one with a later date, the Forecast chart used to subtract it from the whole line and show the low point and the low-balance warning too early. The chart now starts from what the account holds today and takes each future-dated entry off on the day it is dated.'
            }
        ]
    },
    {
        version: 'v1.9.2',
        highlights: [
            'Stripe: clicking Sync now while a sync is already running no longer duplicates entries or payout deposits'
        ],
        notes: [
            {
                title: 'Stripe sync overlaps',
                text: 'If two Stripe syncs ran at the same time (Sync now during the automatic run, a double click, or two servers), every charge, refund and fee could be imported twice and a payout could get two bank deposits. Each connection now runs one sync at a time, each entry is stored only once, and a payout is paired with exactly one deposit even if a sync is interrupted. Entries that were already duplicated are not removed; delete the extra copies from the Stripe account register.'
            }
        ]
    },
    {
        version: 'v1.9.1',
        highlights: [
            'Stripe: the payout account can no longer be set to the same account as your Stripe account',
            'Stripe: if the payout account is deleted, the connection says so instead of writing stray entries'
        ],
        notes: [
            {
                title: 'Stripe payout accounts',
                text: 'Changing only the Stripe account on a connection to the account already used for payouts is now refused, so payouts can no longer turn into transfers inside a single account. If you delete (force-delete) the account your payouts go to, the Stripe connection now clears it and shows "The payout account no longer exists" until you choose another one, instead of adding entries to an account that is gone.'
            }
        ]
    },
    {
        version: 'v1.9.0',
        highlights: [
            'Restore a whole server from the browser: no commands, no scripts',
            'On a new install, click Restore from a backup, choose your file, enter your recovery passphrase, and sign in as before'
        ],
        notes: [
            {
                title: 'Restore without the command line',
                text: 'Moving to a new server used to mean copying the backup in and running a script. Now a brand-new install shows Restore from a backup on the welcome and Sign up pages. Choose your backup file (or one already in the backups folder), type the recovery passphrase you set under Admin > Backups > Disaster recovery, and Balanced brings back your data and the secret that unlocks your notes and payees. Then sign in with your existing account. Admin > Backups asks for the passphrase the same way when a backup needs it, and signs everyone out afterward because the secret changed. If anything goes wrong, nothing is changed. You still need to set the recovery passphrase and run a backup on your current server before you need it.'
            }
        ]
    },
    {
        version: 'v1.8.0',
        highlights: [
            'Disaster recovery: a recovery passphrase lets a brand-new machine read your backups with nothing from the old server',
            'Set it under Admin > Backups > Disaster recovery, then run a backup'
        ],
        notes: [
            {
                title: 'Recovering after losing the server',
                text: 'Encrypted details (payee names, notes, saved passwords) can only be read with the install\'s session secret, which was kept only on the server. Set a recovery passphrase under Admin > Backups > Disaster recovery and every site backup will carry the secret, locked with it. On a new machine, run scripts/recoverSecret.js with a backup file and the passphrase, restart, and restore. Keep the passphrase somewhere other than the server: it is not stored and can\'t be recovered. Backups made before you set it do not carry the secret, so run a new backup afterward.'
            }
        ]
    },
    {
        version: 'v1.7.3',
        highlights: [
            'Restoring a backup made with a different session secret is now refused, with a clear message, instead of half working',
            'A restore makes the restored people\'s data readable straight away'
        ]
    },
    {
        version: 'v1.7.1',
        highlights: [
            'The Help page now sends tickets to support.allthewaypoints.com by default'
        ]
    },
    {
        version: 'v1.7.0',
        highlights: [
            'License keys are gone: there is nothing to activate or renew',
            'Business mode can be turned on by anyone under My Account > General'
        ],
        notes: [
            {
                title: 'No more license keys',
                text: 'The app no longer asks for a license key. The activation page, the daily license check and the License tile in Admin have been removed, and Balanced works as soon as it starts.'
            }
        ]
    },
    {
        version: 'v1.6.5',
        highlights: [
            'Ready to Assign no longer changes when a transaction in an off-budget account has a category',
            'The Spending report now counts only on-budget accounts, like the budget'
        ],
        notes: [
            {
                title: 'Off-budget accounts and categories',
                text: 'A category on a transaction in an off-budget account (a loan, a home, an investment) used to change that envelope and Ready to Assign even though no money left your budget accounts. Those categories are now ignored by the budget and the Spending report; the transaction keeps its category. If your Ready to Assign or Spending report changes after updating, this is why.'
            }
        ]
    },
    {
        version: 'v1.6.4',
        highlights: [
            'A saved mail or LDAP password is now only used for the server it was saved with',
            'Mail servers must offer STARTTLS before a login is sent (except port 25)'
        ],
        notes: [
            {
                title: 'Changing a mail or LDAP server',
                text: 'If you change the host, port, TLS setting or username of a mail server (My Account or Admin), or the server address or bind DN for LDAP, type the password again before you save or test. Leaving it blank only keeps the saved password for the same server. Separately, a mail server that is not encrypted from the start must now offer STARTTLS before Balanced sends the login (port 25 is exempt). If your relay is on your own network and only speaks plain SMTP, ask your administrator to set ALLOW_PRIVATE_OUTBOUND=true.'
            }
        ]
    },
    {
        version: 'v1.6.3',
        highlights: [
            'The budget now refuses a month that does not exist, such as 2026-13, instead of saving money in it'
        ]
    },
    {
        version: 'v1.6.2',
        highlights: [
            'Report requests with out-of-range values are now refused instead of running a very slow query',
            'The net worth report is faster'
        ]
    },
    {
        version: 'v1.6.1',
        highlights: [
            'The Admin page is now grouped into sections, with quick links to jump between them',
            'Admin > Settings is grouped too: General, HTTPS, and Logging & metrics'
        ],
        notes: [
            {
                title: 'A tidier Admin area',
                text: "The Admin page used to be one flat pile of cards. It is now split into People & sign-in, Data & backups, and Install & maintenance, with a row of links at the top to jump straight to a section. Admin > Settings is grouped the same way: General (email link address, default timezone), HTTPS, and Logging & metrics. Nothing about how any of it works has changed."
            }
        ]
    },

    {
        version: 'v1.5.25',
        highlights: [
            'Restoring a personal backup now checks that every record in the file is yours',
            'A restore that fails part-way puts your data back as it was'
        ],
        notes: [
            {
                title: 'Safer personal backup restores',
                text: "Restoring a personal backup from My Account > Backups now checks the whole file before changing anything, and refuses it if any record belongs to someone else. A restore that fails part-way now puts your data back as it was, instead of leaving some of it emptied."
            }
        ]
    },

    {
        version: 'v1.5.23',
        highlights: [
            'Home and Vehicle registers now show the value on each row, not the change from the one before'
        ],
        notes: [
            {
                title: 'Home and Vehicle values',
                text: "On a Home or Vehicle register, the Value column now shows the value on each row, as you would expect, instead of the change from the entry before it. Adding, editing or deleting an entry keeps every other row's value the same. Your account balance, net worth and reports were already correct and don't change."
            }
        ]
    },
    {
        version: 'v1.5.22',
        highlights: [
            'Clearer steps for keeping backups on a NAS or USB drive',
            'If your backups used to go to a custom folder, check where they go now'
        ],
        notes: [
            {
                title: 'Backups on a NAS or USB drive',
                text: 'Backups always go to /app/backups inside the container. To keep them on another disk, mount that disk at /app/backups itself (set BACKUP_HOST_DIR, or replace the backups line in docker-compose.yml), make sure it is mounted on the host before Balanced starts, and let the container user (uid 999) write to it. Then click Check location. The Administering and Troubleshooting pages now walk through each error Check location can show. If you used to type a Destination path before version 1.5.15, see Upgrading from a version before 1.5.15 in Backup and restore.'
            }
        ]
    },
    {
        version: 'v1.5.21',
        highlights: [
            'Visitors can no longer fake their address to get around sign-in and form limits',
            'If Balanced is behind a proxy with a public address, set TRUST_PROXY=1 when updating'
        ],
        notes: [
            {
                title: 'TRUST_PROXY default changed',
                text: 'Balanced used to believe any X-Forwarded-For header, so someone reaching it directly could send a different fake address with every request and get around the sign-in, sign-up, password-reset and Help form limits. By default it now believes the header only from a proxy on the same machine, your local network or the Docker network, so the usual setup keeps working untouched. If your proxy or CDN reaches Balanced from a public address, set TRUST_PROXY to the number of proxies (usually 1); otherwise everyone shares one address for the limits and the session cookie loses its Secure flag over HTTPS. TRUST_PROXY=true restores the old behavior. A warning in the log reminds you while it is unset.'
            },
            {
                title: 'Help and comment limits',
                text: 'The Help and Leave a comment forms now use the same rate limiter as the rest of the app (5 sends per 15 minutes per address) and no longer keep a list of addresses in memory that is never cleared.'
            }
        ]
    },
    {
        version: 'v1.5.20',
        highlights: [
            'Adding and editing transactions stays fast in very large registers',
            'Editing a transaction no longer moves a row you dragged into place'
        ],
        notes: [
            {
                title: 'Faster saves on big accounts',
                text: 'Working out where a new or re-dated transaction goes in a hand-arranged register used to read every transaction in the account each time. It now looks at just the neighbors, so adds, edits, transfers and automatic schedule postings stay quick with tens of thousands of rows. The first start after updating adds a database index, which takes a moment on a large register.'
            },
            {
                title: 'Dragged rows stay put',
                text: 'Saving a transaction without changing its date used to put a row you had dragged back to where its date says it belongs. Now it stays where you put it; changing the date still moves it.'
            }
        ]
    },
    {
        version: 'v1.5.19',
        highlights: [
            'Invoices can no longer be overpaid by two payments recorded at the same moment'
        ],
        notes: [
            {
                title: 'Safer invoice payments',
                text: 'Recording a payment twice at nearly the same time (a double click, two tabs) could take an invoice past its total, and voiding or editing an invoice while a payment was being recorded could leave the two out of step. Each request now checks the invoice as it is when it saves: the second payment is refused as more than the balance due, and a void or edit that loses the race asks you to reload. A deposit can no longer be claimed in full by two invoices at once. Invoices that are already overpaid are not changed; remove the extra payment.'
            }
        ]
    },
    {
        version: 'v1.5.18',
        highlights: [
            'Saving the Stripe form with a mistake no longer leaves an empty account behind'
        ],
        notes: [
            {
                title: 'Stripe: Create a new account',
                text: 'If the Stripe connection form was rejected (for example because a category no longer existed), the new account you asked for was still created, and every retry added another. The account is now created only once the whole form is accepted. Empty accounts left by earlier attempts stay; delete them on the Accounts page.'
            }
        ]
    },
    {
        version: 'v1.5.17',
        highlights: [
            'A transaction can only be reconciled through Reconcile'
        ],
        notes: [
            {
                title: 'Reconciled status is protected',
                text: 'Adding or editing a transaction can no longer set it to reconciled directly (for example through the API); that left the reconcile balance out of step and the next statement would not match. Use Reconcile on the account. A transaction that is already reconciled can still be saved unchanged, and editing one while a reconcile finishes now asks you to reload.'
            }
        ]
    },
    {
        version: 'v1.5.16',
        highlights: [
            'Bank sync no longer imports the same transaction twice when two syncs overlap',
            'A bank account can be linked to only one of your accounts'
        ],
        notes: [
            {
                title: 'Overlapping syncs',
                text: 'Clicking Sync All twice, syncing right after a restart, or pressing an account\'s sync button while a full sync is running could import every new transaction twice. Only one sync per connection runs at a time now; a second click shows "A sync for this connection is already running" or shares the running sync\'s result.'
            },
            {
                title: 'One bank account, one account',
                text: 'Linking a bank account that is already linked to another of your accounts is refused, as is linking an account that is already linked to a different bank account (unlink it first). Before, a second link made every sync import each transaction into both accounts. Rows imported twice earlier are not removed; delete them in the register. If an administrator sees a banner about two accounts linked to the same bank account, unlink one of them and restart.'
            }
        ]
    },
    {
        version: 'v1.5.15',
        highlights: [
            'Backups are always saved to the backups folder; the Destination box is gone',
            'Backups no longer report success while saving somewhere else'
        ],
        notes: [
            {
                title: 'One backup location',
                text: 'Backups are always written to /app/backups inside the container, and the Destination path box is removed from Admin > Backups and My Account > Backups. To back up to a NAS or another disk, mount it at /app/backups in docker-compose.yml (set BACKUP_HOST_DIR). Check location still confirms the folder exists and is writable. If an earlier destination you typed was being rejected, backups had been going to /app/backups while showing as successful; they are there now, so move older files across if you want them together. If you had typed a destination, your backups may have been going to /app/backups instead of your folder: mount your folder at /app/backups, then use Check location (see Upgrading from a version before 1.5.15 in Backup and restore).'
            }
        ]
    },
    {
        version: 'v1.5.13',
        highlights: [
            'The Budget page loads faster, especially with many categories or a long history'
        ],
        notes: [
            {
                title: 'Faster Budget page',
                text: 'The Budget page, assigning money and copying last month\'s budget now gather every category\'s activity in one pass instead of one query per category, so they respond noticeably faster with many categories or years of transactions. The numbers are the same. The first start after updating adds a database index, which can take a moment on a large register.'
            }
        ]
    },
    {
        version: 'v1.5.12',
        highlights: [
            'Administrators are now warned if duplicate scheduled transactions are blocking the protection against posting a schedule twice'
        ],
        notes: [
            {
                title: 'Duplicate scheduled transactions',
                text: 'The protection added in v1.5.2 against posting the same schedule twice cannot switch on if your data already contains duplicates. When that happens, administrators now see a banner at the top of every page naming the fix: run the dedupe script (a dry run first, then with --apply) and restart. The banner is also written to the server log. Nothing is deleted automatically.'
            }
        ]
    },
    {
        version: 'v1.5.10',
        highlights: [
            'Posting a scheduled transaction "today" in the evening no longer dates it tomorrow'
        ],
        notes: [
            {
                title: 'Post transaction uses your date',
                text: 'When you post a scheduled transaction with Today, it now gets your own date, using the timezone in My Account. Before, posting in the evening could date it tomorrow, and on the last evening of a month it could count toward next month\'s budget. A custom date keeps the day you typed. Transactions you posted this way earlier keep their date; open them in the register to correct it.'
            }
        ]
    },
    {
        version: 'v1.5.9',
        highlights: [
            'Transfers no longer leave a lone half behind if saving fails, and converting to a transfer cannot lose the original'
        ],
        notes: [
            {
                title: 'Safer transfers',
                text: 'If saving one side of a transfer fails (for example when a scheduled transfer is posted twice at the same moment), the other side is no longer left behind on its own. Converting a transaction to a transfer now creates the transfer first and only then removes the original, so a failure can\'t lose your transaction.'
            }
        ]
    },
    {
        version: 'v1.5.8',
        highlights: [
            'Security: categories, payees and tags on transactions, schedules and budgets must now be your own'
        ],
        notes: [
            {
                title: 'Your own categories, payees and tags',
                text: 'Categories, payees and tags you choose on a transaction, a schedule, a schedule occurrence or a budget are now checked to be yours. Nothing changes in normal use; a request that points at someone else\'s item is refused with "Unknown category", "Unknown payee" or "Unknown tag".'
            }
        ]
    },
    {
        version: 'v1.5.7',
        highlights: [
            'Reconciled transactions are now protected: unreconcile one before changing its amount or date or deleting it'
        ],
        notes: [
            {
                title: 'Reconciled transactions are protected',
                text: 'A reconciled transaction can no longer have its amount or date changed, be moved to another account, be converted to a transfer or be deleted until you unreconcile it (click its lock). For a transfer this applies when either side is reconciled. That keeps your next reconcile in step with your bank statement. You can still edit the payee, category, tags and notes.'
            }
        ]
    },
    {
        version: 'v1.5.6',
        highlights: [
            'Reconciling and unreconciling can no longer be applied twice by a double-click or a second open tab'
        ],
        notes: [
            {
                title: 'Reconcile cannot be applied twice',
                text: 'Clicking Finish twice, or finishing or unreconciling from two browser tabs at once, can no longer apply the same change twice. If the account was just reconciled elsewhere you are asked to reload the page.'
            }
        ]
    },
    {
        version: 'v1.5.5',
        highlights: [
            'Importing no longer stops at the first bad row, and importing the same file twice no longer creates duplicates'
        ],
        notes: [
            {
                title: 'Safer imports',
                text: 'A row with a bad date, amount, category or tag name is now skipped with a message instead of stopping the whole import, and the result lists anything that needs a look. Rows you already imported are skipped if you send the same file again, a second import for the same account can\'t start while one is running, and one import is limited to 5,000 rows. A category you pick on an imported row must be one of yours.'
            }
        ]
    },
    {
        version: 'v1.5.4',
        highlights: [
            'Mail server addresses must now be public hosts; a server on your own network needs the administrator to allow it'
        ],
        notes: [
            {
                title: 'Mail server addresses',
                text: 'The mail server you enter under My Account and Admin > Mail Server must now be on a public address, not on your own network or the server itself. A server set with the SMTP_HOST environment variable is not affected. If your mail relay is on your own network, ask your administrator to set ALLOW_PRIVATE_OUTBOUND=true.'
            }
        ]
    },
    {
        version: 'v1.5.3',
        highlights: [
            'Backups can now only be saved inside the backups folder, and "Keep this many backups" is limited to 100'
        ],
        notes: [
            {
                title: 'Backup locations',
                text: 'The backup folder you choose under Admin > Backups and My Account > Backups must be the backups folder or a folder inside it (/app/backups in Docker). A location outside it is ignored and the default folder is used until you change it; mount your network location under the backups folder instead. "Keep this many backups" can now be 1 to 100.'
            }
        ]
    },
    {
        version: 'v1.5.2',
        highlights: [
            'Fixed scheduled transactions sometimes being entered twice on the same day'
        ],
        notes: [
            {
                title: 'Duplicate scheduled entries',
                text: 'Schedules that enter themselves automatically could occasionally post the same occurrence twice. That can no longer happen. If you already have duplicates, your administrator can remove them with the cleanup script described in the release notes.'
            }
        ]
    },
    {
        version: 'v1.5.0',
        highlights: [
            'Leave a comment from the Help page: feedback that goes to the team without opening a ticket'
        ],
        notes: [
            {
                title: 'Leave a comment',
                text: "The Help page now has a Leave a comment form. Use it for general feedback or ideas; it goes straight to the team without opening a support ticket."
            }
        ]
    },
    {
        version: 'v1.4.0',
        highlights: [
            'Administrators can now add users themselves from Admin > Users'
        ],
        notes: [
            {
                title: 'Add user',
                text: 'Admin > Users has an "Add user" button (when the server isn\'t using LDAP sign-in). Enter an email, a password twice, and optionally a display name and whether they are an administrator. This works even if public sign-up is turned off. The person isn\'t emailed, so pass the password on yourself; they can change it from My Account.'
            }
        ]
    },
    {
        version: 'v1.3.7',
        highlights: [
            'Turn the ldaps:// certificate check off from the Admin > LDAP page',
            'A clearer message when the directory\'s certificate can\'t be verified'
        ],
        notes: [
            {
                title: 'LDAP certificate setting',
                text: 'Admin > LDAP now has a "Verify the directory\'s certificate (ldaps://)" checkbox. It is on by default; untick it for a directory with a self-signed certificate. It takes effect at the next login with no restart, and Test connection uses the box as it is ticked. The LDAP_TLS_INSECURE environment variable still works and overrides the box when it is set.'
            }
        ]
    },
    {
        version: 'v1.3.6',
        highlights: [
            'The TLS settings, Help and demo forms are now protected against cross-site requests',
            'More checks on what you can save: rules, budgets, mail settings and imports'
        ],
        notes: [
            {
                title: 'Form protection',
                text: 'The Help form, the demo start button and the two TLS settings forms now carry a security token, like the rest of the app. If you leave one of those pages open for a long time you may see "Your session expired or this page was open too long" when you submit; reload the page and try again.'
            },
            {
                title: 'More checks',
                text: 'Rules, budget amounts, mail server and sign-in settings, the notification email and imported bank files are now checked on the server, and updates to existing items follow the same length and amount rules as new ones. Help > Input limits and error messages lists them.'
            }
        ]
    },
    {
        version: 'v1.3.5',
        highlights: [
            'Security updates to the libraries Balanced is built on'
        ],
        notes: [
            {
                title: 'For administrators',
                text: 'Email sending (nodemailer), CSV reading (csv-parse) and the scheduler (node-cron) moved to newer major versions, and a critical flaw in a library that decides which proxy addresses to trust is fixed. Updates now install from the checked lock file. Send a test email and run a CSV import after updating.'
            }
        ]
    },
    {
        version: 'v1.3.4',
        highlights: [
            'Names, notes and emails you type are now shown safely everywhere, including in emails',
            'Bank sync only talks to public https addresses',
            'A new session id at every sign-in'
        ],
        notes: [
            {
                title: 'Safer text',
                text: 'Account, category, payee, schedule, rule and tag names, notes, emails and display names are now escaped before they are shown, so text containing HTML can no longer change a page. Scheduled-item reminders, weekly summaries and backup-failure emails do the same, and exported spreadsheets no longer run text that starts with = + - or @ as a formula.'
            },
            {
                title: 'For administrators',
                text: 'Bank sync (SimpleFIN) addresses must be https and point at a public host; set ALLOW_PRIVATE_OUTBOUND=true only if your bridge is on a private network. Requests carrying MongoDB operator keys are refused, each sign-in gets a fresh session id, and Security notes now has an OWASP Top 10 coverage table.'
            }
        ]
    },
    {
        version: 'v1.3.3',
        highlights: [
            'Stricter checks on everything you save, with clear messages',
            'Sign-up now rejects invalid email addresses'
        ],
        notes: [
            {
                title: 'Input checks',
                text: 'Balanced now checks every value on the server, not only in the form: email format, password length (8 to 128), name and note lengths, whole-number amounts and real dates. A value that doesn\'t fit is refused with a short message instead of an error page. Help > Input limits and error messages lists the limits.'
            }
        ]
    },
    {
        version: 'v1.3.2',
        highlights: [
            'Sign out other devices from My Account > General',
            'Administrators can sign a user out of every session',
            'Resetting a password signs that person out everywhere'
        ],
        notes: [
            {
                title: 'Sign out everywhere',
                text: 'My Account > General has a Sign out other devices button that ends your sessions on every other browser and device. Administrators have a Sign Out All Sessions button on each user under Admin > Users, and setting a password, finishing an email reset or changing someone\'s admin access ends their sessions too. The next time that browser is used, it goes to the login page.'
            }
        ]
    },
    {
        version: 'v1.3.1',
        highlights: [
            'Repeated wrong passwords for one account now make each further try wait longer'
        ],
        notes: [
            {
                title: 'Slower guessing',
                text: 'After 5 wrong passwords for the same email or username, each further wrong password adds a wait before the next try: 30 seconds, then 1, 2, 4 and 8 minutes, never more than 15. A correct password, a finished password reset, or an hour without failures clears it. This is on top of the existing limit per address.'
            }
        ]
    },
    {
        version: 'v1.3.0',
        highlights: [
            'Scheduled items that are due now always show in the register, marked Due, without expanding the list',
            'Safer defaults: unique session secret per install, verified LDAP certificates, optional closed sign-up',
            'Scheduled transactions now respect single-occurrence edits and catch up after downtime',
            'The default category set on a payee now fills in the category in the register'
        ],
        notes: [
            {
                title: 'Due items stay visible',
                text: 'Scheduled transactions dated today or earlier that have not been posted now show in the register by default, marked Due, next to your real transactions. Future items still sit behind the collapsible list.'
            },
            {
                title: 'Schedules',
                text: 'Automatic posting now uses any edits you made to a single occurrence, skips occurrences you deleted and catches up every missed occurrence after downtime.'
            },
            {
                title: 'Categories and payees',
                text: 'A payee Default category fills in an empty category box in the register. Merging or deleting a category now also updates schedules, Stripe defaults, invoice lines and rules. Quick add no longer creates new categories in an income group.'
            },
            {
                title: 'For administrators',
                text: 'Each new install generates its own session secret. LDAP over TLS verifies certificates (set LDAP_TLS_INSECURE=true to opt out). DISABLE_SIGNUP=true closes sign-up after the first account. The compose file now keeps Admin > Settings in a volume so they survive updates. CURRENCY_SYMBOL now applies on screens, the update-check interval works beyond 23 hours and logs rotate.'
            },
            {
                title: 'Fixed',
                text: 'Suggest from rules now fills in the category name instead of an internal id.'
            }
        ]
    },
    {
        version: 'v1.2.3',
        highlights: [
            'The footer links for What is new and Follow us on X are now small oval tags',
            'The Discord link has been removed for now'
        ],
        notes: [
            {
                title: 'Footer tags',
                text: 'The footer links for What is new and Follow us on X are now small oval tags.'
            },
            {
                title: 'Discord link removed',
                text: 'The Discord link is no longer shown in the footer or on the Help page.'
            }
        ]
    },
    {
        version: 'v1.2.2',
        highlights: [
            'Balanced Waypoints is now at version 1.2.2',
            'An X button in the footer'
        ],
        notes: [
            {
                title: 'X in the footer',
                text: 'The footer has a button for the X account, on its own row under the version.'
            }
        ]
    },
    {
        version: 'v0.27.1',
        highlights: [
            'Fixed: links in emails now work, and you can set the address they use in the app (admin or per person)',
            'Enter a transfer FROM another account as well as to one, from the register\'s transaction form',
            'Send a test weekly summary from My Account to check your mail server and links',
            'Notification emails can use the site mail server when you have none of your own'
        ],
        notes: [
            {
                title: 'Fixed: links in emails',
                text: 'Links in emails (the weekly summary\'s "View full reports", schedule reminders, password resets generated by an admin) pointed at the wrong address because the port was missing. They now include it. Behind a reverse proxy, you can now set the address people use right in the app: admins under Admin → Settings → "Email link address", and each person under My Account → Email notifications (your own wins over the admin\'s).'
            },
            {
                title: 'Notification emails can use the site mail server',
                text: 'Schedule reminders, the weekly summary and backup alerts now go through the site mail server (Admin → Mail Server) when you haven\'t set up your own. If you have your own, it is still used first.'
            },
            {
                title: 'New: transfer from another account',
                text: 'The register\'s transaction form can now enter a transfer coming into the account you\'re viewing, not just going out. Tick "This is a transfer to or from another account", pick the direction, and the matching entry is made in the other account automatically. Future-dated transfers work too.'
            },
            {
                title: 'New: send a test weekly summary',
                text: 'My Account → Email notifications has a "Send test weekly summary" button that sends your real summary to your notification address right now, so you can check your mail server and the links in the email. It tells you plainly if something is missing or your mail server refuses it.'
            }
        ]
    },
    {
        version: 'v0.27.0',
        highlights: [
            'Business mode: entities, projects, customers, invoices, Stripe sync and business reports',
            'Track income and spending by project, including per-line projects on split transactions and schedules',
            'Invoices you can email, print or save as PDF, with payments matched to deposits already in your register',
            'Import Stripe charges, fees, refunds and payouts automatically'
        ],
        notes: [
            {
                title: 'New: Business mode',
                text: 'My Account → General shows a "Business mode" switch that adds a Business section to the menu. Turn it on for yourself; nothing else changes for anyone who leaves it off.'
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
