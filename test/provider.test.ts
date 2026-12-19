import { describe, expect, it } from "vitest";
import { canonicalModel, openRouterModel } from "../src/config/env.js";

describe("model ids across providers", () => {
  it("normalizes either form to the plain id used in cache keys", () => {
    expect(canonicalModel("claude-sonnet-5-5")).toBe("claude-sonnet-5-5");
    expect(canonicalModel("anthropic/claude-sonnet-5.5")).toBe("claude-sonnet-5-5");
    expect(canonicalModel(" anthropic/claude-haiku-5.5 ")).toBe("claude-haiku-5-5");
  });
  it("maps to OpenRouter slugs", () => {
    expect(openRouterModel("claude-haiku-5-5")).toBe("anthropic/claude-haiku-5.5");
    expect(openRouterModel("claude-sonnet-5-5")).toBe("anthropic/claude-sonnet-5.5");
    expect(openRouterModel("claude-sonnet-5")).toBe("anthropic/claude-sonnet-5");
    expect(openRouterModel("anthropic/claude-opus-4.8")).toBe("anthropic/claude-opus-4.8");
  });
});
