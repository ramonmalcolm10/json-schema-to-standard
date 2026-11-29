import { describe, expect, test } from "bun:test";
import type { StandardSchemaV1 } from "@standard-schema/spec";
import { fromJsonSchema, type JsonSchema, type Options } from "../src/index";

const issues = (schema: JsonSchema, value: unknown, options?: Options) =>
  (fromJsonSchema(schema, options)["~standard"].validate(value).issues ?? []).map((i) => [i.path.join("."), i.message]);

const object = (properties: Record<string, JsonSchema>, required: string[] = []): JsonSchema => ({ type: "object", properties, required });

describe("what it is", () => {
  test("a Standard Schema any form library can take", () => {
    const schema: StandardSchemaV1 = fromJsonSchema({ type: "string" });

    expect(schema["~standard"].version).toBe(1);
    expect(schema["~standard"].validate("a")).toEqual({ value: "a" });
  });

  test("it hands back the schema it was made from", () => {
    const json = object({ a: { type: "string" } });

    expect(fromJsonSchema(json)["~standard"].jsonSchema.input()).toBe(json as never);
    expect(fromJsonSchema(true)["~standard"].jsonSchema.input()).toEqual({});
  });

  test("a valid value is answered as it was given", () => {
    const value = { a: "x" };

    expect(fromJsonSchema(object({ a: { type: "string" } }))["~standard"].validate(value)).toEqual({ value });
  });
});

describe("refused when created, never skipped", () => {
  test.each(["not", "if", "patternProperties", "prefixItems", "contains", "dependentRequired", "unevaluatedProperties"])("%s", (keyword) => {
    expect(() => fromJsonSchema(object({ a: { [keyword]: {} } }))).toThrow(`#.a: ${keyword} is not supported`);
  });

  test("a tuple", () => {
    expect(() => fromJsonSchema({ type: "array", items: [{ type: "string" }] })).toThrow("a tuple");
  });

  test("a $ref to another document, or to nothing", () => {
    expect(() => fromJsonSchema({ $ref: "https://example.com/s.json" })).toThrow("only a local $ref");
    expect(() => fromJsonSchema({ $ref: "#/$defs/Missing" })).toThrow("points at nothing");
  });

  test("a pattern JavaScript cannot read", () => {
    expect(() => fromJsonSchema({ type: "string", pattern: "(?<a" })).toThrow("is not a JavaScript regular expression");
  });

  test("an annotation, or a keyword nobody defined, is not a constraint", () => {
    expect(() => fromJsonSchema({ title: "t", description: "d", default: 1, examples: [], "x-order": 2, additionalProperties: false })).not.toThrow();
  });
});

describe("types", () => {
  test("a number takes an integer, an integer takes no fraction", () => {
    expect(issues({ type: "number" }, 3)).toEqual([]);
    expect(issues({ type: "integer" }, 1.5)).toEqual([["", "Must be a whole number."]]);
  });

  test("a union names every type", () => {
    expect(issues({ type: ["string", "null"] }, null)).toEqual([]);
    expect(issues({ type: ["string", "null"] }, 3)).toEqual([["", "Must be text or empty."]]);
  });

  test("a wrong type says only that", () => {
    expect(issues({ type: "string", minLength: 5, format: "email" }, 3)).toEqual([["", "Must be text."]]);
  });

  test("false allows nothing, true everything", () => {
    expect(issues(false, 1)).toEqual([["", "Is not allowed."]]);
    expect(issues(true, 1)).toEqual([]);
  });
});

describe("strings", () => {
  test("a length counts characters, not UTF-16 units", () => {
    expect(issues({ type: "string", maxLength: 2 }, "😀😀")).toEqual([]);
    expect(issues({ type: "string", minLength: 3 }, "😀😀")).toEqual([["", "Must be at least 3 characters."]]);
  });

  test("a pattern matches anywhere, as JSON Schema says", () => {
    expect(issues({ type: "string", pattern: "b" }, "abc")).toEqual([]);
  });

  test("date-time is RFC 3339, as Laravel's rule is", () => {
    const at = { type: "string", format: "date-time" };

    expect(issues(at, "2026-11-29T08:30:00Z")).toEqual([]);
    expect(issues(at, "2026-11-29T08:30:00.5+01:00")).toEqual([]);
    expect(issues(at, "2026-11-29T08:30")).toEqual([["", "Must be a valid date and time."]]);
    expect(issues(at, "2026-02-30T08:30:00Z")).toEqual([["", "Must be a valid date and time."]]);
  });

  test("a format nobody checks is an annotation", () => {
    expect(issues({ type: "string", format: "hostname" }, "not a host")).toEqual([]);
  });
});

