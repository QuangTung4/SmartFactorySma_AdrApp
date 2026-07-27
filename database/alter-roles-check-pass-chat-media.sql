/*
  Roles (worker/manager/checker/ceo) + CheckPass + chat direct/media.
  Apply on LIVE SmartFactoryDB, then sync factory.sql later.

  sqlcmd -S localhost -C -d SmartFactoryDB -U smartfactory_app -P "..." -i database/alter-roles-check-pass-chat-media.sql
*/
USE SmartFactoryDB;
GO

/* ========== Users.UserType ========== */
DECLARE @ckUserType sysname;
SELECT @ckUserType = cc.name
FROM sys.check_constraints cc
WHERE cc.parent_object_id = OBJECT_ID(N'dbo.Users')
  AND COL_NAME(cc.parent_object_id, cc.parent_column_id) = 'UserType';

IF @ckUserType IS NOT NULL
  EXEC(N'ALTER TABLE dbo.Users DROP CONSTRAINT [' + @ckUserType + N']');
GO

UPDATE dbo.Users SET UserType = 'ceo' WHERE UserType = 'admin';
UPDATE dbo.Users SET UserType = 'worker' WHERE UserType = 'tablet';
GO

IF NOT EXISTS (
  SELECT 1 FROM sys.check_constraints
  WHERE parent_object_id = OBJECT_ID(N'dbo.Users') AND name = N'CK_Users_UserType'
)
BEGIN
  ALTER TABLE dbo.Users WITH CHECK ADD CONSTRAINT CK_Users_UserType
    CHECK (UserType IN ('worker', 'manager', 'checker', 'ceo'));
END
GO

/* ========== DailyChecks.CheckPass ========== */
IF COL_LENGTH(N'dbo.DailyChecks', N'CheckPass') IS NULL
BEGIN
  ALTER TABLE dbo.DailyChecks ADD CheckPass varchar(20) NOT NULL
    CONSTRAINT DF_DailyChecks_CheckPass DEFAULT ('worker');
END
GO

UPDATE dbo.DailyChecks SET CheckPass = 'worker' WHERE CheckPass IS NULL OR LTRIM(RTRIM(CheckPass)) = '';
GO

IF EXISTS (SELECT 1 FROM sys.key_constraints WHERE name = N'UC_Machine_Date_Check' AND parent_object_id = OBJECT_ID(N'dbo.DailyChecks'))
  ALTER TABLE dbo.DailyChecks DROP CONSTRAINT UC_Machine_Date_Check;
GO

IF NOT EXISTS (SELECT 1 FROM sys.key_constraints WHERE name = N'UC_Machine_Date_Pass' AND parent_object_id = OBJECT_ID(N'dbo.DailyChecks'))
BEGIN
  ALTER TABLE dbo.DailyChecks ADD CONSTRAINT UC_Machine_Date_Pass UNIQUE (MachineId, CheckDate, CheckPass);
END
GO

IF NOT EXISTS (
  SELECT 1 FROM sys.check_constraints
  WHERE parent_object_id = OBJECT_ID(N'dbo.DailyChecks') AND name = N'CK_DailyChecks_CheckPass'
)
BEGIN
  ALTER TABLE dbo.DailyChecks WITH CHECK ADD CONSTRAINT CK_DailyChecks_CheckPass
    CHECK (CheckPass IN ('worker', 'checker'));
END
GO

/* ========== Conversations: kind + nullable IncidentId ========== */
IF COL_LENGTH(N'dbo.Conversations', N'ConversationKind') IS NULL
BEGIN
  ALTER TABLE dbo.Conversations ADD ConversationKind varchar(20) NOT NULL
    CONSTRAINT DF_Conversations_Kind DEFAULT ('incident');
END
GO

UPDATE dbo.Conversations SET ConversationKind = 'incident'
WHERE ConversationKind IS NULL OR LTRIM(RTRIM(ConversationKind)) = '';
GO

IF NOT EXISTS (
  SELECT 1 FROM sys.check_constraints
  WHERE parent_object_id = OBJECT_ID(N'dbo.Conversations') AND name = N'CK_Conversations_Kind'
)
BEGIN
  ALTER TABLE dbo.Conversations WITH CHECK ADD CONSTRAINT CK_Conversations_Kind
    CHECK (ConversationKind IN ('incident', 'direct'));
END
GO

/* Drop unique on IncidentId if present (name may vary) */
DECLARE @uqIncident sysname;
SELECT @uqIncident = kc.name
FROM sys.key_constraints kc
JOIN sys.index_columns ic ON ic.object_id = kc.parent_object_id AND ic.index_id = kc.unique_index_id
JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
WHERE kc.parent_object_id = OBJECT_ID(N'dbo.Conversations')
  AND kc.type = 'UQ'
  AND c.name = 'IncidentId'
GROUP BY kc.name
HAVING COUNT(*) = 1;

IF @uqIncident IS NOT NULL
  EXEC(N'ALTER TABLE dbo.Conversations DROP CONSTRAINT [' + @uqIncident + N']');
GO

/* Make IncidentId nullable for direct chats */
IF EXISTS (
  SELECT 1 FROM sys.columns
  WHERE object_id = OBJECT_ID(N'dbo.Conversations') AND name = 'IncidentId' AND is_nullable = 0
)
BEGIN
  ALTER TABLE dbo.Conversations ALTER COLUMN IncidentId bigint NULL;
END
GO

/* Filtered unique: one conversation per incident when incident-kind */
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO
IF NOT EXISTS (
  SELECT 1 FROM sys.indexes WHERE name = N'UQ_Conversations_IncidentId_NotNull' AND object_id = OBJECT_ID(N'dbo.Conversations')
)
BEGIN
  CREATE UNIQUE NONCLUSTERED INDEX UQ_Conversations_IncidentId_NotNull
    ON dbo.Conversations(IncidentId)
    WHERE IncidentId IS NOT NULL;
END
GO

/* ========== Messages: image + MediaUrl ========== */
IF COL_LENGTH(N'dbo.Messages', N'MediaUrl') IS NULL
BEGIN
  ALTER TABLE dbo.Messages ADD MediaUrl nvarchar(500) NULL;
END
GO

DECLARE @ckMsgType sysname;
SELECT @ckMsgType = cc.name
FROM sys.check_constraints cc
WHERE cc.parent_object_id = OBJECT_ID(N'dbo.Messages')
  AND COL_NAME(cc.parent_object_id, cc.parent_column_id) = 'MessageType';

IF @ckMsgType IS NOT NULL
  EXEC(N'ALTER TABLE dbo.Messages DROP CONSTRAINT [' + @ckMsgType + N']');
GO

IF NOT EXISTS (
  SELECT 1 FROM sys.check_constraints
  WHERE parent_object_id = OBJECT_ID(N'dbo.Messages') AND name = N'CK_Messages_MessageType'
)
BEGIN
  ALTER TABLE dbo.Messages WITH CHECK ADD CONSTRAINT CK_Messages_MessageType
    CHECK (MessageType IN ('text', 'image', 'system') OR MessageType IS NULL);
END
GO

PRINT 'alter-roles-check-pass-chat-media: OK';
GO
