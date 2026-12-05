# Going live

This puts the HQ on https://hq.newworker.site. You set up five accounts by hand, once. Then one
workflow in GitHub does the rest, and you can run it again whenever you like.

What runs where: the HQ page and its API run as one Cloudflare Worker. The database is Neon in
Frankfurt, reached through Cloudflare Hyperdrive. Cloudflare Access stands in front: only the two
listed e-mail addresses get in, with a code sent by e-mail. Kept files go into one R2 bucket in
the EU. The file reader (the record service) runs in a Cloudflare container in the EU, with the
R2 key you make in step 9. A second, small Worker, `hq-record`, keeps that container running.
It has no address: nobody can call it, and it never calls the HQ.

Cost: Cloudflare Workers Paid is 5 dollars a month. Cloudflare Access is free for up to 50
people. R2 has a free monthly allowance, and we are far below it for now. Claude is paid per
call. Neon's Free plan has a limit to watch: see step 4. The file reader costs about 7 to 8
dollars a month more on Cloudflare, and it keeps the database awake: see "What the file
reader costs" below.

A second copy for judging a branch before it reaches main is described in "Staging" at the end
of this page. It is separate from everything below and never touches this one.

Never paste a key, a password or a database address into a chat, an issue or a file in the
repository. They go only into GitHub's secrets, in step 10.

Below, `person-one@example.com` and `person-two@example.com` stand for the two real addresses.

Checked against Cloudflare's, Neon's and Anthropic's own pages on 2026-11-27. Their screens
change. If a button has another name, look for the nearest match.

## 1. Cloudflare Workers Paid

1. Sign in at https://dash.cloudflare.com, in the account that holds `newworker.site`.
2. Open **Workers & Pages**, then **Plans** (or **Compute**, then **Workers plans**).
3. Choose **Workers Paid** and pay. 5 dollars a month.

## 2. The account id

1. On the Cloudflare dashboard home, open the menu next to the account name and choose
   **Copy account ID**. Or open **Workers & Pages**: the **Account ID** is on the right.
2. It is 32 letters and digits. Keep it for step 10 as `CLOUDFLARE_ACCOUNT_ID`.

## 3. The API token

1. Go to **Manage account**, then **Account API tokens**, then **Create Token**.
2. Choose **Create Custom Token**, not a template. The template "Edit Cloudflare Workers" also
   gives rights we do not use (KV, R2 writes, Pages, logs).
3. Token name: `hq-deploy`. Under **Permissions**, add exactly these five lines, and nothing else:

   | Kind | What | Level |
   |---|---|---|
   | Account | **Workers Scripts** | **Edit** |
   | Account | **Hyperdrive** | **Edit** |
   | Zone | **Workers Routes** | **Edit** |
   | Account | **Workers R2 Storage** | **Edit** |
   | Account | **Containers** | **Edit** |

   Containers Edit lets the workflow send the file reader's image to Cloudflare and start it
   (developers.cloudflare.com/fundamentals/api/reference/permissions/, read 2026-11-27). Not
   proven yet: that these five are enough for the first deploy of a container. If the step
   "Deploy the file reader" stops with "Authentication error" or a 403, add **Containers**,
   **Edit** again, check it is there, and run it once more.

   R2 Edit is for the workflow's first check, that the bucket of step 8 is there. Binding
   the bucket to the Worker needs no R2 right of its own (developers.cloudflare.com/workers/
   authorization/, read 2026-11-27). What we know, from runs on 2026-11-27: that check failed
   with "Authentication error [code: 10000]", and after the line was set to **Edit** the same
   step reached the bucket lookup. We do not know whether the token had **Read** or no R2 line
   before, so we do not know whether Read would have been enough. Edit is the value that was
   tested.

   Some screens say **Write** where this says **Edit**. They are the same. If the screen offers
   Workers roles instead (Admin, Editor), choose **Admin** for the whole Workers product:
   Cloudflare asks for Admin the first time a new Worker is made.
4. Under **Account Resources**, choose this one account.
5. Under **Zone Resources**, choose **Specific zone** and `newworker.site`.
6. **Continue to summary**, then **Create Token**. Copy the token now: it is shown once. Keep it
   for step 10 as `CLOUDFLARE_API_TOKEN`.

   Not proven yet: whether wrangler also asks for **Account Settings**, **Read** (or a user's
   **Memberships**, **Read**) on the first deploy. If the deploy step stops with "Authentication
   error" or a 403, edit the token, add **Account Settings**, **Read**, and run it again.
7. In **DNS** for `newworker.site`, make sure there is no record named `hq`. Cloudflare makes it
   itself, and it cannot when a CNAME record is already there.

## 4. The database: Neon in Frankfurt

1. Sign up at https://neon.com and choose **New Project**.
2. Name: `newworker-hq`. Postgres version: **16** (the same as on our laptops and in CI).
   Region: **AWS Europe Central 1 (Frankfurt)**.
