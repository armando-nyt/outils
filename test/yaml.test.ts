import { describe, expect, test } from "vitest";
import { jsonToYaml, yamlToJson } from "../src/yaml/index.js";

type Options = Parameters<typeof yamlToJson>[1];

function toJson(yaml: string) {
  const result = yamlToJson(yaml);
  if (!result.ok) throw new Error(result.error);
  return result.value;
}
function toYaml(json: string) {
  const result = jsonToYaml(json);
  if (!result.ok) throw new Error(result.error);
  return result.value;
}
/** The JSON without its layout, but with its digits and order of keys. */
const compact = (yaml: string) => toJson(yaml).text.replace(/\n */g, "");
const errorOf = (yaml: string, options?: Options) => {
  const result = yamlToJson(yaml, options);
  return result.ok ? null : result.error;
};

describe("YAML to JSON", () => {
  test("gives JSON laid out with two spaces", () => {
    expect(toJson("a:\n  - 1\n  - b: true\nc: {}\nd: []\ne:")).toEqual({
      text: '{\n  "a": [\n    1,\n    {\n      "b": true\n    }\n  ],\n  "c": {},\n  "d": [],\n  "e": null\n}',
      notes: [],
    });
  });

  test.each([
    ["12345678901234567890", "12345678901234567890"],
    ["-0.1234567890123456789", "-0.1234567890123456789"],
    ["1.50", "1.50"],
    ["1e400", "1e400"],
    [".5", "0.5"],
    ["-.5e3", "-0.5e3"],
    ["+1.", "1"],
    ["00.5", "0.5"],
    ["0x1F", "31"],
    ["0o17", "15"],
    ["0644", "644"],
    ["!!float 1", "1"],
    ["!!str 1", '"1"'],
    ["2024-01-02", '"2024-01-02"'],
    ["1_000", '"1_000"'],
    ["no", '"no"'],
    ["~", "null"],
    ["True", "true"],
    ["|\n  a\n  b", '"a\\nb\\n"'],
    [">\n  a\n  b", '"a b\\n"'],
  ])("reads %j as %s", (yaml, json) => expect(toJson(yaml).text).toBe(json));

  test("keeps the order of keys, and turns every simple key into text", () => {
    expect(compact("b: 1\n2: 1\n1: 1\n~: 1\ntrue: 1\n.nan: 1\n__proto__: 1")).toBe(
      '{"b": 1,"2": 1,"1": 1,"null": 1,"true": 1,".nan": 1,"__proto__": 1}',
    );
  });

  test("an alias stands for the last anchor of that name before it", () => {
    expect(compact("a: &x [&y 1]\nb: &y 2\nc: *x\nd: *y\n*y : 3")).toBe(
      '{"a": [1],"b": 2,"c": [1],"d": 2,"2": 3}',
    );
  });

  test("a merge key adds the keys that are missing, the first map first", () => {
    expect(compact("- &a {x: 1, y: 1}\n- &b {y: 2, z: 2}\n- z: 3\n  <<: [*a, *b]\n  x: 3")).toBe(
      '[{"x": 1,"y": 1},{"y": 2,"z": 2},{"z": 3,"x": 3,"y": 1}]',
    );
    expect(compact('"<<": {a: 1}')).toBe('{"<<": {"a": 1}}');
  });

  test("several documents become a list, with null for an empty one", () => {
    expect(toJson("a: 1\n---\n~")).toEqual({
      text: '[\n  {\n    "a": 1\n  },\n  null\n]',
      notes: ["These 2 YAML documents are one list in JSON."],
    });
    const notes = ["These 2 YAML documents are one list in JSON. Empty ones are null."];
    expect(toJson("---\n---\na: 1")).toEqual({
      text: '[\n  null,\n  {\n    "a": 1\n  }\n]',
      notes,
    });
    expect(toJson("---\na\n---\n")).toEqual({ text: '[\n  "a",\n  null\n]', notes });
    expect(toJson("---\na\n...\n")).toEqual({ text: '"a"', notes: [] });
    expect(toJson("# nothing").text).toBe("null");
  });

  test("a file that says it is YAML 1.1 is read that way", () => {
    expect(
      compact("%YAML 1.1\n---\n[yes, 010, 1_000, 2020-01-01, !!binary aGk=, {<<: {a: 1}}]"),
    ).toBe('[true,8,1000,"2020-01-01","aGk=",{"a": 1}]');
  });

  test.each([
    ["1:30.12345678901234567890", "90.12345678901234567890"],
    ["-1:01:01.5", "-3661.5"],
    ["-0:30.5", "-30.5"],
    ["+1:30.", "90"],
    ["1_0:00.2_5", "600.25"],
    ["12345678901234567890:30.5", "740740734074074073430.5"],
    ["12345678901234567890:30", "740740734074074073430"],
    ["1_000.12345678901234567890", "1000.12345678901234567890"],
  ])("a YAML 1.1 file can write numbers as %s, which is %s", (yaml, json) =>
    expect(toJson(`%YAML 1.1\n---\n${yaml}`).text).toBe(json),
  );

  test.each([
    ["a: b: c", "Line 1, column 4: Nested mappings are not allowed in compact mappings."],
    ["a:\n\t- b", "Line 2, column 1: Tabs are not allowed as indentation."],
    ["a: 1\nb: 2\na: 3", "Line 3, column 1: The key “a” is already in this map."],
    ["1: a\n'1': b", "Line 2, column 1: The key “1” is already in this map."],
    ["a: *b", "Line 1, column 4: “*b” has no anchor before it."],
    ["a: &a [*a]", "Line 1, column 7: An alias here points to something that contains it."],
    ["a: &a\n  <<: *a", "Line 2, column 3: An alias here points to something that contains it."],
    ["<<: 3", "Line 1, column 5: “<<” must be given a map, or a list of maps."],
    ["? [x]\n: y", "Line 1, column 3: A list or a map is a key here. JSON keys must be text."],
    ["a: -.inf", "Line 1, column 4: JSON has no way to write “-.inf”."],
  ])("explains what is wrong with %j", (yaml, error) => expect(errorOf(yaml)).toBe(error));

  test("refuses text that is nested too deeply", () => {
    for (const yaml of ["[".repeat(50_000), "- ".repeat(50_000)]) {
      expect(errorOf(yaml)).toBe("This is nested too deeply to convert.");
    }
  });

  test("stops when aliases stand for a huge text", () => {
    const lines = ["a0: &a0 [x, x]"];
    for (let i = 1; i < 60; i++) lines.push(`a${i}: &a${i} [*a${i - 1}, *a${i - 1}]`);
    expect(errorOf(lines.join("\n"), { maxLength: 100_000 })).toBe(
      "The result is too large to show here.",
    );
    expect(errorOf("[1]", { maxLength: 7 })).toBeNull();
    expect(errorOf("[1]", { maxLength: 6 })).not.toBeNull();
  });

  test("merging the same maps again and again stays quick", () => {
    const lines = ["a0: &a0 {x: 1}"];
    for (let i = 1; i < 60; i++) lines.push(`a${i}: &a${i} {<<: [*a${i - 1}, *a${i - 1}]}`);
    expect(errorOf(lines.join("\n"))).toBeNull();
  });
});

