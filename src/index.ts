/**
 * A JSON Schema as a Standard Schema.
 *
 * A backend that already describes its input as JSON Schema - Laravel's
 * `JsonSchema` builder, a Go struct through invopop/jsonschema - can hand that
 * description to the browser, and any form library that takes a Standard
 * Schema checks against it there, with the backend's own messages.
 *
 * It is a courtesy, never a control: whatever the browser decides, the backend
 * checks again. So where a keyword cannot be checked here it is refused when
 * the schema is created rather than skipped, because a check that silently
 * passes what the server rejects is a form that lies until it is submitted.
 */

export type JsonSchema = boolean | JsonSchemaObject;

export interface JsonSchemaObject {
  [keyword: string]: unknown;
}

/** The keywords a message can be given for. */
export type Keyword =
  | "required"
  | "type"
  | "enum"
  | "const"
  | "minLength"
  | "maxLength"
  | "pattern"
  | "format"
  | "minimum"
  | "maximum"
  | "exclusiveMinimum"
  | "exclusiveMaximum"
  | "multipleOf"
  | "minItems"
  | "maxItems"
  | "uniqueItems"
  | "minProperties"
  | "maxProperties"
  | "anyOf"
  | "oneOf"
  | "false";

/**
 * Messages by field, then keyword. A field is its path joined with dots, and
 * `*` stands for any list index: `tags.*` covers `tags.0`, `tags.1`...
 *
 *     { email: { required: 'The email field is required.' } }
 */
export type Messages = Record<string, Partial<Record<Keyword, string>>>;

export interface Options {
  /** What to say, per field and keyword. Anything not given uses the built-in English. */
  messages?: Messages;
  /**
   * Treat `""`, `null` and `[]` as not given: a required field holding one is
   * missing, and an optional one is skipped. This is how a form means a blank
   * control, and how Laravel and Go mean `required`. JSON Schema itself says
   * `""` is a string like any other, so it is off unless asked for.
   */
  emptyIsMissing?: boolean;
}

export interface Issue {
  readonly message: string;
  readonly path: ReadonlyArray<PropertyKey>;
}

export type Result<T> = { readonly value: T; readonly issues?: undefined } | { readonly issues: ReadonlyArray<Issue> };

export interface StandardJsonSchema<T = unknown> {
  readonly "~standard": {
    readonly version: 1;
    readonly vendor: "json-schema-to-standard";
    readonly validate: (value: unknown) => Result<T>;
    /** The schema it was made from, for a library that reads one (Standard JSON Schema). */
    readonly jsonSchema: {
      readonly input: (options?: unknown) => JsonSchemaObject;
      readonly output: (options?: unknown) => JsonSchemaObject;
    };
  };
}

// Keywords that constrain a value and that this cannot check. Refused, so a
// schema never reaches a form that checks less than it says. Anything else it
// does not know is an annotation, as JSON Schema says an unknown keyword is.
const UNSUPPORTED =
  "not if then else patternProperties prefixItems additionalItems contains minContains maxContains propertyNames dependentRequired dependentSchemas dependencies unevaluatedProperties unevaluatedItems $dynamicRef $recursiveRef".split(
    " ",
  );

// RFC 3339, as JSON Schema's date-time is, and as Laravel's rule for it is.
const DATE_TIME = /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}:\d{2}(\.\d+)?(z|[+-]\d{2}:\d{2})$/i;

const realDate = (date: string): boolean => {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const at = new Date(Date.UTC(y, m - 1, d));

  return /^\d{4}-\d{2}-\d{2}$/.test(date) && at.getUTCFullYear() === y && at.getUTCMonth() === m - 1 && at.getUTCDate() === d;
};

const isUrl = (v: string): boolean => {
  try {
    return !!new URL(v);
  } catch {
    return false;
  }
};

// Each format with what a failure says. Email is lenient on purpose: backends
// disagree on what an address may hold - RFC validation takes `a@b` - and the
// browser must never refuse what the server would accept.
const FORMATS: Record<string, [(value: string) => boolean, string]> = {
  email: [(v) => /^[^\s@]+@[^\s@]+$/.test(v), "a valid email address"],
  uri: [isUrl, "a valid URL"],
  url: [isUrl, "a valid URL"],
  uuid: [(v) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v), "a valid UUID"],
  date: [realDate, "a valid date"],
  "date-time": [(v) => realDate(DATE_TIME.exec(v)?.[1] ?? ""), "a valid date and time"],
};

const NAMES: Record<string, string> = {
  string: "text",
  integer: "a whole number",
  number: "a number",
  boolean: "true or false",
  array: "a list",
  object: "an object",
  null: "empty",
};

