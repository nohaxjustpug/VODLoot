import assert from "node:assert/strict";
import test from "node:test";
import { operatorMatches } from "../server/operator.ts";

test("Linux owner approval requires the designated audited login and a different non-root service identity", () => {
	assert.ok(operatorMatches("1000", "1000", "1000", 999));
	for (const id of ["0", "-1", "4294967295", "", "1000;whoami", "1.0", "999"])
		assert.equal(operatorMatches(id, id, id, 999), false);
	assert.equal(operatorMatches("1000", "1001", "1000", 999), false);
	assert.equal(operatorMatches("1000", "1000", undefined, 999), false);
	assert.equal(operatorMatches("1000", "1000", "1000", 0), false);
});
