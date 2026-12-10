#!/usr/bin/env bash
# The first check of the staging workflow (.github/workflows/deploy-staging.yml). It stops at
# once when a staging secret or variable is missing, and names each one. It never prints a value:
# it only asks whether each name is set and not empty. docs/deploy.md, "Staging", says where
# each one comes from. It reads only STAGING_* names and PRODUCTION_DB_HOST: never a production
# secret. STAGING_NEON_* are needed only when the run resets the branch (RESET_FROM_PRODUCTION=true).
set -euo pipefail

SECRETS=(
  STAGING_CLOUDFLARE_API_TOKEN
  STAGING_CLOUDFLARE_ACCOUNT_ID
  STAGING_DATABASE_URL
  STAGING_ANTHROPIC_API_KEY
  STAGING_HQ_ACCESS_DB_PASSWORD
  STAGING_HQ_GUEST_DB_PASSWORD
  STAGING_HQ_RECORD_DB_PASSWORD
  STAGING_R2_ACCESS_KEY_ID
  STAGING_R2_SECRET_ACCESS_KEY
)
VARIABLES=(
  STAGING_CF_ACCESS_TEAM_DOMAIN
  STAGING_CF_ACCESS_AUD
  PRODUCTION_DB_HOST
)
if [[ "${RESET_FROM_PRODUCTION:-}" == "true" ]]; then
  SECRETS+=(STAGING_NEON_API_KEY STAGING_NEON_PROJECT_ID STAGING_NEON_BRANCH_ID)
fi

# Not needed to deploy: a key set by hand in Cloudflare on hq-work-staging stays, because the
# deploy leaves an empty one out of its secrets file.
if [[ -z "${STAGING_HQ_SERPER_KEY:-}" ]]; then
  echo "Note: STAGING_HQ_SERPER_KEY is not in GitHub. The deploy keeps the one set in Cloudflare on hq-work-staging, if any."
fi

missing_secrets=()
for name in "${SECRETS[@]}"; do
  if [[ -z "${!name:-}" ]]; then missing_secrets+=("$name"); fi
done
missing_variables=()
for name in "${VARIABLES[@]}"; do
  if [[ -z "${!name:-}" ]]; then missing_variables+=("$name"); fi
done

if ((${#missing_secrets[@]} == 0 && ${#missing_variables[@]} == 0)); then
  echo "All ${#SECRETS[@]} staging secrets and ${#VARIABLES[@]} variables are set."
  exit 0
fi

echo "The staging deploy stopped before it did anything. Nothing was changed."
for name in "${missing_secrets[@]}"; do
  echo "Missing secret: $name"
done
for name in "${missing_variables[@]}"; do
  echo "Missing variable: $name (a variable, not a secret)"
done
echo "Add each one in GitHub: Settings, Environments, staging (Environment secrets and Environment"
echo "variables). PRODUCTION_DB_HOST is a repository variable: Settings, Secrets and variables,"
echo "Actions, Variables. The name exactly as written. docs/deploy.md, \"Staging\", says where each"
echo "value comes from."
exit 1
