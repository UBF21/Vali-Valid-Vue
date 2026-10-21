# Release checklist — vali-valid-vue

Internal checklist for publishing this package. Not user-facing — see `README.md`/`CHANGELOG.md`
for that.

## Order matters: core first, then this adapter

`vali-valid-vue` depends on `vali-valid` (peer dependency). Publish `vali-valid` to npm first,
then this package.

## Steps

- [ ] Confirm `vali-valid`'s own release checklist is done and the version is live on npm
      (check `npm view vali-valid version`).
- [ ] Swap the local dev pin for a real semver range:
      ```diff
      - "vali-valid": "file:../Vali-Valid",
      + "vali-valid": "^4.3.0",
      ```
      (`devDependencies` only — `peerDependencies.vali-valid` already uses a real range.)
- [ ] `npm install`.
- [ ] Re-run the full gate against the real package: `npm run typecheck && npm run test:coverage && npm run build`.
- [ ] `npm publish`.
- [ ] Revert the `devDependencies` pin back to `file:../Vali-Valid` for local development, commit.
