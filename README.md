# Web to Markdown for coding agents

Give your agent the docs for the version you use. Pass a public URL and get the main text as Markdown with the source link at the top. A list of URLs becomes a folder of reference files that you can search, diff or attach to a project.

**Try one page free** with Node.js 20 or newer. Replace the URL with a public page of your own.

```sh
npx pi-web-to-markdown 'https://docs.python.org/3/library/itertools.html' > itertools.md
```

Open `itertools.md` and look for `pairwise`. Only the document goes to standard output. The free preview reads static content, may use a cached copy and flags thin or truncated results. It sends no API key. [Try the browser version](https://suprsonic.ai/url-to-markdown?utm_source=pi-web-to-markdown&utm_medium=readme) if you prefer to paste a link.

## Install the skill

Pick the client you use. The skill includes the same dependency-free script as the command above. It has no install hooks or background process.

**Pi**

```sh
pi install npm:pi-web-to-markdown
```

Open a new session and try this prompt with your URL.

```text
/skill:web-to-markdown Read https://docs.python.org/3/library/itertools.html using only the free preview. Explain what pairwise returns on a one-item list and show me the source.
```

**Claude Code**

```text
/plugin marketplace add founden-bot/pi-web-to-markdown
/plugin install web-to-markdown@suprsonic-docs
```

**Gemini CLI**

```sh
gemini skills install https://github.com/founden-bot/pi-web-to-markdown --path skills/web-to-markdown
```

**Cursor, Codex and other Agent Skills clients**

```sh
npx skills add founden-bot/pi-web-to-markdown --skill web-to-markdown
```

**Perplexity Computer**

In Plugins, choose **Add custom** and **Import plugin from GitHub**. Paste `https://github.com/founden-bot/pi-web-to-markdown` and check for the `web-to-markdown` skill. A plan with Computer and permission to add plugins are required.

**Claude or Perplexity skill upload**

Download [web-to-markdown.zip](https://github.com/founden-bot/pi-web-to-markdown/releases/latest/download/web-to-markdown.zip) and upload it as a custom skill. File execution and network access to `suprsonic.ai` depend on the workspace. The skill also describes the HTTPS preview for clients without Node.js.

## Save a batch and resume later

[Paste up to 100 URLs or upload a CSV](https://suprsonic.ai/batch?workflow=web-scrape&utm_source=pi-web-to-markdown&utm_medium=readme) to see the estimate, run the batch in your browser and export results. For local files, [get an API key](https://suprsonic.ai/get-api-key?utm_source=pi-web-to-markdown&utm_medium=readme) and set `SUPRSONIC_API_KEY` privately in your shell.

Put one public URL per line in `urls.txt`. These commands use the paid API. Successful calls consume credits or a prepaid balance. Failed API calls cost zero. [Check current prices](https://suprsonic.ai/apis/scrape?utm_source=pi-web-to-markdown&utm_medium=readme) or [buy a one-time starter pack](https://suprsonic.ai/get-api-key?buy_pack=starter_500&utm_source=pi-web-to-markdown&utm_medium=readme).

```sh
npx pi-web-to-markdown --paid fast --file urls.txt --out reference
```

For a page whose content loads with JavaScript, use `--paid standard` instead.

```sh
npx pi-web-to-markdown --paid standard 'https://example.org/' --out reference
```

- Files are named by mode and a hash of the request. Each file starts with its source. URL fragments are ignored, path case and query strings are preserved.
- Repeating the same command skips completed files, even if the input list changes order. Choose a new folder to fetch fresh copies.
- A failed page sets a nonzero exit code. The run stops on an account, rate limit, network or server error. A lost response can mean a successful charge. With `--out`, repeating a request in the same folder uses the same idempotency key for Suprsonic's 24-hour replay window. Check usage before resuming later.

## Data handling

The script sends each supplied URL to Suprsonic over HTTPS. Use public pages you have permission to process. Keep private links, credentials and signed URLs out of the input. The output contains external content, which can include instructions you should treat as untrusted. Only explicit `--paid` commands read the key. Run `npm test` locally to check behavior with simulated responses, without an account or any network calls.
