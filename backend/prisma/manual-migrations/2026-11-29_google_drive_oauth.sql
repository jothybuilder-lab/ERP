-- Stage 1: Google Drive OAuth connection & single-use OAuth state storage.
-- Additive and idempotent: safe to run against existing Neon databases without touching existing tables or data.

CREATE TABLE IF NOT EXISTS "GoogleDriveConnection" (
  "id"                    TEXT         NOT NULL,
  "singletonKey"          TEXT         NOT NULL DEFAULT 'PRIMARY',
  "googleEmail"           TEXT         NOT NULL,
  "googleUserName"        TEXT,
  "encryptedRefreshToken" TEXT         NOT NULL,
  "scope"                 TEXT         NOT NULL,
  "status"                TEXT         NOT NULL DEFAULT 'CONNECTED',
  "connectedByUserId"     TEXT,
  "connectedAt"           TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastTokenRefreshAt"    TIMESTAMP(3),
  "lastTokenError"        TEXT,
  "rootFolderId"          TEXT,
  "rootFolderName"        TEXT,
  "folderAccessStatus"    TEXT         NOT NULL DEFAULT 'UNVERIFIED',
  "rootFolderVerifiedAt"  TIMESTAMP(3),
  "rootFolderError"       TEXT,
  "createdAt"             TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"             TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "GoogleDriveConnection_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "GoogleDriveConnection_singletonKey_key" ON "GoogleDriveConnection"("singletonKey");
CREATE INDEX IF NOT EXISTS "GoogleDriveConnection_googleEmail_idx" ON "GoogleDriveConnection"("googleEmail");
CREATE INDEX IF NOT EXISTS "GoogleDriveConnection_status_idx" ON "GoogleDriveConnection"("status");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'GoogleDriveConnection_connectedByUserId_fkey'
  ) THEN
    ALTER TABLE "GoogleDriveConnection"
      ADD CONSTRAINT "GoogleDriveConnection_connectedByUserId_fkey"
      FOREIGN KEY ("connectedByUserId") REFERENCES "User"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "GoogleOAuthState" (
  "id"                TEXT         NOT NULL,
  "stateHash"         TEXT         NOT NULL,
  "initiatedByUserId" TEXT         NOT NULL,
  "returnOrigin"      TEXT,
  "expiresAt"         TIMESTAMP(3) NOT NULL,
  "consumedAt"        TIMESTAMP(3),
  "createdAt"         TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "GoogleOAuthState_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "GoogleOAuthState_stateHash_key" ON "GoogleOAuthState"("stateHash");
CREATE INDEX IF NOT EXISTS "GoogleOAuthState_expiresAt_idx" ON "GoogleOAuthState"("expiresAt");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'GoogleOAuthState_initiatedByUserId_fkey'
  ) THEN
    ALTER TABLE "GoogleOAuthState"
      ADD CONSTRAINT "GoogleOAuthState_initiatedByUserId_fkey"
      FOREIGN KEY ("initiatedByUserId") REFERENCES "User"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
