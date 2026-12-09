import test from "node:test";
import assert from "node:assert/strict";
import { formatDobDisplay, validateDob } from "./dobUtils.js";

const FIXED_NOW = new Date(2026, 11, 9); // 2026-12-09

test("validateDob accepts valid dates including leap years and 1900 boundary", () => {
  assert.deepEqual(validateDob("", FIXED_NOW), { valid: true, value: "", error: "" });
  assert.deepEqual(validateDob("2000-12-12", FIXED_NOW), {
    valid: true,
    value: "2000-12-12",
    error: "",
  });
  assert.equal(validateDob("2000-02-29", FIXED_NOW).valid, true);
  assert.equal(validateDob("1900-01-01", FIXED_NOW).valid, true);
});

test("validateDob rejects pre-1900 years, impossible calendar dates, and future dates", () => {
  assert.equal(validateDob("0200-12-12", FIXED_NOW).valid, false);
  assert.equal(validateDob("1899-12-31", FIXED_NOW).valid, false);
  assert.equal(validateDob("2023-02-29", FIXED_NOW).valid, false);
  assert.equal(validateDob("2024-04-31", FIXED_NOW).valid, false);
  assert.equal(validateDob("2027-01-01", FIXED_NOW).valid, false);
  assert.equal(validateDob("12-12-2000", FIXED_NOW).valid, false);
});

test("formatDobDisplay formats valid dates as '12 Dec 2000' and flags invalid records without guessing", () => {
  assert.equal(formatDobDisplay("2000-12-12", FIXED_NOW), "12 Dec 2000");
  assert.equal(formatDobDisplay("0200-12-12", FIXED_NOW), "Date of birth needs correction");
  assert.equal(formatDobDisplay("2023-02-29", FIXED_NOW), "Date of birth needs correction");
  assert.equal(formatDobDisplay("", FIXED_NOW), "");
});
