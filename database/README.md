# Database — SmartFactoryDB

Nguồn schema copy từ `E:\ysData\db\factory.sql`.

| File | Mục đích |
|------|----------|
| [`factory.sql`](factory.sql) | Tạo DB SQL Server **`SmartFactoryDB`** + bảng |
| [`create-app-login.sql`](create-app-login.sql) | Login `smartfactory_app` cho API |
| [`seed-demo.sql`](seed-demo.sql) | Seed Zones / Machines / Shifts |

## Cài đặt (SSMS hoặc sqlcmd)

```bat
sqlcmd -S localhost -C -E -i database\factory.sql
sqlcmd -S localhost -C -E -i database\create-app-login.sql
sqlcmd -S localhost -C -E -i database\seed-demo.sql
```

Sau đó seed users (bcrypt):

```bat
cd server
npm run seed
```

API đọc DB qua biến `DB_*` trong `server/.env` (không đọc file `.sql` lúc runtime).