// The built-in English, for a backend that sends no messages of its own.
// `{}` is the keyword's value, and `{s}` an s unless that value is 1.
const ALLOWED = "Must be one of the allowed values.";
const DEFAULTS: Record<Keyword, string> = {
  required: "This field is required.",
  type: "Must be {}.",
  enum: ALLOWED,
  const: ALLOWED,
  anyOf: ALLOWED,
  oneOf: ALLOWED,
  false: "Is not allowed.",
  minLength: "Must be at least {} character{s}.",
  maxLength: "Must be at most {} character{s}.",
  pattern: "Is not in the right format.",
  format: "Must be {}.",
  minimum: "Must be at least {}.",
  maximum: "Must be at most {}.",
  exclusiveMinimum: "Must be greater than {}.",
  exclusiveMaximum: "Must be less than {}.",
  multipleOf: "Must be a multiple of {}.",
  minItems: "Must have at least {} item{s}.",
  maxItems: "Must have at most {} item{s}.",
  uniqueItems: "Must not contain duplicates.",
  minProperties: "Must have at least {} key{s}.",
  maxProperties: "Must have at most {} key{s}.",
};

const refuse = (at: string, why: string): never => {
  throw new TypeError("[json-schema-to-standard] " + at + ": " + why);
};

const own = (o: object, key: string): boolean => Object.prototype.hasOwnProperty.call(o, key);

const kindOf = (v: unknown): string =>
  v === null ? "null" : Array.isArray(v) ? "array" : typeof v === "number" && Number.isInteger(v) ? "integer" : typeof v;

// Equal by content, as enum and uniqueItems compare: key order does not count.
const canonical = (v: unknown): string =>
  Array.isArray(v)
    ? "[" + v.map(canonical).join(",") + "]"
    : v !== null && typeof v === "object"
      ? "{" +
        Object.keys(v)
          .sort()
          .map((k) => JSON.stringify(k) + ":" + canonical((v as Record<string, unknown>)[k]))
          .join(",") +
        "}"
      : JSON.stringify(v) ?? "undefined";

