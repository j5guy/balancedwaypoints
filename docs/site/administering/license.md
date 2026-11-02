---
title: License
summary: Activate and refresh your license key and understand how checks work.
order: 135
---

# License

A self-hosted Balanced install needs a license key. A key is for **one install at a time**; please don't share it across installs.

## Activate

1. Open Balanced. With no active license every page redirects to **License**: "Enter a license key to activate this install."
2. Paste the key into **License key** and click **Activate**.
3. On success you're taken to the home page. Once a license is active, only a signed-in administrator can replace the key.

No key yet? **Don't have a key yet? Buy a Lifetime license** opens checkout; **Try the live demo first** opens the demo. An expired or revoked key shows "This license is no longer valid. Enter a license key below to keep using Balanced Waypoints, or purchase a Lifetime license."

## Admin > License

**Admin > License** shows the install's status:

| Item | Meaning |
|---|---|
| **State** | active, expired, revoked or unknown |
| **Type** | `lifetime`, or `admin` |
| **Key**, **Email on file**, **Expires** | From the licensing service |
| **Last check-in** | When the key was last checked; shows "licensing service unreachable on last attempt — showing last known status" if the last check failed |
| **Instance ID** | A random id for this install, created on first use and kept in the database |

Buttons:

- **Refresh license**: re-checks with the licensing service immediately, so a renewed or changed license is picked up without waiting for the daily check.
- **Change key**: enter another key under **License key** and click **Activate**. "Activating a new key replaces the one currently on record for this install."

## How checks work

- On activation the key is verified with the licensing service (`licensing.allthewaypoints.com`).
- The key is re-checked at startup and then **daily at 01:30** server time. If the service says the key is invalid, the install is marked revoked and sends everyone to **License**.
- If the licensing service **can't be reached**, nothing changes: Balanced keeps running on the last known status and flags the check as unreachable. Your installed software never stops because of a network outage. The same goes if something between your server and the licensing service (a firewall, proxy or web-protection page) answers instead: only an explicit "not valid" answer from the licensing service itself deactivates a key.
- Every request reads the stored status; the licensing service isn't contacted while you browse.

Your server needs outbound HTTPS to the licensing service for activation and refresh. `LICENSE_SERVER_URL` can list failover mirrors of the same service (comma separated).

## Offline licenses

An offline license is a signed token starting `AWPOFFLINE.` that is verified on the server itself, with no licensing service. To use one, set `LICENSE_OFFLINE_PUBLIC_KEY_JWK` to the public key (JWK, single-line JSON) you were given, restart, and activate the token like a normal key. Offline licenses may carry an expiry date and aren't re-checked online. Ask support for one.

## Business mode

Business mode is included with every active license. There is nothing extra to buy or activate; each person turns it on under My Account > General. See [Business mode](../business/index.md).
