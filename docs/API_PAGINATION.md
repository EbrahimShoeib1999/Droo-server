# API Pagination & Filtering

Paginated endpoints accept query parameters:
- `page` (1-indexed, default `1`)
- `limit` (default `20` or `50`, capped at `100`)

Response shape inside `data`:
```json
{
  "items": [],
  "total": 42,
  "page": 1,
  "limit": 20
}
```