/** A JSON Schema, checked once, as a Standard Schema. */
export function fromJsonSchema<T = unknown>(schema: JsonSchema, options: Options = {}): StandardJsonSchema<T> {
  const messages = options.messages ?? {};
  const emptyIsMissing = options.emptyIsMissing === true;
  const patterns = new Map<JsonSchemaObject, RegExp>();

  const resolve = (ref: string, at: string): JsonSchema => {
    if (!ref.startsWith("#")) refuse(at, "only a local $ref is supported, not " + ref);

    let target: unknown = schema;

    for (const part of ref.slice(1).split("/").slice(1)) {
      const key = decodeURIComponent(part).replace(/~1/g, "/").replace(/~0/g, "~");

      target = target !== null && typeof target === "object" && own(target, key) ? (target as Record<string, unknown>)[key] : undefined;
    }

    if (typeof target !== "boolean" && (target === null || typeof target !== "object")) refuse(at, "$ref " + ref + " points at nothing");

    return target as JsonSchema;
  };

  // Every keyword is looked at once, here, so a schema this cannot honour
  // fails where it is created - in development, on the first render - and
  // never as a form that quietly checks less.
  const visit = (s: unknown, at: string): void => {
    if (typeof s === "boolean") return;
    if (s === null || typeof s !== "object" || Array.isArray(s)) refuse(at, "not a schema");

    const node = s as JsonSchemaObject;

    for (const keyword of UNSUPPORTED) {
      if (own(node, keyword)) refuse(at, keyword + " is not supported");
    }

    if (Array.isArray(node.items)) refuse(at, "a tuple (items as a list) is not supported");
    if (typeof node.$ref === "string") resolve(node.$ref, at);
    if (typeof node.pattern === "string") {
      try {
        patterns.set(node, new RegExp(node.pattern, "u"));
      } catch {
        refuse(at, "pattern " + node.pattern + " is not a JavaScript regular expression");
      }
    }

    for (const [key, sub] of Object.entries((node.properties ?? {}) as object)) visit(sub, at + "." + key);
    if (node.items !== undefined) visit(node.items, at + ".*");
    for (const list of ["anyOf", "oneOf", "allOf"]) {
      for (const [i, sub] of ((node[list] as unknown[]) ?? []).entries()) visit(sub, at + "/" + list + "/" + i);
    }
    for (const defs of ["$defs", "definitions"]) {
      for (const [key, sub] of Object.entries((node[defs] ?? {}) as object)) visit(sub, at + "/" + defs + "/" + key);
    }
  };

  visit(schema, "#");

  const missing = (v: unknown): boolean =>
    v === undefined || (emptyIsMissing && (v === "" || v === null || (Array.isArray(v) && v.length === 0)));

  const check = (s: JsonSchema, v: unknown, path: PropertyKey[], out: Issue[]): void => {
    const fail = (keyword: Keyword, arg?: unknown, at: PropertyKey[] = path): void => {
      const field = at.join(".");
      const wild = at.map((p) => (typeof p === "number" ? "*" : p)).join(".");
      const given = (key: string) => (own(messages, key) ? messages[key]![keyword] : undefined);

      out.push({ path: at, message: given(field) ?? given(wild) ?? DEFAULTS[keyword].replace("{}", String(arg)).replace("{s}", arg === 1 ? "" : "s") });
    };

    if (s === true) return;
    if (s === false) return fail("false");
    if (typeof s.$ref === "string") check(resolve(s.$ref, "#"), v, path, out);
    for (const sub of (s.allOf as JsonSchema[]) ?? []) check(sub, v, path, out);

    for (const keyword of ["anyOf", "oneOf"] as const) {
      const branches = s[keyword] as JsonSchema[] | undefined;

      if (branches) {
        const passing = branches.filter((b) => {
          const probe: Issue[] = [];

          check(b, v, path, probe);

          return probe.length === 0;
        }).length;

        if (keyword === "anyOf" ? passing === 0 : passing !== 1) fail(keyword);
      }
    }

    const types = s.type === undefined ? [] : ([] as string[]).concat(s.type as string);
    const kind = kindOf(v);

    // A value of the wrong type is told so, and nothing else: "must be a
    // number" says it all, and a length on it would mean nothing.
    if (types.length > 0 && !types.some((t) => t === kind || (t === "number" && kind === "integer"))) return fail("type", types.map((t) => NAMES[t] ?? t).join(" or "));

    if (typeof v === "string") {
      const length = [...v].length;

      if (typeof s.minLength === "number" && length < s.minLength) fail("minLength", s.minLength);
      if (typeof s.maxLength === "number" && length > s.maxLength) fail("maxLength", s.maxLength);

      const pattern = patterns.get(s);

      if (pattern && !pattern.test(v)) fail("pattern");

      const format = typeof s.format === "string" && own(FORMATS, s.format) ? FORMATS[s.format] : undefined;

      if (format && !format[0](v)) fail("format", format[1]);
    }

    if (typeof v === "number") {
      const exclusiveMin = s.exclusiveMinimum === true ? s.minimum : s.exclusiveMinimum;
      const exclusiveMax = s.exclusiveMaximum === true ? s.maximum : s.exclusiveMaximum;

      if (typeof s.minimum === "number" && s.exclusiveMinimum !== true && v < s.minimum) fail("minimum", s.minimum);
      if (typeof s.maximum === "number" && s.exclusiveMaximum !== true && v > s.maximum) fail("maximum", s.maximum);
      if (typeof exclusiveMin === "number" && v <= exclusiveMin) fail("exclusiveMinimum", exclusiveMin);
      if (typeof exclusiveMax === "number" && v >= exclusiveMax) fail("exclusiveMaximum", exclusiveMax);
      if (typeof s.multipleOf === "number") {
        const q = v / s.multipleOf;

        if (Math.abs(q - Math.round(q)) > 1e-9 * Math.max(1, Math.abs(q))) fail("multipleOf", s.multipleOf);
      }
    }

    // Last, as Laravel lists `in` after the rest, so the message a form shows
    // first is the one the server would.
    if (Array.isArray(s.enum) && !s.enum.some((e) => canonical(e) === canonical(v))) fail("enum");
    if (own(s, "const") && canonical(s.const) !== canonical(v)) fail("const");

    if (Array.isArray(v)) {
      if (typeof s.minItems === "number" && v.length < s.minItems) fail("minItems", s.minItems);
      if (typeof s.maxItems === "number" && v.length > s.maxItems) fail("maxItems", s.maxItems);
      if (s.uniqueItems === true && new Set(v.map(canonical)).size !== v.length) fail("uniqueItems");
      if (s.items !== undefined) v.forEach((item, i) => check(s.items as JsonSchema, item, [...path, i], out));
    }

    if (kind === "object") {
      const record = v as Record<string, unknown>;
      const count = Object.keys(record).length;

      if (typeof s.minProperties === "number" && count < s.minProperties) fail("minProperties", s.minProperties);
      if (typeof s.maxProperties === "number" && count > s.maxProperties) fail("maxProperties", s.maxProperties);

      for (const key of (s.required as string[]) ?? []) {
        if (missing(own(record, key) ? record[key] : undefined)) fail("required", undefined, [...path, key]);
      }

      for (const [key, sub] of Object.entries((s.properties ?? {}) as Record<string, JsonSchema>)) {
        if (own(record, key) && !missing(record[key])) check(sub, record[key], [...path, key], out);
      }
    }
  };

  const described = (): JsonSchemaObject => (schema === true ? {} : schema === false ? { not: {} } : schema);

  return {
    "~standard": {
      version: 1,
      vendor: "json-schema-to-standard",
      validate(value) {
        const issues: Issue[] = [];

        check(schema, value, [], issues);

        return issues.length > 0 ? { issues } : { value: value as T };
      },
      jsonSchema: { input: described, output: described },
    },
  };
}
