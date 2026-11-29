// Records what github.com/invopop/jsonschema writes for a Go struct, for
// tests/go.test.ts. Its defaults, unchanged: definitions under $defs reached
// by $ref, and additionalProperties false.
//
//	cd scripts/fixtures/go && go run . > ../../../tests/fixtures/go.json
package main

import (
	"encoding/json"
	"os"

	"github.com/invopop/jsonschema"
)

type Address struct {
	City     string `json:"city" jsonschema:"minLength=1"`
	Postcode string `json:"postcode,omitempty" jsonschema:"pattern=^[0-9]{5}$"`
}

type Signup struct {
	Email     string   `json:"email" jsonschema:"format=email"`
	FirstName string   `json:"first_name" jsonschema:"minLength=2,maxLength=50"`
	Employees int      `json:"employees" jsonschema:"minimum=1"`
	Plan      string   `json:"plan" jsonschema:"enum=free,enum=pro"`
	Tags      []string `json:"tags,omitempty" jsonschema:"maxItems=2,uniqueItems=true"`
	Address   Address  `json:"address"`
}

func main() {
	out := json.NewEncoder(os.Stdout)
	out.SetIndent("", "  ")
	_ = out.Encode(jsonschema.Reflect(&Signup{}))
}
