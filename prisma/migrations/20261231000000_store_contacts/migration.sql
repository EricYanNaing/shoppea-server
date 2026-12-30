CREATE TABLE `StoreContact` (
  `id` VARCHAR(191) NOT NULL,
  `storeId` VARCHAR(191) NOT NULL,
  `platform` ENUM('FACEBOOK','MESSENGER','TELEGRAM','LINE','WHATSAPP','INSTAGRAM') NOT NULL,
  `url` VARCHAR(320) NOT NULL,
  `isPrimary` BOOLEAN NOT NULL DEFAULT false,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `StoreContact_storeId_url_key` (`storeId`, `url`),
  CONSTRAINT `StoreContact_storeId_fkey` FOREIGN KEY (`storeId`) REFERENCES `Store`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
