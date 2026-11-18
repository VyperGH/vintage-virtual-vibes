# Govee Twitch Lamp Bridge

Makes your Govee lights — floor lamp, Glide Hexagon panels, or any
combination of Govee devices — play specific **light scenes** when
someone Follows, Subs, Resubs, Gift-Subs, Cheers, or Raids on Twitch.
Every device you configure reacts to the same Twitch events, each with
its own scene choices, all at once. Optionally, viewers can also set
your light **color** themselves by redeeming a Channel Points reward
and typing in a color name or hex code.

This is a fully standalone app — it does **not** depend on Lumia Stream
or any other third-party tool. It talks to Twitch and Govee directly.

## Why it's built this way

Govee only exposes scene control (like "Sunrise" or "Fireworks", the
same scenes you see in the Govee Home app) through its separate
Developer API — most streaming tools' Govee integrations only do simple
color/brightness, not scenes. So this app connects to Twitch itself
(over EventSub, the same real-time event feed alert tools use) and
calls Govee's scene API directly when something happens:

```
                                          ┌──> Govee Cloud API → lamp
Twitch (EventSub) → this app ────────────┤
                                          └──> Govee Cloud API → hex lights
```

## Requirements

- Node.js 18 or newer (check with `node --version`)
- A Govee Developer API key (Govee Home app → Profile → Settings →
  About Us → "Apply for API Key" — you said you already have one)
- A free Twitch Developer application (a couple minutes to set up —
  steps below)
