// "Restore from a backup" on a brand-new install, before anyone has signed up: the same page and endpoints that
// replace the old copy-a-file-in-and-run-a-script steps (services/backup/recoveryRestore.js does the work).
// Open to anyone ONLY while the install has no users at all, which is when the first sign-up becomes the admin
// anyway; the moment one user exists every endpoint here answers 403.
const { demoMode } = require('../config/config');
const backupService = require('../services/backup/backupService');
const recoveryRestore = require('../services/backup/recoveryRestore');
const logger = require('../utils/logger');

const SITE_CTX = { scope: 'site' };

async function openForRestore() {
    if (demoMode) return false;
    return recoveryRestore.isFreshInstall();
}

const closed = (res) => res.status(403).json({ error: 'This install is already set up. Sign in as an administrator and use Admin > Backups to restore.' });

// Route middleware, placed BEFORE the upload parser. Multer reads the whole multipart body into memory (up to 250
// MB), so a check made inside the handler runs only after an already-set-up install has buffered it, and an anonymous
// caller could tie up gigabytes with a few parallel requests. Here a closed install answers 403 without the body
// being read, and `Connection: close` ends the connection so the client can't keep sending it.
async function requireOpen(req, res, next) {
    try {
        if (await openForRestore()) return next();
    } catch (err) {
        return next(err);
    }
    res.set('Connection', 'close');
    closed(res);
}

// Only one first-run upload is held in memory at a time. A fresh install is open to anyone who can reach it, so
// parallel 250 MB uploads are refused instead of piling up; the slot is freed when the response is done or the
// connection drops.
let uploading = false;
function oneUploadAtATime(req, res, next) {
    if (uploading) {
        res.set('Connection', 'close');
        return res.status(429).json({ error: 'A backup is already being uploaded. Try again in a moment.' });
    }
    uploading = true;
    const release = () => { uploading = false; };
    res.once('finish', release);
    res.once('close', release);
    next();
}

function send(res, result) {
    if (result.status === 'error') {
        return res.status(422).json({ error: result.error, needsPassphrase: !!result.needsPassphrase, wrongPassphrase: !!result.wrongPassphrase });
    }
    res.json({ restoredCollections: result.restoredCollections, secretRestored: !!result.secretRestored });
}

// Backup files already sitting in the backups folder (a mounted NAS or USB disk, say), so they can be picked.
async function listFiles(req, res) {
    if (!(await openForRestore())) return closed(res);
    const { files } = await backupService.listBackupFiles(SITE_CTX);
    res.json({ files });
}

async function restoreUpload(req, res) {
    if (!(await openForRestore())) return closed(res);
    if (!req.file) return res.status(400).json({ error: 'Choose a backup file first' });
    const passphrase = String((req.body || {}).passphrase || '');
    logger.info('First-run restore from an uploaded file');
    send(res, await recoveryRestore.restoreSite(req.file.buffer, { passphrase }));
}

async function restoreFile(req, res) {
    if (!(await openForRestore())) return closed(res);
    const name = String((req.body || {}).name || '');
    const passphrase = String((req.body || {}).passphrase || '');
    let read;
    try {
        read = await backupService.readBackupFile(SITE_CTX, name);
    } catch (err) {
        return res.status(400).json({ error: 'That backup file could not be read' });
    }
    logger.info(`First-run restore from ${name}`);
    send(res, await recoveryRestore.restoreSite(read.buffer, { passphrase, destination: read.destination }));
}

module.exports = { openForRestore, requireOpen, oneUploadAtATime, listFiles, restoreUpload, restoreFile };
