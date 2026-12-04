import { existsSync } from "node:fs";
// Node 22 loads local settings without adding another runtime dependency.
if (existsSync(".env")) process.loadEnvFile(".env");
