import { describe, expect, it } from "vitest";
import type { ApiCollection } from "@/lib/api/endpoints/api-builder";
import { collectionToSteps } from "./loadtest-import";

const collection = (over: Partial<ApiCollection>): ApiCollection => ({
  id: "c1",
  workspaceId: "w1",
  name: "Shop",
  items: [],
  createdBy: "u1",
  createdAt: "",
  updatedAt: "",
  ...over,
});

describe("collectionToSteps", () => {
  it("turns the host variable into the target and keeps only the path", () => {
    const out = collectionToSteps(
      collection({
        variables: [
          { key: "base_url", value: "https://api.shop.io/v1/" },
          { key: "tenant", value: "acme" },
          { key: "api_key", value: "hidden", secret: true },
        ],
        items: [
          {
            type: "folder",
            id: "f",
            name: "Auth",
            children: [
              {
                type: "http",
                id: "1",
                name: "Login",
                method: "POST",
                url: "{{base_url}}/login",
                body: '{"u":"a"}',
                postResponse: [{ varName: "token", scope: "collection", path: "data.token" }],
              },
            ],
          },
          { type: "http", id: "2", name: "Orders", method: "GET", url: "{{base_url}}/orders?page=1", auth: { type: "bearer", token: "{{token}}" } },
        ],
      }),
      "",
    );
    expect(out.baseUrl).toBe("https://api.shop.io/v1");
    expect(out.steps.map((s) => s.url)).toEqual(["/login", "/orders?page=1"]);
    expect(out.steps[0]!.body).toEqual({ mode: "json", content: '{"u":"a"}', form: [] });
    expect(out.steps[0]!.extract).toEqual([{ var: "token", from: "body", path: "data.token" }]);
    expect(out.steps[1]!.headers).toEqual([{ key: "Authorization", value: "Bearer {{token}}", enabled: true }]);
    // the host variable is the target now; a secret is named, its value never copied
    expect(out.variables).toEqual([{ key: "tenant", value: "acme" }]);
    expect(out.secretNames).toEqual(["api_key"]);
    expect(out.skipped).toEqual([]);
  });

  it("names what it leaves behind instead of dropping it", () => {
    const out = collectionToSteps(
      collection({
        items: [
          { type: "http", id: "1", name: "Mine", method: "GET", url: "https://api.shop.io/health" },
          { type: "http", id: "2", name: "Theirs", method: "GET", url: "https://other.io/x" },
          { type: "sql", id: "3", name: "Report", datasourceId: "d" },
          { type: "http", id: "4", name: "Empty", method: "GET" },
          { type: "http", id: "5", name: "Basic", method: "GET", url: "/me", auth: { type: "basic", username: "a", password: "b" } },
        ],
      }),
      "https://api.shop.io",
    );
    // the test already had a target, so it is not replaced
    expect(out.baseUrl).toBeNull();
    expect(out.steps.map((s) => s.name)).toEqual(["Mine", "Basic"]);
    expect(out.skipped.map((s) => s.reason)).toEqual([
      "points at another host than https://api.shop.io",
      "not an HTTP request",
      "no URL",
      "imported without its basic auth — set it under Authentication",
    ]);
  });

  it("maps form rows and keeps a disabled row disabled", () => {
    const out = collectionToSteps(
      collection({
        items: [
          {
            type: "http",
            id: "1",
            name: "Form",
            method: "POST",
            url: "/submit",
            bodyMode: "x-www-form-urlencoded",
            bodyForm: [
              { name: "a", value: "1" },
              { name: "b", value: "2", enabled: false },
            ],
          },
        ],
      }),
      "https://api.shop.io",
    );
    expect(out.steps[0]!.body.form).toEqual([
      { key: "a", value: "1", enabled: true },
      { key: "b", value: "2", enabled: false },
    ]);
  });
});
