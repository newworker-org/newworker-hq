#!/usr/bin/env bash
# The first step of the deploy workflow (.github/workflows/deploy.yml). It stops at once when a
# secret or a variable is missing, and names each one. It never prints a value: it only asks
# whether each name is set and not empty. docs/deploy.md says where each one comes from.
set -euo pipefail

SECRETS=(
  CLOUDFLARE_API_TOKEN
  CLOUDFLARE_ACCOUNT_ID
  DATABASE_URL
  ANTHROPIC_API_KEY
  HQ_ACCESS_DB_PASSWORD
  HQ_GUEST_DB_PASSWORD
  HQ_RECORD_DB_PASSWORD
  R2_ACCESS_KEY_ID
  R2_SECRET_ACCESS_KEY
)
VARIABLES=(
  CF_ACCESS_TEAM_DOMAIN
  CF_ACCESS_AUD
)

missing_secrets=()
for name in "${SECRETS[@]}"; do
  if [[ -z "${!name:-}" ]]; then missing_secrets+=("$name"); fi
done
missing_variables=()
for name in "${VARIABLES[@]}"; do
  if [[ -z "${!name:-}" ]]; then missing_variables+=("$name"); fi
done

if ((${#missing_secrets[@]} == 0 && ${#missing_variables[@]} == 0)); then
  echo "All ${#SECRETS[@]} secrets and ${#VARIABLES[@]} variables are set."
  exit 0
fi

echo "The deploy stopped before it did anything. Nothing was changed."
for name in "${missing_secrets[@]}"; do
  echo "Missing secret: $name"
done
for name in "${missing_variables[@]}"; do
  echo "Missing variable: $name (a variable or a secret, either works)"
done
echo "Add each one in GitHub, the repository's Settings: in Environments, then production, when your"
echo "plan has Environments; otherwise in Secrets and variables, then Actions."
echo "docs/deploy.md, step 10, says which, and where each value comes from."
exit 1