describe("notes on YAML", () => {
  const notes = (yaml: string) => toJson(yaml).notes;

  test("say what JSON cannot hold", () => {
    const end = "Editing the JSON removes them from the YAML too.";
    expect(notes("a: 1 # why")).toEqual([`JSON has no comments. ${end}`]);
    expect(notes("# why\na: &x 1")).toEqual([`JSON has no comments or anchors. ${end}`]);
    expect(notes("# why\na: &x !Ref b\nc: !!binary aGk=\nd: !!str 1")).toEqual([
      `JSON has no comments, anchors or tags (!Ref, !!binary). ${end}`,
    ]);
  });

  test("say what YAML 1.1 tools read differently, once for each kind", () => {
    expect(notes("mode: 0644\nother: 0755\nrestart: no\ndebug: On")).toEqual([
      "Line 3: “no” is text here. Tools that follow YAML 1.1 can read it as false.",
      "Line 1: “0644” is 644 here. Tools that follow YAML 1.1 read it as octal, which is 420.",
    ]);
    expect(notes("debug: On")[0]).toContain("read it as true");
    expect(notes("on: 'no'\na: 007\nb: 089\nc: \"0644\"\nd: nothing")).toEqual([]);
  });
});

describe("JSON to YAML", () => {
  test("gives block YAML, with digits and order of keys as they were", () => {
    expect(toYaml('{"b":[1.0,{"c":[],"d":{}}],"2":12345678901234567890,"1":null}')).toEqual({
      text: 'b:\n  - 1.0\n  - c: []\n    d: {}\n"2": 12345678901234567890\n"1": null\n',
      notes: [],
    });
  });

  test("quotes text that a YAML tool could take for something else", () => {
    const values = ["no", "010", "1:30", "2024-01-01", "null", "=", "<<", "a: b", "plain text"];
    expect(toYaml(JSON.stringify(values)).text).toBe(
      '- "no"\n- "010"\n- "1:30"\n- "2024-01-01"\n- "null"\n- "="\n- "<<"\n- "a: b"\n- plain text\n',
    );
  });

  test.each([
    ["1e3", "1.0e+3"],
    ["1E3", "1.0E+3"],
    ["1e-7", "1.0e-7"],
    ["-1.5e3", "-1.5e+3"],
    ["1.0e+3", "1.0e+3"],
    ["-0", "-0"],
    ["1.50", "1.50"],
    ["100", "100"],
  ])("writes %s as %s, which YAML 1.1 also reads as a number", (json, yaml) =>
    expect(toYaml(`{"a": ${json}}`).text).toBe(`a: ${yaml}\n`),
  );

  test("writes lines as a block, but not at the top, where they cannot be indented", () => {
    expect(toYaml('["a\\n\\tb\\n"]').text).toBe("- |\n  a\n  \tb\n");
    expect(toYaml('"#\\n~x"').text).toBe('"#\\n~x"\n');
  });

  test("escapes tabs in a line, and characters nobody could see", () => {
    expect(toYaml('["a\\tb"]').text).toBe('- "a\\tb"\n');
    expect(toYaml('"\\ufeffa\\u0085\\ud800"').text).toBe('"\\ufeffa\\u0085\\ud800"\n');
  });

  test("does not fold long lines", () => {
    const text = "word ".repeat(100).trim();
    expect(toYaml(JSON.stringify(text)).text).toBe(`${text}\n`);
  });

  test("keeps the last value of a repeated key, and says so", () => {
    expect(toYaml('{"a":1,"b":2,"a":3}')).toEqual({
      text: "a: 3\nb: 2\n",
      notes: ["The key “a” is in one object more than once. Only its last value is kept."],
    });
  });

  test("explains what it cannot convert", () => {
    expect(jsonToYaml("{")).toMatchObject({ ok: false, error: expect.stringContaining("JSON") });
    expect(jsonToYaml("[".repeat(50_000) + "]".repeat(50_000))).toEqual({
      ok: false,
      error: "This is nested too deeply to convert.",
    });
    expect(jsonToYaml("[1]", { maxLength: 4 }).ok).toBe(true);
    expect(jsonToYaml("[1]", { maxLength: 3 })).toEqual({
      ok: false,
      error: "The result is too large to show here.",
    });
  });
});
