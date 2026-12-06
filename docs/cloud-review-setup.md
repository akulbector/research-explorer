# Setting up the scheduled Claude review (for a cloud Claude Code session)

These steps are for a Claude Code session running in a cloud environment with this repository. The goal is a daily scheduled task that reviews the Research Explorer library on the owner's Claude subscription.

## What the review does

The app is deployed at `https://research-explorer-feed.vercel.app`. Three endpoints serve the review. All three require the header `Authorization: Bearer <AGENT_TOKEN>`:

- `POST /api/agent/refresh?mode=classics` (also `rising` and `timemachine`) fetches that mode's daily lists from OpenAlex and saves them. The feed shows only these saved lists, so the task must call all three on every run. The context response lists the three URLs in `refresh_urls`, and its instructions tell the task to call them first.
- `GET /api/agent/context` returns instructions, the categories, the papers the owner added with their current placements, liked and disliked papers, previous suggestions, the last run, and the URL to post results to.
- `POST /api/agent/suggestions` stores the review. Placements take effect right away, except ones the owner set by hand. New categories and changes to categories wait in the Library page until the owner accepts or dismisses them.

The code is in `src/lib/suggest.ts` (`AGENT_INSTRUCTIONS`, `SuggestionsInput`) and `src/app/api/agent/`.

## The token

`AGENT_TOKEN` is set in the Vercel project `research-explorer` and in the owner's local `.env.local`. It is not in this repository. Do not put it in the task prompt, an environment variable, a setup script or a commit, because all of those are stored as plain text. Store it only as a network secret on the environment, for host `research-explorer-feed.vercel.app`, header `Authorization`, value `Bearer <token>`. If you have a tool for requesting credentials (for example `request_credential`), use it to ask the owner for the token. Otherwise, ask the owner to add the network secret in Settings, and wait for them to confirm that it is saved.

## Steps

1. Call `get_environment` for this session's environment.
2. Create a personal environment named `research-explorer` with `create_environment`:
   - `allowed_hosts`: `["research-explorer-feed.vercel.app"]`. The review needs no other host.
   - `allow_package_managers`: false. `allow_mcp_servers`: false.
   - No environment variables and no setup script.
   - `repositories`: `["akulbector/research-explorer"]`, if the session has it attached.
   - `switch_session`: `"network_only"`, so this session can test the endpoint in step 4.
3. Add the network secret described above.
4. Test it: `curl -s https://research-explorer-feed.vercel.app/api/agent/context` must return JSON with an `instructions` key. A 401 response means the header is missing or wrong.
5. Create the scheduled task with `create_trigger`:
   - `name`: `Research Explorer daily review`
   - `environment_id`: the new environment's id
   - `create_new_session_on_fire`: true
   - `connectors`: `[]`
   - `cron_expression`: once a day, at a time the owner chooses. If the owner gives no time, use `CRON_TZ=America/New_York 17 21 * * *` (21:17 New York time).
   - `initiation`: `human_request`
   - `prompt`:

     ```text
     Review my Research Explorer library.
     1. GET https://research-explorer-feed.vercel.app/api/agent/context (the environment adds the Authorization header).
     2. Follow the "instructions" field in the response, using the categories and papers it contains. Its first step, calling every URL in "refresh_urls", applies on every run.
     3. If there is anything to place or suggest, POST the JSON to the "post_suggestions_to" URL with Content-Type: application/json. If the instructions say nothing has changed, post nothing.
     4. Reply with one or two sentences on what you posted.
     ```

6. Run the task once with `fire_trigger`. When it finishes, check that the Classics, Rising and Time machine tabs on the site show lists with today's date, and that `last_run` in `/api/agent/context` shows the new run. If the run posted no suggestions, `last_run` stays unchanged; that is correct when the library has not changed.
7. Tell the owner the task's name and schedule, and that results appear on the Library page.

## Other open items

- `OPENALEX_API_KEY` is set on Vercel (production and development). The owner keeps it in Bitwarden Secrets Manager as `OPENALEX_KEY`.
- `S2_API_KEY` (free, https://www.semanticscholar.org/product/api#api-key-form) is optional. It makes the Rabbit hole and For you modes more reliable.