describe("numbers", () => {
  test("exclusive bounds, as a number and as draft-04's boolean", () => {
    expect(issues({ type: "number", exclusiveMinimum: 1 }, 1)).toEqual([["", "Must be greater than 1."]]);
    expect(issues({ type: "number", minimum: 1, exclusiveMinimum: true }, 1)).toEqual([["", "Must be greater than 1."]]);
    expect(issues({ type: "number", maximum: 5, exclusiveMaximum: true }, 4)).toEqual([]);
  });

  test("multipleOf survives floating point", () => {
    expect(issues({ type: "number", multipleOf: 0.1 }, 0.3)).toEqual([]);
    expect(issues({ type: "number", multipleOf: 0.1 }, 0.35)).toEqual([["", "Must be a multiple of 0.1."]]);
  });
});

describe("lists and objects", () => {
  test("enum and uniqueItems compare by content, whatever the key order", () => {
    expect(issues({ enum: [{ a: 1, b: 2 }] }, { b: 2, a: 1 })).toEqual([]);
    expect(issues({ type: "array", uniqueItems: true }, [{ a: 1, b: 2 }, { b: 2, a: 1 }])).toEqual([["", "Must not contain duplicates."]]);
  });

  test("an item is reported at its index", () => {
    expect(issues(object({ tags: { type: "array", items: { type: "string", maxLength: 1 } } }), { tags: ["a", "bb"] })).toEqual([
      ["tags.1", "Must be at most 1 character."],
    ]);
  });

  test("entries are counted", () => {
    expect(issues({ type: "object", minProperties: 1 }, {})).toEqual([["", "Must have at least 1 key."]]);
  });
});

describe("combinators", () => {
  test("anyOf takes any branch, oneOf exactly one, allOf every one", () => {
    const branches = [{ type: "string" }, { type: "string", maxLength: 1 }];

    expect(issues({ anyOf: branches }, "ab")).toEqual([]);
    expect(issues({ oneOf: branches }, "ab")).toEqual([]);
    expect(issues({ oneOf: branches }, "a")).toEqual([["", "Must be one of the allowed values."]]);
    expect(issues({ allOf: branches }, "ab")).toEqual([["", "Must be at most 1 character."]]);
  });

  test("a $ref beside other keywords applies both", () => {
    expect(issues({ $defs: { s: { type: "string" } }, $ref: "#/$defs/s", maxLength: 1 }, "ab")).toEqual([["", "Must be at most 1 character."]]);
  });

  test("a recursive schema follows the value, not itself", () => {
    const tree = { $defs: { node: object({ name: { type: "string" }, children: { type: "array", items: { $ref: "#/$defs/node" } } }, ["name"]) }, $ref: "#/$defs/node" };

    expect(issues(tree, { name: "a", children: [{ name: "b", children: [{}] }] })).toEqual([["children.0.children.0.name", "This field is required."]]);
  });
});

describe("empty is missing", () => {
  const form = object({ name: { type: "string" }, notes: { type: "string", minLength: 3 }, age: { type: ["integer", "null"] } }, ["name"]);

  test("off, as JSON Schema says: an empty string is a string", () => {
    expect(issues(form, { name: "", notes: "" })).toEqual([["notes", "Must be at least 3 characters."]]);
  });

  test("on, as a form means it: blank is not given", () => {
    expect(issues(form, { name: "", notes: "", age: null }, { emptyIsMissing: true })).toEqual([["name", "This field is required."]]);
    expect(issues(form, { name: null }, { emptyIsMissing: true })).toEqual([["name", "This field is required."]]);
    expect(issues(object({ tags: { type: "array" } }, ["tags"]), { tags: [] }, { emptyIsMissing: true })).toEqual([["tags", "This field is required."]]);
  });
});

describe("messages", () => {
  test("by field and keyword, then for every item, then the built-in English", () => {
    const schema = object({ tags: { type: "array", items: { type: "string", maxLength: 1 }, maxItems: 1 } }, ["tags"]);
    const messages = { "tags.1": { maxLength: "The second tag is too long." }, "tags.*": { maxLength: "A tag is one letter." } };

    expect(issues(schema, { tags: ["ab", "cd"] }, { messages })).toEqual([
      ["tags", "Must have at most 1 item."],
      ["tags.0", "A tag is one letter."],
      ["tags.1", "The second tag is too long."],
    ]);
  });

  test("a field called constructor is a field, not Object's", () => {
    expect(issues(object({ constructor: { type: "string" } }, ["constructor"]), {}, { messages: {} })).toEqual([["constructor", "This field is required."]]);
  });
});
