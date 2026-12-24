# Installing Giant Context Files

A local MCP server that uploads files from one folder to a Giant Context project. It needs Node.js 20 or later and a Giant Context account.

Add this to the client's MCP settings under `mcpServers`:

```json
{
	"mcpServers": {
		"giantcontext-files": {
			"command": "npx",
			"args": ["-y", "@giantcontext/mcp-files"]
		}
	}
}
```

No API key or environment variable is required. The first call that needs an account opens Giant Context's sign-in page in the browser.

Optional environment variables:

- `GIANTCONTEXT_UPLOADS_FOLDER`: the folder to upload from. The default is `Giant Context Uploads` in the home folder.
- `GIANTCONTEXT_API_KEY`: a Giant Context API key, for a computer with no browser.

To check the install, call `list_uploads`. It works without signing in and returns the folder path and the files waiting in it.
