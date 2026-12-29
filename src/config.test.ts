import { describe, expect, it } from "vitest";
import { loadConfig } from "./config.ts";

describe("loadConfig", () => {
  it("uses defaults when no variables are set", () => {
    expect(loadConfig({})).toEqual({
      nodeEnv: "development",
      port: 3000,
      databasePath: "./data/inventory.db",
    });
  });

  it("reads values from the environment", () => {
    expect(
      loadConfig({
        NODE_ENV: "production",
        PORT: "8080",
        DATABASE_PATH: "./other.db",
      }),
    ).toEqual({
      nodeEnv: "production",
      port: 8080,
      databasePath: "./other.db",
    });
  });

  it.each(["development", "test", "production"])(
    "accepts NODE_ENV=%s",
    (nodeEnv) => {
      expect(loadConfig({ NODE_ENV: nodeEnv }).nodeEnv).toBe(nodeEnv);
    },
  );

  it.each(["", "prod", "Production", "staging"])(
    "rejects NODE_ENV=%j and names the variable",
    (nodeEnv) => {
      expect(() => loadConfig({ NODE_ENV: nodeEnv })).toThrow(
        /NODE_ENV: must be/,
      );
    },
  );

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
