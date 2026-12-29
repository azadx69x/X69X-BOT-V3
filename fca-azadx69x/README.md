<div align="center">

<img src="./assets/banner.jpg" alt="fca-azadx69x banner" width="100%" />

# ⚡ fca-azadx69x

### Advanced Unofficial Facebook Chat API for Node.js

**Made by @azadx69x**

[![Version](https://img.shields.io/badge/version-5.0.0-6C63FF?style=for-the-badge)](./package.json)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D20.0.0-339933?style=for-the-badge&logo=node.js&logoColor=white)](https://nodejs.org/)
[![License](https://img.shields.io/badge/license-MIT-00A67E?style=for-the-badge)](./LICENSE)
[![Modules](https://img.shields.io/badge/src%20modules-88-0EA5E9?style=for-the-badge)](#complete-api-catalog-88-modules)
[![Transport](https://img.shields.io/badge/transport-HTTP%20%2B%20MQTT%20%2B%20LS-1877F2?style=for-the-badge)](#architecture-overview)
[![Auto-Patcher](https://img.shields.io/badge/protocol-Self--Healing-FF6B35?style=for-the-badge)](#self-healing-meta-protocol-auto-patcher)
[![E2EE](https://img.shields.io/badge/E2EE-Signal%20X3DH%20%2B%20Noise__XX-8B5CF6?style=for-the-badge)](#native-e2ee-engine-signal--noise-core)
[![AI Themes](https://img.shields.io/badge/Meta%20AI-Themes%20%2B%20Effects-EC4899?style=for-the-badge)](#whats-new--major-fca-updates)
[![FB Social Actions](https://img.shields.io/badge/FB%20Posts%20%2B%20Reactions-AVAILABLE-8B5CF6?style=for-the-badge)](#facebook-posts-comments-reactions)

> **A full-featured, session-based Facebook Messenger automation engine featuring a Self-Healing Meta Protocol Auto-Patcher, a built-in pure-Node Signal/Noise E2EE cryptographic core, Meta AI Theme generation (`metaTheme` + LightSpeed apply), Messenger Power-Up & Self-Contained Avatar Effects, Facebook Posts/Comments/Reactions, Music Stickers, LightSpeed Polls, Unified Location Sharing, HD Avatars & Cover Photos, Dual MQTT Listeners, Checkpoint Protection, and 88 modular `src/` actions.**

[🔥 What's New](#whats-new--major-fca-updates) •
[✨ Key Features](#key-features) •
[🏗️ Architecture](#architecture-overview) •
[🚀 Quick Start](#quick-start) •
[🎆 Effects](#message-effects--avatar-effects) •
[💬 Posts & Reactions](#facebook-posts-comments-reactions) •
[🎵 Music Stickers](#music-stickers-apimusticker) •
[🎨 AI Themes & Colors](#meta-ai-themes--thread-colors) •
[📊 Polls & Location](#polls--location-sharing) •
[👤 HD Avatars & Covers](#hd-avatars-cover-photos--mentions) •
[🔄 Auto-Patcher](#self-healing-meta-protocol-auto-patcher) •
[🔐 E2EE Engine](#native-e2ee-engine-signal--noise-core) •
[📚 All 88 Modules](#complete-api-catalog-88-modules) •
[🛡️ Safety](#checkpoints--account-safety) •
[❓ Troubleshooting](#troubleshooting)

</div>

---

<a id="project-snapshot"></a>
## 📋 Project Snapshot

| 🔖 Field | 📝 Details |
| --- | --- |
| **📦 Package Name** | `fca-azadx69x` |
| **🏷️ Version** | `5.0.0` |
| **👤 Author** | **Made by @azadx69x** |
| **🟢 Node.js Requirement** | `>= 20.0.0` *(Node 22.x LTS recommended)* |
| **🔌 Login Input** | Facebook `appState` / `account.txt` *(no `.env` required)* |
| **🧩 Built-in Modules** | **`88`** API modules in `src/` + `6` core runtime engines + `6` E2EE modules |
| **🎞️ Bundled Assets** | Self-contained animated avatar effect GIFs (`love`, `anger`, `laugh`, `cry`) |
| **🎨 Built-in Themes** | **`83`** Messenger theme presets in `threadColors` + live **Meta AI Theme** generation |
| **🌐 Transports** | HTTPS GraphQL / `graphqlbatch`, WebSocket MQTT, LightSpeed (`/ls_req`) |
| **🛡️ Hardening** | Pinned Chrome 159 / Edge 159 fingerprints, GREASE `sec-ch-ua`, checkpoint guard |
| **📜 License** | MIT — keep copyright & license notice when redistributing |
| **⚠️ Disclaimer** | Unofficial library; **not** affiliated with Meta / Facebook |

---

<a id="whats-new--major-fca-updates"></a>
## 🔥 What's New — Major FCA Updates

Everything recently added, upgraded, and hardened inside `fca-azadx69x`:

| Feature / Module | Status | What Was Added / Improved |
| --- | :---: | --- |
| **💬 FB Posts, Comments & Reactions** | `UPDATED` | Added a dedicated guide for `createPost`, `createCommentPost`, `setPostReaction`, `setMessageReaction`, and `setStoryReaction`: post URLs/IDs, comment replies, attachments/mentions, reaction names, Promise + callback usage, and the recent **pfbid feedback-ID / feedback-target fixes**. |
| **🎨 `api.metaTheme`** | `NEW` | **Meta AI Theme Generator** that creates custom Messenger chat themes from text prompts. Returns `themeId`, `name`, `description`, `backgroundImage`, and `iconImage`, with clear GraphQL error messages. |
| **🌈 `api.changeThreadColor`** | `UPGRADED` | Switched primary theme apply to **LightSpeed MQTT `/ls_req`** with GraphQL fallback. Added **`{ ai: true }`** support for applying AI-generated themes. Accepts **83** built-in theme names via `threadColors` and returns readable Meta errors instead of `"FCA CustomError"`. |
| **✨ `api.sendEffect`** | `NEW` | Sends native Messenger **power-up / message effects** over LightSpeed MQTT (`love`, `gift_wrap`, `celebration`, `fire` — by name or ID `1–4`), supporting plain text, object form, and `replyToMessageID`. |
| **😭 `api.sendAvatarEffect`** | `NEW` | Sends **100% self-contained animated avatar effect GIFs** bundled right inside `assets/avatar-effects/` (`love`, `anger`/`angry`, `laugh`/`haha`, `cry`/`sad` — IDs `1000–1003`) with zero external server dependency, hardened stream uploads, and reply-to-message support. |
| **🎵 `api.musicSticker`** | `NEW` | Full **Music Sticker** subsystem: catalog search (`musicSticker.search`), audio preview stream helper (`fetchAudio`), incoming delta parser (`parse`), persistent local card store (`music_stickers.json`, up to 200 cards), and native LightSpeed sticker sending (`CONTENT_TYPE = 3046`). |
| **📊 `api.createPoll`** | `NEW / UPGRADED` | **LightSpeed MQTT `/ls_req` poll creation** supporting both array (`["Yes", "No"]`) and pre-selected object (`{ "Yes": true, "No": false }`) option formats, plus safe big-ID handling. |
| **📍 `api.sendLocation`** | `NEW / UPGRADED` | Unified **location sharing module** supporting static/current pins and community-captured `live` flag over LightSpeed MQTT with automatic legacy HTTP fallback (`forceHttp`). Supports both positional and object call styles + replies. |
| **🖼️ `api.getAvatarUser` & `api.getUserInfo`** | `UPGRADED` | Authenticated **HD avatar resolution** (default `[2048, 2048]`, `scale: 2` GraphQL path) and optional **`{ cover: true }` cover photo** extraction in `getUserInfo`, all routed safely through pinned session cookies and `defaultFuncs`. |
| **🏷️ Global Mentions Fix** | `FIXED` | Fixed styled/Unicode mention tag alignment and UTF-16 offset calculation across message sending and event replies. |
| **🎭 `api.threadColors`** | `EXPANDED` | Built-in map of **83 Messenger theme names → theme IDs** (e.g. `MessengerBlue`, `Viking`, `GoldenPoppy`, `RadicalRed`, `Shocking`, `Pumpkin`, `DeepSkyBlue`, and more). |
| **🔄 `api.protocol` Auto-Patcher** | `HARDENED` | Dynamic `resolveDocId()` and `resolveLsVersionId()` now wired through **all** LightSpeed MQTT modules including `changeThreadColor`, `metaTheme`, `sendMessageMqtt`, `editMessage`, `pinMessage`, `setMessageReactionMqtt`, `shareContact`, `shareLink`, and `changeBlockedStatusMqtt`. |
| **📦 Restored & Complete `src/`** | `88/88` | Full suite of 88 modular API files intact and auto-loaded onto `api` without missing helpers or silent breakage. |

---

<a id="key-features"></a>
## ✨ Key Features

| Icon | Feature | Why It Matters |
| :---: | --- | --- |
| 🔄 | **Self-Healing Meta Protocol Auto-Patcher** | Automatically harvests fresh `__rev`, `__hs`, `__hsi`, `__spin_*`, `lsd`, Relay query IDs, `__relay_internal__pv__*` flags, and LightSpeed `version_id`s from HTML & Meta CDN JS bundles, with single-flight cooldowns and 1-time transparent retry on drift errors. |
| 🔐 | **Native E2EE Engine (`api.e2ee`)** | Zero-dependency Node `crypto` core implementing **X25519 + Ed25519 + HKDF-SHA256 + AES-256-GCM**, **X3DH**, **Double Ratchet**, **`Noise_XX_25519_AESGCM_SHA256`**, 60-digit safety numbers, and an encrypted-at-rest keystore. |
| 🎨 | **Meta AI Themes + 83 Built-in Themes** | Generate custom AI chat themes from text prompts (`api.metaTheme`) and apply both AI and built-in themes via LightSpeed MQTT (`api.changeThreadColor`). |
| 🎆 | **Power-Up & Avatar Effects** | Send animated Messenger effects (`love`, `gift_wrap`, `celebration`, `fire`) and 4 self-contained animated avatar effect GIFs (`love`, `anger`, `laugh`, `cry`) with replies and zero external server reliance. |
| 💬 | **Facebook Posts, Comments & Reactions** | Create timeline/group posts, comment or reply with text/media/mentions, react to posts and Messenger messages, and react to stories through the authenticated FCA session. |
| 🎵 | **Music Stickers** | Search music catalogs, preview audio streams, capture/list/reuse incoming Messenger music stickers (`music_stickers.json`), and send native music cards. |
| 📊 | **LightSpeed Polls & Location Pins** | Create group polls cleanly with arrays or objects, and send current/static/live location pins via MQTT with HTTP fallback. |
| 🎭 | **Fingerprint Consistency** | Pins one consistent browser fingerprint (`Chrome 159` / `Edge 159` + matching GREASE `sec-ch-ua`) per account across HTTP, token refresh, and MQTT WebSocket. |
| 📡 | **Dual MQTT Real-Time Listeners** | Ships with both `listenMqtt` and fallback `listenMqttPro` for resilient event streaming, automatic failover, and clean shutdown via `stopListenMqtt`. |
| 🛡️ | **Checkpoint & Suspension Guard** | Detects fatal vs. non-fatal checkpoints, logs sanitized status, throttles retry attempts with exponential backoff, and protects cookies from accidental wiping. |
| 🧠 | **Protected API Namespaces** | Locks critical methods (`setOptions`, `getAppState`, `logout`, `clearSession`, `isSuspended`, `getContext`, `throttle`, `checkpoint`, `protocol`, `e2ee`, `addFunctions`) so plugins cannot overwrite them. |
| 💾 | **Atomic Runtime Storage** | Writes session/manifest/music-sticker/keystore files atomically (`tmp` → `rename`, mode `0600`) via `storage.js` to prevent corruption during sudden crashes. |
| 🧩 | **Complete Messenger Coverage** | 88 modular `src/` actions covering messaging, effects, music, AI themes, polls, locations, HD avatars/covers, group management, threads, contacts, stickers, profile customization, stories, comments, posts, and HTTP helpers. |

---

<a id="architecture-overview"></a>
## 🏗️ Architecture Overview

```text
┌────────────────────────────────────────────────────────────────────────────┐
│                        Your Bot (e.g. X69X-BOT-V3)                         │
│                    config.json  +  account.txt (appState)                  │
└────────────────────────────────────┬───────────────────────────────────────┘
                                     │
                                     ▼
┌────────────────────────────────────────────────────────────────────────────┐
│                        fca-azadx69x/index.js (v3.0.0)                      │
│  ┌──────────────┐  ┌────────────────┐  ┌───────────────┐  ┌─────────────┐  │
│  │  login /     │  │  api.protocol  │  │   api.e2ee    │  │ api.check-  │  │
│  │  buildAPI    │  │  Auto-Patcher  │  │ Signal/Noise  │  │   point     │  │
│  └──────┬───────┘  └───────┬────────┘  └───────┬───────┘  └──────┬──────┘  │
└─────────┼──────────────────┼───────────────────┼─────────────────┼─────────┘
          │                  │                   │                 │
          ▼                  ▼                   ▼                 ▼
┌────────────────────────────────────────────────────────────────────────────┐
│             utils.js  (makeDefaults + parseAndCheckLogin)                  │
│   • patchForm(): auto-swaps query IDs, queries batch JSON, __rev, lsd, flags  │
│   • drift auto-heal: 1357004 / PersistedQueryNotFound → 1 safe retry       │
│   • antiSuspension.js: pinned UA, GREASE sec-ch-ua, rate throttle          │
└───────────────────┬────────────────────────────────────┬───────────────────┘
                    │                                    │
                    ▼                                    ▼
      ┌──────────────────────────┐         ┌──────────────────────────┐
      │   HTTPS / GraphQL API    │         │  MQTT / LightSpeed WS    │
      │  /api/graphql/           │         │  listenMqtt / Pro        │
      │  /api/graphqlbatch/      │         │  /ls_req:                │
      │  • metaTheme (AI gen)    │         │  • sendMessageMqtt       │
      │  • getAvatarUser (HD)    │         │  • sendEffect (1–4)      │
      │  • getUserInfo (+cover)  │         │  • sendAvatarEffect      │
      │  • upload.php (GIFs)     │         │  • musicSticker (3046)   │
      └──────────────────────────┘         │  • createPoll            │
                                           │  • sendLocation          │
                                           │  • changeThreadColor     │
                                           │    (43 + AI 1013→43)     │
                                           └──────────────────────────┘
```

---

## 📁 Folder Structure

```text
fca-azadx69x/
├── 📄 index.js                  # Login flow, buildAPI(), protected namespaces & exports
├── 📄 utils.js                  # HTTP pipeline, makeDefaults(), parseAndCheckLogin()
├── 📄 antiSuspension.js         # Pinned browser fingerprints & rate-limiting guard
├── 📄 checkpoint.js             # Checkpoint detection, state store & warning mutation
├── 📄 session.js                # Session helpers & cookie persistence utilities
├── 📄 storage.js                # Atomic 0600 JSON state file storage
├── 📄 protocolPatcher.js        # Self-Healing Meta Protocol Auto-Patcher engine
├── 📁 assets/
│   └── 📁 avatar-effects/       # Self-contained animated avatar effect GIFs
│       ├── anger.gif            # ID 1001 — AVATAR_ANGRY
│       ├── cry.gif              # ID 1003 — AVATAR_CRY
│       ├── laugh.gif            # ID 1002 — AVATAR_LAUGH
│       └── love.gif             # ID 1000 — AVATAR_LOVE
├── 📁 e2ee/                     # Native E2EE Engine (zero external dependencies)
│   ├── crypto.js                # X25519, Ed25519, HKDF, HMAC, AES-256-GCM, safety numbers
│   ├── keystore.js              # AES-256-GCM encrypted-at-rest device keystore
│   ├── x3dh.js                  # Signal X3DH asynchronous key agreement
│   ├── doubleRatchet.js         # Signal Double Ratchet (out-of-order + replay protection)
│   ├── noise.js                 # Noise_XX_25519_AESGCM_SHA256 transport handshake
│   └── index.js                 # Unified E2EEEngine exposed on api.e2ee
├── 📁 src/                      # 88 modular Messenger & Facebook API methods
├── 📄 package.json              # v3.0.0 manifest & dependencies
├── 📄 LICENSE                   # MIT License
└── 📄 README.md                 # Complete documentation (you are here!)
```

---

## 📦 Requirements & Installation

### System Requirements

| Requirement | Minimum | Recommended |
| --- | --- | --- |
| **Node.js** | `>= 20.0.0` | `22.x LTS` |
| **Login Session** | Valid `appState` JSON array | Fresh export saved in `account.txt` |
| **Network** | Stable HTTPS + WSS access to Meta endpoints | Consistent residential/static egress IP |
| **Disk** | Writable working directory | Persistent storage for manifest & state files |
| **Environment Vars** | **None required** | Works directly with `config.json` + `account.txt` |

### Install

From your parent bot directory:

```bash
npm install
```

Require the package directly:

```js
const {
  login,
  checkpoint,
  session,
  storage,
  protocolPatcher,
  e2ee,
} = require("./fca-azadx69x");
```

---

<a id="quick-start"></a>
## 🚀 Quick Start

```js
"use strict";

const fs = require("fs");
const { login } = require("./fca-azadx69x");

const appState = JSON.parse(fs.readFileSync("./account.txt", "utf8"));

login(
  { appState },
  {
    listenEvents: true,
    autoMarkRead: false,
    autoReconnect: true,
    autoHealProtocol: true,
    selfListen: false,
    online: true,
    userAgent: null,
  },
  (err, api) => {
    if (err) {
      console.error("❌ Login failed:", err);
      return;
    }

    console.log("✅ Logged in as:", api.getCurrentUserID());
    console.log("🔄 Protocol Patcher:", api.protocol.getStatus());

    api.listenMqtt(async (listenErr, event) => {
      if (listenErr) {
        console.error("⚠️ Listener error:", listenErr);
        return;
      }

      if (event.type !== "message" || !event.body) return;

      if (event.body === "!ping") {
        api.sendEffect({ effect: "celebration", body: "🏓 Pong! fca-azadx69x v3.0.0" }, event.threadID, event.messageID);
      }
    });
  }
);
```

---

## ⚙️ Login Options

| Option | Default | Type | Description |
| --- | :---: | :---: | --- |
| `listenEvents` | `false` | `boolean` | Receive group/thread events (join, leave, title, admin, etc.) |
| `selfListen` | `false` | `boolean` | Receive messages sent by the bot's own account |
| `selfListenEvent` | `false` | `boolean` | Receive event notifications triggered by the bot itself |
| `autoMarkDelivery` | `true` | `boolean` | Automatically mark incoming messages as delivered |
| `autoMarkRead` | `false` | `boolean` | Automatically mark incoming messages as read |
| `autoReconnect` | `true` | `boolean` | Automatically reconnect MQTT on temporary network drops |
| `autoHealProtocol` | `true` | `boolean` | Enable automatic Meta protocol drift detection & 1-time retry |
| `online` | `true` | `boolean` | Report account presence as online |
| `forceLogin` | `false` | `boolean` | Proceed past soft interstitial prompts when safe |
| `pauseLog` | `false` | `boolean` | Silence verbose FCA console output |
| `userAgent` | `null` | `string \| null` | Keep `null` to let `antiSuspension` pin one consistent UA |
| `randomUserAgent` | `false` | `boolean` | Keep `false` to prevent fingerprint switching mid-session |
| `proxy` | `undefined` | `string` | Optional HTTP/HTTPS/SOCKS proxy URL |
| `pageID` | `undefined` | `string` | Optional Facebook Page ID context |

> 💡 **Tip:** Always pass `userAgent: null` and `randomUserAgent: false` in production so HTTP, token refresh, and MQTT stay locked to the exact same browser fingerprint.

---

<a id="message-effects--avatar-effects"></a>
## 🎆 Message Effects & Avatar Effects

`fca-azadx69x` ships **two effect APIs** — native Messenger **power-up message effects** and **self-contained animated avatar effects**:

### 1. Native Power-Up Effects — `api.sendEffect`

Requires an active MQTT connection (`listenMqtt` running). Dispatches LightSpeed message power-ups:

| Effect Name | ID | Messenger Style |
| --- | :---: | --- |
| `love` | `1` | `LOVE` ❤️ (floating hearts) |
| `gift_wrap` | `2` | `GIFT_WRAP` 🎁 (tap-to-open wrapped box) |
| `celebration` | `3` | `CELEBRATION` 🎉 (confetti burst) |
| `fire` | `4` | `FIRE` 🔥 (blazing flame effect) |

```js
// Object style (with reply)
await api.sendEffect(
  { effect: "fire", body: "That was awesome!", replyToMessageID: event.messageID },
  event.threadID
);

// Object style with reply ID as 3rd argument
await api.sendEffect(
  { effect: "celebration", body: "Happy Birthday!" },
  event.threadID,
  event.messageID
);

// Positional style: sendEffect(effect, body, threadID, replyIDOrCallback?)
await api.sendEffect("love", "Thank you!", event.threadID, event.messageID);

// By numeric ID (1=love, 2=gift_wrap, 3=celebration, 4=fire)
await api.sendEffect(2, "Open this!", event.threadID);
```

### 2. Self-Contained Animated Avatar Effects — `api.sendAvatarEffect`

Bundles animated GIFs right inside `fca-azadx69x/assets/avatar-effects/` — **zero third-party servers, zero external URLs**. Uploads cleanly through `https://upload.facebook.com/ajax/mercury/upload.php` and dispatches via LightSpeed MQTT with full reply support:

| Name / Aliases | ID | Bundled File | Internal Tag |
| --- | :---: | --- | --- |
| `love`, `avatar_love` | `1000` | `assets/avatar-effects/love.gif` | `AVATAR_LOVE` |
| `anger`, `angry`, `avatar_anger`, `avatar_angry` | `1001` | `assets/avatar-effects/anger.gif` | `AVATAR_ANGRY` |
| `laugh`, `haha`, `avatar_laugh` | `1002` | `assets/avatar-effects/laugh.gif` | `AVATAR_LAUGH` |
| `cry`, `sad`, `avatar_cry` | `1003` | `assets/avatar-effects/cry.gif` | `AVATAR_CRY` |

```js
// Clean object style with reply
await api.sendAvatarEffect(
  { body: "Wait what happened?!", effect: "cry" },
  event.threadID,
  event.messageID
);

// Anger / Laugh / Love
await api.sendAvatarEffect(
  { body: "Use the bot prefix properly!", effect: "anger" },
  event.threadID,
  event.messageID
);

await api.sendAvatarEffect(
  { body: "LMAO good one!", effect: "laugh" },
  event.threadID
);

// By ID (1000–1003)
await api.sendAvatarEffect(
  { body: "Much love!", effect: 1000 },
  event.threadID
);
```

---

<a id="facebook-posts-comments-reactions"></a>
## 💬 Facebook Posts, Comments & Reactions

Facebook social actions use the same authenticated session and GraphQL request pipeline as the rest of `fca-azadx69x`. They support **Promise-based usage**, with callback forms for existing bots, and accept a full Facebook post URL or a post ID where applicable.

### API at a Glance

| API | Purpose | Typical Input / Result |
| --- | --- | --- |
| `api.createPost(msg, callback?)` | Create a profile/timeline or group post | String or message object → post URL |
| `api.createCommentPost(msg, postID, callback?, replyCommentID?)` | Comment on a post or reply to a comment | Text/object + post URL/ID → `{ id, url, count }` |
| `api.setPostReaction(postID, type?, callback?)` | React to a Facebook post | Post URL/ID + reaction name → normalized reaction result |
| `api.setMessageReaction(reaction, messageID, callback?)` | React to a Messenger message over HTTP | Emoji/reaction string; `""` removes a reaction |
| `api.setMessageReactionMqtt(reaction, messageID, threadID, callback?)` | React to a message through LightSpeed MQTT | Requires an active MQTT listener |
| `api.setStoryReaction(storyID, react?, callback?)` | React to a Facebook story | Story ID + numeric reaction (`1–7`) |

### Create a Post

A plain string creates a simple timeline post. Use the object form for a group, attachments, a link, audience settings, or mentions:

```js
// Simple post — resolves to the new post URL
const postURL = await api.createPost("Hello from fca-azadx69x! 👋");

// Group post with a message object
const groupPostURL = await api.createPost({
  body: "Hello everyone! 🎉",
  groupID: "123456789012345",
});

// Callback style is also supported
api.createPost("A callback-style post", (err, url) => {
  if (err) return console.error(err);
  console.log("Post URL:", url);
});
```

For `createPost`, use `attachment` for a single readable stream or an array of streams. Mentions use `{ tag, id }`, and the tag must occur in `body` (with an optional `fromIndex` when needed).

### Comment or Reply to a Comment

Pass the post URL/ID as the second argument. The optional fourth argument is the parent comment ID for a reply:

```js
// Create a comment
const comment = await api.createCommentPost(
  "Nice post! 🔥",
  postURL
);
console.log("Comment ID:", comment.id);

// Reply to that comment
const reply = await api.createCommentPost(
  "Thanks for sharing! 🙌",
  postURL,
  undefined,
  comment.id
);

// Callback style
api.createCommentPost("Hello from the callback API!", postURL, (err, result) => {
  if (err) return console.error(err);
  console.log(result);
});
```

The comment message object also supports:

| Property | Purpose |
| --- | --- |
| `body` | Comment text (a plain string is also accepted) |
| `attachments` / `attachment` | One or more readable streams to upload with the comment |
| `mentions` | Mention objects containing `tag`, `id`, and optional `fromIndex` |
| `sticker` | A Facebook sticker/media ID |
| `url` | An external link to attach to the comment |

### React to a Facebook Post

Omitting the reaction defaults to **like**. Names and common emoji aliases are normalized by the library:

```js
await api.setPostReaction(postURL);          // like
await api.setPostReaction(postURL, "love");  // love
await api.setPostReaction(postURL, "care");  // care
await api.setPostReaction(postURL, "unlike");// remove reaction

// A raw post ID can be used in place of postURL
api.setPostReaction(postURL, "haha", (err, result) => {
  if (err) return console.error(err);
  console.log(result);
});
```

| Reaction | Accepted names / aliases |
| --- | --- |
| `unlike` | `none`, `undo`, `unreact`, `0` |
| `like` | `👍`, `👍🏻`, legacy `1` |
| `love` / `heart` | `❤️`, `❤`, `💖`, legacy `2` / `16` |
| `care` | `🤗`, `🤗🏻`, `support` |
| `haha` | `😆`, `😂`, legacy `4` |
| `wow` | `😮`, legacy `3` |
| `sad` | `😢`, `sorry`, legacy `7` |
| `angry` | `😡`, `anger`, legacy `8` |

Current opaque reaction IDs and the legacy numeric values used by older callers are also normalized. Use `setPostReaction` for **Facebook feed posts**, not for a Messenger message ID.

### Messenger Message & Story Reactions

```js
// Messenger message reaction over HTTP
await api.setMessageReaction("❤️", event.messageID);
await api.setMessageReaction("", event.messageID); // remove reaction

// LightSpeed MQTT reaction — listenMqtt must already be active
api.setMessageReactionMqtt("👍", event.messageID, event.threadID);

// Story reactions: 1=👍, 2=❤️, 3=🤗, 4=😆, 5=😮, 6=😢, 7=😡
const storyID = "123456789012345"; // replace with your story ID
await api.setStoryReaction(storyID, 2);
await api.setStoryReaction(storyID); // defaults to like
```

### Optional X69X-BOT-V3 Integration

The parent bot's existing commands call these FCA methods, so you can use them directly from Messenger:

| Command | Usage |
| --- | --- |
| `fbcmt` | `{prefix}fbcmt <post URL or ID> <comment text>` |
| `fbreact` | `{prefix}fbreact <post URL or ID> [reaction]` |

`fbreact` defaults to `like`; use any reaction name from the table above.

### Recent Compatibility Fixes

| Area | What the current implementation includes |
| --- | --- |
| **Comment feedback IDs** | `createCommentPost` resolves the post's current **pfbid feedback ID** instead of relying on the obsolete numeric `feedback:<postID>` form. It also caches resolved IDs and supports owner/group context. |
| **Post / group context** | Post helpers understand full `facebook.com` URLs, raw IDs, opaque `pfbid` values, permalinks, and group permalink context. |
| **Post reaction targets** | `setPostReaction` uses the ordinary-post feedback target correctly and the compound `groupID_postID` target for group posts, with dynamic Relay document IDs and required mutation fields. |
| **Responses & errors** | Comment/reaction responses are normalized, split GraphQL data chunks are handled, and Promise/callback callers receive readable Facebook errors. |

> ℹ️ **Use a valid Facebook session and respect account permissions and rate limits.** Facebook can change GraphQL fields or availability by account, post type, and region; use a full post URL when a bare numeric ID cannot be resolved.

---

<a id="music-stickers-apimusticker"></a>
## 🎵 Music Stickers (`api.musicSticker`)

A full Messenger **Music Sticker** engine (`MUSIC_STICKER_CONTENT_TYPE = 3046`) with catalog search, audio preview fetching, incoming sticker parsing, and persistent local capture storage (`music_stickers.json`, up to `200` captured cards):

### Available Methods

| Method | Purpose |
| --- | --- |
| `api.musicSticker(threadID, songOrQuery, opts?, cb?)` | Send a music sticker directly to a thread |
| `api.musicSticker.send(...)` | Alias of `api.musicSticker(...)` |
| `api.musicSticker.search(query, opts?, cb?)` | Search the music catalog for tracks |
| `api.musicSticker.list()` | List all locally captured music sticker cards |
| `api.musicSticker.find(query)` | Search captured cards inside `music_stickers.json` |
| `api.musicSticker.capture(card)` | Save a captured music sticker card atomically |
| `api.musicSticker.parse(rawDelta, formattedMsg?)` | Parse an incoming message delta to detect music stickers |

### Usage Example

```js
// Search for tracks
const tracks = await api.musicSticker.search("Believer Imagine Dragons");
console.log(tracks);

// Send a music sticker directly by query or track object
await api.musicSticker(event.threadID, "Blinding Lights");

// Inspect captured music stickers saved locally
const saved = api.musicSticker.list();
console.log(`Saved music cards: ${saved.length}`);

// Parse an incoming MQTT message for music sticker metadata
const parsed = api.musicSticker.parse(rawDelta, event);
if (parsed.isMusicSticker) {
  console.log("🎵 Detected music sticker:", parsed.musicSticker);
}
```

> 📦 **Static Factory Helpers:** `musicSticker.STORE_FILE`, `musicSticker.MUSIC_STICKER_CONTENT_TYPE`, `musicSticker.parseMusicSticker`, `musicSticker.saveCapturedCard`, `musicSticker.findCapturedCard`, `musicSticker.listCapturedCards`, `musicSticker.annotateAndCapture`, `musicSticker.searchCatalog`, `musicSticker.fetchAudio`, `musicSticker.buildNativeMusicLsForm`.

---

<a id="meta-ai-themes--thread-colors"></a>
## 🎨 Meta AI Themes & Thread Colors

`fca-azadx69x` supports both **Meta AI theme generation** from any text prompt and **83 built-in Messenger themes**, applied over **LightSpeed MQTT `/ls_req`**.

### 1. Generate a Meta AI Theme — `api.metaTheme`

Generates custom Messenger chat themes from a text prompt using Meta AI (resolved automatically via `api.protocol`).

```js
const themes = await api.metaTheme("neon cyberpunk Tokyo rain", {
  numThemes: 1, // 1–5 (default: 1)
  // imageUrl: "https://..." // optional reference image
});

console.log(themes[0]);
// { themeId, name, description, index, backgroundImage, iconImage }
```

### 2. Apply AI Themes & Built-in Themes — `api.changeThreadColor`

- **For standard built-in themes:** applies over LightSpeed MQTT `/ls_req` with automatic GraphQL fallback and readable Meta error messages.
- **For AI-generated themes (`{ ai: true }`):** applies the generated theme using Messenger's multi-step LightSpeed MQTT theme flow.

```js
// Generate AND apply a Meta AI theme in one flow
const [aiTheme] = await api.metaTheme("peaceful sakura garden sunset", { numThemes: 1 });
await api.changeThreadColor(aiTheme.themeId, event.threadID, { ai: true });

// Apply any of the 83 built-in themes by name (case/space insensitive)
await api.changeThreadColor("RadicalRed", event.threadID);
await api.changeThreadColor("golden poppy", event.threadID);

// Or by raw numeric theme ID
await api.changeThreadColor("196241301102133", event.threadID);
```

> ⚠️ **Note:** Meta AI theme availability depends on Facebook's account/region rollout and works on standard (non-E2EE) group/direct threads.

### 3. Built-in Theme Map — `api.threadColors` (83 Themes)

```js
const colors = api.threadColors();
console.log("Available presets:", Object.keys(colors).length); // 83
// Includes: MessengerBlue, DefaultBlue, Viking, GoldenPoppy, RadicalRed,
// Shocking, FreeSpeechGreen, Pumpkin, LightCoral, MediumSlateBlue,
// DeepSkyBlue, BrilliantRose, ... and 71 more!
```

---

<a id="polls--location-sharing"></a>
## 📊 Polls & Location Sharing

### 1. Create Group Polls — `api.createPoll`

Signature: `api.createPoll(title, threadID, options, callback?, opts?)`

Supports **both array options** (all unchecked) and **object options** (`true` = pre-selected), with safe large-ID serialization over LightSpeed MQTT:

```js
// Array style
await api.createPoll("Tonight's game?", event.threadID, [
  "Valorant",
  "Minecraft",
  "Free Fire",
]);

// Object style (with initial votes)
await api.createPoll("Meeting time?", event.threadID, {
  "8:00 PM": true,
  "9:00 PM": false,
  "10:00 PM": false,
});
```

### 2. Send Static / Current / Live Locations — `api.sendLocation`

Unified single module supporting **LightSpeed MQTT** (primary, supports `live` flag) with automatic **legacy HTTP fallback** (`forceHttp: true`):

```js
// Positional style: sendLocation(lat, lng, threadID, options?, callback?)
await api.sendLocation(23.8103, 90.4125, event.threadID);

// Object style (current/static pin + text + reply)
await api.sendLocation(
  {
    latitude: 23.8103,
    longitude: 90.4125,
    current: true,
    live: false,
    body: "Meet me here!",
    replyToMessage: event.messageID,
    // forceHttp: true, // optional: bypass MQTT and use legacy HTTP pin
  },
  event.threadID
);
```

> ⚠️ **Note:** `is_live_location` is a community-captured MQTT flag; legacy HTTP fallback supports static/current location pins only.

---

<a id="hd-avatars-cover-photos--mentions"></a>
## 🖼️ HD Avatars, Cover Photos & Mentions

### HD Profile Pictures — `api.getAvatarUser`

Resolves high-resolution CDN avatar URLs safely using the authenticated session and pinned fingerprint (default `[2048, 2048]`):

```js
// Single user ID (returns map { [uid]: url })
const avatars = await api.getAvatarUser(event.senderID, [2048, 2048]);
console.log("HD Avatar:", avatars[event.senderID]);

// Multiple user IDs in one batch
const batch = await api.getAvatarUser([uid1, uid2, uid3]);
```

### Profile Info + HD Cover Photo — `api.getUserInfo(ids, { cover: true })`

Pass `{ cover: true }` as the second argument (options) to also extract the user's high-resolution **`coverPhotoUrl`** and **`profilePicUrl`**:

```js
const info = await api.getUserInfo(event.senderID, { cover: true });
const user = info[event.senderID];

console.log("Name:", user.name);
console.log("HD Avatar:", user.profilePicUrl);
console.log("Cover Photo:", user.coverPhotoUrl);
```

### Accurate Styled Mentions

Mention tag rendering and UTF-16 offset calculations have been fixed so styled names, emojis, and multi-byte Unicode text align accurately with Messenger mention highlights inside `sendMessage` and `sendMessageMqtt`.

```js
const tag = "@Azad";
await api.sendMessage(
  {
    body: `Hey ${tag}, welcome back! 🎉`,
    mentions: [{ tag, id: event.senderID }],
  },
  event.threadID
);
```

---

<a id="self-healing-meta-protocol-auto-patcher"></a>
## 🔄 Self-Healing Meta Protocol Auto-Patcher

Facebook silently rotates Relay query IDs, `__rev`, LightSpeed `version_id`s, and `__relay_internal__pv__*` flags. **`protocolPatcher.js`** keeps your bot running without manual edits:

### How It Works

| Step | Stage | What Happens |
| :---: | --- | --- |
| **1** | 📥 **Passive HTML Harvest** | During login (`buildAPI`), extracts `__rev`, `__hs`, `__hsi`, `__spin_*`, `lsd`, `LS_VERSION_ID`, inline query IDs, relay flags, and CDN bundle URLs from HTML you **already fetched** — **0 extra requests**. |
| **2** | 💉 **Transparent Request Patching** | `makeDefaults()` calls `patchForm()` on every outgoing form and **`graphqlbatch` `queries` JSON** (`o0`, `o1`, …) with an **`collision` collision guard** so shared legacy IDs never cross-patch unrelated operations. |
| **3** | 🛰️ **LightSpeed `version_id` Patching** | Dynamic `resolveLsVersionId()` patches LightSpeed MQTT modules (`sendMessageMqtt`, `editMessage`, `pinMessage`, `setMessageReactionMqtt`, `shareContact`, `shareLink`, `changeBlockedStatusMqtt`, `changeThreadColor`, and more). |
| **4** | 🩹 **Drift Detection & Single Retry** | On `1357004`, `PersistedQueryNotFound`, `invalid query ID`, or `forceWebClientRefresh`, runs a **single-flight, cooldown-guarded** scan of live Meta CDN JS bundles, persists `protocol_manifest.json` atomically, and retries the request **once**. |
| **5** | 🛑 **Strict Hard-Stop Safety** | **NEVER** scans or retries on fatal auth, checkpoint, or block signals: `1357001`, `1357053`, `368`, `1357007`, or `checkpoint`. |

### Security Guardrails

| Guard | Value / Rule |
| --- | --- |
| **Allowed Bundle Hosts** | Strictly `https://` matching `*.fbcdn.net`, `*.facebook.com`, or `*.messenger.com` *(SSRF-protected)* |
| **Scan Cooldown** | `30 min` normal / `10 min` forced |
| **Concurrency Lock** | Single-flight — 10 simultaneous errors trigger only **1** scan |
| **Bundle Limits** | Max `6 MB` per JS bundle, max `8` default bundles (`1–20` cap), `15s` timeout |
| **Secret Isolation** | `protocol_manifest.json` **never** stores `fb_dtsg`, cookies, passwords, or user IDs |

### `api.protocol` Methods

| Method | Returns | Purpose |
| --- | --- | --- |
| `api.protocol.getStatus()` | `object` | Current `revision`, `lsVersionId`, tracked query ID count, scan/heal stats |
| `api.protocol.getDocId(name, fallback)` | `string` | Resolve freshest query ID for a GraphQL friendly name |
| `api.protocol.getLsVersionId(key, fallback)` | `string` | Resolve freshest LightSpeed `version_id` |
| `api.protocol.scan({ force, maxBundles })` | `Promise<object>` | Manually scan cached Meta CDN JS bundles |
| `api.protocol.heal(reason)` | `Promise<object>` | Trigger a cooldown-respecting protocol heal cycle |
| `api.protocol.reset()` | `object` | Clear persisted manifest and reset to built-in baselines |

```js
const status = api.protocol.getStatus();
console.log(status);

const threadListDocId = api.protocol.getDocId("MessengerThreadListQuery");
console.log("Tracked query ID:", threadListDocId);
```

---

<a id="native-e2ee-engine-signal--noise-core"></a>
## 🔐 Native E2EE Engine (Signal + Noise Core)

`fca-azadx69x/e2ee/` ships a **zero-dependency, pure Node.js `crypto`** end-to-end encryption engine exposed on **`api.e2ee`**:

| Module | Standard / Algorithm | Role |
| --- | --- | --- |
| `e2ee/crypto.js` | `X25519` · `Ed25519` · `HKDF-SHA256` · `HMAC-SHA256` · `AES-256-GCM` | Core cryptographic primitives + 60-digit safety numbers |
| `e2ee/keystore.js` | `AES-256-GCM` sealed JSON (`mode 0600`) | Encrypted-at-rest identity keys, signed prekey rotation & OPK pool |
| `e2ee/x3dh.js` | **Signal X3DH** | Asynchronous mutually authenticated session agreement + single-use OPK |
| `e2ee/doubleRatchet.js` | **Signal Double Ratchet** | Forward & post-compromise secrecy, out-of-order cache (`MAX_SKIP = 1000`), replay guard |
| `e2ee/noise.js` | **`Noise_XX_25519_AESGCM_SHA256`** | 3-message mutual transport handshake, monotonic 64-bit nonces & `rekey()` |
| `e2ee/index.js` | `E2EEEngine` | Unified runtime API exposed as `api.e2ee` |

> ⚠️ **Honest Scope Note:** The cryptographic core (X3DH, Double Ratchet, `Noise_XX`, encrypted keystore, safety numbers) is **verified offline**. Live Meta Messenger Armadillo/WAG server wire registration requires proprietary protobuf envelopes and a live account handshake — therefore `api.e2ee.getStatus()` explicitly reports `metaWireStatus: "experimental_offline_verified"`.

### `api.e2ee` Quick Example

```js
// Initialize encrypted device keystore (auto-generates e2ee_master.key, mode 0600)
const status = api.e2ee.init();
console.log("🔐 E2EE ready:", status.ciphersuite);

// Share ONLY the public bundle (never contains private keys)
const myBundle = api.e2ee.getPublicBundle();

// Alice establishes session using Bob's verified public bundle
api.e2ee.establishSession("bob_user_id", bobBundle);
const envelope = api.e2ee.encrypt("bob_user_id", "Hello securely!", "thread:123");

// Bob decrypts (consumes one-time prekey automatically)
const decrypted = bobApi.e2ee.decrypt("alice_user_id", envelope, "thread:123");
console.log("Decrypted:", decrypted.plaintext);

// Compare 60-digit safety numbers (matches identically on both peers)
console.log("Safety #:", api.e2ee.getSafetyNumber("bob_user_id"));
```

### `api.e2ee` Method Reference

| Method | Purpose |
| --- | --- |
| `init(opkCount?)` | Initialize or load encrypted keystore & prekey pool |
| `getStatus()` | Public metadata: registration ID, active sessions, OPK count, wire status |
| `getPublicBundle()` | Export shareable public X3DH prekey bundle |
| `verifyBundle(bundle)` | Verify Ed25519 signature on a peer's signed prekey |
| `establishSession(peerId, bundle, opts?)` | Start outgoing Double Ratchet session via X3DH |
| `acceptPreKeyMessage(peerId, env, aad?)` | Accept incoming PreKeyMessage & initialize responder session |
| `encrypt(peerId, plaintext, aad?)` | Encrypt message with Double Ratchet + AEAD |
| `decrypt(peerId, envelope, aad?)` | Decrypt message (supports out-of-order + rejects replays/tampers) |
| `rotateSignedPreKey()` | Rotate signed prekey (keeps last 3 for in-flight handshakes) |
| `replenishOneTimePreKeys(targetCount?)` | Top up one-time prekey pool |
| `trustPeer(peerId, pubKey, force?)` | TOFU identity pinning with key-change protection |
| `getSafetyNumber(peerId, pubKey?)` | Deterministic 60-digit Signal-style safety number |
| `listSessions()` / `deleteSession(peerId)` | Inspect or wipe peer ratchet sessions |
| `createNoiseHandshake(initiator, prologue?)` | Create a 3-message `Noise_XX` transport handshake |
| `reset()` | Delete this account's local encrypted E2EE state file |

---

## 🔒 Protected Core API Namespaces

These methods on `api` are locked in `PROTECTED_API_METHODS` and cannot be overwritten by `src/` modules:

| Property / Method | Description |
| --- | --- |
| `api.setOptions(opts)` | Update runtime options safely |
| `api.getAppState()` | Export current session cookies as `appState` |
| `api.logout(cb?)` | Gracefully log out and clean session state |
| `api.clearSession()` | Clear local cookies & session markers |
| `api.isSuspended()` | Check whether the account is currently flagged/suspended |
| `api.getContext()` | Read safe runtime session context |
| `api.throttle()` | Apply anti-suspension request pacing delay |
| `api.checkpoint` | `{ status(uid), clear(uid), check() }` checkpoint utilities |
| `api.protocol` | Self-Healing Meta Protocol Auto-Patcher control surface |
| `api.e2ee` | Native Signal X3DH / Double Ratchet / `Noise_XX` engine |
| `api.addFunctions(fnMap)` | Safely register custom non-protected API extensions |

---

<a id="complete-api-catalog-88-modules"></a>
## 📚 Complete API Catalog (88 Modules)

Every `.js` module inside `fca-azadx69x/src/` is automatically loaded onto the `api` object at login.

### 💬 Messaging, Effects, Music & Real-Time Events (28)

| Method | Description | Method | Description |
| --- | --- | --- | --- |
| `sendMessage` | Send text, attachments, mentions, stickers & replies | `sendMessageMqtt` | Send message over LightSpeed MQTT *(auto-patched)* |
| `sendEffect` | Send Messenger power-up effects (`love`, `gift_wrap`, `celebration`, `fire`) | `sendAvatarEffect` | Send self-contained animated avatar effect GIFs (`love`, `anger`, `laugh`, `cry`) |
| `musicSticker` | Search, parse, capture & send native music stickers (`3046`) | `sendLocation` | Send static/current/live location pins (MQTT + HTTP fallback) |
| `editMessage` | Edit sent message via LightSpeed *(auto-patched)* | `unsendMessage` | Unsend / recall a message |
| `deleteMessage` | Delete message from local thread view | `forwardAttachment` | Forward an attachment to another thread |
| `pinMessage` | Pin / unpin message via LightSpeed *(auto-patched)* | `setMessageReaction` | React to a message over HTTP |
| `setMessageReactionMqtt` | React via LightSpeed MQTT *(auto-patched)* | `sendTypingIndicator` | Send typing start/stop indicator |
| `markAsDelivered` | Mark message delivered | `markAsRead` | Mark thread read |
| `markAsReadAll` | Mark all threads read | `markAsSeen` | Send seen receipt |
| `shareContact` | Share contact card via LightSpeed *(auto-patched)* | `shareLink` | Share rich link via LightSpeed *(auto-patched)* |
| `listenMqtt` | Primary real-time MQTT event listener | `listenMqttPro` | Resilient fallback MQTT listener |
| `listenNotification` | Subscribe to Facebook notifications | `stopListenMqtt` | Gracefully close MQTT listeners |
| `uploadAttachment` | Upload media attachments before sending | `searchStickers` | Search Messenger sticker packs |
| `getEmojiUrl` | Resolve CDN URL for an emoji | `getMessage` | Fetch message details by ID |

### 🎨 Threads, Themes, Polls & Group Management (26)

| Method | Description | Method | Description |
| --- | --- | --- | --- |
| `metaTheme` | Generate Meta AI chat themes from text prompts | `changeThreadColor` | Apply built-in or AI themes (`{ ai: true }`) via LightSpeed MQTT |
| `threadColors` | 83 built-in Messenger theme name → ID mappings | `changeThreadEmoji` | Change default thread emoji |
| `createPoll` | Create a LightSpeed MQTT poll (array or object options) | `createNewGroup` | Create a new group chat |
| `addUserToGroup` | Add user(s) to a group | `removeUserFromGroup` | Remove a participant from a group |
| `changeAdminStatus` | Promote or demote group admins | `setTitle` | Change group chat title |
| `changeGroupImage` | Update group chat photo | `changeNickname` | Set a member's nickname |
| `getThreadInfo` | Fetch thread metadata & participants | `getThreadHistory` | Fetch historical messages |
| `getThreadList` | List inbox/other/archived threads | `getThreadPictures` | Fetch shared thread photos |
| `searchForThread` | Search threads by name | `muteThread` | Mute or unmute a thread |
| `changeArchivedStatus` | Archive or unarchive a thread | `deleteThread` | Delete a thread |
| `handleMessageRequest` | Accept or decline message requests | `threadCache` | Internal thread metadata cache |
| `conversationState` | Conversation state helper | `getThreadInfoDeprecated` | Legacy thread info fallback |
| `getThreadHistoryDeprecated` | Legacy thread history fallback | `getThreadListDeprecated` | Legacy thread list fallback |

### 👤 Users, Friends & Profile (16)

| Method | Description | Method | Description |
| --- | --- | --- | --- |
| `getCurrentUserID` | Get logged-in bot user ID | `getUserID` | Resolve user ID from name/search |
| `getUserInfo` | Fetch profile info + optional HD `{ cover: true }` | `getAvatarUser` | Fetch authenticated HD avatar URL(s) |
| `getFriendsList` | Fetch friend list | `handleFriendRequest` | Accept or delete friend requests |
| `unfriend` | Remove a friend | `follow` | Follow or unfollow a profile |
| `changeBlockedStatus` | Block/unblock user over HTTP | `changeBlockedStatusMqtt` | Block/unblock via LightSpeed *(auto-patched)* |
| `changeName` | Update account display name | `changeUsername` | Update profile username |
| `changeBio` | Update profile bio | `changeAvatar` | Upload & set profile picture |
| `changeCover` | Update profile cover photo | `setProfileGuard` | Toggle Facebook profile picture guard |

### 📰 Posts, Comments, Stories, HTTP & Utilities (18)

| Method | Description | Method | Description |
| --- | --- | --- | --- |
| `createPost` | Create a timeline/group post with text, media, links & mentions | `createCommentPost` | Comment/reply with text, media, mentions & stickers |
| `setPostReaction` | React to a feed post (like, love, care, haha, wow, sad, angry) | `setStoryReaction` | React to a story with reactions `1–7` |
| `resolvePhotoUrl` | Resolve full-size photo URL | `getBotInitialData` | Fetch initial account/bot metadata |
| `getAccess` | Resolve access metadata | `getRegion` | Read account region setting |
| `getOptions` | Read current FCA options | `getCtx` | Inspect active context |
| `refreshFb_dtsg` | Safely refresh `fb_dtsg` / `jazoest` | `runtimeInfo` | Inspect FCA runtime metadata |
| `runtimeHealth` | Snapshot listener & request health | `addExternalModule` | Attach custom module to `api` |
| `httpGet` | Authenticated GET helper | `httpPost` | Authenticated POST helper |
| `httpPostFormData` | Authenticated multipart POST helper | `logout` | Logout helper module |

---

## 📝 Changelog & Update Summary

| Milestone | Key Changes |
| --- | --- |
| **FB Comments & Post Reactions** | Added the dedicated README guide for `createPost`, `createCommentPost`, and `setPostReaction`; documented post URLs/IDs, comment replies, media/mentions, reaction aliases, and Promise + callback usage. |
| **FB Feedback-Target Fixes** | Updated comment feedback-ID resolution to use current pfbid data with caching, and corrected ordinary/group post reaction targets plus dynamic GraphQL mutation fields. |
| **Messenger & Story Reactions** | Documented `setMessageReaction`, LightSpeed `setMessageReactionMqtt`, and numeric `setStoryReaction` usage alongside the Facebook post APIs. |
| **Meta AI Themes** | Added `src/metaTheme.js` and updated `src/changeThreadColor.js` with `{ ai: true }` support for applying AI-generated themes over LightSpeed MQTT. |
| **Theme Error & MQTT Fix** | Upgraded `src/changeThreadColor.js` to LightSpeed MQTT with GraphQL fallback and readable error messages instead of opaque `"FCA CustomError"`. |
| **HD Avatars & Covers** | Upgraded `src/getAvatarUser.js` (`[2048, 2048]`, `scale: 2`) and `src/getUserInfo.js` (`{ cover: true }`) for crisp profile pictures and cover photos through authenticated sessions. |
| **Mentions Alignment** | Fixed styled/Unicode mention tag parsing and UTF-16 offset calculation across message sending and event replies. |
| **Avatar Effects (Self-Contained)** | Added & refined `src/sendAvatarEffect.js` with 4 bundled animated GIFs (`love`, `anger`, `laugh`, `cry`) inside `assets/avatar-effects/` — zero external server dependency, hardened stream upload handling, and reply support. |
| **Power-Up Effects** | Added `src/sendEffect.js` supporting `love` (`1`), `gift_wrap` (`2`), `celebration` (`3`), and `fire` (`4`) over LightSpeed MQTT. |
| **Music Stickers** | Added `src/musicSticker.js` (`CONTENT_TYPE = 3046`) with catalog search, audio preview streaming, incoming sticker parsing, and atomic `music_stickers.json` capture store. |
| **Polls & Locations** | Upgraded `src/createPoll.js` (LightSpeed MQTT `/ls_req` polls) and consolidated static/current/live location sending into `src/sendLocation.js` (MQTT + HTTP fallback). |
| **Protocol & E2EE Core** | Built `protocolPatcher.js` self-healing Meta protocol engine and zero-dependency `e2ee/` Signal X3DH + Double Ratchet + `Noise_XX` core with encrypted-at-rest keystore. |
| **Complete Module Suite** | Restored and standardized all `88` `src/` modules for full compatibility with `X69X-BOT-V3`. |

---

<a id="checkpoints--account-safety"></a>
## 🛡️ Checkpoints & Account Safety

Automating personal Facebook accounts always carries platform risk. Follow these best practices to stay safe:

| ✅ Do | ❌ Don't |
| --- | --- |
| Use **1 stable IP/proxy** per account | Run 10 accounts from one rotating datacenter IP |
| Keep `userAgent: null` & `randomUserAgent: false` | Rotate User-Agent strings on every request |
| Save & reuse fresh `appState` (`account.txt`) | Spam login attempts after `1357001` / checkpoint |
| Respect cooldowns & `autoHealProtocol: true` | Fire tight loops when receiving error `368` |
| Test new plugins & handlers offline first | Spam new DMs or bulk broadcasts to strangers |

### Common Meta Error Codes

| Code / Signal | Meaning | Auto-Patcher Action | Recommended Response |
| :---: | --- | :---: | --- |
| `1357004` | Stale token / `__rev` drift | 🔄 Heals & retries **once** | Refresh `fb_dtsg` if persistent |
| `PersistedQueryNotFound` | Rotated GraphQL query ID | 🔄 Scans CDN & retries **once** | Run `api.protocol.heal()` manually |
| `forceWebClientRefresh` | Outdated client revision | 🔄 Updates revision & retries **once** | Verify latest `rev` in `getStatus()` |
| `1357001` | Logged out / invalid cookie | 🛑 **Never retries** | Export fresh `account.txt` |
| `1357053` | Account suspended / disabled | 🛑 **Never retries** | Stop bot immediately & review account |
| `368` | Temporary action block / spam | 🛑 **Never retries** | Pause outgoing sends & cool down |
| `checkpoint` | Security verification required | 🛑 **Never retries** | Complete check manually in browser |

### Checkpoint Helper API

```js
const check = await api.checkpoint.check();
console.log(check);

console.log(api.checkpoint.status(api.getCurrentUserID()));
```

---

## 🔧 Runtime State Files (Auto-Generated)

These files are created locally at runtime and are **gitignored** so secrets never leak:

| File | Purpose | Contains Secrets? |
| --- | --- | :---: |
| `protocol_manifest.json` | Cached Meta query IDs, `__rev`, `LS_VERSION_ID`, relay flags | ❌ Never (`fb_dtsg`/cookies excluded) |
| `session_fingerprint.json` | Pinned browser fingerprint per account | ❌ No |
| `request_rate.json` | Anti-suspension throttle history | ❌ No |
| `music_stickers.json` | Locally captured music sticker metadata (max 200 cards) | ❌ No |
| `e2ee_master.key` | Local CSPRNG master key (`mode 0600`) | 🔒 **YES — keep private** |
| `e2ee_state_<uid>.enc.json` | AES-256-GCM encrypted E2EE keystore | 🔒 **Encrypted at rest** |

---

<a id="troubleshooting"></a>
## ❓ Troubleshooting

| Issue | Likely Cause | Fix |
| --- | --- | --- |
| `sendEffect: active MQTT connection required` | Called before `listenMqtt` connected | Wait until `listenMqtt` is running before calling `sendEffect` / `sendAvatarEffect` |
| `Meta AI theme fails or unavailable` | Account/region rollout or E2EE thread | Test in a standard (non-E2EE) thread; inspect the GraphQL error returned by `metaTheme` |
| `changeThreadColor` shows theme error | Invalid theme ID/name or stale session | Check name against `Object.keys(api.threadColors())` or refresh `account.txt` |
| `musicSticker` returns empty results | Query too specific or network blocked | Try a shorter song/artist query or check captured cards via `api.musicSticker.list()` |
| `Could not resolve this post's pfbid feedback ID` | A bare numeric post ID did not include enough owner/context information | Use the full Facebook post URL (preferably its `pfbid` URL) or `<ownerID>_<postID>` |
| `Invalid reaction type` | An unsupported reaction name was passed to `setPostReaction` | Use one of the names/aliases in the reaction table above |
| `Facebook returned an invalid reaction response` | The session, post target, or GraphQL response changed | Refresh `appState`, verify the post URL/ID, and retry with `autoHealProtocol` enabled |
| `Error: 1357004` repeats | Cookies expired or token rotated | Let `api.protocol.heal()` run; if it persists, refresh `account.txt` |
| `PersistedQueryNotFound` | Meta rotated a Relay query ID | Keep `autoHealProtocol: true` or call `await api.protocol.scan({ force: true })` |
| MQTT stops receiving events | Socket drop or regional blip | `listenMqtt` fails over to `listenMqttPro` automatically; check `runtimeHealth` |
| `Login blocked by checkpoint` | Account flagged or IP changed | Stop retrying; clear checkpoint in browser on the same IP |
| `Wrong/missing E2EE key` | `e2ee_master.key` was deleted/moved | Keep `e2ee_master.key` backed up alongside `e2ee_state_<uid>.enc.json` |
| `Node version error` | Running Node `< 20` | Install Node.js `20.x` or `22.x LTS` |

---

## 🤝 Credits & License

<div align="center">

**Made by @azadx69x**

Released under the **[MIT License](./LICENSE)**.

<br />

<sub>⚡ fca-azadx69x v3.0.0 · X69X-BOT-V3 · Unofficial Facebook Chat API — Use responsibly and follow platform safety guidelines.</sub>

</div>