3. When the project is made, choose **Connect** at the top.
4. Branch `main`, database `neondb`, role `neondb_owner`.
5. Switch **Connection pooling** off. The address changes: the part after `@` no longer has
   `-pooler` in it. That is the direct address. The deploy refuses the pooled one.
6. Copy the whole address, starting with `postgresql://`. Keep it for step 10 as `DATABASE_URL`.

`neondb_owner` owns the tables. Only the migrations, the seed and the logins use it. The HQ
itself never signs in with it: it signs in as `hq_access`, which the workflow makes.

The limit to watch on Neon's Free plan: 100 compute hours per project per month (neon.com/pricing,
read 2026-11-27). When they are used up, the database stops answering until the next month, or
until you move to a paid plan. No data is lost, but the HQ is down. The database sleeps after 5
idle minutes, and every question wakes it. An open HQ tab asks for new steps every second, so it
keeps the database awake as long as the tab is open. The smallest size is 0.25 compute, so a
database that never sleeps uses about 180 compute hours a month: more than the Free plan gives.
So close HQ tabs you are not using. When the file reader goes online, it keeps the database awake in its hours (12 hours a day on weekdays,
about 65 compute hours a month at the smallest size). Add the open HQ tabs, and watch the 100 hours. Plan for Neon's paid Launch plan (about 11 cents per compute hour) if they run out.

## 5. The Claude key, with a spend limit

1. Sign in at https://platform.claude.com.
2. Open **API keys** and choose **Create key**. Name: `hq-production`. Copy it: it is shown
   once. Keep it for step 10 as `ANTHROPIC_API_KEY`.
