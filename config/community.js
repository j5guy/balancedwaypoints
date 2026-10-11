// The project's community links, shown in the footer and on the Help page.
// This app's Discord invite (the #balanced channel) is set here; an install can override it with DISCORD_INVITE_URL
// (set it to an empty value to hide the links). It must be a permanent invite — in Discord:
// Invite People -> Edit invite link -> Expire after: Never.
module.exports = {
    discordInviteUrl: process.env.DISCORD_INVITE_URL ?? 'https://discord.gg/4KNwdYYV'
};
