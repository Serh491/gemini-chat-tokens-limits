# Gemini Chat Tokens & Limits

**English** · [Русский](README.ru.md)

**Which Gemini chat is eating your limit?** This Chrome extension adds a small panel to [gemini.google.com](https://gemini.google.com) that shows, for **each chat**:

- **Limit spending.** How much of the 5-hour and weekly limit this chat has used. It is kept across reloads, so you can see which conversations are expensive.
- **Estimated tokens.** The approximate size of the open chat plus your draft, against a selectable context window (128k / 1M / 32k).

It also shows your overall **5-hour and weekly usage limits** with reset times, read from Google's own usage page, and a **"Limit reached until …"** banner.

> **Unofficial.** This project is not affiliated with, endorsed by or sponsored by Google. "Gemini" is a trademark of Google LLC.

![Screenshot](docs/screenshot.png)

### Why another limits extension?

- **Per-chat spending.** Other trackers show only the overall percentage. This one tells you which chat spent it.
- **Several Google accounts.** Limits and spending are tracked separately for `/u/0`, `/u/1` and other signed-in accounts.
- **Minimal permissions.** Only `storage`, plus scripts on `gemini.google.com`. No background worker, no tab access, no header rewriting. Nothing is sent anywhere except Gemini's own pages.

## Installation

The extension is not in the Chrome Web Store. Install it manually:

1. Download the latest `gemini-chat-tokens-limits-vX.Y.Z.zip` from [Releases](../../releases) and unzip it into a folder you will keep (for example `C:\Extensions\gemini-chat-tokens-limits`).
2. Open `chrome://extensions`.
3. Turn on **Developer mode** (top-right toggle).
4. Click **Load unpacked** and select the unzipped folder (the one that contains `manifest.json`).
5. Open or reload [gemini.google.com](https://gemini.google.com). The panel appears in the bottom-right corner.

To update, replace the folder contents with the new release and press ↻ on the extension card.

Works in Chrome 111+ and other Chromium browsers (Edge, Brave, Arc). The interface is English or Russian, depending on the browser language.

## What the panel shows

| Row | Meaning |
|---|---|
| `Context ~5.3k / 128k · 4%` | Estimated tokens of the visible chat plus your draft. Click the `128k` badge to switch the window. Markers at 75% and 90%. |
| `5h 40% · resets 14:28 · 2h 10m` | The 5-hour limit, from Google's `/usage` data. |
| `Wk 12% · resets 8 Dec 09:00` | The weekly limit, from Google's `/usage` data. |
| `This chat: 3% of 5h · 0.4% of week · 7 turns` | This chat's share of the limit growth (see *How per-chat spending works*). |
| `⟳` | Refresh limits now. `▾` collapses the panel. `/usage ↗` opens Google's page. |

## Tokens vs. limits: what is measured

Gemini's limits are **compute-based**, not token-based: a long chat, an image or a "thinking" answer costs more than its text length suggests. That is why the extension keeps the two apart:

- **Tokens** are an **estimate** made from the page text (about 4 characters per token, about 3.2 for Cyrillic). They show how large a chat has grown.
- **Limits** are **Google's own numbers**, read from the usage page. They are never computed from tokens.

## How it works

The extension reads what Google reports:

1. **`GET https://gemini.google.com/u/N/usage`.** It is the same page you open by hand. The server embeds the usage data in the HTML (`getUsageInfo.pools`, pool types `GXU_FIVE_HOURLY` and `GXU_WEEKLY`, with `percentageUsed` and `windowRefreshesAt`).
2. **One read-only internal call, `VxUbXb`**, the one the `/usage` page itself makes. It reports whether a limit is currently exhausted and when it resets. The request is hard-coded and whitelisted in `bridge.js`. The extension does **not** intercept, modify or replay any other request.

When requests are made:

- 3 seconds after page load;
- 4 seconds after each model response;
- every 5 minutes while the tab is visible;
- when you return to the tab;
- when you press ⟳.

Rate limits apply: at most once per 30 s for `VxUbXb` and once per 90 s for `/usage` (5 s and 10 s right after a response or ⟳), with cross-tab de-duplication.

Both requests go only to `gemini.google.com`, with your existing session, exactly as if you opened the page yourself.

### How per-chat spending works

When you send a message, the extension records a "turn" for the current chat, weighted by its estimated size (context + prompt + response). At the next measurement, the growth of the 5-hour and weekly percentages is split between the chats that had turns since the previous measurement, in proportion to those weights. Growth without any turns (other devices, other tabs) goes to an "other" bucket.

## Limitations

- **Token counts are estimates.** They do not include attachments, images, Gem instructions, hidden reasoning or chat history that has not loaded yet.
- **Per-chat spending is exact only when one chat is active.** Usage from other devices can be attributed to chats that had turns at the same time. Regenerations and message edits are not counted as turns. Neither is sending an attachment without text.
- **Undocumented endpoints.** Google can change the `/usage` page or the `VxUbXb` format at any time, and the panel will then show `—` or an error until the extension is updated.
- Turn detection relies on Gemini's page structure (`rich-textarea`, `model-response`, the send/stop button). It is tested with the Gemini interface in Russian and English.

## Privacy

Nothing leaves your browser except the two requests to `gemini.google.com` described above. There is no analytics, no telemetry and no third-party servers. The text of your prompts and responses is never stored or sent. It is only measured in place to estimate token counts. Details are in [PRIVACY.md](PRIVACY.md).

## Permissions

| Permission | Why |
|---|---|
| `storage` | Keeps settings, the last measured limits and per-chat counters in `chrome.storage.local` on your computer. |
| Content scripts on `https://gemini.google.com/*` | Draw the panel and read limits. No access to any other site. |

## Disclaimer

The extension uses internal, undocumented parts of the Gemini web app. Use it at your own risk. It sends only a small number of read-only requests, comparable to opening the usage page by hand, but the author gives no guarantee about how Google treats them.

## Contributing

Bug reports are welcome in [Issues](../../issues). Please include your browser version, the Gemini interface language and any errors from DevTools → Console.

## Credits

Built by [Serh491](https://github.com/Serh491) with AI coding agents:

- **Google Gemini in Antigravity** wrote the extension code (prototype and v2).
- **Claude (Anthropic)** reviewed it, added the English/Russian localization, security hardening and multi-account support, and prepared the documentation and release.

## License

[MIT](LICENSE)