3. Set a monthly spend limit, for example 20 dollars. It is under **Billing**
   (https://platform.claude.com/settings/billing), or under **Settings**, then **Limits**: the
   page could not be confirmed on 2026-11-27. Claude then refuses calls above it, whatever the
   HQ does.
4. The HQ has its own monthly cap too, in `config/budgets.yaml`. It stops a call before it is
   sent. The Claude limit is the second lock.

## 6. Three passwords for the HQ's own database logins

Make three different passwords, each 32 letters and digits, for example in a password manager.
They are for the three logins the HQ makes in the database: the access service, share links,
and the file reader. Nobody types them. Keep them for step 10 as `HQ_ACCESS_DB_PASSWORD`,
`HQ_GUEST_DB_PASSWORD` and `HQ_RECORD_DB_PASSWORD`.

## 7. Cloudflare Access: who may come in

Do this before the first deploy. The workflow checks at the end that Access is in front, and
fails when it is not.

1. On the Cloudflare dashboard, open **Zero Trust**. The first time, it asks for a team name and
   a plan: choose a team name, for example `newworker`, and the **Free** plan. Your team domain
   is then `newworker.cloudflareaccess.com`. Keep it for step 10 as `CF_ACCESS_TEAM_DOMAIN`.
2. Turn on codes by e-mail: **Integrations**, then **Identity providers**, then **Add new
   identity provider**, then **One-time PIN**.
3. Make the application: **Access controls**, then **Applications**, then **Create new
   application**, then **Self-hosted and private**.
4. Name: `HQ`. Choose **Add public hostname**: subdomain `hq`, domain `newworker.site`, no path.
5. Under **Access policies**, create a new policy. Name: `Founders`. Action: **Allow**. Add a
   rule: **Include**, selector **Emails**, and the two addresses `person-one@example.com` and
   `person-two@example.com`. Only these two can get a code.
6. Under identity providers, choose **One-time PIN** only.
7. Leave the session at 24 hours or less. Choose **Create**.
8. Open the application again (edit). Under **Additional settings**, copy the **Application
   Audience (AUD) Tag**. Keep it for step 10 as `CF_ACCESS_AUD`.

The HQ checks the signed token from Access on every request, so a request that goes around
Access is refused anyway. Access keeps strangers from even seeing the page.

## 8. File storage: the R2 bucket, in the EU

Every kept file and the text read from it goes into one bucket. Its place is fixed when it is
made and cannot be changed later, so choose the EU now.

1. On the Cloudflare dashboard, open **R2 object storage**, then **Overview**. If Cloudflare
   asks you to turn R2 on first, do so.
2. Choose **Create bucket**.
3. Name: `hq-files`, exactly. The Worker and the file reader look for that name.
4. Under **Location**, choose **Specify jurisdiction**, then **European Union (EU)**.
5. Leave the rest as it is. Choose **Create bucket**.

The Worker reaches the bucket through its binding named `FILES` (`services/access/wrangler.jsonc`).
No key is needed for that: the binding is the Worker's own way in. The workflow checks first that
the bucket is there, and stops before it changes anything when it is not.

## 9. A key for the file reader, for this one bucket only

The file reader runs in a container, not in the Worker, so it gets a key of its own. It works
only on files in `hq-files`: it can read, write, list and remove them there. It cannot make or
remove buckets, change their settings, or reach any other bucket. That is the least R2 offers
for a key that must write. R2 cannot limit a key to one folder of a bucket.

1. In **R2 object storage**, then **Overview**, find **Account Details**. Next to **API
   Tokens**, choose **Manage**. (Making an account token may need the Super Administrator role.)
2. Choose **Create Account API token**. An account token keeps working if a person leaves the
   account. A user token does not.
3. Name: `hq-record`.
4. Permissions: **Object Read & Write**. Not Admin.
5. Scope it to specific buckets, and choose only `hq-files`.
6. If the screen offers an end date or a list of allowed IP addresses, set an end date you will
   remember. Add the IP list once the file reader's address is known.
7. Create the token. The next page shows an **Access Key ID** (32 letters and digits) and a
   **Secret Access Key** (64). Copy both now: the secret is shown once. Keep them for step 10 as
   `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY`.
8. Ignore the token value and the plain endpoint on that page. The bucket is in the EU, so the
   file reader uses the EU address: `https://<account id>.eu.r2.cloudflarestorage.com`, with the
   account id from step 2. A bucket in the EU cannot be reached through the plain address.

How the file reader is started (infra/record/). The key must never sit where the reading child
could see it:
- The container starts the runner itself as its first process, in exec form, with no shell, no
  `uv run`, no `pnpm` and no init wrapper around it:
  `ENTRYPOINT ["/app/.venv/bin/python", "-I", "-m", "record_service.runner"]`. A wrapper keeps
  its own copy of the settings, and the child could read it. In production the runner refuses
  to start when a process above it holds `R2_*` or `RECORD_DATABASE_URL`.
- It runs as root in the container, so that each file is read by a child under a user of its
  own, a new one for each read, that can read no other process, no file of the runner's, and no
  other read's folder. At start the runner gives up every right of root except the four it
  uses: to give a folder to a read's group (CAP_CHOWN), to stop a child (CAP_KILL), and to let
  the child change user (CAP_SETUID and CAP_SETGID). When it cannot, it does not start, and
  says why.
- One runner per container. At start it removes every reading folder it finds: a runner that
  was stopped in the middle of a read leaves one.
- The key, the database address and the rest come from the Worker `hq-record` when it starts
  the container. The image holds none of them.

## 10. The secrets in GitHub

The nine secrets and two variables go in one of two places, depending on the GitHub plan of
the organization. First find out which:

1. Open the repository on GitHub, then **Settings**. Look in the left column, under **Code and
   automation**, for **Environments**.
2. If **Environments** is there, follow **10a**. If it is not there, the plan is GitHub Free,
   which has no environments for a private repository: follow **10b**.

GitHub's own pages (read 2026-11-27) say: environments, their secrets and their branch rules
work in a private repository on GitHub Pro, Team and Enterprise, not on Free. Required
reviewers work in a private repository only on Enterprise.

The workflow uses the environment `production` only when the repository variable
`DEPLOY_ENVIRONMENT` is `production`. That variable goes under **Settings**, **Secrets and
variables**, **Actions**, the **Variables** tab, **Repository variables**. Not inside the
environment: the workflow reads it before it picks the environment. Without it, the run uses
no environment and reads only the repository's own secrets and variables. Secrets saved in
the environment are then not given to it, and the first step reports them missing. The first
line of that step's log says which place the run reads from.

The table of values, for 10a and 10b alike:

| Name | Kind | From |
|---|---|---|
| `CLOUDFLARE_API_TOKEN` | secret | step 3 |
| `CLOUDFLARE_ACCOUNT_ID` | secret | step 2 |
| `DATABASE_URL` | secret | step 4, the direct address |
| `ANTHROPIC_API_KEY` | secret | step 5 |
| `HQ_ACCESS_DB_PASSWORD` | secret | step 6, the first |
| `HQ_GUEST_DB_PASSWORD` | secret | step 6, the second |
| `HQ_RECORD_DB_PASSWORD` | secret | step 6, the third |
| `R2_ACCESS_KEY_ID` | secret | step 9, the Access Key ID. For the file reader |
| `R2_SECRET_ACCESS_KEY` | secret | step 9, the Secret Access Key. Also for the file reader |
| `CF_ACCESS_TEAM_DOMAIN` | variable | step 7.1, like `newworker.cloudflareaccess.com` |
| `CF_ACCESS_AUD` | variable | step 7.8 |

The last two are not secret, so they are meant as **variables**, on the page's Variables part,
not its Secrets part. Saved as secrets they work too: the workflow reads either. When a name is
saved both ways, the variable wins, so delete the one you no longer want.

### 10a. With Environments: an environment that only `main` can use

Why: a repository secret reaches every branch. Anyone who can push a branch could change the
workflow on that branch and read the secrets, or run that branch's migrations on the real
database. An environment limited to `main` gives its secrets only to a run of `main`. So the
lock is only as good as `main`: it should change only through a reviewed pull request.

1. **Settings**, then **Environments**, then **New environment**. Name: `production`. Choose
   **Configure environment**.
2. Under **Deployment branches and tags**, choose **Selected branches and tags**, then **Add
   deployment branch or tag rule**, and type `main`. Only `main` may use it now.
3. If **Required reviewers** is shown, you may tick it and add yourself. Then every deploy
   waits until you press **Approve** on the run. It is not shown on every plan.
4. Under **Environment secrets**, choose **Add environment secret** once for each of the nine
   secrets in the table. The name exactly as written.
5. Lower on the same page, under **Environment variables** (not Environment secrets), choose
   **Add environment variable** for the two variables.
6. Last, tell the workflow to use the environment: **Settings**, then **Secrets and
   variables**, then **Actions**, then the **Variables** tab, then **New repository variable**.
   Name: `DEPLOY_ENVIRONMENT`. Value: `production`. This one must be a repository variable,
   because the workflow reads it before it enters the environment.
7. Do not add any of the eleven as repository secrets or variables. If one is there already,
   delete it there.

### 10b. Without Environments (GitHub Free): repository secrets

1. **Settings**, then **Secrets and variables**, then **Actions**.
2. On the **Secrets** tab, choose **New repository secret** once for each of the nine secrets
   in the table.
3. On the **Variables** tab, choose **New repository variable** for the two variables. Do not
   make `DEPLOY_ENVIRONMENT`.

What this risks, said plainly: a repository secret reaches every branch. Anyone who can push a
branch to this repository could change the workflow on that branch and read every secret: the
database owner's address, the Cloudflare token and the Claude key. The workflow's own rule,
"only from main", stops a wrong pick in the list, not a changed workflow. Today only you and
Claude can push to this repository. Give nobody else write access while it is like this.
Moving the organization to GitHub Team closes the gap: then follow 10a, and delete the
repository secrets.

## 11. Run the workflow

1. On GitHub, open **Actions**, then **deploy** on the left, then **Run workflow**.
2. Branch: `main`. It runs only from `main`. Picked on another branch, it stops at once,
   says so, and changes nothing: another branch's migrations would run on the real database.
   Person's e-mail: `person-one@example.com`. Name: the name the HQ should show. Leave the test
   call box empty the first time. Choose **Run workflow**.
3. It takes about five minutes: the file reader's image is built each time. Each step has a plain name. A red step says why it stopped. If
   a secret or variable is missing, the first step names it and nothing is changed.
4. Run it once more for the second person: `person-two@example.com` and that name.

Running it again is safe. Migrations that already ran are skipped, the seed keeps what is
there, the logins are put right, and the Worker is replaced by the new version.

After the logins the workflow runs the drift check of migration 0012 (`pnpm db:seen-drift`): in
every Brain, the stored rows that say who may see a passage must equal the rule worked out again
from the facts. If anything differs, the step is red and nothing is deployed. Run the same check
by hand after every restore of the database (`docs/contracts/data.md`, "Who may see a passage").

## 12. Sign in

1. Open https://hq.newworker.site.
2. Cloudflare asks for your e-mail. Type it and wait for the code. Type the code.
3. You see the HQ.

## 13. The first real model call

1. Run the workflow again, as in step 11, and tick **After the deploy, make one real test model
   call**. Leave the person empty.
2. The last step makes one call to the read model with `effort: low`, inside a task for our own
   Brain with a cap of one cent. Its log shows the answer, the tokens and the cost.
3. Open the HQ: the call shows on Live with its cost.

## If something goes wrong

- **"The deploy runs only from main".** Run it again with the branch `main`.
- **"The R2 bucket hq-files in the EU jurisdiction is not there".** Make it as in step 8, with
  that exact name and the EU. A bucket made without the EU cannot be moved: delete it while it
  is empty and make it again.
- **The deploy stopped at "Stop if a secret is missing".** Add the names it lists, in the
  place step 10 chose: the environment `production` (10a) or the repository's secrets (10b). With
  10a, check that the repository variable `DEPLOY_ENVIRONMENT` is `production`.
- **A secret is reported missing although you saved it in the environment.** Read the first
  line of the log of "Stop if a secret is missing". If it says "no environment", the run did
  not look in the environment `production`, so the secrets saved there were not given to it.
  The cause is the repository variable `DEPLOY_ENVIRONMENT`: it is not set, or it is not
  exactly `production`. The line says which. Set it as step 10a, point 6 says (Settings,
  Secrets and variables, Actions, Variables tab, Repository variables; not inside the
  environment), or add the missing names as repository secrets. If the line says the
  environment `production` is in use, check the names under Environments, production: they
  must be exactly as in the table, and a secret saved with an empty value counts as missing.
- **The run fails before its first step, about the environment.** With 10b, make sure there is
  no repository variable `DEPLOY_ENVIRONMENT`. Then the job uses no environment. GitHub's pages
  do not say what an empty environment name does; the workflow relies on it meaning none.
- **"DATABASE_URL is Neon's pooled address".** Copy the address again with pooling off (step 4).
- **"Cloudflare refused … (403)".** The token lacks a permission (step 3).
- **"Cloudflare Access is not in front of it".** The page answered without a sign-in. Set up
  step 7 now, then run the workflow again. Until then anyone with the address reaches the page,
  but every call still needs a good Access token.
- **"R2_ACCESS_KEY_ID must be 32 small hex letters"** (or the secret, 64). Copy the key again
  from step 9: the Access Key ID and the Secret Access Key, not the token value.
- **The step "Deploy the file reader" stops at "Building image".** The image is built on
  GitHub's machine with docker. Its log says which line of `infra/record/Dockerfile` failed.
- **Files stay "received" and are never read.** Open the log of `hq-record` (see "The file
  reader" above). "could not become its own user" or "could not give up the rights": the
  container lacks the rights the runner needs, so it does not read, on purpose. Anything about
  `RECORD_DATABASE_URL` or `R2_`: run the workflow again, which sets them.
- **The page says "The HQ is not running".** The reason is in the Worker's log: **Workers &
  Pages**, then `hq-access`, then **Logs**.

## The file reader

You do nothing extra for it: the token line in step 3, the key in step 9 and the secrets in
step 10 are all it needs. The workflow builds its image, sends it to Cloudflare and starts it
in the EU, in the step "Deploy the file reader". From then on:

- Cloudflare starts a container only when someone asks it to, and stops it a while after the
  last call. Nobody calls the file reader: it looks in the database for work on its own. So
  the Worker `hq-record` calls it every 5 minutes with a timer (a Cron Trigger), and starts it
  again if it has stopped. Each call keeps it up for 15 more minutes. The timer runs only on
  weekdays from 8 AM to 8 PM Istanbul time, so in those hours it never sleeps.
- To see it: **Workers & Pages**, then `hq-record`, then **Logs**, and on the dashboard under
  **Containers**. Each start writes "record runner: signed in as hq_record". A runner that does
  not start writes why, and the next call 5 minutes later tries again.
- Both numbers are in `infra/record/wrangler.jsonc`, not in the code: the timer
  (`triggers.crons`) and the 15 minutes (`RECORD_AWAKE_MINUTES`). The timer is
  `*/5 5-16 * * 1-5`: every 5 minutes from 05:00 to 16:59 UTC, which is 8 AM to 8 PM in
  Istanbul, Monday to Friday. Muhammed chose these hours. A file dropped at night or at the
  weekend is read the next working morning, within about 5 minutes of 8 AM (the runner may
  stay up for up to 15 minutes after the last call, so it can also finish late work).
  Run the workflow again after a change.

### What the file reader costs

Read on Cloudflare's and Neon's pages on 2026-11-27 (developers.cloudflare.com/containers/
pricing/, developers.cloudflare.com/durable-objects/platform/pricing/, neon.com/pricing).
Running all month, about 720 hours, on the size it uses ("basic": a quarter of a processor,
1 GB of memory, 4 GB of disk):

| What | Monthly | Why |
|---|---|---|
| Memory | about 6.30 dollars | 720 GB-hours, of which Workers Paid includes 25 |
| Disk | about 0.70 dollars | 2,880 GB-hours, of which 200 are included |
| Processor | under 1 dollar | billed only while it works. 375 minutes are included; looking for work every 2 seconds uses most of them |
| The Worker and its timer | 0 | about 8,640 calls a month, far below the 1 million included |
| Cloudflare in all | **about 7 to 8 dollars**, on top of the 5 dollars for Workers Paid | |
| Neon | **about 20 dollars**, on the Launch plan | the file reader asks the database for work every 2 seconds, so the database never sleeps: about 180 compute hours a month at 0.106 dollars each, more than the Free plan's 100 (step 4) |

The prices above are for a runner that never sleeps. With the working-hours timer (12 hours a day, 5 days a week, about 260 hours a month) both cost about a third of that.

## What is not proven yet

- The file reader on Cloudflare. Its image was built and run on a Linux machine against a
  local database: as its first process, as root, with only its four rights left, reading a
  kept file into passages. It has not run on Cloudflare yet. Not proven there: that a container
  started this way gets the rights to change user (if not, its log says "could not become its
  own user"), that the EU setting holds, and that the timer keeps it up as Cloudflare's pages
  say. Cloudflare calls the setting that keeps a container in the EU part of its older
  "default" way of placing containers. If Cloudflare ends it, the file reader must move to the
  newer way, as a new container application.
- R2 itself. The Worker's writes were tested on the local R2 that `wrangler` runs, and the file
  reader's on a stand-in on the same machine, with the signing checked against Amazon's own
  examples. Neither has talked to the real bucket yet.
- The file reader's child reading as its own user. It was shown on a Linux machine as root,
  with the reviewer's attack. GitHub's checks run as a plain user, so they skip those tests.
- The Brain seal through Hyperdrive. Every piece of work is one transaction, which is what
  Hyperdrive keeps together, but nobody has run the leak probes through it yet.
- Live asked every second through Hyperdrive.
- The logins on Neon. Neon takes a password only in plain text, and hashes it itself when it
  keeps it (neon.com/docs/manage/roles). So away from a laptop, `pnpm db:logins` sends the
  plain password, quoted by the database driver. This has not run against Neon yet.

# Staging

A second HQ at https://hq-staging.newworker.site, for judging work before it reaches main. Any
branch can be put on it by hand. It has its own database branch, its own Workers, its own file
bucket and its own secrets. It can break without harm, and it never touches production. Real data
is on it, so it is signed in by Cloudflare Access for the same people as production.

You set it up once, with the steps S1 to S9. Then you press **Run workflow** (S10) whenever you
want a branch on staging. Checked against Neon's and Cloudflare's own pages on 2026-12-05.
Their screens change. If a button has another name, look for the nearest match.

What runs where: the workflow `deploy staging` (`.github/workflows/deploy-staging.yml`) does what
`deploy` does, with other names. The Worker is `hq-access-staging`, the file reader's Worker
`hq-record-staging` with its own container, the Hyperdrive config `hq-staging`, the bucket
`hq-files-staging`. The settings are the section `env.staging` of `services/access/wrangler.jsonc`
and `infra/record/wrangler.jsonc`. The workflow reads only the GitHub environment `staging` and
secrets whose names start with `STAGING_`. A step at its start fails the run when the file names
the other environment or any other secret. Another step refuses to run when the database is the
production one.

## S1. The database: a Neon branch called `staging`

1. In Neon (https://console.neon.tech), open the project `newworker-hq`, then **Branches**.
2. Choose **New branch**. Name: `staging`. Parent branch: `main`. Data: **Current data**. The
   branch is made in Frankfurt with the project.
3. Do not make any branch under `staging`. A branch with children cannot be reset from its parent.
4. Choose **Connect** at the top, with branch `staging`, database `neondb`, role `neondb_owner`.
   Switch **Connection pooling** off, as in step 4, and copy the whole address. Keep it for S8 as
   `STAGING_DATABASE_URL`. Its host (the part between `@` and the next `/`) is not the host of
   production: the workflow checks that.
5. Also copy the host of the **production** address (step 4): only the host, for
   example `ep-something-123456.eu-central-1.aws.neon.tech`, no user, no password. Keep it for S8
   as the repository variable `PRODUCTION_DB_HOST`.

## S2. The Neon key and the two ids, for the reset

The workflow can reset the branch `staging` from `main` before it runs, so staging starts from
today's real data. That is the box **First reset the Neon branch staging** on the run page. It
needs a key for Neon's API (the call is `POST /projects/{project_id}/branches/{branch_id}/restore`
with the parent as the source, read on 2026-12-05 at api-docs.neon.tech and neon.com/docs/guides/reset-from-parent).
It replaces everything on the branch `staging`. Before it sends anything, the code checks that
the branch is called `staging`, is not the default, primary or protected one, and has a parent.

1. Make the narrowest key your Neon plan allows. In the Neon Console, switch to your organization,
   then **Settings**, then **API keys**: choose a **project-scoped** key for `newworker-hq` (only
   organization admins can make one). If your account has no organization, use a personal key
   (profile menu, **Account settings**, **API keys**).
2. Name: `hq-staging-reset`. Copy the key now: it is shown once. Keep it for S8 as
   `STAGING_NEON_API_KEY`.
3. Say plainly what that key can do: it reaches the whole project, so it could also change or
   delete the `main` branch. Neon has no key limited to one branch. Keep it only in the
   environment `staging` (S8), and revoke it when you stop using staging.
4. The project id: **Settings** of the project, **General**: the **Project ID**, like
   `aged-wildflower-123456`. Keep it as `STAGING_NEON_PROJECT_ID`.
5. The branch id: open **Branches**, then the branch `staging`: the **ID**, like
   `br-young-forest-a5b6c7d8`. Keep it as `STAGING_NEON_BRANCH_ID`.

## S3. The address `hq-staging.newworker.site`

1. In Cloudflare **DNS** for `newworker.site`, make sure there is no record named `hq-staging`.
   The first deploy makes the address itself (a custom domain on the Worker), and cannot when a
   record is already there.
2. Nothing else to click.

## S4. Cloudflare Access for `hq-staging.newworker.site`

Do this before the first run. The workflow checks at the end that Access is in front.

1. **Zero Trust**, **Access controls**, **Applications**, **Create new application**,
   **Self-hosted and private**.
2. Name: `HQ staging`. **Add public hostname**: subdomain `hq-staging`, domain `newworker.site`,
   no path.
3. Policy: you may reuse the policy `Founders` of step 7 (choose **Select existing policies**),
   so the same two people can come in. Identity provider: **One-time PIN** only. Session 24 hours
   or less. **Create**.
4. Open the application again (edit). Under **Additional settings**, copy the **Application
   Audience (AUD) Tag**. It is not the one of the application `HQ`. Keep it for S8 as
   `STAGING_CF_ACCESS_AUD`.
5. The team domain is the same as in step 7.1. Keep it for S8 as `STAGING_CF_ACCESS_TEAM_DOMAIN`.

## S5. File storage: the bucket `hq-files-staging`, in the EU

As step 8, with another name. The name cannot be changed later, and neither can the place.

1. **R2 object storage**, **Overview**, **Create bucket**.
2. Name: `hq-files-staging`, exactly.
3. **Location**: **Specify jurisdiction**, then **European Union (EU)**. **Create bucket**.

## S6. A key for the staging file reader, for this bucket only

As step 9, with its own key, so that a mistake on staging cannot reach the real files.

1. **R2 object storage**, **Overview**, **Account Details**, next to **API Tokens** choose
   **Manage**, then **Create Account API token**.
2. Name: `hq-record-staging`. Permissions: **Object Read & Write**. Scope: specific buckets,
   only `hq-files-staging`. Set an end date you will remember.
3. Create it. Copy the **Access Key ID** and the **Secret Access Key** now. Keep them for S8 as
   `STAGING_R2_ACCESS_KEY_ID` and `STAGING_R2_SECRET_ACCESS_KEY`.

## S7. The Hyperdrive config

Nothing to click. The workflow makes (or puts right) the Hyperdrive config `hq-staging` itself, as
the staging copy of `hq-access`: the direct address of the branch `staging`, signed in as
`hq_access`, caching off. It is the reason the token of S8 needs **Hyperdrive Edit**.

## S8. GitHub: the environment `staging` and its secrets

This needs a plan with Environments (step 10). On GitHub Free for a private repository there is
no environment: see the warning in S9 before you decide anything.

1. **Settings**, **Environments**, **New environment**. Name: `staging`. **Configure environment**.
2. Under **Deployment branches and tags**: see S9 for what to choose.
3. If **Required reviewers** is shown, tick it and add yourself. See S9.
4. Under **Environment secrets**, **Add environment secret** once for each of these. The name
   exactly as written.

   | Name | Kind | From |
   |---|---|---|
   | `STAGING_CLOUDFLARE_API_TOKEN` | secret | a token as in step 3, named `hq-deploy-staging`, with the same five permissions. Make a new one, so you can revoke it alone. It still reaches every Worker of the account: read S9 |
   | `STAGING_CLOUDFLARE_ACCOUNT_ID` | secret | step 2 |
   | `STAGING_DATABASE_URL` | secret | S1, the direct address of the branch `staging` |
   | `STAGING_ANTHROPIC_API_KEY` | secret | a new key as in step 5, named `hq-staging`, with its own spend limit (for example 5 dollars) |
   | `STAGING_HQ_ACCESS_DB_PASSWORD` | secret | three new passwords as in step 6. They are made on the branch `staging` only |
   | `STAGING_HQ_GUEST_DB_PASSWORD` | secret | the second |
   | `STAGING_HQ_RECORD_DB_PASSWORD` | secret | the third |
   | `STAGING_R2_ACCESS_KEY_ID` | secret | S6 |
   | `STAGING_R2_SECRET_ACCESS_KEY` | secret | S6 |
   | `STAGING_NEON_API_KEY` | secret | S2 |
   | `STAGING_NEON_PROJECT_ID` | secret | S2 |
   | `STAGING_NEON_BRANCH_ID` | secret | S2 |
   | `STAGING_CF_ACCESS_TEAM_DOMAIN` | variable | S4.5 |
   | `STAGING_CF_ACCESS_AUD` | variable | S4.4 |

   The last two are not secret: add them under **Environment variables**. Saved as secrets they
   work too, and a variable wins over a secret of the same name.
5. One more value, and it is a **repository** variable, not an environment one (**Settings**,
   **Secrets and variables**, **Actions**, **Variables**, **New repository variable**):
   `PRODUCTION_DB_HOST`, the host from S1.5. It is a host only. It is how the workflow knows which
   database it must refuse.
6. Do not copy any production secret into the environment `staging` under a `STAGING_` name,
   least of all `DATABASE_URL`. If the run says "points at the production database", it stopped
   before it changed anything: put the address of the branch `staging` in `STAGING_DATABASE_URL`.

## S9. Read this: what a branch can do with these secrets

**The warning.** The Cloudflare token can deploy to any Worker in the account, and Cloudflare
cannot limit a token to one Worker. The workflow may be run from any branch, and a branch decides
what the workflow does: a branch that edits `deploy-staging.yml` (or the scripts it calls) gets
the secrets of the environment `staging`, and could use the token to replace `hq-access`, the
production Worker, or its settings. The check at the start of the workflow ("names no secret but
STAGING_") does not stop that: the same branch can delete the check. The Neon key of S2 is the
same: it reaches the whole project. What protects production is who may run a branch on
`staging`, and when.

**What GitHub offers, safest first:**

1. **Required reviewers** on the environment `staging` (S8.3), with you as the only reviewer. Every
   run waits until you press **Approve** on the run, and the run page shows you the branch and the
   commit. Read the diff of `.github/workflows/` and `scripts/` of that commit first. The secrets
   are given only after you approve. (GitHub's own pages, read on 2026-11-27, say required
   reviewers in a private repository need GitHub Enterprise: see step 10.)
2. **Deployment branches** on the environment `staging`: **Selected branches and tags**, with
   the rule `t/*` (the builders' branches only; step 10a does this for `main`). It does not stop a
   builder's branch from editing the workflow, so it is useful only together with: nobody but
   you and the builders can push a branch, and builders' pull requests are read before a run. Also
   protect `main` and keep `main` changing only through reviewed pull requests.
3. **A second Cloudflare account for staging**, with its own zone, so that no token of staging
   reaches production at all. This is the only one that removes the danger. It means another
   plan of 5 dollars a month and another domain, so it is not set up here.

**Recommended: 1 when your plan has it, because you read the code before it gets the secrets and a
mistaken or hostile branch never holds them; if it does not, 2 together with giving nobody else
write access, and run only branches you have read.**

## S10. The first run

1. **Actions**, then **deploy staging** on the left, then **Run workflow**.
2. **Use workflow from**: the branch you want to look at. Any branch.
3. **First reset the Neon branch staging**: tick it the first time, and whenever you want staging
   to start again from today's real data. It replaces everything on staging. Leave it empty to
   keep what is there and only run this branch's migrations on top.
4. Person's e-mail and name: the first time, yours, so that the HQ knows you. Leave the model
   call box empty the first time. **Run workflow**.
5. If you set up the reviewer (S9), press **Approve** when the run asks.
6. It takes about five minutes, and the file reader's image is built each time. A red step says
   why it stopped. A missing secret is named by the first step and nothing is changed. The
   order is: the file checks itself, the secrets are counted, the database is refused if it is
   the real one, the branch is reset (only when asked), then the migrations, the seed, the three
   logins, the page, the Hyperdrive config, the Worker, the file reader and the Access check.
7. Open https://hq-staging.newworker.site and sign in with a code, as in step 12.

Running it again is safe, as for production. The branch's migrations run on the data that is
there; if one fails, tick the reset box and run again.

## What staging costs

Read on 2026-12-05 (neon.com/pricing, last updated 2026-12-01; the Cloudflare figures are those
of "What the file reader costs" above, read 2026-11-27, and have not been read again). In
dollars a month, on top of production:

| What | Monthly | Why |
|---|---|---|
| Cloudflare Workers | 0 | one Workers Paid plan covers both copies, and the calls are far below what it includes |
| Hyperdrive, Access, the second Worker | 0 | Hyperdrive and Access (up to 50 people) cost nothing extra |
| R2 `hq-files-staging` | about 0 | R2's free monthly allowance covers a small bucket |
| The staging file reader's container | about 2.5 to 3 | about a third of the 7 to 8 dollars of production, because the Worker keeps it up on weekdays from 05:00 to 16:59 UTC only |
| Neon, the branch | up to 1.50 | an extra branch is 1.50 dollars a month, prorated hourly (Launch) |
| Neon, compute | about 7 | the staging file reader asks for work every 2 seconds, in the same hours, at 0.25 compute and 0.106 dollars a compute hour: about 65 compute hours. Less when nobody runs it |
| Neon, storage | cents | 0.35 dollars a GB a month, for the copy of the data |
| Claude | what the test calls use | the key of S8 has its own limit |
| **In all** | **about 10 to 12 dollars** | |

On Neon's Free plan the 100 compute hours a month are for the whole project, so staging uses the
hours production needs (step 4). Plan for the Launch plan, as for production.

To stop paying for staging: delete the Worker `hq-record-staging` in Cloudflare (that stops the
container), and suspend nothing else: the database sleeps by itself after 5 idle minutes.
