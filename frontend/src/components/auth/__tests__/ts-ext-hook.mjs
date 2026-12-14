import { dirname, join } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { existsSync } from "node:fs";

function tryFile(base) {
  for (const ext of ["", ".ts", ".tsx", ".mts", ".js", ".mjs"]) {
    const p = base + ext;
    if (existsSync(p)) return p;
  }
  return null;
}

export async function resolve(specifier, context, nextResolve) {
  if (
    specifier.startsWith("file:") ||
    specifier.startsWith("node:") ||
    (!specifier.startsWith(".") && !specifier.startsWith("/"))
  ) {
    return nextResolve(specifier, context);
  }
  const parentPath = context.parentURL
    ? dirname(fileURLToPath(context.parentURL))
    : process.cwd();
  const found = tryFile(join(parentPath, specifier));
  if (found) {
    return { shortCircuit: true, url: pathToFileURL(found).href };
  }
  return nextResolve(specifier, context);
}
