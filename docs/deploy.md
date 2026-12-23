# Going live

This puts the HQ on https://hq.newworker.site. You set up five accounts by hand, once. Then one
workflow in GitHub does the rest: by itself after every green merge to `main` (11a), and by hand
whenever you like. 11b is the way back.

What runs where: the HQ page and its API run as one Cloudflare Worker. The database is Neon in
Frankfurt, reached through Cloudflare Hyperdrive: the config `hq-access` for the HQ, and
`hq-guest` for share links only, both made by the workflow. The Worker itself runs in Frankfurt too
(`"placement"` in `services/access/wrangler.jsonc`, since 15 Dec 2026): each API call makes many
small statements one after another, and next to the database each takes a few milliseconds. Cloudflare Access stands in front:
only the two listed e-mail addresses get in, with a code sent by e-mail. The two ways past it are a
share link's page and a customer's sign-in, each on a few paths only (steps 7a and 7b). Kept files go into one R2 bucket in
the EU. The file reader (the record service) runs in a Cloudflare container in the EU, with the
R2 key you make in step 9. A second, small Worker, `hq-record`, keeps that container running.
It has no address: nobody can call it, and it never calls the HQ. The worker loop, which runs
the research tasks, is a second container in the EU, kept running by a third small Worker,
`hq-work`. It signs in to the database as `hq_access`, writes its files to the same R2 bucket
through the Worker's own door (no new R2 key), and has no address either.

Cost: Cloudflare Workers Paid is 5 dollars a month. Cloudflare Access is free for up to 50
people. R2 has a free monthly allowance, and we are far below it for now. Claude is paid per
call. Neon's Free plan has a limit to watch: see step 4. The file reader costs about 7 to 8
dollars a month more on Cloudflare, and it keeps the database awake: see "What the file
reader costs" below. The worker loop costs about 3 dollars more: see "What the worker loop
costs" below.

A second copy for judging a branch before it reaches main is described in "Staging" at the end
of this page. It has its own Workers, bucket, secrets and database branch, kept apart from this
one. But the database branch is a copy of this one, so read S1 and S9 before you set it up: they
say what keeps staging from reaching production, and what does not.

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
Access is refused anyway. The two exceptions are the share link's few paths (step 7a), which ask
for the link's code instead, and the customer's door (step 7b), which asks for its own sign-in. Access keeps strangers from even seeing the page.

## 7a. The share link: let a prospect in, and slow down guessing

A prospect opens a share link (`/p/...`) with no sign-in. So Cloudflare Access must let those
few paths through, and nothing else. And a rule must slow down anyone who guesses codes. Do both
once, by hand. The workflow cannot do them.

**Step A. Let the share link's paths past Access.**

1. On the Cloudflare dashboard, open **Zero Trust**, then **Access controls**, then
   **Applications**, then **Create new application**, then **Self-hosted and private**.
2. Name: `HQ share link`.
3. Choose **Add public hostname** four times, each with subdomain `hq` and domain
   `newworker.site`, and these four paths, one on each: `p/*`, `api/p/*`, `assets/*` and
   `favicon.svg`.
4. Under **Access policies**, create a new policy. Name: `Share link, everyone`. Action:
   **Bypass**. Add a rule: **Include**, selector **Everyone**.
5. Choose **Create**.
6. Add no other path. Everything else on `hq.newworker.site` stays behind the application `HQ`
   of step 7. Access uses the application with the longer, more exact path, so these four win
   only on their own paths.

Why `assets/*` and `favicon.svg`: the prospect's page needs its own built files. The repository
is public, so those files hold nothing secret.

**Step B. A rate limit on the share link's calls.**

1. On the Cloudflare dashboard, open the domain `newworker.site`.
2. Open **Security**, then **Security rules** (on some screens: **Security**, **WAF**, **Rate
   limiting rules**). Choose **Create rule**, then **Rate limiting rules**.
3. Rule name: `Share link calls`.
4. **If incoming requests match**: Field **URI Path**, Operator **starts with**, Value `/api/p/`.
5. **With the same characteristics**: **IP**.
6. **When rate exceeds**: **30** requests, period **1 minute**.
7. **Then take action**: **Block**. Leave the answer as it is: Cloudflare answers `429`.
8. **For duration**: **10 minutes**.
9. Choose **Deploy**.

One rule covers both copies, `hq` and `hq-staging`: it matches the path only.

**Decide, and tell the lead which:**
- **Pro plan** on `newworker.site`: the rule as above, 30 a minute, blocked 10 minutes.
- **Free plan**: a 10-second period and a 10-second block only, so set **5** requests in
  **10 seconds** (the same pace as 30 a minute) and block for **10 seconds**.

(developers.cloudflare.com/waf/rate-limiting-rules, "Availability", read on 2026-12-08.)

**Step C. A slower limit on a prospect's questions (task F5.7).** Not applied yet: do it once,
by hand, when the lead says the questions are on. Each question costs model money, so it gets a
tighter limit of its own than step B. The rule is written down in
`infra/cloudflare/share-ask-rate-limit.json`.

1. As step B, steps 1 and 2. Rule name: `Share link questions`.
2. **If incoming requests match**: choose **Edit expression** and paste the `expression` of the
   file: a `POST` whose path starts with `/api/p/` and ends with `/ask`.
3. **With the same characteristics**: **IP**.
4. **When rate exceeds**: **6** requests, period **1 minute**. Then **Block** for **10 minutes**.
5. Put it above `Share link calls`, and choose **Deploy**.

On the **Free plan** the period and the block are 10 seconds only: set **1** request in
**10 seconds**. The Free plan may also allow one rate limiting rule only; if Cloudflare refuses a
second rule, leave step B as it is and tell the lead. The HQ still holds each link to one question
in 5 seconds and to its caps (`brain.guest_questions`, `brain.guest_usd`) on its own side.

**What Cloudflare keeps.** The HQ turns off the Worker's own request logs, so a share link's
address is not written there. But Cloudflare's security logs (the blocked calls under
**Security**, **Events**, and Access's own logs) show the path of each call, token included, for
as long as Cloudflare keeps them. That cannot be turned off. A token alone opens nothing: it also
needs its code, and a link that is locked (after 10 wrong codes) or past its end date is worth
nothing.

## 7b. The customer's door: let a customer sign in, and slow down guessing

A customer's person signs in with a six-digit code sent to their address (task C2.2), on paths of
its own: the page `/c` (`/c/davet/<token>`, `/c/giris`, `/c/bugun`) and the calls under `/api/c/`.
So Cloudflare Access must let exactly these paths through, as for the share link. The service
checks the customer's own cookie on every call; our own sign-in never takes it. Do both steps once,
by hand.

**Step A. Let the customer's door past Access.**

1. On the Cloudflare dashboard, open **Zero Trust**, then **Access controls**, then
   **Applications**, then **Create new application**, then **Self-hosted and private**.
2. Name: `HQ customer door`.
3. Choose **Add public hostname** three times, each with subdomain `hq` and domain
   `newworker.site`, and these three paths, one on each: `c`, `c/*` and `api/c/*`.
4. Under **Access policies**, choose **Select existing policies** and take `Share link, everyone`
   of step 7a (Bypass, Everyone).
5. Choose **Create**.
6. Add no other path. The page's built files (`assets/*`, `favicon.svg`) already pass by step 7a.
   Everything else stays behind the application `HQ` of step 7. A founder's invitation call
   (`/api/brains/.../invitations`) stays behind it too.

