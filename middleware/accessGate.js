// Single swap point for gating access to the whole app. server.js only ever
// imports THIS file. In this build it lets every request through; a hosted
// deployment can replace this one file without touching anything else.
module.exports = { accessGate: (req, res, next) => next() };
