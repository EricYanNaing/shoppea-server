ALTER TABLE `User` ADD COLUMN `delivery` JSON NULL, ADD COLUMN `cartVersion` INTEGER NOT NULL DEFAULT 0;

CREATE TABLE `CartItem` (
  `customerId` VARCHAR(191) NOT NULL,
  `variantId` VARCHAR(191) NOT NULL,
  `quantity` INTEGER NOT NULL,
  `selected` BOOLEAN NOT NULL,
  `position` INTEGER NOT NULL,
  PRIMARY KEY (`customerId`, `variantId`),
  INDEX `CartItem_variantId_idx` (`variantId`),
  CONSTRAINT `CartItem_customerId_fkey` FOREIGN KEY (`customerId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `CartItem_variantId_fkey` FOREIGN KEY (`variantId`) REFERENCES `ProductVariant`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
