import { describe, expect, it } from "vitest";
import { captureError } from "./error";

describe("captureError", () => {
  it("should read an Error", () => {
    const error = new TypeError("boom");
    expect(captureError(error)).toMatchObject({
      errorType: "TypeError",
      errorMessage: "TypeError: boom",
      stackTrace: error.stack,
      fatal: false,
    });
    expect(captureError(error, { fatal: true })).toMatchObject({
      errorType: "TypeError",
      errorMessage: "Fatal TypeError: boom",
      fatal: true,
    });
  });

  it.each([
    ["boom", "Error: boom"],
    [undefined, "Error: undefined"],
    [{ name: "ApiError", message: "boom" }, "ApiError: boom"],
    [Object.create(null), "Error: [unserializable error]"],
  ])("should accept any value", (value, errorMessage) => {
    expect(captureError(value).errorMessage).toBe(errorMessage);
  });

  it("should truncate without splitting surrogate pairs", () => {
    const error = new Error("😀".repeat(6000));
    error.name = "N".repeat(200);
    error.stack = "s".repeat(20000);

    const { errorType, errorMessage, stackTrace } = captureError(error);
    expect(errorType).toHaveLength(100);
    expect(errorMessage.length).toBeLessThanOrEqual(5000);
    expect(errorMessage.endsWith("😀")).toBe(true);
    expect(stackTrace).toHaveLength(10000);
  });
});
