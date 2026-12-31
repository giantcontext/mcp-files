---
name: giant-context-upload-files
description: Upload images, PDFs and other files from this computer to a Giant Context project, or replace files already in its library. Use when the person wants local files on their Giant Context site or in its file library.
---

# Upload files to Giant Context

The `giantcontext-files` server reads files from one folder on this computer and sends them to a Giant Context project. Never read a file and pass its contents in a call.

If no connected server offers Giant Context Files' upload tools, stop and ask the person to install it from https://github.com/giantcontext/mcp-files. That page has the steps for Claude Desktop, Claude Code and other agents. It is free and runs on this computer.

## Upload

1. List the waiting uploads. If the file is missing, open the uploads folder and ask the person to put it there.
2. If no project is chosen and the account has several, list the projects, ask which one, and choose it.
3. Files go up private unless told otherwise, so no website can load them. Whether a file is public is the person's choice: ask for each picture a page will print, and upload it public only after a yes.
4. Upload the files by name. Give each screenshot or image a short description of what it shows.
5. Tell the person which files went up, with their addresses, and why any were refused.

## Replace

Use replace when the file is already on a page, such as a newer screenshot. It keeps the file's id, so every page that shows it updates.

You need the library file's id. A file uploaded from this computer carries it in its name in the `sent` folder, as `<name>--<file id>`. For any other file, look it up with Giant Context's hosted server if it is connected, or ask the person for it. The new file must be the same type as the old one.

Replacing changes live pages. Confirm which file is being replaced first.

## Sign in

The first call that needs an account opens Giant Context's sign-in page in the browser. If a call answers with a link, give it to the person and try again once they have allowed access.
