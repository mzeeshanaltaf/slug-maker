# End-to-end journeys

## An operator checks which release is running

1. Start the app fresh through the runtime contract.
2. `GET /health`: 200, `{"ok":true,…}`.
3. `GET /build-id`: the build id the factory set.
4. `GET /version`: 200 with the version from `package.json` (once S-1.1 is merged).

**What would make this fail:** a route that answers 404 or the wrong version, a broken
health check, or a build id that does not match the commit.
