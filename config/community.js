// The project's community links, shown in the footer and on the Help page.
// The community Discord link. It points at a redirect on the project site (allthewaypoints.com/discord) so that an
// expired or replaced invite is fixed there, not by releasing a new image. An install can override it with
// DISCORD_INVITE_URL (set it empty to hide the links). Behind the redirect, use a permanent invite — in Discord:
// Invite People -> Edit invite link -> Expire after: Never.
module.exports = {
    discordInviteUrl: process.env.DISCORD_INVITE_URL ?? 'https://allthewaypoints.com/discord'
};