**Step B. A rate limit on the door's calls.**

As step 7a, step B, with rule name `Customer door calls` and **URI Path**, **starts with**,
`/api/c/`. Same numbers: 30 requests a minute per IP, blocked 10 minutes (Free plan: 5 in 10
seconds, blocked 10 seconds). The database already sends at most one code a minute to an
address, and five wrong codes lock that address for 15 minutes. This rule stops one machine from
trying many addresses, or from locking many addresses on purpose.

**Check it** (2 minutes, in a private window not signed in to Cloudflare):

- `https://hq.newworker.site/c/giris` shows "Giriş yapın", not Cloudflare's sign-in page.
- `https://hq.newworker.site/api/c/session` answers `{"error":"not_signed_in"}`, as JSON.
- `https://hq.newworker.site/` and `https://hq.newworker.site/api/me` still go to Cloudflare's
  sign-in page, and so does `https://hq.newworker.site/cx`.

For staging, do the same with subdomain `hq-staging` (name `HQ staging customer door`). Step B's
rule already covers both copies.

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

## 8b. The bucket for a Brain's copies: `hq-copies`, in the EU, locked 35 days

A copy of a Brain is made before every danger act and by a founder's hand (Ayarlar, Tehlike bölgesi, Kopyala). Copies
live in their own bucket, never beside the kept files. Each is kept 35 days and cannot be deleted before then.

1. **R2 object storage**, **Overview**, **Create bucket**. Name: `hq-copies`, exactly. **Location**: **Specify
   jurisdiction**, **European Union (EU)**. Default storage class. **Create bucket**. The place cannot be changed later.
2. Open `hq-copies`, **Settings**, **Bucket lock rules**, **Add rule**. Name `keep-35-days`, prefix empty (the whole
   bucket), **Retain for a duration**, 35 days. Save.
3. Same page, **Object lifecycle rules**, **Add rule**. Name `drop-after-36-days`, the whole bucket, delete objects 36
   days after upload. Save. A lock wins over a lifecycle rule, so nothing goes before 35 days.

No key: the Worker reaches the bucket through its binding named `COPIES`. The workflow stops before it changes
anything when the bucket is not there. If the dashboard looks different:
`wrangler r2 bucket create hq-copies --jurisdiction eu`, then
`wrangler r2 bucket lock add hq-copies keep-35-days "" --retention-days 35 --jurisdiction eu`.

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
- One runner per container, and up to three containers (see "The file reader"). At start it removes every reading folder it finds: a runner that
  was stopped in the middle of a read leaves one.
- The key, the database address and the rest come from the Worker `hq-record` when it starts
  the container. The image holds none of them.

## 10. The secrets in GitHub

The nine secrets and two variables (and one optional secret, `HQ_SERPER_KEY`) go in one of two places, depending on the GitHub plan of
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
| `HQ_SERPER_KEY` | secret, optional | serper.dev, for the worker loop's web search. See "The worker loop" below. Leave it out if you set it in Cloudflare by hand |
| `MAIL_API_KEY`, `MAIL_FROM` | secret, optional | Resend (task C2.1): the key, and the sending address on the verified domain. They reach the Worker `hq-access` as Worker secrets. Without them the HQ holds every mail and sends none |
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
3. It takes longer than it used to: the images of the file reader and of the worker loop are built each time, and the run stops after 30 minutes. Each step has a plain name. A red step says why it stopped. If
   a secret or variable is missing, the first step names it and nothing is changed.
4. Run it once more for the second person: `person-two@example.com` and that name.

Running it again is safe. Migrations that already ran are skipped, the seed keeps what is
there, the logins are put right, and the Worker is replaced by the new version.

After the logins the workflow runs the drift check of migration 0012 (`pnpm db:seen-drift`): in
every Brain, the stored rows that say who may see a passage must equal the rule worked out again
from the facts. If anything differs, the step is red and nothing is deployed. Run the same check
by hand after every restore of the database (`docs/contracts/data.md`, "Who may see a passage").

## 11a. Main deploys itself

Since task S2.4 (ruling W19), a merge to `main` goes live by itself. When the check `ci` on that
push finishes green, the workflow `deploy` starts on its own and deploys the commit that was
checked, with every step of step 11. Nobody presses anything. A check and a deploy together take
about ten minutes.

- It deploys a commit only while it is still the head of `main`. When two merges come close
  together, the first one's deploy says "main moved on" and changes nothing; the second one's
  check deploys both.
- A red check deploys nothing. Neither does a check on a pull request or on another branch.
- Deploys never overlap: a second one waits for the first to end.
- The log of the job `fresh` names the commit that goes live.
- To stop it, for a day of risky merges or while something is broken: Settings, Secrets and
  variables, Actions, Variables tab, a repository variable `HQ_AUTODEPLOY` with the value `off`.
  Delete the variable to turn it back on. Deploying by hand (step 11) still works while it is off.
- With 10a, keep the environment `production` without required reviewers, or each deploy waits
  for a press in Actions.

## 11b. The way back

There are two, a fast one and a whole one. Neither undoes a migration: the database only goes
forward, so a migration must leave the code before it working (add, never rename or drop in the
same merge).

1. **Fast, about one minute: the HQ page and its API.** Actions, **deploy**, **Run workflow**,
   branch `main`, tick **roll_back**. The Worker `hq-access` goes back to the version it had
   before the last deploy (`wrangler rollback`). The file reader, the worker loop, the cards and
   the database stay as they are. Then do one of two things, or the next green merge rolls it
   forward again: set `HQ_AUTODEPLOY` to `off` (11a), or revert the merge as in 2. Cloudflare
   refuses this way back when the Worker's secrets changed since that version; then use 2.
2. **Whole, about ten minutes: everything the merge changed.** Open the merged pull request on
   GitHub, press **Revert**, and merge the revert pull request it makes. It is checked and
   deploys itself like any merge, so the file reader and the worker loop go back too.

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
  again if it has stopped. Each call keeps it up for 15 more minutes. For now the timer runs every
  day, all hours, so it never sleeps: see "The testing window" below.
- To see it: **Workers & Pages**, then `hq-record`, then **Logs**, and on the dashboard under
  **Containers**. Each start writes "record runner: signed in as hq_record". A runner that does
  not start writes why, and the next call 5 minutes later tries again.
- Both numbers are in `infra/record/wrangler.jsonc`, not in the code: the timer
  (`triggers.crons`) and the 15 minutes (`RECORD_AWAKE_MINUTES`). The timer is
  `*/5 * * * *`: every 5 minutes, day and night. Before 2026-12-11 it was meant to be weekdays
  from 8 AM to 8 PM Istanbul time, the hours Muhammed chose. A person's upload or research also
  wakes it at any hour, and the access Worker's 5-minute timer keeps it up while a file task
  waits or runs ("The press wake").
  Run the workflow again after a change.
- There are three containers (`max_instances` 3), each with its own Durable Object (`runner`,
  `runner-2`, `runner-3`; `infra/record/keep.ts`), each one runner, each on `standard-1` (half a
  processor, 4 GiB of memory, 8 GB of disk). A large PDF is read in ranges of 50 pages, and
  the three runners take the ranges in turn, so a big file is read about three times as fast.
  Only the first runner takes web fetching too (`HQ_RECORD_WORKERS`): the fetcher keeps its
  pace for each site in one process. The other two take file reading only. The reading
  child's memory cap is 3072 MB (`HQ_READ_MEMORY_MB`).

