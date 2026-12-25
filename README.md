# @blueticks/mcp

Local (stdio) MCP server for [Blueticks](https://blueticks.co). It lets an MCP client such as Claude Code or Cursor read WhatsApp chats, send messages and schedule them from your own WhatsApp number, using a Blueticks API key.

If you use Claude or ChatGPT on the web or desktop, you do not need this package. Add the hosted connector instead: `https://api.blueticks.co/mcp` (OAuth sign-in, nothing to install). Details: https://blueticks.co/mcp

## Requirements

- Node.js 20 or newer
- A Blueticks account with a connected WhatsApp number
- A Blueticks API key. API access depends on your plan; see https://blueticks.co/pricing

## Configuration

The server reads the key from the `BLUETICKS_API_KEY` environment variable, or from `--api-key <key>`.

### Claude Code

```bash
claude mcp add blueticks --env BLUETICKS_API_KEY=your_key -- npx -y @blueticks/mcp
```

### Claude Code plugin (hosted, no API key)

Sign in with your Blueticks account over OAuth instead of using a key:

```bash
claude plugin marketplace add serenix-com/blueticks-mcp
claude plugin install blueticks@blueticks-mcp
```

Then run `/mcp` in Claude Code, pick `blueticks`, and follow the browser sign-in.

### Cursor

Add to `~/.cursor/mcp.json` (or the project's `.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "blueticks": {
      "command": "npx",
      "args": ["-y", "@blueticks/mcp"],
      "env": { "BLUETICKS_API_KEY": "your_key" }
    }
  }
}
```

### Claude Desktop, Cline and other stdio clients

Use the same `command` / `args` / `env` block in the client's MCP config file.

## Tools

Twelve tools. Each takes an `action` argument. `chats` and `scheduled_messages` are listed as a read-only `_read` half and a `_write` half, matching the hosted connector. Action names below are read from this package's tool definitions (`src/tool-defs/tools/`).

| Tool | Actions |
|---|---|
| `chats_read` | `list`, `get_latest`, `search`, `get`, `list_messages`, `get_media`, `get_participants`, `get_poll_results`, `inbox` |
| `chats_write` | `mark_read`, `react`, `archive`, `unarchive`, `load_more_history`, `send_message_text`, `send_message_media`, `send_message_poll`, `send_button_reply` |
| `contacts` | `list`, `get_profile_picture`, `common_groups` |
| `groups` | `get`, `create`, `update`, `leave`, `get_picture`, `set_picture`, `remove_picture` |
| `scheduled_messages_read` | `get`, `list`, `ack` |
| `scheduled_messages_write` | `send`, `update`, `cancel`, `create_upload` |
| `audiences` | `list`, `create`, `get`, `update`, `delete`, `append_contacts`, `update_contact`, `remove_contact` |
| `campaigns` | `list`, `create`, `get`, `pause`, `resume`, `cancel` |
| `tasks` | `list_boards`, `get_board`, `list_tasks`, `create_task`, `update_task` |
| `webhooks` | `list`, `create`, `get`, `update`, `delete`, `test` |
| `engine` | `status`, `logout`, `reload` |
| `utils` | `validate_phone`, `link_preview`, `current_date_time` |

The tool names, actions, descriptions and server instructions match what an API-key connection sees on the hosted connector at `https://api.blueticks.co/mcp`. `chats resolve_identity`, `agent_messages`, `agents` and `agent_schedules` are missing, because the public `/v1` API has no routes for them yet. The old names `chats` and `scheduled_messages` are not listed but are still accepted on a call.

### Upgrading to 1.4.0

1.4.0 adds the hosted actions listed above and the `tasks` tool. Two actions were removed to match hosted: `groups list` (use `chats_read list` with `kinds: ["group"]`) and `contacts common_groups`. The server now calls the `/v1` HTTP API directly and no longer depends on the `blueticks` SDK. Set `BLUETICKS_BASE_URL` to point it at another API host.

### Upgrading to 1.3.0

1.3.0 renames the mixed tools to the hosted connector's names: `chats` is now `chats_read` and `chats_write`, and `scheduled_messages` is now `scheduled_messages_read` and `scheduled_messages_write`. Update any allow-lists or prompts that reference the old names.

## Pricing and limits

The connector and API access are tied to your Blueticks plan. Current plans and what each includes: https://blueticks.co/pricing. Requests are made through the Blueticks API with your key, so the limits of that API and plan apply.

## How it connects to WhatsApp

Blueticks drives WhatsApp through a linked device on your own number. It does not use the Meta WhatsApp Business Cloud API, and it is not affiliated with or endorsed by WhatsApp or Meta. You are responsible for having consent from the people you message and for honoring opt-outs.

## Development

```bash
npm ci
npm run typecheck
npm run build
npm test -- --run
```

`src/tool-defs/` is a vendored copy of the backend tool definitions; see `src/tool-defs/VENDORED.md`.

## License

MIT
