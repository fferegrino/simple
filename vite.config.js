import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const githubUsername = env.GITHUB_USERNAME ?? "";

  return {
    define: {
      __GITHUB_USERNAME__: JSON.stringify(githubUsername),
    },
  };
});
