# Going live

This puts the HQ on https://hq.newworker.site. You set up five accounts by hand, once. Then one
workflow in GitHub does the rest, and you can run it again whenever you like.

What runs where: the HQ page and its API run as one Cloudflare Worker. The database is Neon in
Frankfurt, reached through Cloudflare Hyperdrive. Cloudflare Access stands in front: only the two
listed e-mail addresses get in, with a code sent by e-mail. Kept files go into one R2 bucket in
the EU. The file reader (the record service) is not online yet; it comes in the next task, and
will use the R2 key you make in step 9.

Cost: Cloudflare Workers Paid is 5 dollars a month. Cloudflare Access is free for up to 50
people. R2 has a free monthly allowance, and we are far below it for now. Claude is paid per
call. Neon's Free plan has a limit to watch: see step 4.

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
3. Token name: `hq-deploy`. Under **Permissions**, add exactly these four lines, and nothing else:

   | Kind | What | Level |
   |---|---|---|
   | Account | **Workers Scripts** | **Edit** |
   | Account | **Hyperdrive** | **Edit** |
   | Zone | **Workers Routes** | **Edit** |
   | Account | **Workers R2 Storage** | **Read** |

   R2 Read is only for the workflow's first check, that the bucket of step 8 is there. Binding
   the bucket to the Worker needs no R2 right of its own (developers.cloudflare.com/workers/
   authorization/, read 2026-11-27). Not proven yet: that Read is enough for that check. If the
   step "Check that the R2 bucket is there" stops although the bucket is there, change this
   line to **Edit**.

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
So close HQ tabs you are not using. When the file reader goes online (it looks for work all
day), plan for Neon's paid Launch plan, which bills about 11 cents per compute hour.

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

How the file reader must be started, for the task that puts it online (X1c). The key must never
sit where the reading child could see it:
- The container starts the runner itself as its first process, in exec form, with no shell, no
  `uv run`, no `pnpm` and no init wrapper around it, for example
  `CMD ["/app/.venv/bin/python", "-I", "-m", "record_service.runner"]`. A wrapper keeps its own
  copy of the settings, and the child could read it. In production the runner refuses to start
  when a process above it holds `R2_*` or `RECORD_DATABASE_URL`.
- It runs as root in the container, so that each file is read by a child under its own user
  (65534) that can read no other process and no file of the runner's. Root here needs the
  container's usual rights to change user (CAP_SETUID and CAP_SETGID). Without them the runner
  does not start, and says why.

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
| `R2_ACCESS_KEY_ID` | secret | step 9, the Access Key ID. For the file reader; the workflow does not use it yet |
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
3. It takes about three minutes. Each step has a plain name. A red step says why it stopped. If
   a secret or variable is missing, the first step names it and nothing is changed.
4. Run it once more for the second person: `person-two@example.com` and that name.

Running it again is safe. Migrations that already ran are skipped, the seed keeps what is
there, the logins are put right, and the Worker is replaced by the new version.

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
- **The run fails before its first step, about the environment.** With 10b, make sure there is
  no repository variable `DEPLOY_ENVIRONMENT`. Then the job uses no environment. GitHub's pages
  do not say what an empty environment name does; the workflow relies on it meaning none.
- **"DATABASE_URL is Neon's pooled address".** Copy the address again with pooling off (step 4).
- **"Cloudflare refused … (403)".** The token lacks a permission (step 3).
- **"Cloudflare Access is not in front of it".** The page answered without a sign-in. Set up
  step 7 now, then run the workflow again. Until then anyone with the address reaches the page,
  but every call still needs a good Access token.
- **The page says "The HQ is not running".** The reason is in the Worker's log: **Workers &
  Pages**, then `hq-access`, then **Logs**.

## What is not proven yet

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
