# The test copy

A small second copy of the HQ for the customer research team: one container, one Worker called `hq-test`, one database of its own. It lives in a Cloudflare account of its own, so nothing in it can reach the live HQ. It is not built yet. This page grows with it.

## The five keys

They stand in GitHub, in the environment `test`, which only the branch `claude/project-thread-1xk1os` may use. Nobody sends one in a chat.

| Name | What it is |
| --- | --- |
| `TEST_CLOUDFLARE_API_TOKEN` | a token of the new account, with four rights on the whole account: Workers Scripts (Edit), Containers (Edit), Access: Apps and Policies (Edit), Access: Organizations, Identity Providers, and Groups (Read) |
| `TEST_DATABASE_URL` | the address of an empty Neon project: Postgres 16, Frankfurt, "Connection pooling" off |
| `TEST_ANTHROPIC_API_KEY` | a key of the workspace `hq-test`, which has its own limit |
| `TEST_PARALLEL_API_KEY` | a key for search and page reading |
| `TEST_PERSON_EMAIL` | who may sign in first |

## The job that looks at them

`.github/workflows/test-copy-keys.yml` looks at each key by itself and says in plain words what is missing or wrong, all of it in one run. It creates nothing, buys nothing and changes nothing.

- **It starts only when we ask.** Change `.github/look-at-test-keys.txt` on our branch, for example with the day and a word why. To run it again after a key was added: GitHub, Actions, "test copy keys", the last run, "Re-run jobs". There is no "Run workflow" button, because GitHub shows one only for files on `main`.
- **First it looks at the environment itself.** It says when `test` is not there, and when it is not limited to our one branch. GitHub makes an environment that a job names and that is not there, without any limit, so the keys are looked at only when `test` is there already.
- **A right to write is tried on something that does not exist.** "Delete the Worker `hq-test-key-look`" answers "there is none" to a token that may, and "you may not" to one that may not.
- **The live HQ is refused twice.** A token whose account holds `hq-access`, `hq-work` or `hq-record` is refused before any right is tried. A database that has tables without the note `hq-test` on it is refused before anything is tried in it.
- **The log is public.** It holds the names of the keys, our own words, and at most the number of an answer. Never a value, an address, an account or a provider's words.
- **What it cannot see:** the limit of a key, and whether money stands behind it. That shows at the first paid call.
