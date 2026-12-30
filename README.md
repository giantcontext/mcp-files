# Giant Context Files

<!-- mcp-name: com.giantcontext/mcp-files -->

Upload files from your computer to [Giant Context](https://giantcontext.com) by asking Claude. You put files in one folder, and Claude uploads them to a project's file library. Claude names the files and this server reads them from the folder, so an image or a PDF never has to pass through the chat.

It is a free, open-source [MCP](https://modelcontextprotocol.io) server. It runs on your computer, as a Claude Desktop extension or in any MCP client, over stdio or Streamable HTTP.

[![npm version](https://img.shields.io/npm/v/@giantcontext/mcp-files.svg)](https://www.npmjs.com/package/@giantcontext/mcp-files)

| Resource | Link |
|---|---|
| npm | [npmjs.com/package/@giantcontext/mcp-files](https://www.npmjs.com/package/@giantcontext/mcp-files) |
| GitHub | [github.com/giantcontext/mcp-files](https://github.com/giantcontext/mcp-files) |
| Releases (Claude Desktop extension) | [github.com/giantcontext/mcp-files/releases](https://github.com/giantcontext/mcp-files/releases) |
| Platform | [giantcontext.com](https://giantcontext.com) |

## Install in Claude Desktop

1. Download `giantcontext-files.mcpb` from the [releases page](https://github.com/giantcontext/mcp-files/releases).
2. Open the file. Claude Desktop shows the extension and asks you to install it.
3. Leave the settings empty to sign in with your Giant Context account in the browser, or paste an API key.

Claude Desktop includes the Node.js the extension runs on, so there is nothing else to install.

### What the `.mcpb` file is

An MCP Bundle: one archive holding the built server, its icon and a
`manifest.json` describing both, which Claude Desktop installs in a single step
instead of asking you to edit a JSON config by hand. Anthropic renamed the
format from `.dxt`, so an older guide may call it that.

The manifest is what puts the settings screen there. It declares a `user_config`
block -- for this server an uploads folder and an optional API key -- and Claude
Desktop draws a folder picker and a text field from it, then passes what you
choose to the server as `GIANTCONTEXT_UPLOADS_FOLDER` and
`GIANTCONTEXT_API_KEY`. Nothing in the bundle is read from the network, and the
server inside it is the same one npm publishes.

`pnpm pack:mcpb` builds it.

## Use it

1. Put files in the `Giant Context Uploads` folder in your home folder. If you can't find it, ask Claude to open your uploads folder.
2. Tell Claude which project your uploads go into: "Upload to my Acme website project from now on." Claude keeps that choice, and later uploads go there without asking. An account with one project skips this step.
3. Ask Claude to upload: "Upload the screenshots in my uploads folder." To update a picture your pages already show, ask Claude to replace it: "Replace the email sends screenshot with the one in my uploads folder."

The first time, Giant Context's sign-in page opens in your browser. Allow access, and Claude finishes the upload.

A file that went up moves into the folder's `sent` folder, renamed `<name>--<file id><extension>`. A file that was refused stays where it is, and Claude tells you why.

## Connect another MCP client

This server runs on your computer, and that decides what can connect to it.

**A client that can start a command can use it.** Claude Code, OpenAI Codex, the
ChatGPT desktop app, Grok, Cursor, Windsurf, VS Code, Zed, LM Studio and the
Gemini CLI all start a local server and talk to it over stdio.

**A client that only accepts a web address cannot.** ChatGPT on the web and
claude.ai add remote connectors over HTTPS and never reach a `127.0.0.1`
address, so neither can read files from your disk. Giant Context's hosted server
at `https://mcp.giantcontext.com/mcp` is what those connect to, and it does
everything this one does except read your computer. For uploads from the web
clients, use Claude Desktop or the ChatGPT desktop app alongside them.

Both transports need [Node.js](https://nodejs.org) 20 or later.

### Over stdio

The client starts the server with `npx` and talks to it over standard input and
output. Three clients add it in one line, and everything after `--` is the
command that starts the server:

```bash
claude mcp add giantcontext-files -- npx -y @giantcontext/mcp-files   # Claude Code
codex mcp add giantcontext-files -- npx -y @giantcontext/mcp-files    # OpenAI Codex
grok mcp add giantcontext-files -- npx -y @giantcontext/mcp-files     # Grok
```

The rest are configured by file, in one of two shapes.

**JSON**, which Cursor, Windsurf, LM Studio, VS Code, Zed and the Gemini CLI
use:

```json
{
	"mcpServers": {
		"giantcontext-files": {
			"command": "npx",
			"args": ["-y", "@giantcontext/mcp-files"],
			"env": {
				"GIANTCONTEXT_UPLOADS_FOLDER": "/Users/you/Giant Context Uploads"
			}
		}
	}
}
```

**TOML**, which OpenAI Codex and Grok use if you would rather write the file
than run the command above:

```toml
[mcp_servers.giantcontext-files]
command = "npx"
args = ["-y", "@giantcontext/mcp-files"]

[mcp_servers.giantcontext-files.env]
GIANTCONTEXT_UPLOADS_FOLDER = "/Users/you/Giant Context Uploads"
```

`env` is optional in both. Any setting from the [settings table](#settings) goes
there.

| Client | Config | Key it nests the server under |
| --- | --- | --- |
| Claude Desktop | the `.mcpb` above, or its own config file | `mcpServers` |
| Claude Code | `claude mcp add` | — |
| OpenAI Codex, ChatGPT desktop | `~/.codex/config.toml` | `[mcp_servers.<name>]` |
| Grok | `~/.grok/config.toml` | `[mcp_servers.<name>]` |
| Cursor | `.cursor/mcp.json`, or `~/.cursor/mcp.json` | `mcpServers` |
| Windsurf | `~/.codeium/windsurf/mcp_config.json` | `mcpServers` |
| LM Studio | the Program tab, Install then Edit `mcp.json` | `mcpServers` |
| Gemini CLI | `~/.gemini/settings.json`, or `.gemini/settings.json` | `mcpServers` |
| VS Code | `.vscode/mcp.json` | `servers` |
| Zed | its `settings.json` | `context_servers` |

**Two of them do not call it `mcpServers`.** VS Code nests servers under
`servers` and Zed under `context_servers`, so a block copied from anywhere else
is accepted and then ignored. That is the single most common reason a server
never appears.

The ChatGPT desktop app, the Codex CLI and the Codex IDE extension share one
configuration, so adding it once reaches all three. Grok reads an existing
`~/.claude.json`, `.cursor/mcp.json` or `.mcp.json` as well as its own file, so
a server added for another client may already be there.

These paths move as clients change. If one of them is stale, the client's own
MCP documentation is the authority.

### Over Streamable HTTP

Start the server yourself and leave it running:

```bash
npx -y @giantcontext/mcp-files --http
```

It serves at `http://127.0.0.1:8740/mcp`. Pass `--port <n>` or set `GIANTCONTEXT_PORT` for another port.

A client must send the server's token with every request. The first start makes it and keeps it in `http-token` in the config directory, readable by you alone. Print the address and token for your client:

```bash
npx -y @giantcontext/mcp-files --print-client-config
```

It prints the JSON a client such as Cursor takes:

```json
{
	"mcpServers": {
		"giantcontext-files": {
			"type": "http",
			"url": "http://127.0.0.1:8740/mcp",
			"headers": { "Authorization": "Bearer <the token>" }
		}
	}
}
```

In Claude Code, pass the same header:

```bash
claude mcp add --transport http giantcontext-files http://127.0.0.1:8740/mcp --header "Authorization: Bearer <the token>"
```

The server listens on `127.0.0.1` only, so no other computer can reach it. It refuses a request addressed to any other host and a request that carries a browser's `Origin` header, so a web page you visit cannot use it either, and it refuses a request without its token, so another program on this computer that cannot read your files cannot use it. A program running as you can read the token, as it can read the sign-in beside it. Every client connected to it shares one sign-in and one chosen project.

Claude Desktop runs local servers over stdio, so use the extension there.

## Signing in

The server signs in one of two ways.

- **Browser (the default).** The first call that needs an account opens Giant Context's sign-in page. Allow access, and the call carries on. The sign-in can upload files and nothing else: it reads who you are and lists your organizations and projects to choose one, and every other part of your account refuses it. If you take longer than 40 seconds, Claude gives you the link and asks you to try again once you have allowed access. The sign-in renews itself each time the server uses it, and asks again after 30 days without use.
- **API key.** Set `GIANTCONTEXT_API_KEY`, or paste the key in the Claude Desktop extension's settings. Create a key on the API Keys tab of your profile in the Giant Context console. The key acts as you, so files uploaded with it are yours in the library.

Ask Claude to sign out to revoke the browser sign-in and forget the chosen project. To stop using a key, remove it from the settings or revoke it in the console.

## Settings

Claude Desktop sets the uploads folder and the API key from the extension's settings. Other clients set any of these in the server's environment.

| Variable | Default | Meaning |
|---|---|---|
| `GIANTCONTEXT_UPLOADS_FOLDER` | `~/Giant Context Uploads` | The folder files are uploaded from |
| `GIANTCONTEXT_API_KEY` | none | A `gct_` API key. Without one, the server signs in through the browser |
| `GIANTCONTEXT_TRANSPORT` | `stdio` | `stdio`, or `http` to serve Streamable HTTP |
| `GIANTCONTEXT_PORT` | `8740` | The port Streamable HTTP listens on |
| `GIANTCONTEXT_CONFIG_DIR` | `~/.config/giantcontext-mcp-files` | Where the browser sign-in and the chosen project are kept |
| `GIANTCONTEXT_API_URL` | `https://api.giantcontext.com` | The Giant Context API |
| `GIANTCONTEXT_SIGN_IN_URL` | `https://mcp.giantcontext.com` | The OAuth server the browser sign-in uses |

Both addresses must be `https`, or `http` to `127.0.0.1`, `[::1]` or `localhost`. The server will not start with any other.

On the command line, `--http` and `--port <n>` take precedence over `GIANTCONTEXT_TRANSPORT` and `GIANTCONTEXT_PORT`. `--print-client-config` prints what an HTTP client connects with, and `--help` prints the usage.

## Tools

| Tool | Does |
|---|---|
| `listUploads` | Lists the files waiting in the uploads folder, oldest first, and says why any of them cannot go up |
| `openUploadsFolder` | Opens the uploads folder in Finder or File Explorer |
| `listProjects` | Lists the projects you can upload into, by organization, and which one is chosen |
| `chooseProject` | Chooses the project uploads go into from this computer, kept until you choose another |
| `uploadFiles` | Uploads named files into the chosen project's library, or into a project the call names, with visibility for the call or for each file |
| `replaceFiles` | Puts named files in place of files already in the library, each by its id: a file keeps its id, and every page that prints it is republished with the new one |
| `signIn` | Says who uploads go in as, or opens the sign-in page |
| `signOut` | Signs this computer out, revokes its access and forgets the chosen project |

A replacement must be the same type as the file it replaces, a PNG for a PNG. Its address changes with it, so no browser or cache keeps showing the old one, and an image is described again for its alt text, title and caption.

Files go up private unless you ask otherwise, so a picture a page prints is sent public. A public file is a fact: any website can load it, and the project's AI may quote and cite it. A private file is context: only the project's members see it, no website can load it, and the AI uses it to shape what it writes without quoting it.

## What it reads and sends

- It reads only files that sit directly in the uploads folder. It refuses a name with a path separator, a hidden file and a symbolic link, so a chat cannot point it at anything else on your disk.
- It sends each file to the Giant Context API over HTTPS, as the signed-in person. A file can be up to 20 MB, and one call can upload 50 files.
- It keeps the browser sign-in and the chosen project in files only your user account can read.

## Privacy Policy

The full policy is at [giantcontext.com/en/privacy](https://giantcontext.com/en/privacy). For this server:

- **Collected:** the files you name in an upload, with any title and description, and the account you sign in with. The server has no analytics of its own.
- **Used for:** storing the files in your project's library. Giant Context reads text from documents and describes images so the library can be searched.
- **Shared with:** Google Cloud, which hosts the files, and the AI providers the policy names, which process them. Anyone with a public file's address can open it.
- **Kept:** until you delete the file. A deleted file stays in the trash for up to 30 days, and backups clear within 120 days.
- **Contact:** privacy@giantcontext.com

## How signing in works

The browser sign-in is OAuth 2.1, on the same consent page Giant Context's hosted connector uses. The server registers itself as a public client, opens the authorization page, and receives the code on a loopback address (`http://127.0.0.1:<port>/callback`). It exchanges the code with a PKCE (S256) verifier, so it has no client secret to keep. The access token lasts an hour. The server renews it with the refresh token, which the authorization server replaces on every use, so the server runs one renewal at a time and saves the new token before anything else reads it.

With an API key, the server exchanges the key at `POST /auth/token` for an hour-long token and renews it five minutes before it expires.

## Development

```bash
pnpm stamp:version      # copies package.json's version into the other manifests
pnpm install
pnpm build              # dist/index.js, one file with its dependencies bundled
pnpm test               # vitest
pnpm typecheck          # tsc
pnpm pack:mcpb          # dist/giantcontext-files.mcpb for Claude Desktop
pnpm generate:contract  # rewrites the API contract the tests check calls against
```

| Path | Holds |
|---|---|
| `src/index.ts` | The command: reads the settings and serves over stdio or HTTP |
| `src/server.ts` | The tools, and the account every connection shares |
| `src/http.ts` | The Streamable HTTP transport and the requests it refuses |
| `src/upload.ts`, `src/project.ts` | Choosing a project and uploading into it |
| `src/folder.ts` | The uploads folder: listing, the guarded read, the move to `sent` |
| `src/api.ts` | The Giant Context API calls |
| `src/auth/` | The API key and browser sign-ins |
| `manifest.json` | The Claude Desktop extension |
| `server.json` | The MCP Registry entry |
| `.claude-plugin/`, `.cursor-plugin/`, `skills/` | The plugin for Claude Code, Cowork, Cursor and Grok |
| `logo.png`, `favicon.ico` | Artwork for directory listings |

`generate:contract` reads the API's OpenAPI spec from `GIANTCONTEXT_API_URL` (default `http://127.0.0.1:5175`) at `/docs/json`, or from the file `OPENAPI_SPEC_FILE` names. The contract test runs each API call the server makes against that record, so a change in the API's routes fails the test before it fails an upload.

## License

MIT
