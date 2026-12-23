import test from "node:test";
import assert from "node:assert/strict";
import en from "./translations/en.js";
import ta from "./translations/ta.js";

function flattenKeys(obj, prefix = "") {
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      Object.assign(out, flattenKeys(v, key));
    } else {
      out[key] = v;
    }
  }
  return out;
}

test("English and Tamil translation dictionaries have identical keys and non-empty values", () => {
  const enFlat = flattenKeys(en);
  const taFlat = flattenKeys(ta);

  const enKeys = Object.keys(enFlat).sort();
  const taKeys = Object.keys(taFlat).sort();

  const missingInTa = enKeys.filter((k) => !(k in taFlat));
  const extraInTa = taKeys.filter((k) => !(k in enFlat));

  assert.deepEqual(missingInTa, [], `Missing keys in Tamil dictionary: ${missingInTa.join(", ")}`);
  assert.deepEqual(extraInTa, [], `Extra keys in Tamil dictionary: ${extraInTa.join(", ")}`);

  for (const key of taKeys) {
    assert.equal(typeof taFlat[key], "string", `Expected string for ${key}`);
    assert.ok(taFlat[key].trim().length > 0, `Empty Tamil value for ${key}`);
  }
});

test("Tamil dictionary contains actual Tamil Unicode characters", () => {
  const taFlat = flattenKeys(ta);
  const tamilRegex = /[\u0B80-\u0BFF]/;
  const translatedCount = Object.values(taFlat).filter((v) => tamilRegex.test(v)).length;
  assert.ok(
    translatedCount > 250,
    `Expected >250 keys containing Tamil script, got ${translatedCount}`
  );
});
