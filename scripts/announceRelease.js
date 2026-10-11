// Posts a "new version is out" message to a Discord channel. Run by the CI
// workflow (.gitea/workflows/prod.yml) after a NEW release has been published
// and its image pushed; safe to run by hand to preview what it would say:
//   DISCORD_WEBHOOK_URL=https://discord.com/api/webhooks/... node scripts/announceRelease.js
//   node scripts/announceRelease.js --dry-run
//
// The text comes from config/whatsNew.js (the same plain-language highlights
// shown on /whats-new), for the version in package.json. No highlights for that
// version -> a plain "vX is out" with the link. Never fails the deploy: any
// problem is logged and the script still exits 0.
const { version } = require('../package.json');

const NAME = 'Balanced Waypoints';
const LINK = 'https://allthewaypoints.com/products/balancedwaypoints/updates';
const MAX_BULLETS = 8;

const clip = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

function build() {
    const entry = require('../config/whatsNew').find((r) => r.version === `v${version}`);
    const bullets = entry ? entry.highlights.slice(0, MAX_BULLETS).map((h) => `• ${h}`) : [];
    return {
        username: `${NAME} releases`,
        allowed_mentions: { parse: [] },
        embeds: [{
            title: `${NAME} v${version} is out`,
            url: LINK,
            description: clip(bullets.length ? bullets.join('\n') : 'A new version is available.', 3800),
            color: 0x0d9488,
            fields: [
                { name: 'Update', value: '`docker compose pull && docker compose up -d`' },
                { name: 'Full notes', value: LINK }
            ],
            timestamp: new Date().toISOString()
        }]
    };
}

// Posts the payload. If the webhook belongs to a FORUM channel Discord refuses a post
// that names no thread, so retry once as a new thread titled with the version — that way
// the same secret works whether the channel is a text channel, an announcement channel or
// a forum.
async function send(url, payload) {
    const post = (body) => fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10000)
    });
    let res = await post(payload);
    if (res.status === 400 && /thread_name|thread_id/i.test(await res.clone().text().catch(() => ''))) {
        res = await post({ ...payload, thread_name: `${NAME} v${version}` });
    }
    return res;
}

async function main() {
    const payload = build();
    if (process.argv.includes('--dry-run')) return console.log(JSON.stringify(payload, null, 2));
    const url = process.env.DISCORD_WEBHOOK_URL;
    if (!url) return console.log('DISCORD_WEBHOOK_URL is not set — skipping the Discord announcement.');
    const res = await send(url, payload);
    console.log(res.ok ? `Announced v${version} on Discord.` : `Discord answered ${res.status} — announcement not posted.`);
}

main().catch((err) => console.log(`Discord announcement failed: ${err.message}`));
