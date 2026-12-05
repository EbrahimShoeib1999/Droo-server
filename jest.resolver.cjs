const path = require("path");
const fs = require("fs");

/**
 * Jest resolver for the ESM source graph.
 *
 * Source files use ESM `.js` specifiers (NodeNext), but on disk they are `.ts`.
 * Remap relative `.js` imports to the sibling `.ts` file when it exists, while
 * leaving node_modules (and anything without a `.ts` sibling) untouched.
 */
module.exports = (request, options) => {
  const basedir = options.basedir || process.cwd();
  const inNodeModules = basedir.includes("node_modules");

  if (
    !inNodeModules &&
    (request.startsWith("./") || request.startsWith("../")) &&
    request.endsWith(".js")
  ) {
    const tsPath = path.resolve(basedir, request.slice(0, -3) + ".ts");
    if (fs.existsSync(tsPath)) {
      return tsPath;
    }
  }

  return options.defaultResolver(request, options);
};