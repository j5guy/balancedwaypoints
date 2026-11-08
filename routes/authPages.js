const express = require('express');
const router = express.Router();
const { openForRestore } = require('../controllers/setupRestoreController');

router.get('/login', (req, res) => {
    if (req.session.userId) return res.redirect('/');
    res.render('auth/login', { title: 'Log in', redirect: req.query.redirect || '/', error: req.query.error || null });
});

router.get('/signup', async (req, res) => {
    if (req.session.userId) return res.redirect('/');
    res.render('auth/signup', { title: 'Sign up', canRestore: await openForRestore() });
});

// Only on an install with no users yet; otherwise it is the login page's job.
router.get('/restore', async (req, res) => {
    if (req.session.userId || !(await openForRestore())) return res.redirect('/auth/login');
    res.render('auth/restore', { title: 'Restore from a backup' });
});

router.get('/forgot-password', (req, res) => {
    if (req.session.userId) return res.redirect('/');
    res.render('auth/forgot', { title: 'Forgot password' });
});

router.get('/reset-password', (req, res) => {
    if (req.session.userId) return res.redirect('/');
    res.render('auth/reset', { title: 'Choose a new password' });
});

module.exports = router;
