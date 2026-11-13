const mongoose = require('mongoose');
const { HEX_COLOR_RE, DEFAULT_FORECAST_COLOR } = require('../utils/hexColor');

const ACCOUNT_TYPES = ['checking', 'savings', 'credit', 'cash', 'investment', 'loan', 'home', 'vehicle', 'other'];

const accountSchema = new mongoose.Schema({
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    name: { type: String, required: true, trim: true, maxlength: [150, 'Name must be 150 characters or fewer'] },
    type: { type: String, enum: ACCOUNT_TYPES, default: 'checking' },
    // Off-budget/tracking accounts (investments, loans) are excluded from
    // envelope math (services/budget/envelope.js) but still show a balance.
    onBudget: { type: Boolean, default: true },
    // Business mode: the entity (company, rental property — models/entity.js)
    // whose books this account belongs to; the Business reports for that
    // entity include it. Purely a label — never fed into envelope math or
    // balances; use onBudget for that. Null = personal.
    entity: { type: mongoose.Schema.Types.ObjectId, ref: 'Entity', default: null },
    startingBalanceCents: { type: Number, default: 0 },
    // The register's own Forecast chart flags the first projected day the
    // balance would drop below this (see services/reports/forecast.js's
    // consumer, public/js/register.js's buildRegisterForecastSvg) — same
    // idea as the Dashboard's per-widget-instance forecast threshold, just
    // one persistent value per account instead of one per widget. null =
    // no warning threshold configured (the default) — distinct from an
    // explicit $0. Also skipped entirely for credit/loan/other account
    // types regardless of this value, since a negative balance there is
    // normal (it's debt), not a low-balance warning — see
    // buildRegisterForecastSvg's SUPPRESS_WARNING_TYPES.
    forecastThresholdCents: { type: Number, default: null },
    // Optional ceiling for the register's Forecast chart — balances above it
    // are drawn clipped at the top edge (tooltips still show the real value),
    // so one unusually large month doesn't flatten the low end of the graph.
    forecastMaxCents: { type: Number, default: null },
    // Only '#rrggbb' (what <input type="color"> sends), see utils/hexColor.js: it is drawn into the register's chart.
    forecastThresholdColor: { type: String, trim: true, default: DEFAULT_FORECAST_COLOR, match: [HEX_COLOR_RE, 'Warning color must be a color like #b5433a'] },
    // Whether the register's Forecast chart starts expanded or collapsed on
    // page load (see public/js/register.js's forecastExpanded) — purely a
    // per-account display preference, never affects the projection itself,
    // which is always computed the same way regardless.
    forecastExpandedByDefault: { type: Boolean, default: true },
    // The checkpoint a Reconcile session starts from (see
    // controllers/transactionsController.js's reconcileCandidates/
    // finishReconcile) — the balance and date as of the last time this
    // account was successfully reconciled against a real bank statement.
    // null/null means "never reconciled yet", in which case reconciling
    // starts from startingBalanceCents instead.
    lastReconciledDate: { type: Date, default: null },
    lastReconciledBalanceCents: { type: Number, default: null },
    closed: { type: Boolean, default: false },
    // Encrypted at rest (AES-256-GCM, see utils/secretCrypto.js and
    // services/database/notesCrypto.js).
    notesIv: { type: String, default: null },
    notesCiphertext: { type: String, default: null },
    sortOrder: { type: Number, default: 0 },
    // Purely organizational grouping for the Accounts page's collapsible
    // sections (see models/accountGroup.js, public/js/accounts.js) — null
    // is a fully-supported "ungrouped" state, never fed into balance math or
    // envelope budgeting.
    group: { type: mongoose.Schema.Types.ObjectId, ref: 'AccountGroup', default: null },
    // Purely organizational pairing — e.g. a "home" asset account pointed
    // at both the first mortgage AND a HELOC/second mortgage financing it,
    // so the Accounts page can show combined equity (asset balance + every
    // linked loan's own negative balance) alongside the accounts. A plain
    // array rather than a set of named slots (mortgage/HELOC/etc.) since
    // there's no fixed number or kind of account someone might want to pair
    // with an asset. One-directional in storage (only the asset side
    // typically sets this), but shown from either side — see
    // public/js/accounts.js, which scans for partners in both directions.
    // Never fed into envelope budgeting or the Net Worth report, which
    // already sum every account's own balance regardless of any pairing.
    linkedAccounts: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Account' }], default: [] },
    // Only meaningful for a "home" account — lets the register build a
    // direct Zillow search link for this specific property (see
    // public/js/register.js) instead of just Zillow's homepage. Harmless,
    // unused fields on every other account type.
    address: { type: String, trim: true, default: '' },
    city: { type: String, trim: true, default: '' },
    state: { type: String, trim: true, default: '' },
    zip: { type: String, trim: true, default: '' },
    // Only meaningful for a "vehicle" account — lets the register build a
    // more precise appraisal-site link (see public/js/register.js) than a
    // generic "look it up yourself" page. Harmless, unused fields on every
    // other account type.
    vehicleYear: { type: String, trim: true, default: '' },
    vehicleMake: { type: String, trim: true, default: '' },
    vehicleModel: { type: String, trim: true, default: '' },
    vehicleTrim: { type: String, trim: true, default: '' },
    vehicleVin: { type: String, trim: true, uppercase: true, default: '' },
    // Optional bank sync link (see models/simplefinConnection.js and
    // services/simplefin/) — both null for a normal manually-managed
    // account, the default and by far the common case. When set, the
    // scheduled/manual sync job auto-imports new transactions from this
    // specific remote account under that connection, the same way a CSV/OFX
    // import would (same dedupe key convention, same rules engine).
    simplefinConnection: { type: mongoose.Schema.Types.ObjectId, ref: 'SimplefinConnection', default: null },
    simplefinAccountId: { type: String, default: null },
    // The bank-reported balance/date as of the last sync — purely a
    // reconciliation display (see accounts/show.ejs), never fed into the
    // envelope math, which always derives balance from startingBalanceCents
    // + transactions (services/database/accounts.js's balanceForAccountDoc).
    simplefinBalanceCents: { type: Number, default: null },
    simplefinBalanceDate: { type: Date, default: null }
}, { timestamps: true });

accountSchema.index({ owner: 1 });
accountSchema.index({ simplefinConnection: 1 }, { sparse: true });
// A bank account can feed only one local account: every sync imports each remote transaction into every account
// linked to it, so a second link doubles spending and balances. controllers/simplefinController.js link() checks
// first; this closes the race between two link requests. If two accounts already share a link the index can't
// build — services/health/simplefinLinkIndexCheck.js reports it at start-up.
accountSchema.index(
    { owner: 1, simplefinConnection: 1, simplefinAccountId: 1 },
    { unique: true, partialFilterExpression: { simplefinConnection: { $type: 'objectId' }, simplefinAccountId: { $type: 'string' } } }
);
accountSchema.index({ owner: 1, group: 1 });

module.exports = mongoose.model('Account', accountSchema);
module.exports.ACCOUNT_TYPES = ACCOUNT_TYPES;
