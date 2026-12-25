/**
 * Loads apps/api/.env before any other module is evaluated (some decorators read the environment at import
 * time). Variables already set in the environment, such as those from CI or the host, take precedence.
 */
try {
  process.loadEnvFile();
} catch {
  // No .env file: configuration comes from the environment.
}
