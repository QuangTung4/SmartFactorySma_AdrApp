# SmartFactory API (Node + SQL Server)

REST API + Socket.IO typing — nối Android tablet và Web Manager ↔ `SmartFactoryDB`.

## Chuẩn bị DB (một lần)

Script nằm trong [`../database/`](../database/).

```bat
sqlcmd -S localhost -C -E -i ..\database\factory.sql
sqlcmd -S localhost -C -E -i ..\database\create-app-login.sql
sqlcmd -S localhost -C -E -i ..\database\seed-demo.sql
sqlcmd -S localhost -C -E -i ..\database\alter-messages-sourcelang.sql
```

```bat
cd D:\YSData\Source\SmartFactorySma_AdrApp\server
copy .env.example .env
npm install
npm run seed
```

## Chạy API

```bat
cd D:\YSData\Source\SmartFactorySma_AdrApp\server
npm start
```

Health: http://localhost:3001/api/health  
Socket.IO: path `/socket.io` (typing rooms)

## Endpoints tablet

| Method | Path | Mô tả |
|--------|------|--------|
| POST | `/api/auth/login` | Login Users |
| GET | `/api/zones` | Danh sách Zones |
| GET | `/api/shifts/current` | Ca hiện tại + cửa sổ gửi |
| GET | `/api/zones/:id/machines` | Machines + DailyChecks hôm nay |
| POST | `/api/checks` | Ghi DailyChecks (+ TaskIncidents nếu NG) |
| GET | `/api/tablet/incidents` | Sự cố theo zone |
| GET | `/api/tablet/incidents/:id/messages` | Chat history (+ `sourceLang`) |
| POST | `/api/tablet/incidents/:id/messages` | Gửi tin `{ text, userId, sourceLang? }` |
| POST | `/api/manager/messages/:id/translate` | Dịch vi/en/ko (dùng chung Web) |

## Socket.IO typing

Room: `incident:{incidentId}`

| Direction | Event | Payload |
|-----------|-------|---------|
| Client → | `join` / `leave` | `{ incidentId, userId, username, userType }` |
| Client → | `typing:start` / `typing:stop` | same |
| Server → | `typing` | `{ incidentId, userId, username, userType, isTyping }` |

## Android

`BuildConfig.API_BASE_URL` mặc định `http://10.0.2.2:3001/` (emulator).  
Máy thật: đổi thành `http://<IP-LAN-PC>:3001/`.
