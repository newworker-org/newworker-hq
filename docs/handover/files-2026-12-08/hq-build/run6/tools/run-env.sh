# Settings for the first real run. Source it. The key is taken from the cloud environment's
# variable and is never printed or written anywhere.
export DATABASE_URL=postgres://hq:hq@localhost:54329/hq_firstrun
export ACCESS_DATABASE_URL=postgres://hq_access:hq_access@localhost:54329/hq_firstrun
export GUEST_DATABASE_URL=postgres://hq_guest:hq_guest@localhost:54329/hq_firstrun
export RECORD_DATABASE_URL=postgres://hq_record:hq_record@localhost:54329/hq_firstrun
export HQ_ENV=development
export DEV_SIGN_IN_EMAIL=ornek@example.com
export STORAGE_DIR=/home/user/run6-tools/storage
export PORT=8796
export HQ_MODEL_KEY="${CALUDE_API:-}"
unset ANTHROPIC_API_KEY
