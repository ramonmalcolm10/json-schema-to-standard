<?php

// Records what Laravel decides, for tests/laravel.test.ts to hold the package
// to. Run from any Laravel 13.43+ application:
//
//   php artisan tinker --execute="require '/path/to/scripts/fixtures/laravel.php';" > tests/fixtures/laravel.json
//
// The messages are rendered from Laravel's translations the way a backend
// handing a schema to the browser would: one per field and JSON Schema
// keyword. The inputs are typed values, as a form library posts them after
// reading the schema - "3" for an integer field is already 3.

use Illuminate\JsonSchema\JsonSchema;

$schema = JsonSchema::object(fn ($s) => [
    'first_name' => $s->string()->min(2)->max(50)->required(),
    'email' => $s->string()->format('email')->max(255)->required(),
    'phone' => $s->string()->pattern('^\+?[0-9 ]{7,15}$')->max(20),
    'website' => $s->string()->format('uri')->max(255),
    'employees' => $s->integer()->min(1)->max(100000)->required(),
    'plan' => $s->string()->enum(['free', 'pro', 'team'])->required(),
    'start_date' => $s->string()->format('date')->required(),
    'tags' => $s->array()->items($s->string())->max(2)->unique(),
]);

$json = $schema->toArray();
$name = fn (string $field) => str_replace('_', ' ', $field);
$keys = [
    'minLength' => 'validation.min.string',
    'maxLength' => 'validation.max.string',
    'minimum' => 'validation.min.numeric',
    'maximum' => 'validation.max.numeric',
    'maxItems' => 'validation.max.array',
    'pattern' => 'validation.regex',
    'enum' => 'validation.in',
    'uniqueItems' => 'validation.distinct',
];
$formats = ['email' => 'validation.email', 'uri' => 'validation.url', 'date' => 'validation.date_format'];
$types = ['string' => 'validation.string', 'integer' => 'validation.integer', 'array' => 'validation.list'];

$messages = [];

foreach ($json['properties'] as $field => $property) {
    $at = ['attribute' => $name($field)];
    $for = ['type' => trans($types[$property['type']], $at)];

    if (in_array($field, $json['required'], true)) {
        $for['required'] = trans('validation.required', $at);
    }

    foreach ($keys as $keyword => $key) {
        if (isset($property[$keyword])) {
            $limit = is_int($property[$keyword]) ? ['min' => $property[$keyword], 'max' => $property[$keyword]] : [];
            $for[$keyword] = trans($key, $at + $limit);
        }
    }

    if (isset($property['format'])) {
        $for['format'] = trans($formats[$property['format']], $at + ['format' => 'Y-m-d']);
    }

    $messages[$field] = $for;
}

$valid = ['first_name' => 'Ada', 'email' => 'ada@example.com', 'employees' => 12, 'plan' => 'pro', 'start_date' => '2026-11-29'];

$cases = [
    'nothing' => [],
    'valid' => $valid,
    'valid, every optional field' => $valid + ['phone' => '+1 555 0100', 'website' => 'https://example.com', 'tags' => ['a', 'b']],
    'too short, too small, not in the list' => ['first_name' => 'A', 'employees' => 0, 'plan' => 'gold'] + $valid,
    'too long, too big' => ['first_name' => str_repeat('a', 51), 'employees' => 100001] + $valid,
    'formats' => ['email' => 'nope', 'website' => 'example.com', 'start_date' => '2026-02-30'] + $valid,
    'an address with no dot' => ['email' => 'ada@localhost'] + $valid,
    'pattern' => ['phone' => '12'] + $valid,
    'wrong types' => ['first_name' => 5, 'employees' => 1.5, 'tags' => 'a'] + $valid,
    'too many tags' => ['tags' => ['a', 'b', 'c']] + $valid,
    'duplicate tags' => ['tags' => ['a', 'a']] + $valid,
];

$recorded = [];

foreach ($cases as $label => $input) {
    $errors = validator($input, JsonSchema::rules($schema))->errors()->toArray();

    $recorded[] = ['case' => $label, 'input' => (object) $input, 'errors' => (object) array_map(fn ($list) => $list[0], $errors)];
}

echo json_encode(['laravel' => app()->version(), 'schema' => $json, 'messages' => $messages, 'cases' => $recorded], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES), PHP_EOL;
