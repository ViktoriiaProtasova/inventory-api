# Run TypeScript without a build

Node 24 runs `.ts` files directly by stripping the types, so the project has no build step and no `dist/` folder. This removes a tool and a step from a small, locally run API. Node does not check types, so `npm run typecheck` does that separately.

## Considered options

- **`tsx` for development and a `tsc` build for production**: supports all TypeScript syntax, but adds a dependency and a second way to run the code.

## Consequences

- Relative imports must use the `.ts` extension.
- Syntax that needs code generation, such as `enum` and parameter properties, does not work. `erasableSyntaxOnly` in `tsconfig.json` reports it as an error.
