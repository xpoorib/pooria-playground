# POORIA official package registry

Static registry tree for `por install` (layout: `docs/registry.md`):

```
registry/
  index.json                          # registry-wide package list
  packages/<name>/package.json        # package identity + versions
  packages/<name>/versions.json       # version → sha256 + artifact URL
  releases/<name>/<name>-<ver>.ppkg   # packed artifacts (por publish)
```

Consume it:

```sh
REG=https://raw.githubusercontent.com/xpoorib/pooria-language/main/registry
por install framework --registry $REG
por install pooriadb  --registry $REG
por install ecosystem --registry $REG
por verify
```

Every `versions.json` entry carries the artifact SHA-256; the client
rejects any artifact that does not match. Rebuild artifacts with
`por publish` in each component repository, copy them into
`releases/<name>/`, refresh the metadata (release.json provides the
fields), and check with `por validate registry`.
