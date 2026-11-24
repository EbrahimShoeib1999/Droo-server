/** @type {import('jest').Config} */
module.exports = {
  testEnvironment: "node",
  roots: ["<rootDir>/src"],
  testMatch: ["**/*.spec.ts"],
  transform: {
    "^.+\\.ts$": ["ts-jest", { tsconfig: { project: "./tsconfig.json", diagnostics: false } }],
  },
  moduleFileExtensions: ["ts", "js", "json"],
  clearMocks: true,
};
