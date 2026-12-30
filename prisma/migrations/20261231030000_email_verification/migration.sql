ALTER TABLE `User` ADD COLUMN `emailVerifiedAt` DATETIME(3) NULL;

CREATE TABLE `EmailVerification` (
  `key` CHAR(64) NOT NULL,
  `digest` CHAR(64) NOT NULL,
  `attempts` INTEGER NOT NULL DEFAULT 0,
  `sentAt` DATETIME(3) NOT NULL,
  `expiresAt` DATETIME(3) NOT NULL,
  INDEX `EmailVerification_expiresAt_idx`(`expiresAt`),
  PRIMARY KEY (`key`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
