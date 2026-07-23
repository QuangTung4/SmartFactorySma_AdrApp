# SmartFactorySma_AdrApp

Hệ thống tin học hóa quản lý việc kiểm tra chất lượng thiết bị trước ca làm việc vận hành qua Android app.

App checklist đầu ca — Kotlin + Jetpack Compose, nối **SQL Server `SmartFactoryDB`** qua API Node.

Domain ngôn ngữ dùng chung (Web ↔ Android): [`CONTEXT.md`](CONTEXT.md) · Ưu tiên tiếp theo: [`docs/NEXT-PRIORITIES.md`](docs/NEXT-PRIORITIES.md)

## Kiến trúc

```
Android App  →  http://10.0.2.2:3001  →  Node API  →  SQL Server SmartFactoryDB
```

## Chạy (thứ tự)

### 1) API + SQL

```bat
cd server
npm install
npm start
```

Chi tiết seed/login DB: [`server/README.md`](server/README.md) · schema: [`database/`](database/)

Health: http://localhost:3001/api/health

### 2) Android

Android Studio → Sync → Run (emulator).

`API_BASE_URL` mặc định: `http://10.0.2.2:3001/`  
Máy thật: đổi IP LAN PC trong `app/build.gradle.kts`.

```bat
.\gradlew.bat assembleDebug
```

## Luồng

1. Login `tablet1`…`tablet10` / `123456` (bảng `Users`)
2. Chọn bộ phận (`Zones` — BP1…BP6 / Bộ phận 1…6)
3. Dashboard thiết bị (`Machines` TB1…TB12 + `DailyChecks` hôm nay)
4. Checklist → Gửi → ghi `DailyChecks` (NG thêm `TaskIncidents` + Conversation)
5. Chat sự cố (cùng thread với Web): Dashboard → **Chat sự cố**, hoặc tap máy **NG**, hoặc tự mở sau khi gửi NG
6. Dịch tin nhắn VI/EN/KO trên từng bubble (cùng API + cache `MessageTranslations` với Web)

## Tài khoản demo

| User | Bộ phận mặc định (DB) |
|------|------------------------|
| tablet1 / tablet2 / tablet9 | BP1 · Bộ phận 1 |
| tablet3 / tablet4 / tablet10 | BP2 · Bộ phận 2 |
| tablet5 | BP3 · Bộ phận 3 |
| tablet6 | BP4 · Bộ phận 4 |
| tablet7 | BP5 · Bộ phận 5 |
| tablet8 | BP6 · Bộ phận 6 |

`admin` bị từ chối trên app tablet (chỉ dùng Web Quản lý).

Nhãn trạng thái kiểm tra đồng bộ Web: **OK** / **NG** / **Chưa kiểm** / **Quá hạn** (MISSING).
