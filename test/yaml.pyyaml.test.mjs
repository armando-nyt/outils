// Reads our YAML with PyYAML, which follows YAML 1.1 more strictly than the
// library we write it with. CI installs PyYAML. Elsewhere, to run this test:
//   python3 -m pip install pyyaml
// or set PYTHON to a Python that has it. Not TypeScript, as it needs Node's types.
import { spawnSync } from "node:child_process";
import fc from "fast-check";
import { expect, test } from "vitest";
import { jsonToYaml } from "../src/yaml/index.js";

const PYTHON = process.env.PYTHON || "python3";
const hasPyYaml = spawnSync(PYTHON, ["-c", "import yaml"]).status === 0;

const COMPARE = `
import json, sys, yaml

def same(a, b):
    if isinstance(a, dict) and isinstance(b, dict):
        return list(a) == list(b) and all(same(a[key], b[key]) for key in a)
    if isinstance(a, list) and isinstance(b, list):
        return len(a) == len(b) and all(map(same, a, b))
    numbers = (int, float)
    if type(a) in numbers and type(b) in numbers:
        return a == b
    return type(a) is type(b) and a == b

different = []
for source, text in json.load(sys.stdin):
    try:
        value = yaml.safe_load(text)
    except yaml.YAMLError as error:
        value = error
    if not same(value, json.loads(source)):
        different.append([source, text, repr(value)])
print(json.dumps(different[:5]))
`;

const KNOWN = [
  ...["1e3", "1E3", "1e+3", "1e-7", "-1.5e3", "1.0E-3", "0e0", "1e21", "-0", "1.0"],
  ...["12345678901234567890", '"1e3"', '"1.0e+3"', '"#\\n~x"', '"a\\n---\\nb"', '"a\\tb"'],
  ...['"all:\\n\\techo hi\\n"', '"no"', '"="', '"<<"', '"1:30"', '"2024-01-01"', '"\\ud800"'],
];

const text = fc
  .oneof(
    fc.stringMatching(/^[-+0-9_.:eExobnyNYtTfFaA~=<>| \n\t#]{0,8}$/),
    fc.string(),
    fc.string({ unit: "binary" }),
  )
  .map((value) => JSON.stringify(value));
const number = fc
  .oneof(fc.double({ noNaN: true, noDefaultInfinity: true }), fc.integer())
  .map((value) => JSON.stringify(value));
const json = fc.oneof(
  text,
  number,
  fc.tuple(text, number, text).map(([key, a, b]) => `{${key}: [${a}, {"b": ${b}}]}`),
);

test.skipIf(!hasPyYaml && !process.env.CI)("PyYAML reads the same values", () => {
  const sources = [
    ...KNOWN,
    ...KNOWN.map((value) => `{"timeout": ${value}}`),
    ...fc.sample(json, 3000),
  ];
  const pairs = sources.map((source) => {
    const result = jsonToYaml(source);
    return [source, result.ok ? result.value.text : result.error];
  });
  const { stdout, stderr } = spawnSync(PYTHON, ["-c", COMPARE], {
    input: JSON.stringify(pairs),
    encoding: "utf8",
  });
  expect(stderr).toBe("");
  expect(JSON.parse(stdout)).toEqual([]);
});
