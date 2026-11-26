from fastapi import FastAPI

app = FastAPI(title="newworker HQ record service")


@app.get("/health")
def health() -> dict[str, bool]:
    return {"ok": True}
