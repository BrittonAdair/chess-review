# Opening book source

`a.tsv` to `e.tsv` come from https://github.com/lichess-org/chess-openings
(CC0 1.0 Universal, public domain dedication).

`node scripts/build-openings.mjs` turns them into `src/analysis/openings.json`,
which is what the app loads. Re-run it after updating the TSVs.
