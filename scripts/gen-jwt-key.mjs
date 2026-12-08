#!/usr/bin/env node
// Makes an ES256 (EC P-256) signing key for mm-auth's session tokens and prints it as a
// private JWK, ready to import in Supabase (Settings → JWT Keys → standby key → import)
// and to set as the MM_JWT_PRIVATE_JWK secret for mm-auth and scan-receipt.
// See the "MOVING OFF THE LEGACY JWT SECRET" steps in supabase/functions/mm-auth/index.ts.
//
//   node scripts/gen-jwt-key.mjs
//
// The output is a PRIVATE key: paste it into those two places only, never into the repo.
const { privateKey } = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
const { kty, crv, x, y, d } = await crypto.subtle.exportKey("jwk", privateKey);
console.log(JSON.stringify({ kty, crv, x, y, d, kid: crypto.randomUUID(), alg: "ES256", use: "sig" }));
