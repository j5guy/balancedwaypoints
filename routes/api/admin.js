const express = require('express');
const router = express.Router();
const adminController = require('../../controllers/adminController');
const { requireApiAdmin } = require('../../middleware/auth');
const backupUpload = require('../../config/backupUpload');

router.use(requireApiAdmin);

router.get('/users', adminController.listUsers);
router.post('/users', adminController.createUser);
router.put('/users/:id',adminController.updateUser);
router.put('/users/:id/admin', adminController.setAdmin);
router.put('/users/:id/password', adminController.resetUserPassword);
router.post('/users/:id/reset-link', adminController.createResetLink);
router.post('/users/:id/sign-out', adminController.signOutUser);
router.delete('/users/:id', adminController.removeUser);

router.get('/settings/mail', adminController.getMailSettings);
router.put('/settings/mail', adminController.updateMailSettings);
router.delete('/settings/mail', adminController.clearMailSettings);
router.post('/settings/mail/test', adminController.testMailSettings);

router.get('/settings/ldap', adminController.getLdapSettings);
router.put('/settings/ldap', adminController.updateLdapSettings);
router.delete('/settings/ldap', adminController.resetLdapSettings);
router.post('/settings/ldap/test', adminController.testLdapSettings);

router.get('/settings/backup', adminController.getBackupSettings);
router.put('/settings/backup', adminController.updateBackupSettings);
router.post('/settings/backup/check', adminController.checkBackupDestination);
router.put('/settings/backup/recovery', adminController.setRecoveryPassphrase);

router.get('/settings/logging', adminController.getLoggingSettings);
router.put('/settings/logging', adminController.updateLoggingSettings);

router.get('/settings/metrics', adminController.getMetricsSettings);
router.put('/settings/metrics', adminController.updateMetricsSettings);
router.put('/settings/metrics/pushgateway', adminController.updatePushgatewaySettings);

router.get('/backup/runs', adminController.listBackupRuns);
router.get('/backup/files', adminController.listBackupFiles);
router.get('/backup/files/:name/download', adminController.downloadBackupFile);
router.delete('/backup/files/:name', adminController.deleteBackupFile);
router.post('/backup/run', adminController.runBackupNow);
router.post('/backup/restore-upload', backupUpload.single('file'), adminController.restoreFromUpload);
router.post('/backup/files/:name/restore', adminController.restoreFromFile);

router.get('/updates', adminController.getUpdatesStatus);
router.post('/updates/check', adminController.runUpdateCheck);
router.get('/settings/app-url', adminController.getAppUrlSettings);
router.put('/settings/app-url', adminController.updateAppUrlSettings);
router.get('/settings/timezone', adminController.getTimezoneSettings);
router.put('/settings/timezone', adminController.updateTimezoneSettings);

router.get('/settings/updates', adminController.getUpdateCheckSettings);
router.put('/settings/updates', adminController.updateUpdateCheckSettings);

module.exports = router;
