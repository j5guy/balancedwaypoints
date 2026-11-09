const express = require('express');
const router = express.Router();
const authController = require('../../controllers/authController');
const setupRestoreController = require('../../controllers/setupRestoreController');
const backupUpload = require('../../config/backupUpload');
const { loginLimiter, signupLimiter, setupRestoreLimiter, forgotLimiter, resetLimiter } = require('../../middleware/rateLimit');
const { csrfTokenRoute } = require('../../middleware/csrf');
const { requireApiAuth } = require('../../middleware/auth');

router.get('/csrf-token', csrfTokenRoute);
router.post('/signup', signupLimiter, authController.signup);
// First-run restore: open only while the install has no users (controllers/setupRestoreController.js).
router.get('/setup-restore/files', setupRestoreLimiter, setupRestoreController.listFiles);
// requireOpen must stay ahead of the upload parser: multer buffers the whole body (up to 250 MB) before any handler runs.
router.post('/setup-restore/upload', setupRestoreLimiter, setupRestoreController.requireOpen, setupRestoreController.oneUploadAtATime, backupUpload.single('file'), setupRestoreController.restoreUpload);
router.post('/setup-restore/file', setupRestoreLimiter, setupRestoreController.restoreFile);
router.post('/login', loginLimiter, authController.login);
router.post('/login-ldap', loginLimiter, authController.loginLdap);
router.get('/ldap-status', authController.ldapStatus);
router.post('/forgot-password', forgotLimiter, authController.forgotPassword);
router.get('/reset-token', resetLimiter, authController.checkResetToken);
router.post('/reset-password', resetLimiter, authController.resetPassword);
router.post('/logout', authController.logout);
router.get('/me', authController.me);
router.get('/preferences', requireApiAuth, authController.getPreferences);
router.put('/preferences', requireApiAuth, authController.updatePreferences);

module.exports = router;
