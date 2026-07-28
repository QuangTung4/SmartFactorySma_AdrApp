# Chat ACL & matrix

Allowed pairs (bidirectional): **W↔M**, **C↔CEO**, **M↔CEO**.

Not allowed: W↔CEO, W↔C, C↔M.

## Conversation kinds

- `incident` — opened by NG check; participants = shop user + zone managers (worker-pass) or CEOs (checker-pass).
- `direct` — M↔CEO DM via `POST /api/chat/direct` (`IncidentId` NULL).

Schema changes live in `alter-roles-check-pass-chat-media.sql` (ConversationKind, nullable IncidentId, MediaUrl, image MessageType).

## API scope

| Role | Incident list | Write incident | Direct |
|------|---------------|----------------|--------|
| Manager | worker-pass + assigned zone | same + join as participant | with CEO |
| CEO | all incidents (read); write checker-pass only | checker-pass | with manager |

Socket fanout: `user:{id}` + `conversation:{id}` (+ incident/zone rooms). Clients should `join:user` after connect.
