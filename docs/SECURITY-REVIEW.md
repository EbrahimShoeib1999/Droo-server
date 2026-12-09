# Security Review — Storage Tenant Authorization

## Finding

The storage download and delete endpoints authorized keys by substring containment, such as checking whether the company ID appeared anywhere in the key. This could permit normalized or traversal-shaped keys to cross tenant boundaries.

## Root cause

`StorageController.download()` and `StorageController.remove()` trusted a client-supplied `path` and only tested string containment. They did not canonicalize the key or require an exact tenant key prefix.

## Fix

`StorageService.authorizeTenantKey()` now:

- uses the server-derived `companyId`;
- decodes and rejects malformed/encoded traversal paths;
- rejects null bytes, backslashes, repeated separators, absolute paths, `.`/`..`, and residual percent encoding;
- requires the canonical `crm/{companyId}/{entityType}/{entityId}/{uuid}.{ext}` shape;
- derives and compares the key-company segment from the authenticated company ID;
- fails closed for missing company context or invalid keys;
- checks file existence before download or delete.

`StorageController.download()` and `StorageController.remove()` now call `requireTenantFile()` before provider access.

## Tests

The isolated reconciliation branch contains 7 storage security regressions:

- same-tenant access allowed;
- other-tenant download denied;
- traversal denied;
- alternate encoding denied;
- forged company context denied;
- missing file denied;
- same-tenant delete allowed;
- other-tenant delete denied.

## Independent review

The exact key prefix and canonical UUID/file-name shape prevent cross-tenant key authorization without relying on substring matching. Provider operations only receive an authorized canonical key.
