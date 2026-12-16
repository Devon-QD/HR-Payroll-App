// Bundles the start-up (seed) scripts a brand-new install needs into plain
// JavaScript the production image can run without TypeScript tooling.
// Output: deploy/first-run/dist/*.mjs (built inside the Docker image; not committed).
import { build } from "esbuild";

export const FIRST_RUN_SCRIPTS = [
  // Order matters: organisation + administrator first, then the role catalogue,
  // then the reference lists that hang off the organisation.
  "prisma/seed.ts",
  "prisma/seed-access-roles.ts",
  "prisma/seed-leave-types.ts",
  "prisma/seed-allowance-categories.ts",
];

await build({
  entryPoints: FIRST_RUN_SCRIPTS,
  outdir: "deploy/first-run/dist",
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  outExtension: { ".js": ".mjs" },
  // Some bundled dependencies still call require(); give ESM output one.
  banner: { js: 'import { createRequire as __firstRunRequire } from "node:module"; const require = __firstRunRequire(import.meta.url);' },
  tsconfig: "tsconfig.json",
  // Self-contained: the image's node_modules is Next's trimmed standalone set,
  // which can miss files these scripts need. Only optional bits stay out:
  // pg-native, and the S3 client unzipper (under exceljs) loads only for
  // Open.s3_v3, which nothing here calls.
  external: ["pg-native", "@aws-sdk/client-s3"],
  logLevel: "warning",
});

console.log(`Bundled ${FIRST_RUN_SCRIPTS.length} first-run scripts into deploy/first-run/dist.`);
