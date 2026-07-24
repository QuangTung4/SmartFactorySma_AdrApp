# Next priorities — Web ↔ Android linkage

Chosen after locking the shared domain in [`../CONTEXT.md`](../CONTEXT.md). Order is intentional: close the Check & Chat loop first, then harden the shared platform.

## 1. Android incident chat (P0) — DONE (REST sync)

TabletUsers read/reply in the Conversation created on NG; same Messages table as WebManager.

- `GET/POST /api/tablet/incidents…` + list by Zone
- Android: Incident list + Chat screen, poll 4s, lock when resolved
- Entry: Dashboard «Chat sự cố», tap NG card, auto-open after NG submit
- `Messages.SourceLang` on send (Web locale / Android `uiLocale`) — both clients

## 2a. Socket.IO typing indicator (P0) — DONE (Web + Android)

Cùng Express `:3001`, path `/socket.io`, room `incident:{id}`.

- Events: `join` / `leave` / `typing:start` / `typing:stop` → broadcast `typing`
- Web: [`SmartFactory/src/lib/socket.ts`](../../SmartFactory/src/lib/socket.ts) + ChatBubbleDock
- Android: `data/SocketClient.kt` + IncidentChatScreen
- Server: `server/src/typing-socket.js`

## 2b. Real-time chat message push (P0) — DONE

Emit sau POST message/resolve; Web + Android join khi mở chat / zone / managers; bỏ poll khi socket connected.

- Server: `chat-socket.js` — `message:new`, `conversation:updated`, `incident:resolved`
- Web: ChatBubbleDock + heads-up banner + Web Push (`sw-push.js`)
- Android: ChatBubbleDock overlay + NotificationCompat + device token register

## 2c. OS push tokens (P1) — DONE (optional env)

- Table `DevicePushTokens`, `POST /api/push/register`, `GET /api/push/vapid-public-key`
- FCM when `FCM_SERVER_KEY` set; Web Push when VAPID keys set

## 3. API auth hardening (P1)

Manager routes are currently reachable without a session token.

- Issue token/session on `POST /api/auth/login`.
- Require Admin for `/api/manager/*`; TabletUser for check/zone routes.
- Keep LAN deployment simple (no public OAuth required).

## 4. Checklist as master data (P2)

Move `MockData.sampleChecklist` into DB (or versioned API) so Web and Android share one question set and audit OK/NG rationale later.

## 5. Hygiene (P2, can parallel)

- Align README zone names with seed **BP1–BP10** (5 tablet / 50 máy).
- Confirm night `CheckDate` rules match Web `shift-window` and API finalize logic.
- Prefer real translation provider + glossary over demo MyMemory where cost allows.

## Explicit non-goals for now

- Peer-to-peer sync between Web and Android (both stay API → `SmartFactoryDB`).
- Free self-registration of Users.
- Re-mounting `SmartFactory/src/tablet/` web routes (prototype remains reference only).
