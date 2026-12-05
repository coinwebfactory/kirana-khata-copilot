// build straight into the project root so https://apps.aind.in/paytm/ serves the dashboard
export default { base: "./", build: { target: "esnext", outDir: "..", emptyOutDir: false, assetsDir: "assets" }, optimizeDeps: { esbuildOptions: { target: "esnext" } } };