## The worker loop

The worker loop runs the research tasks ("Araştır"). It is `pnpm work:run` in a container in the
EU, kept running by the Worker `hq-work`. The workflow builds it in the step "Deploy the worker
loop", right after the file reader. You do nothing to start it. It needs one key that may be new
to you, `HQ_SERPER_KEY`. Without it, the HQ still searches the web, through Claude's own search,
which costs more per search (`config/web-search.yaml`).

### Every secret the loop uses

| Name | Where it is | Already there? |
|---|---|---|
| `DATABASE_URL` | GitHub (step 4) | Yes. The workflow turns it into the loop's database address, signed in as `hq_access` |
| `HQ_ACCESS_DB_PASSWORD` | GitHub (step 6) | Yes. The password of that login |
| `ANTHROPIC_API_KEY` | GitHub (step 5) | Yes |
| `CLOUDFLARE_API_TOKEN` | GitHub (step 3) | Yes. It already deploys containers for the file reader |
| `CLOUDFLARE_ACCOUNT_ID` | GitHub (step 2) | Yes |
| `HQ_SERPER_KEY` | Cloudflare, on `hq-work`, or GitHub | Maybe not. This is the only one that can be new |

Inside the container the database address names `/etc/ssl/certs/ca-certificates.crt`. The image
(`infra/work/Dockerfile`) is `node:22-slim` with `ca-certificates` installed, so that file is
there.

### Where the serper key goes

Pick one. Do not do both for the same key.

**In Cloudflare (what is done today).** After the first deploy has made `hq-work`:

1. Open https://serper.dev, sign in, and copy the API key from the dashboard.
2. In Cloudflare: **Workers & Pages**, then `hq-work`, then **Settings**, then **Variables and
   Secrets**, then **Add**. Type: **Secret** (not Text). Name: `HQ_SERPER_KEY`. Paste the key
   and save.
3. If you set the key on another Worker first (for example `hq-access`), set it on `hq-work`
   too. Only `hq-work` hands it to the loop.

The deploy never overwrites it. When GitHub has no `HQ_SERPER_KEY`, the workflow leaves that
name out of the secrets file, and Cloudflare keeps the secrets that are not in the file
("Existing secrets not included in the file are preserved from the previous version", Cloudflare's
Workers commands page for `wrangler deploy --secrets-file`, modified 2026-11-30). The first step of
the workflow says "Note: HQ_SERPER_KEY is not in GitHub" and goes on. A key set as Text is not
safe: use Secret.

**In GitHub.** On GitHub: the repository, **Settings**, **Secrets and variables**, **Actions**.
Where your other deploy secrets are (10a or 10b): **New secret**, name `HQ_SERPER_KEY`, paste
the key. From then on every deploy sets it on `hq-work`. A key with a space in it, or a
character that is not plain ASCII, stops the deploy and names `HQ_SERPER_KEY`, never the value.

### Run it, and see it

1. Run the workflow `deploy` (step 11). The first run makes `hq-work`. Add the key in Cloudflare
   now if you chose that, and run the workflow once more (or wait: the loop reads it when it
   next starts).
2. To see it: **Workers & Pages**, then `hq-work`, then **Logs**. Each start writes "work loop:
   started". For now it runs every day, all hours ("The testing window" below), and a press in
   the HQ wakes it at once ("The press wake" below). The timer
   (`*/5 * * * *`) and the 10 minutes (`WORK_AWAKE_MINUTES`) are in
   `infra/work/wrangler.jsonc`.

Not needed: no new R2 key, no new password, no change in Cloudflare Access (`hq-work` has no
address).

### The pause

Since 23 Dec 2026 production is paused, on esad's word to stop every Cloudflare spend. The four
containers of `hq-work` and `hq-record` are what cost money: they ran day and night.

- `HQ_PAUSED` is `"on"` in `infra/work/wrangler.jsonc` and `infra/record/wrangler.jsonc`: no timer
  and no press starts a container, and one that still runs is asked to stop every 5 minutes.
- The timers of `hq-access` and `hq-watch` are off (`"crons": []`). They read the database every 5
  minutes, so it can sleep now too. No alarm e-mail is sent while they are off.
- The HQ page still opens. An upload, a question or a research round waits until the pause ends.
- Nothing is deleted: the database, the files in R2, the secrets and the settings stay.

To apply it without the database (the normal deploy stops at the migrations when Neon refuses
connections): Actions, "pause", "Run workflow" (`.github/workflows/pause.yml`). With "look_only" it
only prints the HQ's containers and timers.

To end it: set both `HQ_PAUSED` to `"off"`, put `["*/5 * * * *"]` back in `services/access/wrangler.jsonc`
and `infra/watch/wrangler.jsonc`, change the tests that name the pause, and merge.

### The testing window: every day, all hours

From 2026-12-11 the timers of `hq-work` and `hq-record` in production run every 5 minutes, day
and night, so a round or a file started at night or at the weekend is taken at once. It is a
testing window. The press wake (task G7E, "The press wake" above) is now built: once a night
press is seen working live, these two timers go, and the loop and the reader run only when
there is work. Staging keeps working hours, and has the press wake too.

Two things to know:

- Cloudflare counts weekdays from 1 = Sunday to 7 = Saturday (its Cron Triggers page, read
  2026-12-10). The old timer `*/5 5-16 * * 1-5` was written as Monday to Friday, but by that
  page it ran Sunday to Thursday and never on a Friday. Write days by name: `MON-FRI`.
- Alarm 1 is judged at any hour since the press wake, and only on work that waits (a task due
  for 15 minutes that nothing took). A loop or reader asleep with nothing to do is well.

What it costs, worked out from Cloudflare's Containers pricing page read on 2026-12-10 (memory
0.0000025 dollars per GiB-second, disk 0.00000007 per GB-second; processor only while it
works, left out) and Neon's pricing page read the same day (Launch plan, 0.106 dollars per
compute hour, smallest size 0.25):

| What | Each day, always on | Each day, working hours as meant (averaged over the week) |
|---|---|---|
| The loop, one `basic` container | 24 machine hours, about 0.24 dollars | about 9 hours, about 0.09 |
| The file reader, three `standard-1` containers | 72 machine hours, about 2.74 dollars | about 26 hours, about 1.00 |
| Cloudflare in all | 96 machine hours, about 3 dollars (about 90 a month) | about 35 hours, about 1.10 (about 33 a month) |
| Neon | never sleeps: 6 compute hours, about 0.64 dollars (about 19 a month) | about 0.64 too while the watcher runs (below) |

