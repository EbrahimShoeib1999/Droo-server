# Communication & Realtime Integration Contract

## WebSocket (`/api/v1/ws`)
Connect with JWT access token via query param `?token=<accessToken>` or `Authorization: Bearer <accessToken>`.

### Server -> Client Events
- `ws:connected`: `{ userId, companyId }`
- `chat:message`: persisted `ChatMessage` object
- `chat:message_edited`: updated `ChatMessage` object
- `chat:message_deleted`: `{ id, conversationId }`
- `chat:read`: `{ conversationId, userId, lastReadAt }`
- `chat:typing`: `{ conversationId, userId }`
- `presence:update`: `{ userId, companyId, status, lastSeenAt }`
- `notification:new`: persisted `AppNotification` object

### Client -> Server Events
```json
{ "event": "chat:typing", "data": { "conversationId": "..." } }
```

## Example: Send Chat Message
`POST /api/v1/chat/conversations/:id/messages`
```json
{
  "body": "Hello @Ahmed, please review.",
  "messageType": "text",
  "mentionedUserIds": ["user-id-2"]
}
```
