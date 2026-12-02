# Releasing toucan

toucan isn't on the npm registry (the name is taken). People install the tarball attached to the GitHub release, through
`install.sh` beside it. A release is a tag, that GitHub release and its two files, the docs site, the plugin entries in the Lyra Forge
marketplace, the listing on lyra-forge.com, and the entry in the public release log.

## Versioning

Semantic versioning. The version in `package.json` must match both plugin manifests
(`.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`) and a `CHANGELOG.md` heading;
`npm run check` enforces this.

## Checklist

1. Start from a clean `main`; read every change since the previous tag.
2. After bumping the package and manifests, run `npm run docs:version` and commit the updated homepage link with the release. Its visible number and tag URL must match `package.json`; `npm run check` enforces both. Move `Unreleased` entries under the new heading.
3. Commit `chore(release): X.Y.Z`. In a clean worktree at that commit, run `npm ci` with Node 22, then
   `npm run check && npm test && npm run typecheck && npm run build`, `npm run docs`, and
   `gitleaks git --log-opts HEAD --redact .` to scan the release history. Run `npm pack`, rename the tarball to
   `toucan.tgz`, and run `npm run test:install -- ./toucan.tgz`. Record the checks and coverage gaps in the pull request.
   The hosted CI and Release workflows are available by manual dispatch for approved consequential coverage.
4. Merge the tested commit and push the annotated `vX.Y.Z` tag. Create the GitHub release from that tag with the
   tested `toucan.tgz`, the matching `install.sh`, and the changelog section as notes. Then run the published one-line
   install from the README with a clean home and install prefix.
5. From the tested commit, run `artoo deploy website --skip-build` to stage the Pages artifact. Dispatch the Pages
   publication for `main` and verify https://lavallee.github.io/toucan/.
6. Validate the plugin (`claude plugin validate . --strict`), then update the pinned `sha` for toucan in
   both catalogs of the marketplace repo and run its tests.
7. Pinned dependencies: the server's `@tldraw/sync-core` must equal the `tldraw` the app is built with, since a release
   ships both, so upgrade them together.
8. Add the published release to [the public release log](https://lavallee.github.io/) using its
   [release-day routine](https://github.com/lavallee/lavallee.github.io#release-day-routine).
9. Verify that the tag, release, project site, marketplace entry and live release-log entry all resolve.
