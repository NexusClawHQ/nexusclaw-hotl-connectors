## Summary
Describe the adapter, CLI, or pipeline change.

## Checklist
- [ ] Zero external dependencies added (`package.json` clean)
- [ ] `mutatesSorSchema: false` invariant preserved on all adapters
- [ ] Deterministic unit tests added in `test/connectors.test.mjs`
- [ ] `npm run all` passes cleanly on Node.js 24 with zero leftover `.sqlite` files
