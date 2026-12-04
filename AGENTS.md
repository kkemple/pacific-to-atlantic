# Agents

All work in this repo is the exact correct work only.

- No code comments.
- No meta-commentary.
- No caveats.
- No leftover scaffolding.
- No wrong values.

If an input was wrong, use the correct value silently. Version history carries the context.

`scripts/check-no-comments.ts` and `scripts/check-branch-rules.ts` are shared blobs. The same bytes ship in every site repo. `.mdx` is not a supported extension.

- CI is one job per check: `comments`, `check`, `typecheck`, `test`, `build`, and `branch-rules`.
- The default-branch ruleset requires a pull request and those status checks with strict mode on. It has no bypass actors.
- `check` is `astro check`. `typecheck` is `astro sync` and `tsc --noEmit` on the strictest Astro preset with `checkJs`.
- The Netlify build command is `astro check && astro build`.
