const Settings = require('../../models/settings');
const { encrypt, decrypt } = require('../../utils/secretCrypto');

const SINGLETON_ID = 'singleton';

// Returns null if LDAP has never been configured (distinct from "configured
// but disabled") — callers fall back to .env in that case, see config/ldapAuth.js.
async function getLdapSettings() {
    const doc = await Settings.findById(SINGLETON_ID).lean();
    if (!doc || !doc.ldap || !doc.ldap.url) return null;
    return {
        enabled: !!doc.ldap.enabled,
        url: doc.ldap.url,
        bindDN: doc.ldap.bindDN,
        bindPassword: decrypt({ iv: doc.ldap.bindPassIv, ciphertext: doc.ldap.bindPassCiphertext }),
        searchBase: doc.ldap.searchBase,
        searchFilter: doc.ldap.searchFilter,
        verifyCertificate: doc.ldap.verifyCertificate !== false,
        updatedAt: doc.updatedAt
    };
}

// Only touches the stored bind password if `bindPassword` is a non-empty
// string — lets an admin update the URL/search base without re-typing the
// bind password every time, since the UI never sends the existing password
// back to the server.
async function setLdapSettings({ enabled, url, bindDN, bindPassword, searchBase, searchFilter, verifyCertificate }, actorId) {
    const set = {
        'ldap.enabled': !!enabled,
        'ldap.url': url || null,
        'ldap.bindDN': bindDN || null,
        'ldap.searchBase': searchBase || null,
        'ldap.searchFilter': searchFilter || null,
        'ldap.verifyCertificate': verifyCertificate !== false,
        ldapUpdatedBy: actorId || null
    };
    if (bindPassword) {
        const { iv, ciphertext } = encrypt(bindPassword);
        set['ldap.bindPassIv'] = iv;
        set['ldap.bindPassCiphertext'] = ciphertext;
    } else if (!url) {
        // No server left for the password to belong to: dropping it stops it from being picked up by whatever
        // address is typed next.
        set['ldap.bindPassIv'] = null;
        set['ldap.bindPassCiphertext'] = null;
    }
    await Settings.findByIdAndUpdate(SINGLETON_ID, { $set: set }, { upsert: true, runValidators: true }).exec();
}

async function clearLdapSettings() {
    await Settings.findByIdAndUpdate(SINGLETON_ID, { $set: { ldap: {} } }, { upsert: true }).exec();
}

// Null if no site mail server has been saved. The password is decrypted for the
// caller; it belongs to no single person, so it uses the instance-level key.
async function getMailSettings() {
    const doc = await Settings.findById(SINGLETON_ID).lean();
    const mail = doc && doc.mail;
    if (!mail || !mail.host) return null;
    return {
        host: mail.host,
        port: mail.port || 587,
        secure: mail.secure === null || mail.secure === undefined ? Number(mail.port) === 465 : !!mail.secure,
        user: mail.user || '',
        from: mail.from || '',
        pass: decrypt({ iv: mail.passIv, ciphertext: mail.passCiphertext }) || ''
    };
}

// Like LDAP: a blank `pass` keeps the stored one, since the UI never gets it back.
async function setMailSettings({ host, port, secure, user, from, pass }) {
    const set = {
        'mail.host': host || null,
        'mail.port': port || null,
        'mail.secure': secure === undefined ? null : secure,
        'mail.user': user || null,
        'mail.from': from || null
    };
    if (pass) {
        const { iv, ciphertext } = encrypt(pass);
        set['mail.passIv'] = iv;
        set['mail.passCiphertext'] = ciphertext;
    }
    await Settings.findByIdAndUpdate(SINGLETON_ID, { $set: set }, { upsert: true, runValidators: true }).exec();
}

async function clearMailSettings() {
    await Settings.findByIdAndUpdate(SINGLETON_ID, { $set: { mail: {} } }, { upsert: true }).exec();
}

// Nothing here is a secret, so unlike LDAP this is always fully populated —
// schema defaults (frequency: 'disabled', etc.) apply even before an admin
// has ever saved anything.
async function getBackupSettings() {
    const doc = await Settings.findById(SINGLETON_ID).lean();
    const backup = (doc && doc.backup) || {};
    return {
        frequency: backup.frequency || 'disabled',
        time: backup.time || '03:00',
        dayOfWeek: Number.isInteger(backup.dayOfWeek) ? backup.dayOfWeek : 0,
        retentionCount: Number.isInteger(backup.retentionCount) ? backup.retentionCount : 7
    };
}

async function setBackupSettings({ frequency, time, dayOfWeek, retentionCount }, actorId) {
    await Settings.findByIdAndUpdate(SINGLETON_ID, {
        $set: {
            'backup.frequency': frequency,
            'backup.time': time,
            'backup.dayOfWeek': dayOfWeek,
            'backup.retentionCount': retentionCount,
            backupUpdatedBy: actorId || null
        }
    }, { upsert: true, runValidators: true }).exec();
    return getBackupSettings();
}

// The recovery envelope (the session secret sealed under an admin's passphrase) that site backups carry, see
// services/backup/recoveryEnvelope.js. null until an admin sets a passphrase.
async function getRecoveryEnvelope() {
    const doc = await Settings.findById(SINGLETON_ID).lean();
    const backup = (doc && doc.backup) || {};
    return backup.recoveryEnvelope ? { envelope: backup.recoveryEnvelope, setAt: backup.recoverySetAt || null } : null;
}

async function setRecoveryEnvelope(envelope, actorId) {
    await Settings.findByIdAndUpdate(SINGLETON_ID, {
        $set: { 'backup.recoveryEnvelope': envelope, 'backup.recoverySetAt': new Date(), backupUpdatedBy: actorId || null }
    }, { upsert: true }).exec();
}

// See services/updates/checkForUpdates.js/updateCheckScheduler.js. Always
// fully populated by the schema default, same as backup settings above.
async function getUpdateCheckSettings() {
    const doc = await Settings.findById(SINGLETON_ID).lean();
    const updateCheck = (doc && doc.updateCheck) || {};
    return {
        intervalHours: Number.isInteger(updateCheck.intervalHours) ? updateCheck.intervalHours : 12
    };
}

async function setUpdateCheckSettings({ intervalHours }) {
    await Settings.findByIdAndUpdate(SINGLETON_ID, {
        $set: { 'updateCheck.intervalHours': intervalHours }
    }, { upsert: true, runValidators: true }).exec();
    return getUpdateCheckSettings();
}

async function getTimezoneSetting() {
    const doc = await Settings.findById(SINGLETON_ID).lean();
    return (doc && doc.timezone) || null;
}

async function setTimezoneSetting(timezone) {
    await Settings.findByIdAndUpdate(SINGLETON_ID, { $set: { timezone: timezone || null } }, { upsert: true }).exec();
}

async function getAppBaseUrlSetting() {
    const doc = await Settings.findById(SINGLETON_ID).lean();
    return (doc && doc.appBaseUrl) || null;
}

async function setAppBaseUrlSetting(url) {
    await Settings.findByIdAndUpdate(SINGLETON_ID, { $set: { appBaseUrl: url || null } }, { upsert: true }).exec();
}

module.exports = {
    getTimezoneSetting, setTimezoneSetting,
    getAppBaseUrlSetting, setAppBaseUrlSetting,
    getLdapSettings, setLdapSettings, clearLdapSettings,
    getMailSettings, setMailSettings, clearMailSettings,
    getBackupSettings, setBackupSettings, getRecoveryEnvelope, setRecoveryEnvelope,
    getUpdateCheckSettings, setUpdateCheckSettings
};
