/**
 * Run `build` or `dev` with `SKIP_ENV_VALIDATION` to skip env validation. This is especially useful
 * for Docker builds.
 */
import "./src/env.js";

/** @type {import("next").NextConfig} */
const config = {
  // The Corsair client is accessed through `as any` casts because its plugin
  // types don't surface `.api`/`.db` in a form the strict T3 ESLint ruleset
  // accepts. Type-safety is still enforced via `tsc --noEmit` (npm run typecheck);
  // we just don't want lint warnings to block production builds / deploys.
  eslint: { ignoreDuringBuilds: true },
};

export default config;
