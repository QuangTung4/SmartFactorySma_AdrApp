-- Per-user last-read cursor for chat unread
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'ConversationReadState')
BEGIN
  CREATE TABLE dbo.ConversationReadState (
    UserId INT NOT NULL,
    ConversationId BIGINT NOT NULL,
    LastReadMessageId BIGINT NULL,
    LastReadAt DATETIME NOT NULL CONSTRAINT DF_ConversationReadState_LastReadAt DEFAULT (GETDATE()),
    CONSTRAINT PK_ConversationReadState PRIMARY KEY (UserId, ConversationId)
  );
  CREATE INDEX IX_ConversationReadState_ConversationId
    ON dbo.ConversationReadState (ConversationId);
END
GO
