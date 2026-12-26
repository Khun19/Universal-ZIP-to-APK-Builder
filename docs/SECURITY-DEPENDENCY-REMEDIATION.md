# Dependency security remediation status

Updated: 2026-12-10

## Scan evidence

The first full OSV scan on PR #132 head `1db3149fe44e0d7d325fd891044b41d9d04b6af6` found 32 affected package instances and 95 advisories across the root and standalone Community Chat demo pnpm lockfiles: 4 Critical, 40 High, 31 Medium, and 20 Low.

After the initial non-major dependency updates, a second full scan on head `40fb3f9594813fe0acb02345e17d2cf999c1c48f` found 12 affected package instances and 18 advisories: 0 Critical, 9 High, 7 Medium, and 2 Low. That scan ran before the next lockfile regeneration and still reported the then-current cross-spawn, brace-expansion, and example ws versions.

## Regenerated lockfiles

The lockfile regeneration workflow completed successfully on source head `7a75a9eca7c410fbfb42a23a71c825141b5286d5`, committed regenerated lockfiles as `4bffd35e4272972ccae907ad7d84622ee1ec4c3e`, and passed frozen installs for both workspaces.

- Root `pnpm-lock.yaml` SHA-256: `9a64cc33ece2cfbdd2fe6d69bbc8abb360144e0b481896a5971635e1aecf32d4`
- `examples/react-native-chat-demo/pnpm-lock.yaml` SHA-256: `681036b0cdd6a2c0a54b86e4401a6adc76cc0c4074868a245971dada300aa45f`
- Lockfile evidence artifact: #16374630578 (archive SHA-256 `7fb717bebc6351e2d0dd9887192ebdb0191f607fb54efb4daafe260bfbaf1024`)

Patched dependency floors now include:
- `cross-spawn 7.1.1`
- `brace-expansion 5.0.12`
- `proxy-addr 2.0.8`
- `shell-quote 1.11.0`
- `ws 6.2.7` and `ws 7.5.14`
- The non-major patched floors for body-parser, fast-uri, joi, js-yaml, markdown-it, multer, node-forge, postcss-selector-parser, qs, source-map-js, terser, and vite.

The standalone example workspace retains `minimumReleaseAge: 1440`; no release-age bypass was added.

## Remaining compatibility migrations

The latest scan before the lockfile regeneration still identified these major-version transitions:

| Package | Locked version | OSV fixed version | Compatibility concern |
|---|---:|---:|---|
| fast-xml-parser | 4.5.7 | 5.12.1 | Major parser API transition; test XML parsing consumers |
| glob | 7.2.3 | 14.0.6 | Major glob API/runtime transition |
| image-size | 1.2.1 | 2.0.3 | Major image parser transition |
| minimatch | 10.2.6 | 11.0.8 | Major version transition |
| zod | 3.25.76 | 4.6.6 | No patched Zod 3 release for GHSA-mrhx-c7xc-m3w5; migrate schemas and type consumers |

These upgrades must be staged with dependency-path review, typecheck, unit tests, and M4/M5/M6/Emulator compatibility checks. Do not force all major upgrades as blind overrides.

## Acceptance rule

A clean OSV result is not yet established for the regenerated lockfile commit. The full OSV scan must pass on the current exact PR head, and the remaining major migrations must be resolved or explicitly risk-accepted with evidence. Dependabot alert inventory is also outstanding because no usable alerts endpoint is available through the connected GitHub tools in this session.
