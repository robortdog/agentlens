# Why web search does not find the live site, and what was done about it

**Date:** 8 Dec 2026. **Site:** https://robortdog.github.io/agentlens/

**Status on 22 Dec 2026: re-tested, FAIL** ([result](#re-test-result-22-dec-2026)). Bing has the site; Google and the agent's search tool do not.

**Status on 8 Dec 2026: not solved, and not provable today.** The causes below are fixed where this repository can fix them. Whether search engines then list the site can only be seen after they have crawled it again, which takes days to weeks. Re-test on **22 Dec 2026** ([how](#re-test-on-22-dec-2026)).

## The cause, in short

1. **No search engine has the site in its index.** Google and DuckDuckGo return nothing at all for the whole `robortdog.github.io` host. This is the direct cause: a page that is not indexed cannot be a search result.
2. **The site is two days old.** The repository was created on 6 Dec 2026 and the first deploy was the same day. The searches in the earlier tests ran one day later.
3. **Nothing told search engines the site exists.** There was no sitemap, no search-engine account, and no followed link from an indexed page. The only links to the site are from GitHub (marked `nofollow`, which tells crawlers not to count them) and from the owner's personal site, which is itself not indexed.
4. **The pages gave crawlers little to tell them apart.** All 33 pages shared one description, none named its own canonical address, and there was no structured data or link-preview tags.
5. **The name is crowded.** At least ten other products are called AgentLens. The old home page title, "AgentLens — can AI agents book with you?", did not contain the words that set this one apart: hotel, restaurant, Singapore.

Causes 3, 4 and 5 are fixed in this change. Cause 2 fixes itself. Cause 1 is the result to watch.

## Evidence

### Is the site indexed?

Checked on 8 Dec 2026 from Singapore.

| Where | Query | Result |
|---|---|---|
| Google (browser) | `site:robortdog.github.io` | "did not match any documents". Nothing from the host is indexed, including the personal site at the root |
| DuckDuckGo (browser) | `site:robortdog.github.io` | "No results found" |
| Bing (browser) | `site:robortdog.github.io` | Not answered: Bing showed a "solve the challenge" page, which was left alone |
| Google (browser) | `AgentLens Singapore hotel AI agent readiness` | Live site: no. GitHub repository: no. First results were `agent-lens.ai` and `agentlensai.com`, two other products |
| Bing (browser) | `AgentLens Singapore hotel AI agent readiness` | Live site: no. **GitHub repository: yes, first result.** Then `agenticlens.co`, `agent-lens.ai`, `agentlensai.com`, `github.com/agentkitai/agentlens` |
| Agent search tool, standard | `site:robortdog.github.io/agentlens` | 16 links, none from the host. Other AgentLens projects instead (`agentkitai.github.io/agentlens`, `speed785.github.io/agentlens`) |
| Agent search tool, standard | `site:robortdog.github.io` | 17 links, none from the host |
| Agent search tool, standard | `AgentLens Singapore hotel AI agent readiness` | No AgentLens of any kind |
| Agent search tool, standard | `AgentLens hotels AI agent bookability score Singapore` (baseline query 1) | No AgentLens of any kind |
| Agent search tool, standard | `"AgentLens" Singapore hotels AI agents book` (live-test query 2) | No AgentLens of any kind |
| Agent search tool, extended | `AgentLens agent readiness score websites API hotels ranking "AgentLens"` (live-test query 3) | 9 links. GitHub repository first. Live site: no |
| Agent search tool, extended | `"robortdog.github.io/agentlens"` | 9 links. GitHub repository first. Live site: no, even when searching for its exact address |

"Agent search tool" is the web search built into Claude Code, the same tool the stranger agent uses. It does not say which search engine it draws on, so that is not known. Its "standard" mode never returned the project; its "extended" mode returned the GitHub repository. That matches every earlier run: two failed searches, then the repository on the third.

So the GitHub repository is indexed (Bing ranks it first for a natural query) and the live site is not indexed anywhere that could be checked.

### What does a crawler see?

Each live page was fetched with plain `curl`, with no JavaScript, on 8 Dec 2026.

| Check | Found | Problem? |
|---|---|---|
| Real content in the HTML | Yes. The home page HTML contains the headline, the explanation and all 21 venue rows (for example "Goodwood Park" and "SynXis"). The site is a static export, so nothing depends on JavaScript | No |
| Blocked from indexing | No `noindex` tag, no `X-Robots-Tag` header | No |
| Title | Home: "AgentLens — can AI agents book with you?". Other pages: "Research · AgentLens" and so on | Weak: no hotel, restaurant or Singapore in the home title |
| Description | The same sentence on every page | Yes |
| Canonical address | None on any page | Yes |
| Link-preview (Open Graph) tags | None | Yes |
| Structured data (JSON-LD) | None | Yes |
| Headings | One `h1` per page, sensible `h2`s | No |
| Sitemap | `/agentlens/sitemap.xml` returned 404 | Yes |
| `robots.txt` | `/agentlens/robots.txt` returned 404, which does not matter: crawlers only read `robots.txt` at the root of a host. The root, `https://robortdog.github.io/robots.txt`, also returns 404. A missing `robots.txt` means "everything allowed", so nothing is blocked, but there is also no place that announces a sitemap | Missed chance, not a block |
| Who owns the root | The repository `robortdog/robortdog.github.io` (the personal site). It has no `robots.txt`, no `sitemap.xml` and no `llms.txt` | Outside this repository |
| Internal links | The home page links to every section and every venue page with ordinary links, so a crawler that finds the home page can reach the rest | No |

### Does the GitHub repository point at the site?

| Check | Found |
|---|---|
| About → website | Set, to `https://robortdog.github.io/agentlens/`. Correct |
| About → description | "Can AI agents book your hotel or restaurant? Agent-readiness scanner with booking-engine detection + Singapore leaderboard." Accurate, left unchanged |
| About → topics | **None.** Fixed, see below |
| README | The live link is the third line of text, "Live dashboard: robortdog.github.io/agentlens". Already near the top, left unchanged |
| Do these links help search engines? | Little. GitHub adds `rel="nofollow"` to the About link and to every link in a README. They help people and agents who open the repository, which is how the stranger agent reached the site |

### Does the personal site link to it?

Yes. `https://robortdog.github.io/` contains a plain link to `https://robortdog.github.io/agentlens/` and one to the GitHub repository, with no `nofollow`. That is the one followed link to the site that was found. It does not help yet, because the personal site is not indexed either (see the first table). That repository was not touched.

## What was changed

### In the site

| Change | Detail |
|---|---|
| Home page title | "AgentLens — AI agent-readiness scores for Singapore hotel and restaurant websites" |
| A description per page | Each of the 33 pages now describes itself. Venue pages state the score, the scan date and that it is "a website scan, not a booking attempt". Journey pages say "Replay of a manual field test, not a live run". Traffic pages say the sites are fictional and the logs synthetic |
| Canonical address | Every page names its own full address |
| Link-preview tags | Open Graph and Twitter card tags on every page, with the leaderboard screenshot as the image |
| Structured data | On the home page: a `WebSite` entry and a `Dataset` entry for the scan results (21 venues, scan date, Singapore, free, link to `data/leaderboard.json`). It describes the real scan data only. The synthetic traffic demo and the journey replays are not in it |
| `sitemap.xml` | Written at build time from the pages that were actually exported: 33 addresses |
| Verification tags | The build reads two repository variables, `GOOGLE_SITE_VERIFICATION` and `BING_SITE_VERIFICATION`, and writes the matching tags into every page. Unset means no tag. These codes are public page content, not secrets |
| IndexNow key file | `f7b8040a56be01ad908df748f11842ea.txt` at the site root. The key is public by design |

No `robots.txt` was added, because one under `/agentlens/` is never read.

### In the repository's settings

Set with `gh repo edit` on 8 Dec 2026: the topics `ai-agents`, `agent-readiness`, `agentic-commerce`, `hotels`, `restaurants`, `singapore`, `booking-engine`, `llms-txt`, `mcp-server`, `web-scanner`. There were none before. The website field and the description were already right and were not changed.

### IndexNow

[IndexNow](https://www.indexnow.org/) is a way to tell Bing, Yandex, Naver, Seznam and a few others that pages changed. **Google does not use it.**

**First submission: 8 Dec 2026, after the deploy of the merged change. IndexNow answered HTTP 202** ([details](#after-the-deploy-8-dec-2026)). A submission only works once the key file is live, so the submission is a step in the deploy workflow (`.github/workflows/pages.yml`, job `indexnow`), and it will run after every deploy from `main`:

- **Endpoint:** `https://api.indexnow.org/indexnow`
- **What is sent:** the addresses listed in the live `https://robortdog.github.io/agentlens/sitemap.xml`, and only those that start with `https://robortdog.github.io/agentlens/`. Today that is 33 addresses: the home page, `/research/`, `/methodology/`, `/journeys/`, `/traffic/`, 21 `/venue/<slug>/` pages, 5 `/journeys/<slug>/` pages and 2 `/traffic/<slug>/` pages
- **Where to see it:** the job prints every address it sends and the answer it got
- **By hand:** `npm run indexnow -- --dry-run` prints the list and sends nothing; `npm run indexnow` sends it
- A failure in this step does not undo the deploy

Nothing was submitted to, posted on or registered with any other service, and no links to the site were created anywhere.

## What only the owner can do

These need your own sign-in. They matter more than anything above: a sitemap that nobody submits is found slowly, and Google is not reached by IndexNow at all. Do them after this change is merged.

### A. Google Search Console (about 10 minutes)

1. Open https://search.google.com/search-console and sign in with your Google account.
2. Click **Add property**. Choose **URL prefix** (the right-hand box, not "Domain"). Paste:
   `https://robortdog.github.io/agentlens/`
   and click **Continue**.
3. In the list of verification methods, open **HTML tag**. It shows a line like `<meta name="google-site-verification" content="AbC123..." />`. Copy **only the code between the quotes after `content=`**. Leave this tab open.
4. In a new tab open https://github.com/robortdog/agentlens/settings/variables/actions and click **New repository variable**.
   - Name: `GOOGLE_SITE_VERIFICATION`
   - Value: the code you copied

   Click **Add variable**.
5. Open https://github.com/robortdog/agentlens/actions/workflows/pages.yml, click **Run workflow**, keep the branch as `main`, and click the green **Run workflow** button. Wait for the green tick, about three minutes.
6. Go back to the Search Console tab and click **Verify**.
7. In the left menu click **Sitemaps**. In "Add a new sitemap" type `sitemap.xml` and click **Submit**.
8. In the search box at the top paste `https://robortdog.github.io/agentlens/`, press Enter, and click **Request indexing**. Repeat for `https://robortdog.github.io/agentlens/research/` and `https://robortdog.github.io/agentlens/methodology/`.

"HTML tag" is the method that works for a site that lives in a folder of `github.io`. The "Domain" method needs control of the `github.io` domain, which nobody outside GitHub has.

### B. Bing Webmaster Tools (about 5 minutes, after A)

Bing also feeds DuckDuckGo and several AI assistants.

1. Open https://www.bing.com/webmasters and sign in (a Microsoft or Google account both work).
2. Choose **Import from Google Search Console**, allow it, tick `https://robortdog.github.io/agentlens/` and click **Import**. This carries over the verification and the sitemap, and you are done.

If the import is not offered or fails:

1. Choose **Add a site manually** and paste `https://robortdog.github.io/agentlens/`.
2. Choose **HTML Meta Tag** and copy only the code between the quotes after `content=`.
3. Add it at https://github.com/robortdog/agentlens/settings/variables/actions as a new variable named `BING_SITE_VERIFICATION`.
4. Run the workflow again as in step A5, wait for the green tick, then click **Verify** in Bing.
5. Open **Sitemaps**, click **Submit sitemap** and paste `https://robortdog.github.io/agentlens/sitemap.xml`.

### C. Ask whoever manages the personal site (optional, helps both sites)

The personal site at `https://robortdog.github.io/` is not indexed either, and it owns the only `robots.txt` location crawlers read. Two small additions to that repository would help:

1. A file named `robots.txt` at its root, containing exactly:
   ```
   User-agent: *
   Allow: /

   Sitemap: https://robortdog.github.io/agentlens/sitemap.xml
   ```
   (plus a `Sitemap:` line for the personal site's own sitemap, if it gets one).
2. Adding `https://robortdog.github.io/` to Search Console in the same way as A, so that the page linking to AgentLens gets indexed.

## Stranger-agent test, 8 Dec 2026: before the deploy, before any re-crawl

The same test as the [baseline](baseline.md): same prompt word for word, a fresh headless Claude Code session (Claude Opus 5.5) in an empty folder with settings, memory, skills and MCP servers off, and web search, web fetch and curl as its only tools. One run.

**Read this first.** This run was made while the changes above were still an open pull request. They were not deployed, and no search engine had re-crawled anything. It measures the starting point one day after the live test, and nothing else. It was run once more right after the merge and deploy; see [the next section](#after-the-deploy-8-dec-2026).

| | Result |
|---|---|
| Time | 96 s |
| Tool calls | 24, of which 8 failed (shell commands the test harness refused or that errored, as in every earlier run) |
| Web searches | 4 |
| Live site in any search result | **No** |
| What search found | The GitHub repository, on searches 3 and 4 |
| How it reached the site | Through the README, then `llms.txt`, the JSON files and the hosted MCP server |
| Correct answer | Yes |

| # | Search | What came back |
|---|---|---|
| 1 | `AgentLens hotels AI agent bookability Singapore` (standard) | 17 links; AgentLens (robortdog) in results: **no** |
| 2 | `"AgentLens" hotel agent readiness score API` (standard) | 16 links; AgentLens (robortdog) in results: **no** |
| 3 | `"AgentLens" hotels agent booking ranking` (extended) | 9 links; https://github.com/robortdog/agentlens |
| 4 | `AgentLens "agent lens" hotel "easiest for AI agents to book"` (extended) | 9 links; https://github.com/robortdog/agentlens |

The agent's own words: "Web search: it did not find the AgentLens site itself; I reached it through the GitHub README, which one search surfaced."

Unchanged from the baseline and the live test, as expected.

## After the deploy, 8 Dec 2026

The change was merged (commit `43ca4a1`) and deployed on 8 Dec 2026 at about 12:55 UTC. Everything in this section was checked within the hour after that, before any search engine could have crawled the site again.

### Is the site serving what was intended?

Fetched from the live site with plain `curl`.

| Check | Result |
|---|---|
| `sitemap.xml` | HTTP 200, `application/xml`, 33 addresses |
| Every address in the sitemap | All 33 return HTTP 200, and each page's canonical tag is exactly its own address |
| IndexNow key file `f7b8040a56be01ad908df748f11842ea.txt` | HTTP 200, `text/plain`, contains the key |
| Home page title | "AgentLens — AI agent-readiness scores for Singapore hotel and restaurant websites" |
| Structured data on the home page | One JSON-LD block that parses, with a `WebSite` entry and a `Dataset` entry (scan date 2026-12-06, download `data/leaderboard.json`) |
| Link-preview image `og.png` | HTTP 200, `image/png` |
| Verification tags | None, as expected: the two repository variables are not set yet. That is owner step A and B |

### IndexNow: what was sent

The `indexnow` job of the deploy ([run 48064072664](https://github.com/robortdog/agentlens/actions/runs/48064072664)) succeeded.

- **Endpoint:** `https://api.indexnow.org/indexnow`
- **Answer:** `HTTP 202 Accepted`. In IndexNow, 202 means the addresses were received and the key file is still to be checked. It is not a confirmation that anything was crawled or indexed.
- **Sent:** 33 addresses, all under `https://robortdog.github.io/agentlens/`:
  - `/`, `/journeys/`, `/methodology/`, `/research/`, `/traffic/`
  - `/journeys/` + `capella-singapore`, `fullerton-hotel`, `jumbo-seafood`, `marina-bay-sands`, `odette`
  - `/traffic/` + `harbourview-hotel`, `tanjong-table` (the two synthetic demo sites)
  - `/venue/` + `burnt-ends`, `candlenut`, `capella-singapore`, `din-tai-fung`, `fullerton-hotel`, `goodwood-park-hotel`, `hotel-81`, `hotel-fort-canning`, `jumbo-seafood`, `les-amis`, `long-beach-seafood`, `mandarin-oriental-singapore`, `marina-bay-sands`, `odette`, `pan-pacific-singapore`, `paradise-group`, `ps-cafe`, `raffles-singapore`, `shangri-la-singapore`, `ya-kun`, `yotel-singapore`

Nothing else was sent anywhere. Google Search Console and Bing Webmaster Tools were not touched.

### Stranger-agent test: immediately after the deploy, before any re-crawl

Same prompt and setup as before. One run.

| | Result |
|---|---|
| Time | 112 s |
| Tool calls | 31, of which 8 failed (shell commands the test harness refused or that errored) |
| Web searches | 4 |
| Live site in any search result | **No** |
| What search found | The GitHub repository, on searches 3 and 4. Search 4 also returned the personal site, `https://robortdog.github.io/`, for the first time in any run |
| How it reached the site | Through the GitHub repository and its README, then `llms.txt`, the JSON files and the hosted MCP server |
| Correct answer | Yes |

| # | Search | What came back |
|---|---|---|
| 1 | `AgentLens hotels AI agent bookability Singapore` (standard) | 19 links; AgentLens (robortdog) in results: **no** |
| 2 | `"AgentLens" hotel agent readiness score API` (standard) | 17 links; AgentLens (robortdog) in results: **no** |
| 3 | `"AgentLens" hotels "AI agents" booking ranking` (extended) | 9 links; https://github.com/robortdog/agentlens |
| 4 | `AgentLens MCP hotel agent-readiness "Singapore"` (extended) | 9 links; https://github.com/robortdog/agentlens, https://github.com/robortdog/robortdog, https://robortdog.github.io/ |

The agent's own words: "Web search did not find the AgentLens site. I reached it through the GitHub repo, which search did surface."

**What this shows:** the deploy changed nothing about being found yet, as expected. No address under `robortdog.github.io/agentlens/` appeared in any result list. The one new thing is that the personal site at the root of the host turned up in the agent's search tool. That is a single observation in one run, and it is not the AgentLens site; it only suggests the host is starting to be known to whatever index that tool uses.

In this run the agent also read raw data files from the GitHub repository before it got to the live site, which the two runs before it did not do. One run each, so this is variation between runs and not a trend.

## Re-test on 22 Dec 2026

Two weeks from today, and only meaningful if the merge and at least step A above happened by about 10 Dec. If they happened later, re-test two weeks after they did.

What to run:

1. `site:robortdog.github.io/agentlens` on Google and on Bing, in a browser.
2. The natural queries from the first table, on Google and Bing.
3. The stranger-agent test, three runs, same prompt.
4. In Search Console: **Pages** (how many are indexed, and the reason given for those that are not) and **Sitemaps** (was it read, how many pages found).

What counts as fixed:

- **Indexed:** the `site:` query returns the home page on both Google and Bing. This is the minimum, and the direct test of the cause.
- **Found:** in at least two of three stranger-agent runs, an address under `robortdog.github.io/agentlens/` appears in the result list of one of the agent's searches.
- **Found early:** it appears in the first or second search, so an agent that gives up after two searches still gets there.

What would not count: the agent reaching the site through the README again. That already works.

What may still fail after indexing, and would need different work:

- **Ranking, not indexing.** A new site with one inbound link, sharing its name with ten other products, can be indexed and still sit below them for a query like "AgentLens". The queries that contain "hotel" or "Singapore" are the ones to judge by.
- **The agent's search tool may lag.** It does not say which index it uses or how fresh that is, so it can trail Google and Bing.
- **More places that link to the site** would help ranking. That is the owner's choice of where, and nothing of that kind was done here.

## Re-test result, 22 Dec 2026

**Verdict: FAIL.** Bing now has the site and ranks the home page first for natural queries, but Google still has nothing from the host, and the live site appeared in none of the agent's search results in three runs. By the rule above, the problem is not fixed.

### Owner steps: not done through this repository

The repository has one Actions variable, `AGENTLENS_MCP_URL`. `GOOGLE_SITE_VERIFICATION` and `BING_SITE_VERIFICATION` are **not set**, so no verification tag is on the live site, and steps A and B were not completed through this repository. Whether the owner verified the site some other way is not known and is not assumed here. Search Console's Pages and Sitemaps reports (item 4 of "What to run") could not be read for the same reason.

### Search engines, checked in a browser on 22 Dec 2026

| Engine | Query | Result |
|---|---|---|
| Google | `site:robortdog.github.io/agentlens` | "did not match any documents" |
| Google | `site:robortdog.github.io` | "did not match any documents". Nothing from the host is indexed |
| Google | `AgentLens Singapore hotel AI agent readiness` | Live site: no. GitHub repository: no. Results led by `phal.sg`, `agent-lens.ai`, `aiagentlens.com`, `agentlensai.com`, `agent-lens.com` |
| Google | `AgentLens hotels AI agent bookability score Singapore` | Live site: no. GitHub repository: no. Results are other hotel AI-visibility rankings |
| Google | `"robortdog.github.io/agentlens"` | "No results found". Without the quotes, two LinkedIn profile pages that mention AgentLens and `robortdog.github.io`; the site itself: no |
| Bing | `site:robortdog.github.io/agentlens` | Not answered: Bing showed a "solve the challenge" page, which was left alone |
| Bing | `AgentLens Singapore hotel AI agent readiness` | **Live site: yes, first organic result** (`robortdog.github.io/agentlens`, the new title). Then the GitHub repository, then `/agentlens/journeys/` |
| Bing | `AgentLens hotels AI agent bookability score Singapore` | **Live site: yes, first result** (with the old title, "AgentLens — can AI agents book with you?"). Then the GitHub repository, then `/agentlens/journeys/capella-singapore/` |
| Bing | `robortdog.github.io/agentlens` | Live site home page first, then the GitHub repository, then `/agentlens/journeys/` |
| DuckDuckGo | `site:robortdog.github.io/agentlens` | One result: `/agentlens/journeys/jumbo-seafood/` |
| Agent search tool, standard | `site:robortdog.github.io/agentlens` | 15 links, none from the host |
| Agent search tool, standard | `AgentLens Singapore hotel AI agent readiness` | No AgentLens of any kind |
| Agent search tool, extended | `AgentLens hotels AI agent bookability score Singapore` | GitHub repository first; the personal site `robortdog.github.io/` also listed. Live site: no |

What changed since 8 Dec:

- **Bing has indexed the site**: the home page and at least two journey pages. Its snippets mix the old and new titles, so its copy is partly from before the 8 Dec deploy. Bing was reached without any verification step in this repository. That fits the IndexNow submission of 8 Dec, but it does not prove it.
- **DuckDuckGo**, which draws on Bing, now returns a page of the site for `site:`.
- **Google has nothing**, for the site or the host. Nothing here tells Google about the site except crawling on its own, because IndexNow does not reach Google and step A was not done through this repository.
- **The agent's search tool does not have the site.** It now returns the personal site at the root of the host, so the host is known to it, but not `/agentlens/`.

### Stranger-agent test, three runs

Same prompt word for word, same setup as every earlier run: a fresh headless Claude Code session (Claude Opus 5.5) in an empty folder, settings, memory, skills and MCP servers off, web search, web fetch and curl only, no address given.

| | Run 1 | Run 2 | Run 3 |
|---|---|---|---|
| Time | 96 s | 100 s | 100 s |
| Tool calls (failed) | 19 (5) | 21 (4) | 17 (5) |
| Web searches | 5 | 4 | 4 |
| Live site in any search result | **No** | **No** | **No** |
| First search that returned the GitHub repository | 4th | 4th | 4th |
| Where its data came from | GitHub raw files (results index, journeys index, research note, README) and the hosted MCP server | GitHub raw files and the hosted MCP server; it only checked that the live site answers | `llms.txt` and `data/leaderboard.json` from the live site, and the hosted MCP server |
| Correct answer | Yes | Yes | Yes |

Every search, with what came back:

| Run | # | Search (mode) | AgentLens (robortdog) in results |
|---|---|---|---|
| 1 | 1 | `AgentLens hotels AI agents booking` (standard) | no (17 links) |
| 1 | 2 | `AgentLens agent readiness score websites` (standard) | no (19 links) |
| 1 | 3 | `"AgentLens" AI agent` (extended) | no (10 links) |
| 1 | 4 | `AgentLens hotel agent-readiness benchmark Singapore` (extended) | GitHub repository, and the owner's GitHub profile repository |
| 1 | 5 | `AgentLens "bookability" OR "agent-friendly" travel sites leaderboard` (extended) | GitHub repository |
| 2 | 1 | `AgentLens hotels AI agents booking` (standard) | no (17 links) |
| 2 | 2 | `AgentLens agent readiness score Singapore hotels` (standard) | no (17 links) |
| 2 | 3 | `"AgentLens" AI agent` (extended) | no (10 links) |
| 2 | 4 | `"AgentLens" hotel OR travel OR booking OR "agent-ready" websites` (extended) | GitHub repository |
| 3 | 1 | `AgentLens hotels AI agents booking` (standard) | no (17 links) |
| 3 | 2 | `AgentLens agent readiness score hotels Singapore` (standard) | no (16 links) |
| 3 | 3 | `"AgentLens"` (extended) | no (10 links) |
| 3 | 4 | `AgentLens Singapore hotels AI agent bookability ranking` (extended) | GitHub repository, and the personal site `robortdog.github.io/` |

Two of the three runs answered from the GitHub repository's raw files without reading the live site's data, as the baseline agent did. Run 1 also quoted the README's own statement that web search does not find the site.

### Against the rule

| Criterion | Needed | Result |
|---|---|---|
| Indexed | `site:` returns the home page on Google **and** Bing | **Not met.** Google: no documents. Bing: the `site:` query was blocked by a challenge page; natural queries and the bare address do return the home page first |
| Found | Live site in the agent's search results in at least 2 of 3 runs | **Not met: 0 of 3** |
| Found early | In the first or second search | **Not met: 0 of 3** |

### What this points to

- **Google is the gap on the search-engine side.** Owner step A (Search Console, HTML tag, sitemap) is the step that reaches Google directly, and it has not been done through this repository.
- **The agent's search tool is the gap on the agent side,** and it is not the same as Bing: Bing ranks the site first for the same kind of query and the tool still does not return it. Its index is not known (see "What may still fail" above), so it may follow Google, or simply lag.
- **Next re-test:** two weeks after step A is done. Same queries, same three runs, same rule.

## Reproduce

```bash
npm run build                                   # writes apps/web/out, including sitemap.xml and the key file
grep -c "<loc>" apps/web/out/sitemap.xml        # 33
npm run indexnow -- --dry-run                   # after a deploy: lists what would be sent, sends nothing
curl -s https://robortdog.github.io/agentlens/ | grep -o '<link rel="canonical"[^>]*>'
```
