# Changelog

## Unreleased

- `engine` `logout` / `reload` send `number` / `from`, `engine` and `engine_id` to `/v1`; `send_button_reply` sends `from` (or `number`), `engine` and `engine_id`.
- Every `groups` action sends `number` / `from`, `engine` and `engine_id` to `/v1`. Before, only `leave` did, so an account with several WhatsApp numbers could not say which one acts. Tool definitions re-synced from the backend (serenix-com/Blueticks#1666).
- A 409 for an object that several of your numbers hold now lists those numbers (`candidates`), as the hosted connector does.
- A `groups` call with `from` and `number` that differ is now refused.

## 1.4.6

- The published package no longer ships source maps, and vendored sources carry no comments; example phone numbers are fictional.
- Adds the hosted actions that `/v1` can serve: `chats_read inbox` (with its label actions), `contacts common_groups`, `scheduled_messages_write create_upload` with `file_id` and `cancel_if_replied`, and `webhooks test`. Tool definitions re-synced from the backend (serenix-com/Blueticks#1626).
- `tasks create_task` without `board_id` goes on your only board, as hosted does.
- Still hosted-only: `chats resolve_identity`, `agent_messages`, `agents`, `agent_schedules`.

## 1.4.5

- Fix: `campaigns` create sends `from`, so a campaign goes out from the number you name instead of the default connection (serenix-com/Blueticks#1634, #28).

## 1.4.4

- Fix: `chats_write` `mark_read`, `react`, `archive`, `unarchive`, `chats_read` `get_poll_results` and `contacts list` now accept `number` (a numberId or E.164 phone), `engine` and `engine_id`, so an account with several WhatsApp numbers acts on the one you name instead of its default engine (#2106). `groups leave` honours the same selector (#2102). Tool definitions re-synced from the backend.

## 1.4.3

- Fix: `chats_read list_messages` dropped `number`, `engine` and `engine_id`, so an account with several WhatsApp numbers got `409 AMBIGUOUS_NUMBER` on reads. They are forwarded again (#2104). Tool definitions re-synced from the backend (`97e35abf3`), which also adds the `flag_attention` definition (not registered here).

## 1.4.2

- Fix: `chats_read` and `chats_write` failed to load in Claude ("fanout_limit exclusiveMinimum must be number"). `fanout_limit` now uses a plain minimum of 1, and the schema generator rewrites any boolean `exclusiveMinimum` / `exclusiveMaximum` to the numeric form so no tool can emit it again. No other schema changes.

## 1.4.1

- The MCP Registry listing (`co.blueticks/blueticks`) now publishes with DNS auth from the release workflow (#1528). No runtime change.

## 1.4.0

- The server now calls the `/v1` HTTP API through its own adapter (`src/http/`) instead of the `blueticks` SDK, so its actions match the hosted connector (#1542). `BLUETICKS_BASE_URL` overrides the API host.
- New actions: `chats_read get_latest` / `get_poll_results`, `chats_write react` / `send_button_reply`, `engine logout` / `reload`, `utils validate_phone` / `link_preview`, `contacts get_profile_picture`, and the `tasks` tool (the boards shown in the web app).
- Tool descriptions and server instructions now come from the hosted connector.
- Removed to match hosted: `groups list` (use `chats_read list` with `kinds: ["group"]`) and `contacts common_groups`.
- `agents` and `agent_schedules` are not available yet: the public API has no routes for them.
- `scheduled_messages_write` `send` / `update` now accept `send_at` with a UTC offset (e.g. `2026-12-01T09:00:00+02:00`), not only `Z` times, matching the API (#1597).
- `chats_read list_messages` now answers `no_engine_connected` ("connect WhatsApp") instead of an empty page when no WhatsApp engine is online and nothing could be read, matching the hosted connector (#1599, #21).

## 1.3.0

- Renamed the mixed tools to the hosted connector's names: `chats` -> `chats_read` / `chats_write`, `scheduled_messages` -> `scheduled_messages_read` / `scheduled_messages_write`. Read halves are read-only; write halves are marked destructive.
- Some hosted actions (`get_latest`, `get_poll_results`, `react`, and others) are not available here yet. They arrive in a later release (#1542).
