# Settings for the rehearsal without a key. Source it. Unsets every key variable.
export DATABASE_URL=postgres://hq:hq@localhost:54329/hq_rehearse
export ACCESS_DATABASE_URL=postgres://hq_access:hq_access@localhost:54329/hq_rehearse
export GUEST_DATABASE_URL=postgres://hq_guest:hq_guest@localhost:54329/hq_rehearse
export RECORD_DATABASE_URL=postgres://hq_record:hq_record@localhost:54329/hq_rehearse
export HQ_ENV=development
export DEV_SIGN_IN_EMAIL=ornek@example.com
export STORAGE_DIR=/home/user/run6-tools/storage-rehearse
export PORT=8797
unset HQ_MODEL_KEY ANTHROPIC_API_KEY CALUDE_API
