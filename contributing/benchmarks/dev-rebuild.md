# Dev rebuild

The time a Vite dev server takes to serve a project again after an edit of one service, with two copies of the plugin.

## Run

A copy is a folder whose `node_modules` holds `vite`, `typescript`, `@djodjonx/neosyringe` and `@djodjonx/neosyringe-plugin`.
Install both copies the same way, with the same versions of `vite` and `typescript`.

```bash
# The published version.
npm install --prefix /tmp/base vite@8 typescript@5.9 @djodjonx/neosyringe-plugin@0.9.0 @djodjonx/neosyringe

# The working tree: build, pack, install the tarballs.
pnpm build
for package in core unplugin neosyringe; do (cd packages/$package && pnpm pack --pack-destination /tmp/packs); done
npm install --prefix /tmp/next vite@8 typescript@5.9 /tmp/packs/*.tgz

pnpm bench:dev-rebuild /tmp/base /tmp/next
```

Options: `--modules` (399), `--runs` (5 for each copy), `--edits` (4 in each run).

## What it measures

Two shapes of one project: `modules` services, one container that registers them all, one consumer for each.

- `token-calls`: each consumer calls `container.resolve(useInterface<I>())`.
- `no-token-calls`: no consumer writes a token call.

The published 0.9.0 is no base for `no-token-calls`: after an edit of a service it does not build the container again, so it does less
work, and it serves the old container when the edit changes a constructor. The edit of the bench changes none, so a run does not fail.

The copies take turns, run after run. Each run is a new process on a new project: a first load, then the edits, each followed by
`ssrLoadModule` of the entry. The first load is not counted. A rebuild that serves the old value of the service fails the run.

The table gives the median time and CPU time of the rebuilds, and the median load average of the runs. CPU time moves less than the
clock on a busy machine. A difference under the spread between two runs of one copy says nothing: read the line of each run.

The unit suite does not run it. What the suite holds is a count:
`packages/core/tests/analyzer/token-imports-cost.test.ts` fails when an edit of one service reads the project once for each module.
