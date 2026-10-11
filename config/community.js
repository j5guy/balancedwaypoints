// The project's community links, shown in the footer, the Help page and (Balanced) the What's new page.
// This is the permanent invite Discord generates for the server's widget (Server Settings > Widget, with an
// invite channel set), so it stays valid as long as the widget stays enabled. An install can override it with
// DISCORD_INVITE_URL, or set that to an empty value to hide the links.
module.exports = {
    discordInviteUrl: process.env.DISCORD_INVITE_URL ?? 'https://discord.com/invite/gxvR722a'
};
