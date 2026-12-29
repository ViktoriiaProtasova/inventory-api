import { describe, expect, it } from "vitest";
import { loadConfig } from "./config.ts";

describe("loadConfig", () => {
  it("uses defaults when no variables are set", () => {
    expect(loadConfig({})).toEqual({
      port: 3000,
      databasePath: "./data/inventory.db",
    });
  });

  it("reads values from the environment", () => {
    expect(loadConfig({ PORT: "8080", DATABASE_PATH: "./other.db" })).toEqual({
      port: 8080,
      databasePath: "./other.db",
    });
  });

  it.each(["", "abc", "0", "65536", "30.5", "-1"])(
    "rejects PORT=%j and names the variable",
    (port) => {
      expect(() => loadConfig({ PORT: port })).toThrow(/PORT: must be/);
    },
  );

  it("rejects an empty DATABASE_PATH", () => {
    expect(() => loadConfig({ DATABASE_PATH: " " })).toThrow(
      /DATABASE_PATH: must not be empty/,
    );
  });
});
