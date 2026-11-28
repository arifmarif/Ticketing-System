import { describe, it, expect } from "vitest";
import { createApp } from "../src/app";

describe("app", () => {
  it("creates an express app", () => {
    const app = createApp();
    expect(app).toBeDefined();
  });
});
