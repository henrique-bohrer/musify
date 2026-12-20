# Liquid Glass UI (vendored)

Source: https://liquidglass.onemorethink.dev — MIT, by Bilal Gürsen
(https://github.com/bilalgursen/liquid-glass). Version 3.4, installed from
`https://liquidglass.onemorethink.dev/r/liquid-glass.json`.

Runtime deps: `@ui-sdk/core@0.1.0-beta.13` and `@ui-sdk/react@0.1.0-beta.13` (pinned exactly).

## Rules

- These files are **upstream code, copied verbatim**. Do not edit the engine, shaders or
  constants: the look depends on them. Customise only through documented props and
  classes (`className`, `bg-*`, `text-*`, `tint`, `material`, `size`…).
- The only local change is a `// @ts-nocheck` header on each file: upstream is not written
  for this project's `noUncheckedIndexedAccess`, and the folder is ignored by ESLint for the
  same reason. Re-add the header if you reinstall/update the kit.
- App-level wrappers live in `src/components/design-system/` — use those from pages.

Docs for agents: https://liquidglass.onemorethink.dev/llms.txt
