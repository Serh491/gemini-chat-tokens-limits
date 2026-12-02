# Changelog

## [2.1.0] — 2026-12-02 — first public release

### Added
- English and Russian interface (`_locales/en`, `_locales/ru`); dates and numbers are formatted for the browser locale.
- Separate limits, attribution and `VxUbXb` status for each signed-in Google account (`/u/0`, `/u/1`, …). Previously all accounts shared one record. Old shared keys are removed on first start, so the first measurement after the update starts a new baseline; per-chat counters are kept.
- Extension icons.

### Renamed
- The project is now called **Gemini Chat Tokens & Limits**.

### Changed
- `parseUsageHtml` keeps only the `GXU_FIVE_HOURLY` and `GXU_WEEKLY` pools, copies only the fields it needs into null-prototype objects and limits recursion depth.
- Background `/usage` fetch does not follow redirects, so an expired session does not send a request to the sign-in page.
- Stop-button detection checks the button class and icon before aria labels, so it works with any interface language.
- `VxUbXb` request language follows the page or browser language instead of a fixed `ru`.
- Removed debug logging of the `VxUbXb` payload.
- The `/usage ↗` link uses `rel="noopener noreferrer"`.

## [2.0.0] — 2026-12-02 — private

- Rewritten from scratch. Limits come from Google's `/usage` data and the read-only `VxUbXb` RPC; no request interception or replay. Added per-chat spending and context estimate.

## [1.0.0] — private prototype

- Never published. Replaced by 2.0.0.
