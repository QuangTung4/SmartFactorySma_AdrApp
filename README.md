# SmartFactorySma_AdrApp

Hệ thống tin học hóa quản lý việc kiểm tra chất lượng thiết bị trước ca làm việc vận hành qua Android app.

App checklist đầu ca — Kotlin + Jetpack Compose, nối **SQL Server `SmartFactoryDB`** qua API Node.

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
2. Chọn Zone (`Zones`)
3. Dashboard máy (`Machines` + `DailyChecks` hôm nay)
4. Checklist → Gửi → ghi `DailyChecks` (NG thêm `TaskIncidents`)

## Tài khoản demo

| User | Zone mặc định |
|------|----------------|
| tablet1 / tablet2 / tablet9 | Xưởng A |
| tablet3 / tablet4 / tablet10 | Xưởng B |
| tablet5 | Xưởng C |
| tablet6 | Phòng kỹ thuật |
| tablet7 | Trạm điện |
| tablet8 | Kho vận |

`admin` bị từ chối trên app tablet.
