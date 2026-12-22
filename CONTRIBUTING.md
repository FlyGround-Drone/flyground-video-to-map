# Contributing

1. Reproduce the problem with a small project or an original fixture. Open an issue with the browser, device and steps.
2. Fork the repository, create a branch, follow the README and add a focused regression test. Keep all three UI languages in sync.
3. Run `npm run check`, `npm run build` and `npm run test:browser`. Explain changes to formats and attach desktop and mobile captures for UI changes.
4. Read [contributor terms v1](CONTRIBUTOR-TERMS.md). If you agree, explicitly check the acceptance line in your pull request. Each co-author must post the same statement. Maintainers verify authorship and record assent on the PR before merging.

Keep reviewed upstream files unchanged here. Submit changes to their source project first. Maintainers update a pin in a separate PR using `npm run upstream -- sync REPOSITORY ../REPOSITORY COMMIT GROUP...` with a full commit ID and groups from `exports.json`. Review the source diff and run all checks. No token is needed for a build.

Never add recordings, private maps, credentials, production URLs or unlicensed models. Use GitHub private vulnerability reporting when available. Otherwise contact a maintainer privately before sharing a reproducer.
