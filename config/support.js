// Where the Help page files tickets: the Answered Waypoints ticketing service
// (../answered). This app posts to it server-to-server (POST /api/tickets), so
// nothing secret lives in the browser or the self-hosted image.
// `appSlug` must match this app's slug in Answered's Admin > Apps.
module.exports = {
    email: 'support@allthewaypoints.com',
    appSlug: 'balanced',
    answeredUrl: (process.env.ANSWERED_URL || 'https://answered.allthewaypoints.com').trim().replace(/\/+$/, '')
};
