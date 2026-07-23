# SmartFactory API (Node + SQL Server)

REST API nối Android tablet ↔ `SmartFactoryDB`.

## Chuẩn bị DB (một lần)

Script nằm trong [`../database/`](../database/) (copy từ `E:\ysData\db\factory.sql`).

```bat
sqlcmd -S localhost -C -E -i ..\database\factory.sql
sqlcmd -S localhost -C -E -i ..\database\create-app-login.sql
sqlcmd -S localhost -C -E -i ..\database\seed-demo.sql
```

```bat
cd E:\ysData\source\adr_Smart_factory\server
copy .env.example .env
npm install
npm run seed
```

## Chạy API

```bat
cd E:\ysData\source\adr_Smart_factory\server
npm start
```

Health: http://localhost:3001/api/health

## Endpoints tablet

| Method | Path | Mô tả |
|--------|------|--------|
| POST | `/api/auth/login` | Login Users |
| GET | `/api/zones` | Danh sách Zones |
| GET | `/api/shifts/current` | Ca hiện tại + cửa sổ gửi |
| GET | `/api/zones/:id/machines` | Machines + DailyChecks hôm nay |
| POST | `/api/checks` | Ghi DailyChecks (+ TaskIncidents nếu NG) |

## Android

`BuildConfig.API_BASE_URL` mặc định `http://10.0.2.2:3001/` (emulator).
Máy thật: đổi thành `http://<IP-LAN-PC>:3001/`.
