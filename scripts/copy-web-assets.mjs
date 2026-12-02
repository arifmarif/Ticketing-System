import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const sourceDir = join(rootDir, "src", "web");
const targetDir = join(rootDir, "dist", "web");

mkdirSync(targetDir, { recursive: true });
copyFileSync(join(sourceDir, "index.html"), join(targetDir, "index.html"));
