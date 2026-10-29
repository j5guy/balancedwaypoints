---
title: Reverse proxy and HTTPS
summary: Put Balanced behind a proxy or let it serve HTTPS itself, and the settings that go with each.
order: 139
---

# Reverse proxy and HTTPS

Balanced serves plain HTTP on port 5570. For HTTPS you can either:

- run a reverse proxy in front of it (Traefik, Caddy, nginx and so on), or
- upload a certificate and let Balanced serve HTTPS itself ([Admin settings](admin-settings.md#tls-https)).

Guides for specific proxies are in the shared [Reverse Proxy Setup](/self-hosting/reverse-proxy/overview) section.

## What the proxy must do

- Forward to `http://<host>:5570` (or `https://` if you enabled TLS in Balanced).
- Send the standard `X-Forwarded-For` and `X-Forwarded-Proto` headers.
- If it faces the internet, **replace** (not append to) `X-Forwarded-For`, because Balanced uses the visitor's address for sign-in and sign-up limits.

Cookies work without extra settings. The session and form-protection cookies are marked **Secure** automatically whenever a request arrived over HTTPS (at Balanced or at your proxy, through `X-Forwarded-Proto`) and stay non-secure on plain HTTP.

## Settings to change

| Setting | Why |
|---|---|
| `WEB_PROTOCOL: https` | Once HTTPS is really in front, so generated links use `https` and the browser is told to upgrade insecure requests. |
| `APP_BASE_URL: https://budget.example.com` | The address people type, used for links in emails (the port 5570 is not what people use behind a proxy). Or set it under **Admin > Settings > Email link address**. |
| `TRUST_PROXY: 1` | How many proxies sit in front, so Balanced believes the right `X-Forwarded-For` entry. Blank (the default) believes the header only when the request comes from a proxy on a private network: the same host, your LAN or the Docker network. |

:::warning Don't set WEB_PROTOCOL to https if people still reach it over plain HTTP
With `WEB_PROTOCOL: https` Balanced tells browsers to upgrade every asset request to HTTPS. If you still open it at `http://host:5570`, nothing answers on HTTPS and the page loads with **no styling or scripts**. Either always use HTTPS, or leave `WEB_PROTOCOL` as `http`.
:::

## HTTPS directly from Balanced

1. **Admin > Settings > TLS / HTTPS**: upload the **Certificate (.pem)** and **Private key (.pem)** and click **Enable TLS**.
2. The server swaps to HTTPS on the same port without restarting the container; your browser is sent to the new address after a few seconds.
3. Set `WEB_PROTOCOL: https` in the compose file.

See [Persistent storage](persistent-storage.md#where-the-admin-settings-are-stored) so the choice survives updates.

## Security headers

Balanced sends a strict Content Security Policy (scripts and styles only from itself, with a per-request nonce; no framing), plus the standard headers set by Helmet, such as `X-Content-Type-Options` and `Strict-Transport-Security` on HTTPS. If your proxy sets the same headers, make sure the values agree.

## Troubleshooting

- **Form actions say "Invalid or missing CSRF token".** Cookies are being dropped: check the proxy isn't caching pages or stripping `Set-Cookie`, and that the address in the browser matches what the proxy forwards.
- **Everyone gets rate limited at once.** All visitors look like one address: the proxy's. Balanced ignores `X-Forwarded-For` from a proxy that is not on a private network (for example a proxy or CDN with a public address in front of it), so set `TRUST_PROXY` to the number of proxies, usually `1`, and make sure the proxy sends the header. Balanced logs a warning at start-up when `TRUST_PROXY` is blank.
- **The session cookie is missing its Secure flag over HTTPS.** Same cause: the proxy isn't believed, so `X-Forwarded-Proto` is ignored. Set `TRUST_PROXY` as above.
- **Large restore uploads fail.** Raise the proxy's body-size limit (restores accept up to 250 MB; bank files up to 10 MB).
- **Links in emails are wrong.** Set `APP_BASE_URL` or the admin's **Email link address**.
