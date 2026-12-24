# The test copy

A small second copy of the HQ for the customer research team: one container, one Worker called `hq-test`, one database of its own. It lives in a Cloudflare account of its own, so nothing in it can reach the live HQ. The container and its Worker are built and tried on a machine. The job that puts them online comes next.

## When it is awake, and when it sleeps

Awake costs money, so nothing keeps it awake but a person who uses it or a job that runs. The code is `infra/test/keep.ts`.

- **Opening a page wakes it.** That took about 2 seconds on a machine with half a processor. The first visit after a deploy may take longer, because Cloudflare has to fetch the image.
- **It sleeps after 15 minutes without use**, unless a job runs or waits. A forgotten open tab does not count as use: what a page asks for by itself neither wakes it nor keeps it up.
- **A job is never cut by a deploy.** The new version starts when a person opens a page and no job runs.
- **A job that hangs ends 6 hours after the last use.**
- **Nothing wakes it by the clock.** Work that comes due while it sleeps starts with the next visit. Daily work belongs to a later group, and needs a clock then.
- **Its own disk is empty after each sleep.** Everything that must last is in the database.
- **A stranger cannot wake it.** Cloudflare Access asks for the sign-in first, and the Worker checks Access's signature once more before it starts anything.

To try the image on a machine with docker: `docker build --tag hq-test --file infra/test/Dockerfile .`, then `pnpm with-db bash infra/test/try-image.sh hq-test`.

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
