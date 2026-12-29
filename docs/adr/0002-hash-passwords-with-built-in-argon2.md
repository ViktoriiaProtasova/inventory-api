# Hash passwords with the built-in argon2id

Passwords are hashed with argon2id through `crypto.argon2()` from `node:crypto`, not through an npm package. This adds no dependency and no native module to install, and the asynchronous version does not block the server while it computes a hash.

The function was added in Node 24.7.0 as `Stability: 1.2 - Release candidate`, which Node counts as experimental: breaking changes are not expected but are allowed. Node documents it as stable from 24.19.0, so the project requires Node 24.19 or later and does not depend on the experimental version.

## Considered options

- **`argon2` npm package**: encodes, parses and verifies hashes itself, but adds a native dependency for something Node already provides.

## Consequences

- `node:crypto` returns only raw bytes. The project itself generates the salt, stores the parameters and salt with each hash, and compares hashes with `timingSafeEqual`.
- Because the parameters are stored with each hash, they can be raised later without breaking existing passwords.
