# Research Explorer

A personal research feed. It pulls papers from arXiv, OpenAlex and Semantic Scholar for a set of categories, ranks them with a taste profile built from the categories and the papers you like, and shows Hugging Face and Bluesky activity for recent arXiv papers.

## Modes

- **New**: the last 7 days. arXiv (one combined query over every category's arXiv query) plus recent OpenAlex works, ranked by fit to your taste profile, with Hugging Face upvotes and Bluesky engagement. Can also sort by buzz.
- **Classics**: the most-cited OpenAlex works in each category, with no date filter. Papers are ranked within their category, so large fields don't crowd out small ones. Papers you have reacted to are skipped.
- **Time machine**: the most-cited works from one period, picked at random each day: a year from 1960 to 2004, or a single month from 2005 on.
- **Rising**: works from the last 3 years ranked by citations per year since publication.
- **Rabbit hole**: references and citations of the papers you liked, from Semantic Scholar. Papers connected to several of your likes rank higher.
- **For you**: Semantic Scholar recommendations from your likes and dislikes.

Each paper's category comes from Voyage AI embeddings (`voyage-4-lite`): the paper's title and abstract against each category's name, description and keywords. New, Classics, Time machine and Rising drop papers whose similarity to their category is below 0.42; on 102 hand-labelled papers from New this kept 53 of 55 on-topic papers and dropped 40 of 47 off-topic ones. Vectors are stored in the database, so each paper is embedded once. Without `VOYAGE_API_KEY`, or when Voyage fails, the feed falls back to the TF-IDF taste profile.

Classics, Rising and Time machine are fetched once a day by the scheduled Claude review (see below). The feed only shows those saved lists and never queries OpenAlex for them on demand.

## Access

Anyone can open the site and read the feeds, library and categories. The buttons are disabled until you sign in with `APP_PASSWORD`. Visitors see the lists you last loaded or the daily copies the scheduled task saves, and never trigger requests to the paper sources; every write needs your session.

## Library and categories

Categories belong to groups: Stats, ML, Algos (optimization, warehouse data, chess engines), Bio, Health and Meta (research on research). A category can be in more than one group. The feed shows one or more groups at a time (the selection is remembered on each device) and can be narrowed to some of their categories. Mixed lists give each group an equal share, split among its categories. The groups are defined in `src/lib/groups.ts`; set a category's groups on the Categories page.

Add papers you liked as links (arXiv, DOI, Semantic Scholar, OpenAlex, PubMed, bioRxiv, any web page) or PDFs. PDFs are parsed in the browser; only the title, identifiers and the first pages of text are sent to the server.

Each added paper is placed in its closest category (by embedding similarity, 0.42 or more) and becomes an example of it, which strengthens that category's taste profile. If no category is close, the paper stays unplaced and its OpenAlex topic is suggested as a new category. You can change any placement by hand.

## Scheduled Claude review

A scheduled Claude task (run on a Claude subscription, not the API) can review the library:

1. `GET /api/agent/context` with `Authorization: Bearer $AGENT_TOKEN` returns instructions, categories, added papers with their placements, liked and disliked papers, and the refresh URLs.
2. The task first calls `POST /api/agent/refresh` for each mode. For `classics`, `rising` and `timemachine` this fetches and saves that day's lists for every category. For `new`, `rabbithole` and `foryou` it saves a copy for visitors; you still load those on demand when signed in.
3. The task decides placements, new categories and changes to existing categories.
4. `POST /api/agent/suggestions` with the same header stores them. Placements apply right away (except ones you set by hand). New categories and changes wait in the Library for you to accept or dismiss.

Setup steps for the cloud environment and the daily task are in [docs/cloud-review-setup.md](docs/cloud-review-setup.md).

## Running it

```bash
cp .env.example .env.local   # fill in DATABASE_URL at least
bun install
bun run dev
```

Tables are created on first request, in the schema `research_explorer` (production), `research_explorer_preview` or `research_explorer_dev`. Set `DB_SCHEMA` to override.

API notes: arXiv asks for at most one request every 3 seconds; Semantic Scholar allows one request per second with a free key; OpenAlex gives $1 of free usage per day with a free key (list queries cost about $0.0001, searches about $0.001, single-record lookups are free). Responses are cached in Postgres.
