# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Two TypeScript developer audiences, given equal weight:
- **Evaluators** compare dependency-injection solutions and decide within minutes. They read the home page, the introduction and the comparison.
- **Integrators** have chosen NeoSyringe and set it up in their project: the bundler or toolchain, the first container, then the build-time errors. They read the guide and the reference, often with their editor open beside the docs.

## Product Purpose

NeoSyringe is compile-time dependency injection for TypeScript. A bundler plugin or ts-patch replaces `defineBuilderConfig` containers with generated code at build time, so there is no reflection and no decorators. Missing dependencies, cycles and duplicates are reported at build time and in the editor. The documentation site succeeds when an evaluator understands the mechanism in one screen, and an integrator reaches a working container and can fix any `NEO_*` error without leaving the docs.

## Positioning

The resolution happens at build time and outputs generated code, so the business classes stay plain and carry no decorators and no DI imports. Interfaces work as tokens through `useInterface<T>()`. The build, the CLI (`neosyringe-check`) and the editor plugin run the same analysis.

## Operating Context

- The docs are a VitePress site (`docs/`, theme in `docs/.vitepress/theme/`), deployed on GitHub Pages at https://djodjonx.github.io/neosyringe/.
- Readers move between the docs, their editor, the terminal (build and CLI output) and the generated code.
- Supported toolchains: Vite, Rollup and Rolldown, webpack, Rspack, esbuild, and TypeScript alone through ts-patch.
- Bun and Deno are a separate future project.
- The content structure is being rebuilt in epic #174, with these sections: Guide (Getting started, Essentials, In depth), Set up by toolchain, Migrating, Tools, Recipes, Reference.

## Capabilities and Constraints

- The docs must stay a VitePress site. All styling lives in the custom theme, never in page-level styles.
- Every published URL must keep working: the redirects of #175.
- Error codes (`NEO_*`) need stable anchors in the Reference.
- Light and dark mode are both required.

## Brand Commitments

- The name NeoSyringe and the existing logo, a syringe. The logo stays the real raster file, served resized (issue #188, Decisions): a 480 px hero file, a 68 px header file, and `docs/public/logo.png` kept as a path under 100 KB.
- The teal brand colour `#0d9488` is kept.

## Evidence on Hand

- The real code examples under `examples/`, which the docs include with `<<<`.
- The real CLI and build error output.
- No testimonials, adoption figures or benchmark claims may be invented for the site. Performance numbers exist only as measured reports, and those are moving out of the user site.

## Product Principles

1. Show the code first: your code, then what the build makes of it.
2. Make every error actionable: a code, its cause and its fix, linkable.
3. One concept per page; the reader always knows where they are and what comes next.
4. Nothing internal reaches the reader: no source citations, ticket ids or audit vocabulary.

## Accessibility & Inclusion

WCAG 2.2 AA in light and dark mode: contrast, keyboard navigation and screen readers.
