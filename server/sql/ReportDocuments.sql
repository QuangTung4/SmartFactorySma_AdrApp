-- Create ReportDocuments for PDF library (Manager/CEO web + Checker tablet).
-- App login (smartfactory_app) typically cannot CREATE TABLE — run once with admin/sa or Windows auth.

IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'ReportDocuments')
BEGIN
  CREATE TABLE dbo.ReportDocuments (
    DocumentId BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_ReportDocuments PRIMARY KEY,
    FileName NVARCHAR(260) NOT NULL,
    StoragePath NVARCHAR(500) NOT NULL,
    ContentType NVARCHAR(100) NOT NULL CONSTRAINT DF_ReportDocuments_ContentType DEFAULT ('application/pdf'),
    ByteSize INT NOT NULL CONSTRAINT DF_ReportDocuments_ByteSize DEFAULT (0),
    Checksum VARCHAR(64) NULL,
    OwnerUserId INT NOT NULL,
    Direction VARCHAR(20) NOT NULL,
    FromUserId INT NULL,
    ToUserId INT NULL,
    FromUserType VARCHAR(20) NULL,
    ToUserType VARCHAR(20) NULL,
    PeriodKind VARCHAR(20) NULL,
    PeriodLabel NVARCHAR(100) NULL,
    DateFrom DATE NULL,
    DateTo DATE NULL,
    ShiftCode VARCHAR(20) NULL,
    ZoneCodes NVARCHAR(200) NULL,
    Source VARCHAR(40) NOT NULL CONSTRAINT DF_ReportDocuments_Source DEFAULT ('manager_report'),
    CreatedAt DATETIME NOT NULL CONSTRAINT DF_ReportDocuments_CreatedAt DEFAULT (GETDATE())
  );
  CREATE INDEX IX_ReportDocuments_Owner ON dbo.ReportDocuments (OwnerUserId, CreatedAt DESC);
END
GO

IF EXISTS (SELECT 1 FROM sys.database_principals WHERE name = N'smartfactory_app')
BEGIN
  GRANT SELECT, INSERT, UPDATE, DELETE ON dbo.ReportDocuments TO smartfactory_app;
END
GO
