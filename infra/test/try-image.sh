#!/usr/bin/env bash
# Tries a built image of the test copy the way the Worker in front runs it: its three programs with a real, empty database.
# Does the page server give the page, does it refuse a visitor without a sign-in, does it say whether a job runs, does its
# browser open, does it read a PDF, and does all of it stop when asked. Numbers only.
#   pnpm with-db bash infra/test/try-image.sh <image>
set -euo pipefail
image="$1"
name="hq-test-try-$$"
trap 'docker rm --force "$name" > /dev/null 2>&1 || true' EXIT
docker image inspect "$image" --format 'image bytes: {{.Size}}'

docker run --detach --name "$name" --network host --env ACCESS_DATABASE_URL --env HQ_ENV=production \
  --env CF_ACCESS_TEAM_DOMAIN=ornek.cloudflareaccess.com --env CF_ACCESS_AUD=ornek "$image" > /dev/null
if ! docker exec "$name" node --input-type=module -e "
  const get = async (port, path) => {
    for (let i = 0; ; i++)
      try { return await fetch('http://127.0.0.1:' + port + path); }
      catch (e) { if (i > 60) throw e; await new Promise((r) => setTimeout(r, 500)); }
  };
  const page = await get(8787, '/');
  const script = await get(8787, /\/assets\/[^\"]+\.js/.exec(await page.text())?.[0] ?? '/none.js');
  const me = await get(8787, '/api/me');
  const busy = JSON.stringify(await (await get(8788, '/')).json());
  console.log('page', page.status, '| script', script.status, script.headers.get('content-type'), '| api without a sign-in', me.status, '| job', busy);
  const { chromium } = await import('/app/node_modules/playwright-core/index.mjs');
  const b = await chromium.launch({ executablePath: process.env.HQ_CHROMIUM, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const p = await b.newPage();
  await p.setContent('<p>Örnek</p>');
  const read = await p.innerText('p');
  console.log('browser', b.version(), 'reads', read);
  await b.close();
  const right = page.ok && /javascript/.test(script.headers.get('content-type')) && me.status === 401 && busy === '{\"busy\":false}' && read === 'Örnek';
  process.exit(right ? 0 : 1);
"; then
  docker logs "$name"
  exit 1
fi
# The program that opens a stranger's PDF, with the same limits as in services/access/src/pages/pdf.ts.
inside=/app/services/access/dist/cli/pdf-inside.mjs
read="$(docker exec --interactive "$name" /bin/sh -c 'ulimit -d 614400 && exec node --disallow-code-generation-from-strings \
  --no-warnings --permission --allow-fs-read="$1" --max-old-space-size=300 "$1" 5 1000' sh "$inside" << 'PDF'
%PDF-1.4
1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj
2 0 obj << /Type /Pages /Count 1 /Kids [3 0 R] >> endobj
3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Contents 4 0 R /Resources << /Font << /F 5 0 R >> >> >> endobj
4 0 obj << /Length 43 >> stream
BT /F 12 Tf 20 200 Td (Two words) Tj ET
endstream endobj
5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj
trailer << /Size 6 /Root 1 0 R >>
PDF
)"
echo "a PDF: $(tail -2 <<< "$read" | tr '\n' ' ')"
if ! grep -q '"text":"Two words"' <<< "$read"; then exit 1; fi
start=$(date +%s%N)
docker stop --time 45 "$name" > /dev/null
code="$(docker inspect "$name" --format '{{.State.ExitCode}}')"
echo "stopped in ms: $((($(date +%s%N) - start) / 1000000)), exit $code"
[ "$code" = 0 ]
