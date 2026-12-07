import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import ts from "typescript";

const require = createRequire(import.meta.url);
const code = ts.transpileModule(await readFile(new URL("../lib/phone.ts", import.meta.url), "utf8"), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
}).outputText.replace('from "libphonenumber-js/max"', `from "${pathToFileURL(require.resolve("libphonenumber-js/max")).href}"`);
const phone = await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));

test("phone input normalizes local, international and Arabic-digit numbers without doubling the prefix", () => {
  for (const input of ["0944 123 456", "944123456", "+963944123456", "00963 944 123 456", "٠٩٤٤ ١٢٣ ٤٥٦", "+۹۶۳۹۴۴۱۲۳۴۵۶", "＋９６３９４４１２３４５６".replace("＋", "+")]) {
    assert.deepEqual(phone.normalizePhone(input, "SY"), { phone: "+963944123456", country: "SY" }, input);
  }
  assert.deepEqual(phone.normalizePhone("070 123 45 67", "SE"), { phone: "+46701234567", country: "SE" });
  assert.deepEqual(phone.normalizePhone("011 234 5678", "SY"), { phone: "+963112345678", country: "SY" });
  assert.deepEqual(phone.normalizePhone("050 123 4567", "SA"), { phone: "+966501234567", country: "SA" });
  assert.equal(phone.phoneInputFromStored("+963944123456", "SY"), "944123456");
});

test("phone validation rejects wrong countries, invalid lengths, extensions and embedded text", () => {
  for (const [input, country] of [["", "SY"], ["12345", "SY"], ["+46701234567", "SY"], ["+963944123456", "ZZ"], ["+963944123456 ext 9", "SY"], ["call +963944123456", "SY"], ["+963944123456/+46701234567", "SY"], ["++963944123456", "SY"], ["a".repeat(81), "SY"]]) {
    assert.equal(phone.normalizePhone(input, country), null, `${country}: ${input}`);
  }
  assert.equal(phone.normalizePhone("+12025550123", "CA"), null, "shared calling codes still validate the selected country");
});

test("country defaults and pasted international numbers keep flag and calling code consistent", () => {
  assert.deepEqual(phone.phoneCountryHint("SE"), { country: "SE", source: "network" });
  for (const unavailable of [undefined, null, "XX", "T1", "", 12]) assert.deepEqual(phone.phoneCountryHint(unavailable), { country: "SY", source: "default" });
  assert.equal(phone.inferPhoneCountry("+٤٦ ٧٠١ ٢٣٤ ٥٦٧"), "SE");
  assert.equal(phone.inferPhoneCountry("00963944123456"), "SY");
  assert.equal(phone.inferPhoneCountry("0944123456"), null);
  assert.equal(phone.phoneCountryFlag("SY"), "🇸🇾");
  assert.equal(phone.phoneCallingCode("SY"), "963");
  assert.equal(phone.phoneCountryLabel("SY"), "سورية");
  assert.ok(phone.phoneCountries.includes("SE"));
});
