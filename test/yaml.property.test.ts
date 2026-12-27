import fc from "fast-check";
import { expect, test } from "vitest";
import { parse } from "yaml";
import { jsonToYaml, yamlToJson } from "../src/yaml/index.js";

/** Text that YAML could take for something else, or that needs care to write. */
const awkward = fc.constantFrom(
  ..."no|yes|on|y|null|~|<<|=|010|0o7|0x1f|1_000|1:30|.5|1e5|.nan|.inf|2024-01-01|---|...|- a|? a|a: b|a #b|#|&a|*a|!t|%Y|@|`|'|\"|[|{|,|a\nb|a\n|\n|\n\n a\n|  a|a  |\t|\ta\n b|\r\n|a\r|\0|\u007f|\u0085|\u2028|\ufeff|\ud800|\udc00x|👋|__proto__|constructor|".split(
    "|",
  ),
);
const text = fc.oneof(
  awkward,
  fc.string({ unit: "binary" }),
  fc.string(),
  fc.stringMatching(/^[-?:,[\]{}#&*!|>'"%@` \n\ta0.]*$/),
);
const { json } = fc.letrec((tie) => ({
  json: fc.oneof(
    { maxDepth: 4 },
    fc.oneof(
      text,
      fc.integer(),
      fc.double({ noNaN: true, noDefaultInfinity: true }),
      fc.boolean(),
      fc.constant(null),
    ),
    fc.array(tie("json"), { maxLength: 4 }),
    fc
      .array(fc.tuple(text, tie("json")), { maxLength: 4 })
      .map((entries) => Object.fromEntries(entries)),
  ),
}));

function convert(result: ReturnType<typeof yamlToJson>): string {
  if (!result.ok) throw new Error(result.error);
  return result.value.text;
}

test("JSON turned to YAML and back is the same JSON", () => {
  fc.assert(
    fc.property(json, (value) => {
      const source = JSON.stringify(value, null, 2);
      // An exponent is written differently, so compare the values, in their order.
      const back = JSON.parse(convert(yamlToJson(convert(jsonToYaml(source)))));
      expect(JSON.stringify(back, null, 2)).toBe(source);
    }),
    { numRuns: 2000 },
  );
});

test("YAML 1.1 readers get the same text as YAML 1.2 readers", () => {
  fc.assert(
    fc.property(text, text, (key, value) => {
      const yaml = convert(jsonToYaml(JSON.stringify([key, { a: value }])));
      expect(parse(yaml, { version: "1.1" })).toEqual([key, { a: value }]);
    }),
    { numRuns: 1000 },
  );
});

test("JSON is read as YAML unchanged", () => {
  fc.assert(
    fc.property(json, (value) => {
      const source = JSON.stringify(value, null, 2);
      expect(convert(yamlToJson(source))).toBe(source);
    }),
  );
});

test("any text gives a result or an error, and never throws", () => {
  const piece = fc.constantFrom(
    ..."a|b: |- |? |: |\n|\n  |&x |*x|<<: |!t |!!int |[|]|{|}|, |#c|---\n|...\n|%YAML 1.1\n|'|\"|\\|>|| 0|\t|.nan|~".split(
      "|",
    ),
  );
  fc.assert(
    fc.property(fc.array(piece, { maxLength: 20 }), (pieces) => {
      const result = yamlToJson(pieces.join(""));
      if (result.ok) expect(() => JSON.parse(result.value.text)).not.toThrow();
      else expect(result.error).not.toBe("");
    }),
    { numRuns: 3000 },
  );
});
