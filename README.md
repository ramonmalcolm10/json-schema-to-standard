# json-schema-to-standard

A JSON Schema as a [Standard Schema](https://standardschema.dev), with your backend's own messages. About 2.5 KB gzipped, and no dependencies.

Your backend already describes its input. Laravel builds a JSON Schema with `JsonSchema::object()`, and Go writes one from a struct with [invopop/jsonschema](https://github.com/invopop/jsonschema). Hand that schema to the browser, and any form library that takes a Standard Schema checks it there, before anything is sent: react-hook-form, TanStack Form, rsc-kit's `<Form>`.

```sh
npm install json-schema-to-standard
```

```ts
import { fromJsonSchema } from 'json-schema-to-standard'

const signup = fromJsonSchema(
  {
    type: 'object',
    properties: {
      email: { type: 'string', format: 'email' },
      name: { type: 'string', maxLength: 50 },
    },
    required: ['email', 'name'],
  },
  {
    messages: { email: { required: 'The email field is required.' } },
    emptyIsMissing: true,
  },
)

signup['~standard'].validate({ name: 'Ada' })
// { issues: [{ path: ['email'], message: 'The email field is required.' }] }
```

The browser's check is a courtesy, not a control: a request can skip it, so the backend still validates. What this package keeps true is that the two agree, so a form doesn't say one thing on blur and another after it's submitted.

## Messages

Messages are keyed by field, then by JSON Schema keyword. A field is its path joined with dots, and `*` stands for any list index:

```ts
fromJsonSchema(schema, {
  messages: {
    email: { required: 'The email field is required.', format: 'The email field must be a valid email address.' },
    'tags.*': { maxLength: 'A tag is at most 20 characters.' },
  },
})
```

Anything without a message gets the built-in English, such as "This field is required." or "Must be at most 50 characters."

The keywords are `required`, `type`, `enum`, `const`, `minLength`, `maxLength`, `pattern`, `format`, `minimum`, `maximum`, `exclusiveMinimum`, `exclusiveMaximum`, `multipleOf`, `minItems`, `maxItems`, `uniqueItems`, `minProperties`, `maxProperties`, `anyOf`, `oneOf` and `false`.

## Blank fields

A blank form control posts `""`. JSON Schema says that is a string like any other, so by default a required field holding `""` passes. A form, Laravel and Go all mean "not filled in", so pass `emptyIsMissing: true`. Then `""`, `null` and `[]` make a required field missing, and an optional field holding one is skipped.

## Laravel

Build the schema with Laravel's builder, validate with the same schema on the server, and send `$schema->toArray()` to the page:

```php
use Illuminate\JsonSchema\JsonSchema;

$schema = JsonSchema::object(fn ($s) => [
    'email' => $s->string()->format('email')->required(),
    'name' => $s->string()->max(50)->required(),
]);

$request->validate(JsonSchema::rules($schema));   // Laravel 13.43+
```

To make the messages match Laravel's, render them from Laravel's translations, one per field and keyword: `trans('validation.required', ['attribute' => 'email'])`, and so on. The tests hold this package to what Laravel's own validator answers, case by case ([`tests/laravel.test.ts`](tests/laravel.test.ts)). The fixture is recorded by [`scripts/fixtures/laravel.php`](scripts/fixtures/laravel.php).

There is one difference: Laravel reports a duplicate in a list on each repeated item (`tags.0`, `tags.1`), while `uniqueItems` reports it once, on the list (`tags`).

## Go

invopop/jsonschema's output works as it is, including its `$defs` and `$ref` and its `additionalProperties: false`:

```go
schema := jsonschema.Reflect(&Signup{})
```

Go has no translated validation messages to send, so the built-in English is used unless you pass your own.

## What is checked

| | |
|---|---|
| Types | `type`, including lists of types and `null` |
| Strings | `minLength` and `maxLength` (in characters, not UTF-16 units), `pattern` (matched anywhere, with the `u` flag) |
| Formats | `email`, `uri`/`url`, `uuid`, `date`, `date-time` (RFC 3339). Any other format is an annotation, as JSON Schema says. |
| Numbers | `minimum`, `maximum`, `exclusiveMinimum` and `exclusiveMaximum` (as numbers, or draft-04's booleans), `multipleOf` |
| Lists | `items`, `minItems`, `maxItems`, `uniqueItems` (by content) |
| Objects | `properties`, `required`, `minProperties`, `maxProperties` |
| Any | `enum` and `const` (by content, whatever the key order), `anyOf`, `oneOf`, `allOf`, `$ref` within the document, `true` and `false` |

The email check is lenient on purpose. Backends disagree about what an address may contain (Laravel accepts `ada@localhost`), and the browser must never refuse what the server would accept. It catches the mistakes people make, and leaves the rest to the server.

`additionalProperties` is ignored. A form posts more than its schema describes, such as a honeypot or a hidden token, and refusing those would make a form that can't be sent.

A keyword that constrains a value but can't be checked here is refused when the schema is created, with the path to it. That covers `not`, `if`/`then`/`else`, `patternProperties`, `prefixItems` and tuples, `contains`, `propertyNames`, `dependentRequired`/`dependentSchemas`, `unevaluated*`, and a `$ref` to another document. Otherwise a form would quietly check less than the schema says, then fail when it's submitted.

## License

MIT