- Every light you want to react added to your Govee Home app account
  first (that's how this app finds them)

## Setup

### 1. Install dependencies

```
npm install
```

This now also installs Electron (used for the optional desktop tray app
below) so it downloads noticeably more than earlier versions of this
project did — that's expected, just give it a minute.

### 2. Register a Twitch application

1. Go to [dev.twitch.tv/console/apps](https://dev.twitch.tv/console/apps)
   and log in with your streaming account.
2. Click **Register Your Application**.
   - **Name:** anything, e.g. "My Lamp Bridge"
   - **OAuth Redirect URLs:** `http://localhost:3939/auth/callback`
     (must match exactly — no trailing slash. If you change
     `twitch.authPort` in `config.json` later, update this to match.)
   - **Category:** anything reasonable, e.g. "Application Integration"
3. Click **Create**, then open the app and click **New Secret** to
   generate a Client Secret.
4. You'll need the **Client ID** and **Client Secret** in step 3 below.
   Keep the secret private — treat it like a password.

### 3. Create your config file

```
cp config.example.json config.json
```

Open `config.json` and fill in:
- `goveeApiKey` — your Govee API key
- `twitch.clientId` / `twitch.clientSecret` — from step 2

> **Already had this set up for just the lamp?** Run
> `npm run migrate-config` instead of starting from the example file —
> it rewrites your existing `config.json` into the new multi-device
> format automatically (your lamp's scenes carry over untouched, your
> old file is kept as `config.json.bak`), then adds a blank `hexLights`
> entry for you to fill in below.

### 4. Find your lights' device IDs

```
npm run list-devices
```

Prints every device on your Govee account — the lamp, the hex lights,
anything else you've added. For each light you want to wire up, copy
its `sku` and `device` into `config.json` under `"devices"`. The
example file ships with two entries, `lamp` and `hexLights`, as a
starting point — rename, add, or delete entries as needed; the key
name is just a label you pick (used in the next step and in the logs).

### 5. List the scenes each light supports

```
npm run list-scenes -- lamp
npm run list-scenes -- hexLights
```

(`lamp` / `hexLights` here are the device keys from `config.json` —
run it once per device.) Each prints that device's dynamic scenes with
their `paramId`/`id` pair. For each Twitch event under that device's
`"scenes"` section, replace the placeholder with the scene name and
its `paramId`/`id`:

```json
"follow": { "name": "Sunrise", "paramId": 1234, "id": 5678, "revertAfterMs": 8000 }
```

`revertAfterMs` is optional — if set, that device automatically returns
to its own `idleScene` after that many milliseconds. Set it to `0` to
just leave the scene running. Leave a device's `idleScene`'s
`paramId`/`id` as `0` if you don't want auto-revert on it at all.

You don't have to configure every event on every device — e.g. you
could have the lamp react to everything but only point the hex lights
at Raids and big Cheers. A device with no scene for a given event
simply stays out of the way when that event fires; delete an event key
entirely from a device's `"scenes"` to opt it out.

> Note: a few Govee products only expose their scene library inside the
> Govee Home app and not through the public API. If `list-scenes` comes
> back empty for a device, check its model page on
> [developer.govee.com](https://developer.govee.com) for API support.

### 6. Start it

```
npm start
```

The **first time** you run this, a browser window opens asking you to
log in to Twitch and approve permissions (reading your followers,
subscribers, and bit cheers — this is your own channel's data, nothing
is posted or changed on Twitch). Approve it, then close the tab. Your
login is saved locally in `tokens.json` and silently refreshed on every
run after that — you won't see the browser step again unless you
delete `tokens.json` or revoke access.

Once connected you'll see something like:

```
Local bridge listening on http://localhost:4750 (try http://localhost:4750/test/follow)
Logged into Twitch as yourchannel.
Connected to Twitch EventSub.
EventSub session established. Subscribing to events...
  subscribed: channel.follow
  subscribed: channel.subscribe
  subscribed: channel.subscription.gift
  subscribed: channel.subscription.message
  subscribed: channel.cheer
  subscribed: channel.raid
  subscribed: channel.channel_points_custom_reward_redemption.add
```

Leave this running whenever you're live (see "Keeping it running"
below).

### 7. Test it without waiting for a real follow

```
curl http://localhost:4750/test/follow
```

(or just visit that URL in a browser). Every device with a `follow`
scene configured should react.

## Optional: let viewers set the color with Channel Points

Beyond the fixed alert scenes above, you can let viewers pick your
light's actual color by redeeming a Channel Points reward and typing
in what they want (a color name like `hotpink`, or a hex code like
`#ff6600`).

### 1. Create the reward on Twitch

In your [Twitch Creator Dashboard](https://dashboard.twitch.tv/) →
Viewer Rewards → Manage Rewards → **Add New Custom Reward**:
- Title it whatever you like (e.g. "Change Light Color") — just
  remember it exactly, you'll need to type it into `config.json`.
- Set a cost.
- Under **Settings**, check **"Require Viewer to Enter Text"** — this
  is where the color name/hex comes from. Without it, redemptions have
  no input to read and get refunded automatically (see below).

### 2. Configure it in config.json

Fill in the `channelPointColor` block:

```json
"channelPointColor": {
  "rewardTitle": "Change Light Color",
  "devices": [],
  "revertAfterMs": 0
}
```

- `rewardTitle` must match the reward's title **exactly** (case
  doesn't matter, extra spaces at the ends are ignored).
- `devices`: which device keys should change color — e.g.
  `["lamp"]` for just the lamp, or `["lamp", "hexLights"]` for both.
  Leave it as `[]` to apply to every configured device.
- `revertAfterMs`: `0` means the color sticks until the next
  redemption (or the next scene event). Set it to a number of
  milliseconds if you'd rather it fade back to that device's
  `idleScene` after a while, same as the alert scenes.

Accepted color formats: any CSS color name (`red`, `hotpink`,
`cornflowerblue`, `"hot pink"` — spacing/punctuation doesn't matter),
or hex (`#ff6600`, `ff6600`, or the 3-digit shorthand `#f60`).

### 3. Log in again

This feature needs two Twitch permissions the app didn't ask for
before (reading and managing Channel Points redemptions). If you set
this up after already running `npm start` once, delete `tokens.json`
(or just start it — it now detects the missing permissions itself and
prompts you to log in again automatically) so Twitch grants the new
scopes.

### 4. Important — recreate the reward through the app (avoids a 403)

Twitch has a restriction: only the app that *originally created* a
Custom Reward is allowed to mark its redemptions Fulfilled or
Canceled — unless you're a Twitch Partner or Affiliate. A reward you
created by hand on the dashboard (step 1 above) belongs to Twitch's
own web app, not this one, so this app's fulfill/refund calls will
fail with `HTTP 403 ... Client-Id must match`.

The light color itself still changes correctly either way — this
403 only affects the "mark it fulfilled / auto-refund" bookkeeping —
but it's worth fixing so redemptions don't pile up as "unfulfilled"
in your dashboard and so bad input actually gets refunded. Fix it
once:

1. Delete the reward you made by hand in step 1 (Creator Dashboard →
   Viewer Rewards → Manage Rewards).
2. Run:
   ```
   npm run create-reward -- 500 "Type a color name or hex code!"
   ```
   (replace `500` with whatever point cost you want, and the text in
   quotes with whatever prompt you want viewers to see — both are
   optional after the cost).

This recreates the reward through the app's own API call, so it
becomes the owner and future fulfill/refund calls succeed. If you're
already a Twitch Partner/Affiliate, you can skip this step entirely —
the restriction doesn't apply to you.

### What happens on a redemption

- Valid input → the color is applied immediately, and the redemption
  is marked **Fulfilled**.
- Text that isn't a color the app recognizes → nothing happens to your
  lights, and the redemption is automatically marked **Canceled**,
  which refunds the viewer's points. Check the terminal for a
  `Could not understand color "..."` line if this happens more than
  you'd expect.
- Redemptions of any *other* reward on your channel are left
  completely alone — this app only ever touches the one reward whose
  title matches `rewardTitle`.

## Checking for errors after a stream

Every time you run `npm start`, it writes a timestamped log file under a
`logs/` folder (created automatically) in addition to printing to the
terminal — so you don't need to have had the terminal open, or scrolled
up, to see what happened. The terminal prints the exact file path on
startup, e.g.:

```
Logging this session to /path/to/govee-twitch-lamp-bridge/logs/session-2026-08-29_19-02-11.log
```

The newest file in `logs/` is always the most recent stream. Each line is
timestamped and marked `[INFO]`, `[WARN]`, or `[ERROR]` — searching that
file for `ERROR` is the fastest way to check whether anything went wrong
overnight (a Govee call that failed, a redemption that couldn't be
fulfilled/refunded, a dropped Twitch connection, etc.). Log files older
than 30 days are deleted automatically so this folder doesn't grow
forever; `logs/` is excluded from git via `.gitignore` since it's just
runtime output, not something to back up or share.

## Desktop tray app (recommended way to run it)

This needs to be running whenever you go live, same as OBS. Rather than
opening VS Code and running `npm start` every time, there's a tray app
version that runs quietly in the background with an icon near your clock —
no terminal window, no editor.

### One-time setup

```
npm run create-shortcut
```

(Or right-click `scripts/create-shortcut.ps1` in File Explorer → **Run
with PowerShell**.) This creates a **"Govee Twitch Bridge"** shortcut on
your Desktop. Run `npm install` first if you haven't already — the
shortcut points at Electron inside `node_modules`, so it has to exist
first.

### Going live

Double-click the **Govee Twitch Bridge** shortcut on your Desktop. A
lightbulb icon appears in your system tray (near the clock, bottom-right —
click the little ⌃ arrow there if you don't see it right away). No window
opens; the first time it runs (or any time your login expires) it'll open
your browser for the same Twitch login as before.

Right-click the tray icon for:
- **Status** — Connected / Reconnecting / an error, at a glance.
- **Devices** and **Channel Points** — a reminder of what's currently
  configured, read straight from `config.json`.
- **Open Logs Folder** — jumps straight to the log file described above,
  no digging through folders.
- **Restart Bridge** — if you've just edited `config.json` and want the
  running app to pick up the change without hunting for how to stop it.
- **Quit** — stops everything cleanly before you shut down for the night.

Left-clicking the icon opens the same menu.

Testing it manually without the shortcut: `npm run tray`.

### Alternative: keep it running without a tray icon

If you'd rather not use the tray app:
- Keep a terminal window open with `npm start` running, minimized
  during your stream.
- Auto-start with your PC/stream setup: use `pm2` (`npm i -g pm2`,
  then `pm2 start src/server.js --name govee-bridge`), a Windows Task
  Scheduler entry, or a macOS/Linux launch agent.

## A couple of behavior notes

- **Multiple devices, one shared pace:** all devices share a single
  queue, because Govee's rate limit is per *account*, not per device —
  a cheer that lights up both the lamp and the hex lights sends two
  calls back to back rather than truly simultaneously (a few hundred
  ms apart at most), not two competing request storms.
- **Gift sub bombs:** when someone gifts subs, Twitch fires one
  "gift" event for the whole action plus one "subscribe" event *per
  recipient*. To stop your lights from flashing through the whole scene
  list on a 50-sub bomb, this app only reacts to the gifting event
  (`giftsub`) and ignores the individual recipient events.
- **Rate limits:** Govee's API allows roughly 30 requests/minute per
  account, shared across every device. A huge raid + sub train in the
  same minute, especially with several devices configured, could
  approach that. Events are queued and spaced out
  (`minDelayBetweenCommandsMs` in `config.json`) to help — raise that
  value if you see 429 errors in the terminal.
- **Reconnects:** if Twitch drops the connection or asks the app to
  move to a new session, it reconnects and re-subscribes automatically
  — no restart needed.

## Troubleshooting

- **"config.json is missing a real twitch.clientId"** — you still have
  the placeholder value; go back to step 2/3.
- **Browser login fails / "redirect_mismatch"** — the OAuth Redirect
  URL registered on dev.twitch.tv must exactly match
  `http://localhost:3939/auth/callback` (or whatever `authPort` you set).
- **"devices.\<key\>.sku is missing"** — that device still has a
  placeholder value; run `npm run list-devices` and fill it in, or
  delete that whole device block from `config.json` if you don't want
  it wired up (yet).
- **404 at `/test/<key>`** — no device has a real (non-placeholder)
  scene configured for that event; the response body's `skipped` list
  says why for each device.
- **Nothing happens on a real event** — check the terminal for a
  `Twitch event: ...` log line. If you don't see one, confirm the
  subscriptions all showed `subscribed:` (not `FAILED`) on startup —
  a `FAILED to subscribe` line usually means a missing scope, which
  means you need to delete `tokens.json` and log in again so the new
  scope is requested.
- **One device reacts but another doesn't** — check that device's
  `"scenes"` entry for that event isn't still a placeholder
  (`paramId`/`id` of `0`), and that its `sku`/`id` are correct.
- **Channel points redemptions don't do anything** — check
  `channelPointColor.rewardTitle` in `config.json` matches the reward's
  title on Twitch exactly, and that `channel_points_custom_reward_redemption.add`
  showed `subscribed:` (not `FAILED`) on startup — a `FAILED` there
  almost always means you need to delete `tokens.json` and log in
  again so the new scopes get granted.
- **Redemptions get auto-refunded even with what looks like a valid
  color** — make sure the reward has **"Require Viewer to Enter
  Text"** turned on in its Twitch settings; without it there's no text
  for the app to read, so every redemption gets refunded.
- **`HTTP 403 ... Client-Id must match ...` in the terminal after
  redemptions** — this means the reward was created by hand on the
  Twitch dashboard instead of through this app, and Twitch only lets
  the reward's *original creator app* mark it Fulfilled/Canceled
  (unless you're a Partner/Affiliate). Your light color still changed
  correctly — only the fulfill/refund bookkeeping failed. Fix: delete
  the old reward on the dashboard, then run `npm run create-reward --
  <cost> "prompt text"` to recreate it through the app. See "Important
  — recreate the reward through the app" above.
- **No icon appears in the tray after double-clicking the shortcut** —
  give it a few seconds (it has to log into Twitch first); if it still
  doesn't show up, check for an error dialog (it may be hidden behind
  other windows), and check the newest file in `logs/` for what happened.
  Also check the tray overflow area (the `⌃` arrow next to the clock) —
  Windows sometimes hides new tray icons there.
- **`create-shortcut` says "Can't find Electron yet at ..."** even though
  `npm install` already ran — Electron ships its actual `electron.exe` as a
  separate download that used to happen automatically during `npm install`;
  newer Electron versions don't trigger that download on their own
  anymore. This project's `package.json` now forces it itself (a
  `postinstall` script), so a fresh `npm install` should always finish with
  `node_modules\electron\dist\electron.exe` present — if you're still
  missing it, just run `npm install` again (safe to re-run any time), then
  `npm run create-shortcut`.
- **Windows SmartScreen warns about an "unrecognized app" the first time
  you run the shortcut** — expected for a small unsigned tool like this
  one; click "More info" → "Run anyway." It's just Electron, the same
  thing Discord/Slack/VS Code are built on.

## Project layout

```
config.example.json      Template — copy to config.json and fill in
src/bridge.js             Core startup logic (config, HTTP server, Twitch login, EventSub) shared by the CLI and tray app
src/govee.js               Govee Developer API v2 client (list devices/scenes, activate scenes, set color)
src/twitchAuth.js          Twitch OAuth login + token refresh (and re-login when new scopes are needed)
src/twitchApi.js           Twitch Helix client: update a redemption's status, list/create Custom Rewards
src/twitchEventSub.js      Twitch EventSub WebSocket client (subscribes, parses events, reconnects)
src/logger.js              Writes every log line to the terminal AND a timestamped file under logs/
src/sceneRunner.js         Multi-device serial queue + per-device auto-revert, shared by scenes and color-setting alike
src/parseColor.js          Turns a viewer's typed color name/hex into {r,g,b}
src/colorNames.js          The CSS/X11 named-color lookup table parseColor.js uses
src/redemptionHandler.js   Channel points redemption -> color pipeline (reward match, parse, apply, fulfill/refund)
src/server.js              CLI entrypoint for `npm start` — thin wrapper around bridge.js
electron/main.js           Tray app entrypoint for `npm run tray` — same bridge.js, a tray icon instead of a terminal
electron/assets/           Tray icon files
scripts/list-devices.js    Helper: prints your Govee devices
scripts/list-scenes.js     Helper: prints one device's scenes with their paramId/id
scripts/migrate-config.js  Helper: upgrades an old single-device config.json to the multi-device format
scripts/create-reward.js   Helper: (re)creates the Channel Points reward through this app, fixing the 403 above
scripts/create-shortcut.ps1 Helper: creates the one-click Desktop shortcut for the tray app
test/                      Throwaway tests (run them all with `npm test`; not needed to run the app)
```
