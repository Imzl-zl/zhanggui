# legacy-app rules

- All arithmetic helpers live under `src/` and must remain pure functions with no global state.
- Never import database drivers inside `src/math.js`.
- Run `npm test` before committing any change.
