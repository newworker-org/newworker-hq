# Settings for the research round 2 (run 7b). Source it. The key is taken from the cloud environment's
# variable and is never printed or written anywhere.
export DATABASE_URL=postgres://hq:hq@localhost:54329/hq_research2
export ACCESS_DATABASE_URL=postgres://hq_access:hq_access@localhost:54329/hq_research2
export GUEST_DATABASE_URL=postgres://hq_guest:hq_guest@localhost:54329/hq_research2
export RECORD_DATABASE_URL=postgres://hq_record:hq_record@localhost:54329/hq_research2
export HQ_ENV=development
export DEV_SIGN_IN_EMAIL=ornek@example.com
export STORAGE_DIR=/mnt/project-files/hq-build/run6/tools/storage-run7b
export PORT=8799
export HQ_MODEL_KEY="${CALUDE_API:-}"
unset ANTHROPIC_API_KEY
