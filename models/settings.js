const mongoose = require('mongoose');

// Singleton document (services/database/settings.js always reads/writes the
// fixed _id below) holding household-wide server config that admins can
// change from the UI without a redeploy — currently LDAP and backups. Env
// vars remain the bootstrap/fallback path for a first run before any admin
// has visited the settings page (see config/ldapAuth.js). Unlike LDAP,
// SMTP here is deliberately per-user (see models/user.js) rather than
// shared — each person configures their own outgoing mail server.
const settingsSchema = new mongoose.Schema({
    _id: { type: String, default: 'singleton' },
    ldap: {
        enabled: { type: Boolean, default: false },
        url: { type: String, trim: true, default: null },
        bindDN: { type: String, trim: true, default: null },
        // AES-256-GCM ciphertext — see utils/secretCrypto.js.
        bindPassIv: { type: String, default: null },
        bindPassCiphertext: { type: String, default: null },
        searchBase: { type: String, trim: true, default: null },
        // Must contain the {{username}} placeholder passport-ldapauth
        // replaces with the entered username, e.g. "(sAMAccountName={{username}})".
        searchFilter: { type: String, trim: true, default: null },
        // Check the directory's TLS certificate on an ldaps:// bind (see config/ldapAuth.js; LDAP_TLS_INSECURE overrides).
        verifyCertificate: { type: Boolean, default: true }
    },
    // The site's own outgoing mail server (Admin > Mail Server), used only for
    // messages that aren't tied to one person's server, such as password-reset
    // links — see services/mail/systemMailer.js. Environment variables, when
    // set, take precedence over this.
    mail: {
        host: { type: String, trim: true, default: null },
        port: { type: Number, default: null },
        secure: { type: Boolean, default: null },
        user: { type: String, trim: true, default: null },
        from: { type: String, trim: true, default: null },
        // AES-256-GCM ciphertext — see utils/secretCrypto.js.
        passIv: { type: String, default: null },
        passCiphertext: { type: String, default: null }
    },
    ldapUpdatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    // See services/backup/backupService.js/backupScheduler.js. Backups always go
    // to ./backups (the `backups-data` volume or BACKUP_HOST_DIR). `destination`
    // is a legacy field from when it was configurable; it is no longer read or
    // written.
    backup: {
        destination: { type: String, trim: true, default: null },
        frequency: { type: String, enum: ['disabled', 'daily', 'weekly'], default: 'disabled' },
        // HH:MM, 24h, server-local time (America/New_York — see server.js).
        time: { type: String, trim: true, default: '03:00' },
        dayOfWeek: { type: Number, min: 0, max: 6, default: 0 },
        retentionCount: { type: Number, min: 1, default: 7 },
        // The session secret sealed under an admin's recovery passphrase (services/backup/recoveryEnvelope.js).
        // Copied into every site backup so a new machine can get the secret back; never the secret itself.
        recoveryEnvelope: { type: mongoose.Schema.Types.Mixed, default: null },
        recoverySetAt: { type: Date, default: null }
    },
    backupUpdatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    // See services/updates/checkForUpdates.js/updateCheckScheduler.js —
    // purely how often it polls GitHub, not whether checking is on/off.
    // Instance-wide default timezone (IANA name) — null falls back to the
    // DEFAULT_TIMEZONE env var, see services/settings/timezone.js.
    timezone: { type: String, trim: true, default: null },
    // Instance-wide address links in emails point at — null falls back to
    // APP_BASE_URL / the WEB_* variables, see services/settings/appUrl.js.
    appBaseUrl: { type: String, trim: true, default: null },
    updateCheck: {
        intervalHours: { type: Number, min: 1, max: 168, default: 12 }
    }
}, { timestamps: true });

module.exports = mongoose.model('Settings', settingsSchema);
