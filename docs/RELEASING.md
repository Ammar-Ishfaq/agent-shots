# Releasing

## Steps

1. Commit your work. `npm version` refuses to run with uncommitted changes.
2. Run **one** of these:

   ```bash
   # bug fix: 0.1.0 -> 0.1.1
   npm version patch && git push --follow-tags

   # new feature: 0.1.0 -> 0.2.0
   npm version minor && git push --follow-tags

   # breaking change: 0.1.0 -> 1.0.0
   npm version major && git push --follow-tags
   ```

3. Watch the **Release** run in the repository's Actions tab.
4. Check that npm has the new version:

   ```bash
   npm view agent-shots version
   ```

## What happens

The pushed `v*` tag starts `.github/workflows/release.yml`, which runs the tests,
publishes to npm and creates a GitHub release. Do not run `npm publish` yourself.

## If it fails

- **Tag does not match package.json:** create tags with `npm version`, not `git tag`.
- **npm refuses to publish:** check the trusted publisher setting for the package
  on npmjs.com (repository `Ammar-Ishfaq/agent-shots`, workflow `release.yml`,
  `npm publish` allowed).
- **npm published but the GitHub release failed:** do not reuse the version.
  Create the release by hand from the existing tag.
