/** @type {import('jest').Config} */
module.exports = {
  testEnvironment: "node",
  roots: ["<rootDir>/src"],
  testMatch: ["**/*.spec.ts"],
  transform: {
    "^.+\\.ts$": [
      "ts-jest",
      { tsconfig: "./tsconfig.jest.json", diagnostics: false },
    ],
  },
  moduleFileExtensions: ["ts", "js", "json"],
  clearMocks: true,
  resolver: "<rootDir>/jest.resolver.cjs",
};