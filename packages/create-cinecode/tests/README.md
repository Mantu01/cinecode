# create-cinecode Test Suite

Scaffolder tests live here. They check template parity, generated TypeScript and JavaScript projects, package-manager selection, and the `doctor` command.

Tests import the built scaffolder from `../dist/esm` and the built CLI from `../cinecode/dist/esm`. Run `npm test` in this package to check templates and then execute the suite.
