import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts", "src/migrate.ts", "src/create-user.ts"],
  format: ["esm"],
  platform: "node",
  target: "node24",
  clean: true,
  sourcemap: true,
  // Workspace paketleri TypeScript kaynağı olarak gelir; pakete gömülür.
  noExternal: [/^@ai-panel\//],
});
