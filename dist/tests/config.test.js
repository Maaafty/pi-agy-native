import test from "node:test";
import assert from "node:assert/strict";
import { runtimeConfig } from "../src/config.js";
test("skip-permissions defaults on because agy print mode cannot prompt", () => {
    const previous = process.env.PI_AGY_SKIP_PERMISSIONS;
    delete process.env.PI_AGY_SKIP_PERMISSIONS;
    try {
        assert.equal(runtimeConfig().skipPermissions, true);
        process.env.PI_AGY_SKIP_PERMISSIONS = "0";
        assert.equal(runtimeConfig().skipPermissions, false);
        process.env.PI_AGY_SKIP_PERMISSIONS = "1";
        assert.equal(runtimeConfig().skipPermissions, true);
    }
    finally {
        if (previous === undefined)
            delete process.env.PI_AGY_SKIP_PERMISSIONS;
        else
            process.env.PI_AGY_SKIP_PERMISSIONS = previous;
    }
});
