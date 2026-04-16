#!/usr/bin/env node
/**
 * Quick sanity check for required environment variables (local dev helper).
 */
if (!process.env.OPENAI_API_KEY) {
  console.error("OPENAI_API_KEY is not set. Copy .env.example to .env and add your key.");
  process.exitCode = 1;
} else {
  console.log("OPENAI_API_KEY is present.");
}
