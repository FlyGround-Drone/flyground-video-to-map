// Check the local distribution independently of the hosted checkout.
import { strict as assert } from "node:assert";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const privatePackage = /^(?:@workos-inc\/|@aws-sdk\/|@neondatabase\/|@stripe\/|stripe$|posthog-|drizzle-|pg$)/;
for (const name of Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })) {
  assert(!privatePackage.test(name), "Hosted dependency in local distribution: " + name);
}
const hostedCode = /(?:@\/server\/|modules\/(?:access|account|analytics|community)\/|\/api\/v1\/|https?:\/\/(?:[\w.-]+\.)?flyground\.cloud|@workos-inc\/|posthog-js|process\.env\.(?:WORKOS|STRIPE|DATABASE_URL|AWS_))/i;
const hostedPath = /^(?:src\/(?:server|app\/(?:api|auth|profile|community|admin|billing|sign-in|sign-up)|modules\/(?:access|account|analytics|community))|scripts\/server|public\/(?:catalog|images))\//;
for (const root of ["src", "tests", "scripts", "public", "packages"]) {
  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    const file = join(entry.parentPath, entry.name).replaceAll("\\", "/");
    assert(!entry.isSymbolicLink(), "Unexpected link: " + file);
    if (!entry.isFile()) continue;
    assert(!hostedPath.test(file.replace(/^packages\/[^/]+\//, "")), "Hosted file: " + file);
    if (file === "scripts/check-distribution.mjs" || file.startsWith("public/")) continue;
    if (/\.(?:m?[jt]sx?|py|json|sh)$/.test(file)) {
      assert(!hostedCode.test(readFileSync(file, "utf8")), "Hosted import or URL: " + file);
    }
  }
}
console.log("Distribution boundaries checked for", pkg.name);
