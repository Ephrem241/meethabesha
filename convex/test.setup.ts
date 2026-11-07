/// <reference types="vite/client" />
// convex/imaging and convex/pushSend.ts hold Node-only actions (sharp, TensorFlow.js) that can't load in convex-test's
// edge runtime; tests check that they are scheduled, and convex/imaging/engine.test.ts tests the engine.
export const modules = import.meta.glob(["./**/*.ts", "./**/*.js", "!./**/*.test.ts", "!./**/*.test-utils.ts", "!./imaging/**", "!./pushSend.ts"]);
