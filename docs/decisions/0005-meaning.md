# Decision 5: search by meaning, with BGE-M3 on our own machine

Status: chosen 2026-11-29 (batch 13). Why: the measure says the widest hole is wording (`reports/batch-12.md`). Search by meaning runs beside word search, and the two lists are mixed by rank. Words stay.

| Question | Answer |
|---|---|
| Which model | BGE-M3, 1,024 numbers per text. The official ONNX files of `https://huggingface.co/BAAI/bge-m3` (folder `onnx/`), revision `5617a9f61b028005a4858fdac845db406aefb181`, licence MIT (the model card, read 2026-11-29). 2.3 GB, fetched once by `pnpm meaning:fetch` and checked by sha256 |
| Where it runs | On our own machine, in a small Python server (`infra/meaning/server.py`, `onnxruntime`, `tokenizers`, `numpy`, wheels only), on 127.0.0.1. Nothing is sent to an outside service. The access service is a Worker in production and cannot hold the model, so it calls the server over HTTP |
| How it is called | Through `services/access/src/model/meaning.ts`: job `meaning`, route and price (0) in `config/models.yaml`, one step per call (verb `ran`), refused by a full named run |
| Price | 0: our own machine, no bill per token |
| Stored | `claim.meaning` and `passage.meaning`, `vector(1024)` or null (migration 0009). No index: an approximate index picks its nearest rows from every Brain before the asker's view is applied, and measured 1 row of 100 for a small Brain in a shared table |
| Measured (4 cores, shared) | fp32: a question 76 to 80 ms, a 25-word fact 104 ms, a 1,000-character passage 424 ms. Exact order inside a view of 62,600 facts: 0.53 to 0.74 s |
