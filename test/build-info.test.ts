import { describe, expect, test } from "vitest";
import { formatBuildLabel } from "../src/build-info.js";

describe("formatBuildLabel", () => {
  test("omits commit suffix for dev, unknown, or empty sha", () => {
    expect(formatBuildLabel("0.1.0", "dev")).toBe("v0.1.0");
    expect(formatBuildLabel("0.1.0", "unknown")).toBe("v0.1.0");
    expect(formatBuildLabel("0.1.0", "   ")).toBe("v0.1.0");
  });

  test("appends 7-character short commit sha when present", () => {
    expect(formatBuildLabel("0.1.0", "27eb876ef9c11ec929f20cd5bf127376b3428260")).toBe(
      "v0.1.0 (27eb876)",
    );
  });
});
