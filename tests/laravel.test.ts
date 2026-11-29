import { describe, expect, test } from "bun:test";
import { fromJsonSchema, type Messages } from "../src/index";
import recorded from "./fixtures/laravel.json";

// Each case is what Laravel's own validator answered for the input, with
// JsonSchema::rules() from the same schema - see scripts/fixtures/laravel.php.
// The browser has to name the same fields, and say the same first thing
// about each, or a form says one thing on blur and another after submit.
const schema = fromJsonSchema(recorded.schema, { messages: recorded.messages as Messages, emptyIsMissing: true });

const firstPerField = (input: unknown): Record<string, string> => {
  const result = schema["~standard"].validate(input);
  const found: Record<string, string> = {};

  for (const issue of result.issues ?? []) found[issue.path.join(".")] ??= issue.message;

  return found;
};

// Laravel checks a list for duplicates item by item (`distinct` on tags.*)
// and reports every repeated one; JSON Schema's uniqueItems is the list's
// own, so the browser reports it once, on the list. Same mistake, said in
// one place rather than two.
const DIFFERENT: Record<string, Record<string, string>> = {
  "duplicate tags": { tags: "The tags field has a duplicate value." },
};

describe(`Laravel ${recorded.laravel}`, () => {
  for (const { case: name, input, errors } of recorded.cases) {
    test(name, () => {
      expect(firstPerField(input)).toEqual(DIFFERENT[name] ?? (errors as Record<string, string>));
    });
  }
});
