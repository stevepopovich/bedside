# Bedside

Bedside turns on both sides of an Orion Sleep bed when either sensor detects someone. Set each side’s temperature in Orion or Bedside. The latest setting sticks across nights. [Optional phone alerts](#optional-power-alerts) tell you when either side turns on or off. A Cloudflare Worker checks the bed once a minute, so the automation runs even when your phone is off.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/stevepopovich/bedside)

## Set up from your phone or computer

You need one two-zone Orion bed, a Cloudflare account and a GitHub or GitLab account. Everything runs in your own Cloudflare account. No terminal or home server is needed.

**Expected hosting cost for one bed is $0/month** on Cloudflare’s free plan. One check per minute means 1,440 scheduled checks per day, plus dashboard visits and notifications. Usage from other projects on the same account also counts toward the [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) and [Durable Objects allowances](https://developers.cloudflare.com/durable-objects/platform/pricing/).

1. **Prepare the bed.** Set your preferred temperatures in Orion, turn both sides off and leave the hub online. Create a [personal Orion API key](https://docs.orionsleep.com/api-keys) and copy it while it’s visible.
2. **Tap Deploy to Cloudflare above.** Sign in and connect your Git account. If GitHub sends you back to **Select a repository**, return to this README and tap the deploy button again. The setup form should now list your Git account.
3. **Check the privacy setting before you deploy.** Select **Create private Git repository**. Cloudflare left this unchecked in our test. Choose a project name you haven’t used before so you don’t accidentally target an existing Worker.
4. **Enter both secrets** in Cloudflare using the table below. Keep the default build and deploy commands, then tap **Deploy**.

| Cloudflare secret | What to enter |
| --- | --- |
| `ORION_API_KEY` | The key you copied from Orion. Bedside uses it to communicate with your bed. |
| `ACCESS` | A separate password you’ll use to unlock Bedside. Use a password manager to generate and save at least 16 random letters and digits. |

Keep both values out of GitHub, even in a private repository. Anyone with the app password can see occupancy and control the bed.

### Turn on automation

1. Open the new `workers.dev` link after the build succeeds. Enter your **`ACCESS` password** and tap **Unlock controls**.
2. Leave the bed empty with both sides off and the hub online. Bedside checks for fresh readings every 15 seconds during setup. Once both sensors report empty, confirm the starting temperatures. Left and right are viewed from the foot of the bed.
3. Review Orion schedules and automatic adjustments that could change your temperatures. Bedside leaves them unchanged. If you rely on Orion alarms, arrange another alarm before disabling schedules.
4. Tap **Enable automation**. An empty bed should show **Auto start ready**. Bookmark your private dashboard URL. You can now close the browser.

### First-time setup tips

- **GitHub asks for repository access.** We tested **Only select repositories** with an empty private repository. Cloudflare created a separate copy for Bedside and automatically added it to the selection. Pushes to your copy’s main branch trigger a new deployment.
- **The dashboard asks for a private access key.** Enter the password you created for `ACCESS`. Keep your Orion API key in Cloudflare. If you lost the password, replace `ACCESS` in Cloudflare and sign in again on each device. Existing push subscriptions remain active.
- **A secret is missing or Orion rejects the key.** In your Cloudflare Worker, open **Settings → Variables and Secrets**. Add or update the affected value as a **Secret**, then deploy again.
- **The new link shows a 404 or a secure connection error.** Wait a few minutes and reopen the same link. We saw this while Cloudflare was setting up the address.
- **The controls work but the bed hasn’t started automatically.** Cloudflare can take [up to 15 minutes](https://developers.cloudflare.com/workers/configuration/cron-triggers/) to start scheduled checks. After that, get into bed and look for **Bed occupied** and **Both sides on**. Allow time for the sensors to respond and the next one-minute check to run.

<img src="docs/first-run.png" alt="Confirm the two starting temperatures before enabling automation" width="280"> <img src="docs/demo.png" alt="Simulated whole-bed controls and separate temperature targets" width="280">

## How it works

| Event | Bedside's response |
| --- | --- |
| Someone gets in | Start both sides except any manually paused side. |
| Someone changes a temperature | Use the latest target set in Orion or Bedside, even while off. |
| Both sensors report empty | Start a 10-minute countdown. Cancel it if anyone returns. |
| You tap Off | Keep the bed off until it has been empty for 10 minutes and someone returns, or you tap On. |
| You tap On while the bed is empty | Preheat or cool for up to 30 minutes. Switch to normal operation on entry. |

The sensors overlap, so occupancy applies to the whole bed. Bedside’s power button controls both sides. Turn off just one side in Orion to pause that side independently. When only one side is running, **All off** stops it.

Bedside reads the requested temperature for each side and displays it in Fahrenheit. It sends power changes without rewriting temperatures. This means Orion schedules and automatic adjustments can also change the saved target. Disable those features in Orion if you want a constant temperature. Bedside waits during temporary thermal relief or unreliable sensor readings.

## Optional power alerts

Enable alerts only on the phones that should receive them. One phone can receive alerts for both sides even if nobody else sets them up.

| Device | Open your Bedside dashboard |
| --- | --- |
| Android | Open your Worker URL in **Brave** or **Chrome**. Adding a Home Screen shortcut is optional. |
| [iPhone or iPad, version 16.4 or later](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/) | In Safari, tap **Share → Add to Home Screen**. Launch Bedside from the new icon. |

1. Unlock Bedside with your `ACCESS` password and scroll below the temperatures to **Power alerts**.
2. Tap **Enable notifications**, then **Allow**. Look for the test message “Power alerts are enabled on this device.”
3. Use **Send test alert** to check that device again without changing the bed. Use **Disable** to stop alerts on that device.

<img src="docs/power-alerts.png" alt="Simulated dashboard with only the left side running and Enable notifications below the temperature controls" width="300">

**What triggers an alert?** Manual changes in either app and automatic power changes count. You might see “Left side turned off” or “Both sides turned on.” Changes detected together produce one alert. Temperature changes and the first reading after setup stay silent.

**Can I close the browser?** Yes. We received a test notification on an Android lock screen after swiping Brave away from recent apps. To check this yourself, close the browser, lock your phone and watch for the next normal power change. If you used Android’s **Force stop**, reopen the browser first.

**Missing an alert?** Try **Send test alert**. Check the site’s notification permission, the browser’s system notification settings, lock-screen visibility, battery restrictions and Do Not Disturb or Focus. If you receive duplicates, check whether you enabled alerts in two browsers on the same phone.

Bedside checks Orion once a minute. It can miss quick toggles between checks. Internet outages and phone settings can delay or prevent delivery. Cloudflare runs the bed controls independently of notifications.

**Privacy.** Power alerts can appear on your lock screen. Bedside generates its own Web Push keys and stores subscriptions in your Cloudflare account. No separate push service account is required. Locking the dashboard leaves notifications enabled. Tap **Disable** before handing a device to someone else.

## Updating an existing installation

The deploy button creates a separate copy. Updates to this public repo do not automatically reach your copy.

1. Check which repository and branch your existing Worker builds from. Review the changes here and merge them into that branch, keeping your Worker name, Durable Object binding, migrations and secrets intact.
2. Check that the build succeeds. If you deployed manually, update the checkout, run `npm ci` and deploy to the same Worker with `npx wrangler deploy --keep-vars` after verifying the account and Worker name.
3. Reload your existing dashboard URL. Check the temperatures against Orion and look for **Power alerts**. The first fresh check adopts Orion’s current targets, so set them in Orion before upgrading.

Keep only one automation running per bed. A second deployment can undo changes from the first.

## Optional developer setup

The steps below are for local testing and manual deployment. Skip them if you used the button.

### Try the simulator

Use Node.js 24 and npm. The demo runs on your computer with simulated readings. It needs no account or API key.

```sh
git clone https://github.com/stevepopovich/bedside.git
cd bedside
npm ci
npm start
```

Open [the demo](http://127.0.0.1:8743/) and try leaving both sides empty. Use **+1 min** to advance the timer.

### Deploy from the command line

1. Set both targets in Orion, turn both sides off and leave the hub online. Setup currently expects one two-zone bed on the account.
2. Create a [personal Orion key](https://docs.orionsleep.com/api-keys). With the bed empty, enter it on the [local setup page](http://127.0.0.1:8743/setup). Wait at least 15 seconds and check the sensors again. Setup uses read-only requests.
3. Check both saved temperatures. Setup writes the Orion key, configuration and a separate random app access key to `.private/secrets.json`. Keep this directory private. Never share it in a bug report.
4. Review weekly schedules, alarms, one-night overrides, timeline events and Orion Intelligence. They can conflict with Bedside. Plan for alternate alarms if disabling schedules.
5. In a second terminal in the same directory, sign in to Cloudflare and check that the Worker name in `wrangler.jsonc` is available in your account.

```sh
npx wrangler login
npx wrangler whoami
npm run ship -- --activate
```

**This command activates automatic control immediately.** The command uploads the app and the three secrets to your Cloudflare account. Open the HTTPS address Wrangler prints. You can now stop the local simulator.

Unlock the app with the **ACCESS** value from your private file. On macOS, run `Copy Bedside Access.command` to copy it. Only share it with people who should see occupancy and control the bed. The browser remembers it until you tap Lock. To revoke access, replace ACCESS with a new random key and redeploy.

### Verify and manage schedules with the local secrets file

Set `BEDSIDE_URL` to your own trusted Worker origin before running the live checks. These tools send the app access key to that address.

```sh
export BEDSIDE_URL='https://your-worker.your-subdomain.workers.dev'
node check-live.js
node schedules.js
```

The live check requires Google Chrome. It checks sign-in, reload and lock without sending power commands. Verify on the bed that both sides start on entry and stop after a sustained absence.

For a bed with two schedules and permission to manage both, `node schedules.js backup` saves a private snapshot. After checking the backup and alarms, `node schedules.js disable` disables both weekly schedules. For rollback, remove the cron trigger, turn off both sides in Orion and run `node schedules.js restore` to restore the original weekly enabled flags. The restore command leaves later temperature and phase edits intact.

## Limits

This independent project depends on [Orion’s API](https://docs.orionsleep.com/api/devices), internet access and fresh sensor data. Sensor status fields can vary by firmware. Detection and polling add delay. Uncertain readings interrupt the vacancy countdown, so the bed can stay on during an outage. Use Orion directly if readings are unavailable.

## Local tests

- `npm test` checks occupancy, timers, per-side overrides, temperature sync and alert grouping.
- `node check-setup.js` checks setup with simulated Orion responses.
- `npm run integration` runs the packaged Worker in a local Cloudflare emulator with simulated Orion and push endpoints.
- `node check-browser.js` tests the mobile layout with Chrome and a fresh demo server running.
- After `npm run integration`, run `node check-onboarding.js` to test activation, independent side states and notification controls in Chrome with simulated sensors and push permissions.
