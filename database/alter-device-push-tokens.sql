-- Device / browser push tokens for chat notifications (FCM + Web Push)
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'DevicePushTokens')
BEGIN
  CREATE TABLE dbo.DevicePushTokens (
    TokenId BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
    UserId INT NOT NULL,
    Platform VARCHAR(20) NOT NULL,
    Token NVARCHAR(512) NOT NULL,
    Endpoint NVARCHAR(MAX) NULL,
    P256dh NVARCHAR(255) NULL,
    Auth NVARCHAR(255) NULL,
    UpdatedAt DATETIME NOT NULL CONSTRAINT DF_DevicePushTokens_UpdatedAt DEFAULT (GETDATE()),
    CONSTRAINT UQ_DevicePushTokens_Token UNIQUE (Token)
  );
  CREATE INDEX IX_DevicePushTokens_UserId ON dbo.DevicePushTokens (UserId);
END
GO
