import { expect, test } from "bun:test";
import { fromJsonSchema } from "../src/index";
import recorded from "./fixtures/go.json";

// invopop/jsonschema's defaults, as scripts/fixtures/go wrote them: the
// struct behind a $ref, and additionalProperties false on every object.
const schema = fromJsonSchema(recorded, { emptyIsMissing: true });
const issues = (value: unknown) => (schema["~standard"].validate(value).issues ?? []).map((i) => [i.path.join("."), i.message]);

const valid = { email: "ada@example.com", first_name: "Ada", employees: 3, plan: "pro", address: { city: "Leeds" } };

test("a valid struct passes", () => {
  expect(issues(valid)).toEqual([]);
});

test("the struct behind the $ref is the one checked", () => {
  expect(issues({ ...valid, first_name: "A", employees: 0, plan: "gold" })).toEqual([
    ["first_name", "Must be at least 2 characters."],
    ["employees", "Must be at least 1."],
    ["plan", "Must be one of the allowed values."],
  ]);
});

test("a nested struct is reached through its own $ref", () => {
  expect(issues({ ...valid, address: { city: "", postcode: "12" } })).toEqual([
    ["address.city", "This field is required."],
    ["address.postcode", "Is not in the right format."],
  ]);
});

test("a field the struct does not have is left to the server", () => {
  // A form posts more than its struct: a honeypot, a hidden token. The
  // browser refusing them would be a form that cannot be sent.
  expect(issues({ ...valid, website_url: "", _token: "x" })).toEqual([]);
});

test("a missing field is required, in the built-in English", () => {
  expect(issues({ ...valid, email: undefined, address: {} })).toEqual([
    ["email", "This field is required."],
    ["address.city", "This field is required."],
  ]);
});