The month's included container hours (25 GiB-hours, 200 GB-hours) take about 0.30 dollars off,
once. Neon: the outside watcher asks `/api/health` every 5 minutes, day and night
(`infra/watch/wrangler.jsonc`, `"crons": ["*/5 * * * *"]`), and that address reads the database
(`services/access/src/routes/api.ts`, the `/health` route, `houseCheck`). Neon sleeps only after 5
idle minutes, so since the watcher went live on 10 Dec the database has most likely not slept at
all, at any hour (not seen on Neon's console). On Neon's Free plan the 100 compute hours of a month are used up after about 17 days of
never sleeping, and the database then stops until the next month: be on the Launch plan.

### The reports' PDFs

Since task P.3 the loop also prints each finished report as a PDF ("PDF" on a report's card and
window), with a Chromium that now ships in its image. You do nothing for it: the next deploy
builds the larger image. What changes:

- The image grows by Chromium, about 300 MB more on Cloudflare's disk (4 GB on `basic`).
- A print takes under a second on a laptop; on `basic` (a quarter of a processor) expect a few
  seconds, once a minute at most, and only when a new report is finished.
- Until a report's file is kept, its "PDF" says "PDF hazırlanıyor. Birazdan yeniden deneyin."
  A print that fails is tried again a minute later; the report itself is never touched.
- To see it work: open Raporlar in a Brain with a finished report, wait a minute, press "PDF".

### What the worker loop costs

Read from Cloudflare's pages on 2026-12-08, worked out per month. The file reader already uses
the month's included container hours, so every hour of the loop is paid. Size `basic`: 1 GiB of
memory, 4 GB of disk, one container.

| What | Working hours (about 260 hours) | Always on (720 hours, for comparison) |
|---|---|---|
| Container memory | about 2.35 dollars | about 6.50 |
| Container disk | about 0.25 | about 0.75 |
| Container processor, only while it works | under 0.50 | under 1 |
| The timer and the Durable Object | 0 (1 million calls included) | 0 |
| Neon | about 0: the file reader keeps the database awake in the same hours. Each night-time wake adds about 20 minutes, about 1 cent | about 12 more |
| **In all** | **about 3** | **about 20** |

Claude and serper cost what the tasks use. The caps in `config/budgets.yaml` and the Claude spend
limit (step 5) still hold. If the loop needs more than 600 MB, it moves to `standard-1`: about 10
dollars a month in working hours.

### What the deploy does not delete

Checked in this change: nothing in the workflows or in `scripts/` runs `wrangler secret`, and
the `hq-access` deploy and the file reader's deploy name no secrets file but their own. A
`wrangler deploy` keeps the secrets of its Worker, so those deploys leave the serper key alone.
One more thing to know: `wrangler deploy` does replace a plain Text variable that was added in
the dashboard and is not in the settings file. That is one more reason to add the key as a
Secret.

### What the file reader costs

Read on Cloudflare's and Neon's pages on 2026-11-27 (developers.cloudflare.com/containers/
pricing/, developers.cloudflare.com/durable-objects/platform/pricing/, neon.com/pricing).
Running all month, about 720 hours, on the size each of the three containers uses
("standard-1": half a processor, 4 GiB of memory, 8 GB of disk; prices from the pricing page
on 2026-12-06: memory 0.0000025 dollars per GiB-second, disk 0.00000007 per GB-second,
processor 0.000020 per vCPU-second; included each month: 25 GiB-hours, 200 GB-hours, 375
vCPU-minutes). The table below was worked out for one "basic" container (1 GiB, 4 GB) and is
kept as it was. For the three on the new size, memory is the cost. These figures are worked
out here from the per-second prices above, not read off a price table, and they leave out the
processor, which is billed only while it works. One container is about 26 dollars a month if it
never sleeps and about 9 with the working-hours timer. The timer keeps all three up through
working hours, even when no file waits, so the cost is three times one container, less one
share of the included hours. Check the pricing page before relying on it. (An idea for later:
wake the second and third runner only when page-range tasks wait.)

| What | Monthly | Why |
|---|---|---|
| Memory | about 6.30 dollars | 720 GB-hours, of which Workers Paid includes 25 |
| Disk | about 0.70 dollars | 2,880 GB-hours, of which 200 are included |
| Processor | under 1 dollar | billed only while it works. 375 minutes are included; looking for work every 2 seconds uses most of them |
| The Worker and its timer | 0 | about 8,640 calls a month, far below the 1 million included |
| Cloudflare in all | **about 7 to 8 dollars**, on top of the 5 dollars for Workers Paid | |
| Neon | **about 20 dollars**, on the Launch plan | the file reader asks the database for work every 2 seconds, so the database never sleeps: about 180 compute hours a month at 0.106 dollars each, more than the Free plan's 100 (step 4) |

The prices above are for a runner that never sleeps. With the working-hours timer (12 hours a day, 5 days a week, about 260 hours a month) both cost about a third of that.

## The press wake

The loop and the file reader wake when there is work, at any hour, and sleep when there is none
(task G7E). Nothing to set up: the deploy does it.

- **A press.** When a person's change in the HQ is taken (a 2xx answer to a change under `/api/`),
  the Worker `hq-access` wakes the loop through its service binding `WORK_WAKE`. A research
  round, an upload's finish, a dropped file, a new drop and "Tekrar dene" also wake the file
  reader (`RECORD_WAKE`). A question (Sor, and a prospect's question through a share link) is
  answered by the loop too: the Worker holds no model key, it only queues the Answerer's task and
  wakes the loop (task F8). A wake is an empty POST: it carries no task, no Brain, no text. The loop
  and the reader still read their work from the database (`services/access/src/platform/wake.ts`).
  It goes on after the person's answer is sent, so it never slows a click, and a wake that fails
  is written to the log only.
- **Sleep.** Each wake keeps the loop up for 10 more minutes (`WORK_AWAKE_MINUTES`) and the file
  reader for 15 (`RECORD_AWAKE_MINUTES`). While a task runs, the loop keeps itself up (the keep
  door); the reader has no keep door, so the timer below keeps it up, with two missed ticks to
  spare. With nothing to do for that long, Cloudflare stops the container.
- **The timer.** Every 5 minutes, every day, `hq-access` asks the database one small question:
  has the loop or the reader a task due now, or one running? It wakes the one that has
  (`src/worker-start.ts`, `dueWork` in `src/data/house.ts`). This catches a missed press, a task
  one side made for the other (a read file makes the loop's next task), a task whose time came,
  and keeps a long reading up. It costs no extra Neon time while the watcher runs: the watcher's
  health check reads the database every 5 minutes already, day and night.
- **Order.** `hq-access` binds `hq-work` and `hq-record`, so the deploy puts those two up first,
  then the worker cards, then `hq-access`. If one is missing anyway, the HQ still answers and
  its log says "wake: no binding" or "was not reached"; the work waits for the next timer.
- **To see it.** Cloudflare, Workers, `hq-access`, Logs: "wake timer: the worker loop has work"
  when the timer wakes something. `hq-work` Logs: "work loop: started" a few seconds after a press.

## The worker cards

The worker loop takes a task only when its worker has a current card in the database. The cards
are the files in `workers/`. The deploy writes them in the step "The worker cards" (`pnpm
workers:sync`), right after the logins. Before 10 Dec 2026 no step did this, so on the live site
the loop was up and took nothing: files stopped after "Okundu" and a research round stayed on
"Sırada". The status below shows it as "queued task(s) have no current card".

## See our Brain's things count

Use this to see how many things, subgroups and candidates our own Brain has, and how long its merge
list is (page 8, task T8-5). It only reads and merges nothing. It prints numbers only, never a name:
the repository is public, so the run's log is too.

1. On GitHub, open Actions, then "deploy", then Run workflow.
2. Pick the branch `main`. Tick "things count". Tick "status only" too, or the run also deploys.
3. Open the run and read the step "Our Brain's things count (read only, numbers only)".

To read the names and say yes or no, tick "merge cards" on a normal deploy run (not with "status
only"). Each pair on the merge list becomes an "Aynı mı?" card in Bekleyen, behind the HQ's
sign-in: at most 20 open at a time, biggest groups first, and never the same pair twice. Nothing is
merged until someone says yes on a card. A merge can be undone exactly, but the HQ has no button
for that yet, so say yes only when sure. The log shows only how many
cards were made. Tick it again after you have answered the cards to get the next ones.

The things count also prints how many links our Brain has, by state.

## Give our Brain's older files their links

The link step reads a file only right after the Reader has read it. Files read before it was
switched on for our Brain have no links. Two inputs fix that. Set "relink" to "plan" to see how many
files have no links, how many pieces the link step would read, and what that should cost. It queues
nothing, and may run with "status only". Then set "relink" to "run" and "relink cap usd" to the most
you will spend, like 1.50, on a normal deploy run. It queues the link step for those files and
refuses, queueing nothing, when there is no cap or the cost would be over it. The log shows numbers
only. Running it twice is safe: a file that already has a link task is left alone.

## Wipe to day 0

esad's word of 14 Dec 2026 (board W1): every Brain goes, with no copy first, and he builds our own Brain again from
zero. The workflow **wipe** (`.github/workflows/wipe.yml`) does it, by hand only, from `main`:

1. **Actions**, **wipe**, **Run workflow**, branch `main`, mode **count**. It changes nothing: the log lists how many
   rows of each table and how many kept files under `brains/` would go, and what stays.
2. The same with mode **wipe** and `WIPE` typed in **confirm**. In order: every Brain and everything under it is
   deleted in the database, in one transaction (all of it or nothing; it counts again before the commit and rolls
   back if any row is left); then every object under `brains/` in `hq-files` and `hq-copies`; then `pnpm db:seed`
   makes our own Brain again, empty, with its package; then a check that our own Brain is the only one.
3. If the file step stopped half way (the log says how many failed), run it again with mode **files_only** and
   `WIPE`. It deletes what is left.

What goes: every row of every table with a `brain_id` (facts, things, files, passages, jobs and their steps,
reports, share links and their opens, Queue cards, also the house's own, Geçmiş, copies' rows, members and
invitations, danger requests), and the batch calls of those jobs. What stays: the people and their sign-ins, the
worker cards and switches, sections, questions, thing types, the shared link words, model routes, prices, budgets,
and the money already spent (`spend_kept`: a deleted step leaves its cost there, so the month's caps still hold).

Copies in `hq-copies` are locked 35 days (step 8b): Cloudflare refuses to delete them, the log counts them as
"locked", and the bucket's lifecycle rule drops them on day 36. An upload in parts that never finished is ended by R2
after seven days. The wipe uses the deploy's own secrets (`DATABASE_URL`, `CLOUDFLARE_API_TOKEN` with **Workers R2
Storage**, **Edit**, `CLOUDFLARE_ACCOUNT_ID`) and nothing else. It shares the deploy's queue, so it never runs beside
a deploy. A worker loop task already running when the Brains go fails on its next write; nothing is left waiting.

## See what the worker loop is doing

Use this when research or file reading does not move. It only reads. It changes nothing and
prints no name, no text and no address: only counts and times.

1. On GitHub, open Actions, then "deploy", then Run workflow.
2. Pick the branch `main`. Tick "status only". Run it.
3. Open the run and read the last step, "Status of the worker loop and the queues".

A normal deploy prints the same lines in that last step, after everything else passed.
You can also run `pnpm loop:status` on a machine that has `ACCESS_DATABASE_URL`.

What each part means:

- **Worker beats.** A working task rewrites a beat every 5 seconds, and removes it when it
  ends. "no worker has written a beat in the last 5 minutes" means nothing is working right now,
  or the loop is stopped. A beat that is old and still there means a task that stopped moving.
- **Tasks.** How many tasks each worker has in each state. "queued" are waiting, "running" are
  taken by a runner. "due now" means their time has come. The oldest queued age tells you how
  long the longest wait is. If the oldest running task says its lease "has run out", the
  runner that held it is gone, and the next runner takes it again.
- **Made and ended in the last hour.** How many tasks began, and how many finished (done,
  failed or stopped) with a step written in that hour. Both at 0 means nothing moved.
- **Last failed tasks.** The five newest, with the worker, how long ago, and the short reason
  code from its last step ("no code" when it left none). The words of the failure are never
  printed.
- **Files waiting for the file reader.** The tasks of the worker `parser`, by state, and how
  long the oldest has waited. A growing wait means the file reader is not taking work.
- **Research rounds.** How many rounds are in each state, and how old the oldest open one is.

If the step cannot read the database, it says so and stops with a red mark. That is the only
case in which it fails: it reports, it does not judge.

## The watcher: an e-mail when the house stops

The Worker `hq-watch` (infra/watch/) asks the HQ every 5 minutes, day and night, "are you well?"
(the address `/api/health`). The HQ answers by reading its database: has the worker loop beaten in
the last 15 minutes, has the file reader, is there work waiting that nothing takes (for example
work whose worker has no current card, as on 10 Dec). Since the press wake (task G7E) this is
judged at any hour, and only work that waits counts: a loop or a reader asleep with nothing to do
is well. Work due for 15 minutes that nothing took is an alarm, day or night. When something is
wrong, or the HQ or its database does not answer at all, the watcher sends the founders one
e-mail with a fixed line and the HQ's address. Never a Brain, a name or a text. It sends again
after 6 hours if it still holds, and one line when all is well again.

What you set up once, by hand (about 10 minutes):

1. Cloudflare, your account, then **Email**, then **Email Routing** for `newworker.site`:
   turn it on if it is off. Under **Destination addresses**, add each founder's address. Each
   founder gets a mail from Cloudflare and clicks its link. Cloudflare sends only to verified
   addresses.
2. In the same place, **Email Sending** (Cloudflare may call it "Send emails"): onboard
   `newworker.site` as a sender domain, so the watcher may send from an address on it, such as
   `alarm@newworker.site`. Cloudflare adds the DNS lines it needs; follow its screen.
3. GitHub, the repository, **Settings**, **Secrets and variables**, **Actions**, tab
   **Variables** (not Secrets: these are not secret):
   - `HQ_ALARM_TO`: the founders' addresses, comma-separated, as verified in step 1.
   - `HQ_ALARM_FROM`: the sender address of step 2, for example `alarm@newworker.site`.
4. Run "deploy" as usual. The step "Deploy the outside watcher (hq-watch)" puts it live.

Without step 3 the watcher still checks, and the deploy run shows a yellow warning. In the
Worker's log (Cloudflare, Workers, `hq-watch`, Logs) every check says what it found, and when
it should have sent and could not: `watch: NOT SENT, no sender is set (missing: ...)`.

To try it once: leave a task due that nothing takes, for example one whose worker has no current
card. Within 15 to 20 minutes the founders get the work-untaken mail.

Cost: a Cron Trigger and one small Durable Object, a few cents a month at most on Workers Paid.
It is on the same Cloudflare account as the HQ: if Cloudflare itself is down, the watcher is
down too.

## The robot

A robot can look at the live HQ for us and keep pictures. It signs in with a Cloudflare Access service token (a login for a program, with no e-mail) and acts as one person row, `Robot`, with the role `engineer`.

**What it may do.** Read. The access service answers a good token with no e-mail whose `common_name` is exactly `HQ_ROBOT_ACCESS_CLIENT_ID` as the person `HQ_ROBOT_PERSON_EMAIL` (`services/access/src/auth/sign-in.ts`). It gets no session cookie. Any request that is not a GET or a HEAD is answered `403 not_allowed` before a route runs. A person who is switched off, a guest or a customer is refused as always. A token with no e-mail and any other name is `401`. With either setting empty, the robot's way in is off.

**What GitHub needs.**

| Kind | Name | What it holds |
| --- | --- | --- |
| Secret | `HQ_ROBOT_ACCESS_CLIENT_ID` | the service token's Client ID |
| Secret | `HQ_ROBOT_ACCESS_CLIENT_SECRET` | the service token's Client Secret (shown once) |
| Variable | `HQ_ROBOT_ACCESS_CLIENT_ID` | the same Client ID again: the Worker needs it as a plain setting |
| Variable | `HQ_ROBOT_PERSON_EMAIL` | the robot's e-mail. Empty: the deploy uses `robot@invalid.example` |

Make the token in Cloudflare (Zero Trust, Access, Service credentials, Service tokens, name `hq-robot`), and give the HQ's application a policy with the action **Service Auth** that includes it.

**The deploy does the rest.** When the variable `HQ_ROBOT_ACCESS_CLIENT_ID` is set, the deploy puts both variables into the Worker (`services/access/wrangler.jsonc`), and its step "Add the robot's person" runs `scripts/deploy.ts robot-person`, which adds the person (`Robot`, role `engineer`). It adds the person once and never writes it again: a robot that was switched off stays off (`pnpm people:off`), and a row at the robot's own address, `robot@invalid.example` (which nobody can sign in as through Access), that is not an engineer is lowered to an engineer, its name and on/off kept, and the step says so; `proof@invalid.example` and any other address that already belongs to someone who is not an engineer is left as it is: the step says so and the deploy goes on, and the robot cannot sign in until that row is an engineer. To stop the robot, switch the person off, or empty the variable.

**Service tokens only.** Cloudflare Access also fills `common_name` from an mTLS client certificate. Keep the HQ application's Service Auth policy to the service token alone, never to a certificate, so nothing but the token can be the robot. The robot's person must be an engineer: any other role is refused (`403 not_on_the_list`).

**Run a live look.** Actions, `live-look`, Run workflow. The inputs are `paths` (default `/today,/brains`) and `brains` (`all` also opens every Brain's page; `none` does not). The robot opens each page at 1536 by 864, waits for the network and 3 more seconds, and takes a picture. It stops any request to the HQ that is not a GET or a HEAD, sends the two Access headers to the HQ's own address only, and counts a redirect to another address as a failure. The log shows counts only, never an address, a name or a text: this repository's logs are public.

The pictures (`01.png`, `02.png`, ..., numbered, never named by page; a page taller than the window also gets `01-2.png` and on, one window lower each, at most four more) and `report.json` are sealed on the runner (`scripts/live-look-seal.sh`): AES-256-CBC under a random key and IV given as hex, an HMAC-SHA256 over the IV and the ciphertext under a second random key, and the three keys encrypted with the public key `config/live-look.pub.pem` (RSA-OAEP, SHA-256). The artifact `live-look` holds only `look.tar.enc`, `look.tar.mac` and `look.key.enc`, is uploaded only when the seal ran whole, and is kept for one day; the look is removed from the runner after. The workflow runs only from `main`. To open it, unzip it and run, with your own private key: `bash scripts/live-look-open.sh <unzipped folder> <private key> look`. It opens nothing when the MAC does not match. A page is pictured once it no longer shows "Yükleniyor" (at most 45 s), and `slowApi` lists its API calls that took a second or more. `report.json` lists every failed request of a page (`failedRequests`: the HQ's path, or only "another origin"); a write the robot stopped itself is marked `stoppedByRobot` and does not fail the run.

On a laptop: `HQ_URL=http://localhost:8787 CF_ACCESS_CLIENT_ID=x CF_ACCESS_CLIENT_SECRET=y OUT=look pnpm live-look` (the headers go only to that address; the HQ on a laptop does not ask for them).

## What is not proven yet

- The worker loop on Cloudflare. Its image and its Worker were tested on a Linux machine, not
  on Cloudflare. Not proven there: that the container starts and signs in to the database, that
  the EU setting holds, and that the timer keeps it up.
- The file gate. The loop reaches R2 through the Worker's own door (`infra/work/files-gate.ts`).
  It was tested on a stand-in, not on the real bucket.
- The press wake (task G7E) on Cloudflare. Tested with stand-ins for the bindings and the
  container, not yet on Cloudflare: that a service binding reaches a Worker that has no address,
  that a press at night starts the loop within seconds, and that the container stops after 10
  idle minutes.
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
- The share link through its own Hyperdrive config, `hq-guest`. The tests run its calls on a
  local database as `hq_guest`; nobody has run them through Hyperdrive yet. S11 is the first
  check.
- The logins on Neon. Neon takes a password only in plain text, and hashes it itself when it
  keeps it (neon.com/docs/manage/roles). So away from a laptop, `pnpm db:logins` sends the
  plain password, quoted by the database driver. This has not run against Neon yet.

# Staging

A second HQ at https://hq-staging.newworker.site, for judging work before it reaches main. It
has its own database branch, its own Workers, its own file bucket and its own secrets. It can
break without harm to the real HQ's pages. But it is not walled off from production: the
database branch starts as a copy of the real data and, until you do S1.1, with the real
passwords, and one Cloudflare token can reach every Worker of the account (S9). Real data is on
it, so Cloudflare Access signs in the same people as production.

How a branch gets there: the workflow runs only on the branch `staging` of the repository. To
put a task's work on staging, you open a pull request from the task branch into `staging` and
merge it after you have read it (S9). Nothing else can run it.

You set it up once, with the steps S1 to S9. Then a merge into `staging` (or **Run workflow**,
S10) puts the code of that branch online. Checked against Neon's, GitHub's and Cloudflare's own
pages on 2026-12-05. Their screens change. If a button has another name, look for the nearest
match.

What runs where: the workflow `deploy staging` (`.github/workflows/deploy-staging.yml`) does what
`deploy` does, with other names. The Worker is `hq-access-staging`, the file reader's Worker
`hq-record-staging` with its own container, the worker loop's Worker `hq-work-staging` with its
own container (its serper key is the secret `STAGING_HQ_SERPER_KEY`, optional, kept like
production's: S8), the Hyperdrive configs `hq-staging` and
`hq-guest-staging`, the bucket
`hq-files-staging`. The settings are the section `env.staging` of `services/access/wrangler.jsonc`,
`infra/record/wrangler.jsonc` and `infra/work/wrangler.jsonc`. The workflow reads only the GitHub environment `staging` and
secrets whose names start with `STAGING_`. A step at its start fails the run when the file names
the other environment or any other secret. Another step refuses to run when the database is the
production one. These checks catch mistakes. They do not stop a hostile change to the workflow:
the pull request you read does (S9).

## S1. The database: a Neon branch called `staging`

1. **First, protect `main`.** Neon gives a new branch the same Postgres roles and passwords as its
   parent (neon.com/docs/manage/branches, read on 2026-12-05). Without this step the address of
   `staging` would carry the real owner password, and so would every copy of it in GitHub. A
   protected branch changes that: a branch made from it gets new passwords, a reset or restore
   of the child keeps them, and the protected branch cannot be deleted or reset
   (neon.com/docs/guides/protected-branches, read on 2026-12-05, last updated by Neon on
   2026-11-12). In Neon, open the project `newworker-hq`, then **Branches**, then `main` (the
   default branch; it is named `production` if the Console made the project), then **Protect**
   (or the three-dot menu, **Set as protected**). Protected branches need a paid Neon plan:
   Launch allows 2 and Scale 5 per project; the Free plan has none (neon.com/pricing, read on
   2026-12-05). Neon's page does not say whether a key for the whole project can lift the
   protection: S2.3 says what the key can do. If your plan is
   Free, do not make staging with real data: upgrade first, or stop here.
   **If `staging` already exists** (made before this step), its passwords are production's: make
   it again after protecting `main` (delete it, then S1.2), or reset its passwords in Neon
   (**Roles & Databases**, the three roles, **Reset password**) before you go on.
2. Choose **New branch**. Name: `staging`. Parent branch: `main`. Data: **Current data**. The
   branch is made in Frankfurt with the project.
3. Do not make any branch under `staging`. A branch with children cannot be reset from its parent.
4. Choose **Connect** at the top, with branch `staging`, database `neondb`, role `neondb_owner`.
   Switch **Connection pooling** off, as in step 4, and copy the whole address. Keep it for S8 as
   `STAGING_DATABASE_URL`. Its host (the part between `@` and the next `/`) is not the host of
   production: the workflow checks that, by Neon's endpoint id (the first part of the host), and
   refuses an address with an `options=` parameter. Check that the password is not the one of
   production's `neondb_owner` (it must differ if S1.1 was done).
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
3. Say plainly what that key can do: it reaches the whole project. With `main` protected (S1.1)
   it cannot delete or reset `main`, but it can read its connection details and change other
   things in the project. Neon has no key limited to one branch. Keep it only in the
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
4. As step 8b, the copies' bucket: `hq-copies-staging`, in the EU, with the same lock and lifecycle rules.

## S6. A key for the staging file reader, for this bucket only

As step 9, with its own key, so that a mistake on staging cannot reach the real files.

1. **R2 object storage**, **Overview**, **Account Details**, next to **API Tokens** choose
   **Manage**, then **Create Account API token**.
2. Name: `hq-record-staging`. Permissions: **Object Read & Write**. Scope: specific buckets,
   only `hq-files-staging`. Set an end date you will remember.
3. Create it. Copy the **Access Key ID** and the **Secret Access Key** now. Keep them for S8 as
   `STAGING_R2_ACCESS_KEY_ID` and `STAGING_R2_SECRET_ACCESS_KEY`.

## S4a. The share link on staging

As step 7a, step A, with the staging address. Step B needs nothing more: its one rule already
covers `hq-staging`.

1. **Zero Trust**, **Access controls**, **Applications**, **Create new application**,
   **Self-hosted and private**.
2. Name: `HQ staging share link`. **Add public hostname** four times, each with subdomain
   `hq-staging` and domain `newworker.site`, and the paths `p/*`, `api/p/*`, `assets/*` and
   `favicon.svg`, one on each.
3. Policy: you may reuse `Share link, everyone` of step 7a (**Select existing policies**).
   Action **Bypass**, include **Everyone**. **Create**.
4. Add no other path.

## S7. The Hyperdrive configs

Nothing to click. The workflow makes (or puts right) two Hyperdrive configs itself, both on the
direct address of the branch `staging`, both with caching off:

- `hq-staging`, the staging copy of `hq-access`, signed in as `hq_access`.
- `hq-guest-staging`, the staging copy of `hq-guest`, signed in as `hq_guest`. Only the share
  link's two calls use it. Caching is off so that one link's answer can never be handed to
  another request.

They are the reason the token of S8 needs **Hyperdrive Edit**.

## S8. GitHub: the environment `staging` and its secrets

**Which GitHub plan you need.** Environments, environment secrets and deployment branches for a
**private** repository need GitHub Pro, Team or Enterprise. GitHub Free allows environments only
for public repositories (docs.github.com, "Managing environments for deployment", and
"Deployments and environments", read on 2026-12-05). Rulesets (S9) in a private repository need
Pro, Team or Enterprise Cloud (docs.github.com, "About rulesets", read on 2026-12-05). Required
reviewers in a private repository need GitHub Enterprise: this guide does not use them.

**On GitHub Free, with the repository private, staging must hold sample data only.** There is no
environment, so the `STAGING_` secrets would be repository secrets that every branch's workflow
can read, and no ruleset, so nothing stops a task branch from adding a workflow that uses them.
Then: do not tick `reset_from_production`, do not set the Neon reset secrets (S2), make the
Neon branch `staging` from an empty or sample-data branch and not from `main`, and treat the
Cloudflare token as exposed to every branch (S9). Better: move to GitHub Team (or make the
repository public: not recommended), and then do this step.

1. **Settings**, **Environments**, **New environment**. Name: `staging`. **Configure environment**.
2. Under **Deployment branches and tags**, choose **Selected branches and tags**, then **Add
   deployment branch or tag rule**, Ref type **Branch**, name pattern `staging`, **Add rule**.
   Only that one rule. Not `t/*`, not `main`. (S9 says why.)
3. Leave **Required reviewers** empty: a private repository in an organization cannot use it
   without GitHub Enterprise. The reviewing happens on the pull request into `staging` (S9).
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
   | `STAGING_HQ_SERPER_KEY` | secret, optional | a second serper key, so it can be stopped alone. Or set `HQ_SERPER_KEY` by hand on `hq-work-staging` in Cloudflare, as under "The worker loop": the deploy leaves it alone when this one is empty |
   | `STAGING_MAIL_API_KEY`, `STAGING_MAIL_FROM` | secret, optional | the staging copy's Resend key and sending address (task C2.1). Both or neither: one without the other stops the deploy. Without them staging holds every mail |
   | `STAGING_NEON_API_KEY` | secret | S2 |
   | `STAGING_NEON_PROJECT_ID` | secret | S2 |
   | `STAGING_NEON_BRANCH_ID` | secret | S2 |
   | `STAGING_CF_ACCESS_TEAM_DOMAIN` | variable | S4.5 |
   | `STAGING_CF_ACCESS_AUD` | variable | S4.4 |

   The last two are not secret: add them under **Environment variables**. Saved as secrets they
   work too, and a variable wins over a secret of the same name.
5. One more value, and it is a **repository** variable, not an environment one (**Settings**,
   **Secrets and variables**, **Actions**, **Variables**, **New repository variable**):
   `PRODUCTION_DB_HOST`, the host from S1.5. It is a host only, and it must be a variable: the
   first step reads it from variables only. It is how the workflow knows which database it must
   refuse.
6. Do not copy any production secret into the environment `staging` under a `STAGING_` name,
   least of all `DATABASE_URL`. If the run says "points at the production database", it stopped
   before it changed anything: put the address of the branch `staging` in `STAGING_DATABASE_URL`.

## S9. Read this: what a branch can do with these secrets, and the setup that stops it

**The warning.** The Cloudflare token can deploy to any Worker in the account, and Cloudflare
cannot limit a token to one Worker. The Neon key of S2 reaches the whole project. A workflow run
holds both. So whoever can change what the staging workflow does can use the token to replace
`hq-access`, the production Worker, or its settings. The check at the start of the workflow
("names no secret but STAGING_") does not stop that: the same change can delete the check. What
protects production is who can get a change onto the branch `staging`, and nothing else. No
measure here removes the danger. Together they make a change on `staging` something a person has
read.

**The setup (needs GitHub Team or better for a private repository: see S8):**

1. **The environment `staging` accepts one deployment branch: `staging`** (S8.2). A workflow on
   any other branch that says `environment: staging` is refused by GitHub and gets no secret. This
   is why `t/*` must not be allowed: any task branch could add an `on: push` workflow with
   `environment: staging` and receive the secrets with nobody pressing Run.
2. **The workflow runs only on `staging`.** `deploy-staging.yml` runs on `workflow_dispatch` and on
   a `push` to `staging`. On any other branch its first job says so in plain words, fails, and
   gets no secret, as `deploy.yml` does for `main`. This is a second lock, not the first: a
   branch can edit the file, and GitHub then enforces item 1.
3. **A ruleset on `staging`**: **Settings**, **Rules**, **Rulesets**, **New ruleset**, **New branch
   ruleset**. Name `staging`. Enforcement status **Active**. **Target branches**, **Add target**,
   **Include by pattern**, `staging`. Tick **Restrict deletions**, **Block force pushes** and
   **Require a pull request before merging** (required approvals: 0 or 1 as you like, you are the
   reviewer; tick **Dismiss stale pull request approvals** if shown). Leave the **Bypass list**
   empty, or only you. Do the same for `main` if it has no rule yet.
4. **How a task's work gets onto staging.** You open a pull request from the task branch into
   `staging` and merge it after review. The merge is a push to `staging`, and the workflow runs
   on it. **A pull request into `staging` that changes `.github/workflows/`, `scripts/` (the deploy
   scripts, `scripts/lib/deploy.ts`, `scripts/staging.ts`, `scripts/lib/staging.ts`,
   `scripts/staging-check.sh`, `scripts/deploy-check.sh`) or the `wrangler.jsonc` files must be
   read for what it does with the Cloudflare token and the Neon key before you merge it.** Code
   in the HQ itself (`services/`, `apps/`) also runs on staging, with the database of staging and
   its Access: it cannot see the deploy secrets, but read it as you would for `main`.
5. **Neon:** protect `main` (S1.1), so the staging address and passwords are not production's.
   The Cloudflare token stays the open door: for no door at all, use a second Cloudflare account
   for staging (its own zone and plan, 5 dollars a month more, not set up here).

**On GitHub Free with a private repository, none of 1 to 3 exists** (S8): keep staging on
sample data only, no `reset_from_production`, no real data, and run only branches you have read.

**Recommended: 1, 2, 3 and 4 together, because GitHub's required reviewers are not available
here, and a pull request that you read before it reaches `staging` is the review.**

## S10. The first run

1. Make the branch `staging` once from `main` (`git push origin main:staging`, or **Branches**,
   **New branch** on GitHub), and do S9.3 before anyone else pushes to it.
2. Open a pull request from the branch you want to look at into `staging`. Read it as S9.4 says.
   Merge it. The workflow `deploy staging` starts by itself. (First time, and to use the
   options below, you can instead choose **Actions**, **deploy staging**, **Run workflow**,
   **Use workflow from: `staging`**. From any other branch the run stops at once and says so.)
3. **First reset the Neon branch staging** (a **Run workflow** box only): tick it the first time,
   and whenever you want staging to start again from today's real data. It replaces everything on
   staging, and the logins are made again after it. Leave it empty to keep what is there and only
   run the migrations on top. It does nothing on a merge.
4. Person's e-mail and name (**Run workflow** only): the first time, yours, so that the HQ knows
   you. Leave the model call box empty the first time.
5. It takes about five minutes, and the file reader's image is built each time. A red step says
   why it stopped. A missing secret is named by the first step and nothing is changed. The
   order is: the file checks itself, the secrets are counted, the database is refused if it is
   the real one, the branch is reset (only when asked), then the migrations, the seed, the three
   logins, the page, the two Hyperdrive configs, the Worker, the file reader and the Access check.
6. Open https://hq-staging.newworker.site and sign in with a code, as in step 12.

Running it again is safe, as for production. The branch's migrations run on the data that is
there; if one fails, run it by hand with the reset box ticked.

## S11. Check the share link on staging

Do this once S4a and step 7a, step B, are done, and a share link has been made on staging. You
need its address (`https://hq-staging.newworker.site/p/...`).

1. Open a private window in your browser, so that you are not signed in to Access.
2. Open the share link's address. You see the page that asks for the code. Access does not ask
   for your e-mail.
3. In the same window, open `https://hq-staging.newworker.site/brains`. Access asks for your
   e-mail. The HQ itself does not show.
4. In the same window, open `https://hq-staging.newworker.site/api/brains`. Access refuses it.
   You see no list of Brains.
5. The rate limit. On your computer, in a terminal, send 40 unlock calls in a row. Use an
   address with a made-up token, so no real link loses its tries:

   ```
   for n in $(seq 1 40); do
     curl -s -o /dev/null -w "%{http_code}\n" -X POST \
       -H "Origin: https://hq-staging.newworker.site" -H "content-type: application/json" \
       -d '{"code":"000000"}' \
       "https://hq-staging.newworker.site/api/p/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/unlock"
   done
   ```

   The first answer `404` (no such link). Within a few seconds after 30 calls, the answers turn
   to `429`, from Cloudflare. A few more `404`s first are normal: Cloudflare counts with a delay
   of a few seconds. On the Free plan's rule (step 7a), the answers turn to `429` within a few
   seconds after the fifth call.
6. Wait 10 minutes before you use a share link from that computer again.

## What staging costs

Read on 2026-12-05 (neon.com/pricing, last updated by Neon on 2026-12-01; the Cloudflare figures are those
of "What the file reader costs" above, read 2026-11-27, and have not been read again). In
dollars a month, on top of production:

| What | Monthly | Why |
|---|---|---|
| Cloudflare Workers | 0 | one Workers Paid plan covers both copies, and the calls are far below what it includes |
| Hyperdrive, Access, the second Worker | 0 | Hyperdrive and Access (up to 50 people) cost nothing extra |
| R2 `hq-files-staging` | about 0 | R2's free monthly allowance covers a small bucket |
| The staging file reader's container | about 2.5 to 3 | about a third of the 7 to 8 dollars of production, because the Worker keeps it up on weekdays from 05:00 to 16:59 UTC only |
| The staging worker loop's container | about 3 | the same as production's "What the worker loop costs" |
| Neon, the branch | 0 | Launch includes 10 branches per project, and an extra one costs 1.50 dollars a month, prorated hourly (neon.com/pricing, read on 2026-12-05). Staging is the second, so nothing is added while the project has 10 branches or fewer |
| Neon, compute | about 7 | the staging file reader asks for work every 2 seconds, in the same hours, at 0.25 compute and 0.106 dollars a compute hour: about 65 compute hours. Less when nobody runs it |
| Neon, storage | cents | 0.35 dollars a GB a month, for the copy of the data |
| Claude | what the test calls use | the key of S8 has its own limit |
| **In all** | **about 12 to 14 dollars** | |

On Neon's Free plan the 100 compute hours a month are for the whole project, so staging uses the
hours production needs (step 4). Plan for the Launch plan, as for production.

To stop paying for staging: delete the Workers `hq-record-staging` and `hq-work-staging` in
Cloudflare (that stops the containers), and suspend nothing else: the database sleeps by itself after 5 idle minutes.
