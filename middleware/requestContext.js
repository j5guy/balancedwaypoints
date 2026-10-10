// Runs first on every request, ahead of the session, body parsing and every
// route. Nothing to set up for a normal install, which is all this build ever
// is. A hosted build that needs to answer some requests before anything else
// (a payment webhook that needs the raw body, a health check) replaces this one
// file; nothing else in the app needs to know.
module.exports = (req, res, next) => next();
