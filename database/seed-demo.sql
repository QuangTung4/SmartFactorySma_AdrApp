/*
  Seed demo SmartFactoryDB — 10 BP / 50 TB / 5 tablet active
  Khuyến nghị: npm run seed  (Node, Unicode + assignments đầy đủ)

  sqlcmd -S localhost -C -d SmartFactoryDB -E -i database/seed-demo.sql
*/
USE SmartFactoryDB;
GO
SET NOCOUNT ON;
PRINT N'Dùng npm run seed trong server/ để seed đầy đủ (zones/machines/users/assignments).';
GO
