import { defineConfig } from "tsup";

export default defineConfig({
  entry: {
    core: "src/core.ts",
    desktop: "src/desktop.ts",
    index: "src/index.ts",
    react: "src/react.ts",
  },
  format: ["esm"],
  dts: true,
  sourcemap: true,
  clean: false,
  splitting: true,
  treeshake: false,
  target: "es2022",
  external: ["react", "react-dom", "react/jsx-runtime"],
});
