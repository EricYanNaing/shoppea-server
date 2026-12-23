CREATE TABLE `Product` (
  `id` VARCHAR(191) NOT NULL,
  `storeId` VARCHAR(191) NOT NULL,
  `name` VARCHAR(191) NOT NULL,
  `slug` VARCHAR(191) NOT NULL,
  `description` TEXT NULL,
  `priceMinor` INTEGER NOT NULL,
  `currency` CHAR(3) NOT NULL,
  `mainImageUrl` TEXT NOT NULL,
  `galleryImageUrls` JSON NOT NULL,
  `discountPercent` INTEGER NULL,
  `saleStartsAt` DATETIME(3) NULL,
  `saleEndsAt` DATETIME(3) NULL,
  `status` ENUM('PENDING_REVIEW', 'ACTIVE', 'SUSPENDED', 'ARCHIVED') NOT NULL DEFAULT 'PENDING_REVIEW',
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  UNIQUE INDEX `Product_storeId_slug_key`(`storeId`, `slug`),
  INDEX `Product_storeId_status_createdAt_id_idx`(`storeId`, `status`, `createdAt`, `id`),
  INDEX `Product_status_createdAt_id_idx`(`status`, `createdAt`, `id`),
  PRIMARY KEY (`id`),
  CONSTRAINT `Product_storeId_fkey` FOREIGN KEY (`storeId`) REFERENCES `Store`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `ProductCategory` (
  `id` VARCHAR(191) NOT NULL,
  `name` VARCHAR(191) NOT NULL,
  `slug` VARCHAR(191) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  UNIQUE INDEX `ProductCategory_name_key`(`name`),
  UNIQUE INDEX `ProductCategory_slug_key`(`slug`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `_ProductToProductCategory` (
  `A` VARCHAR(191) NOT NULL,
  `B` VARCHAR(191) NOT NULL,
  UNIQUE INDEX `_ProductToProductCategory_AB_unique`(`A`, `B`),
  INDEX `_ProductToProductCategory_B_index`(`B`),
  CONSTRAINT `_ProductToProductCategory_A_fkey` FOREIGN KEY (`A`) REFERENCES `Product`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `_ProductToProductCategory_B_fkey` FOREIGN KEY (`B`) REFERENCES `ProductCategory`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `ProductVariant` (
  `id` VARCHAR(191) NOT NULL,
  `productId` VARCHAR(191) NOT NULL,
  `label` VARCHAR(191) NOT NULL,
  `options` JSON NOT NULL,
  `sku` VARCHAR(191) NULL,
  `priceMinor` INTEGER NULL,
  `imageUrl` TEXT NULL,
  `isActive` BOOLEAN NOT NULL DEFAULT true,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  UNIQUE INDEX `ProductVariant_productId_sku_key`(`productId`, `sku`),
  INDEX `ProductVariant_productId_idx`(`productId`),
  PRIMARY KEY (`id`),
  CONSTRAINT `ProductVariant_productId_fkey` FOREIGN KEY (`productId`) REFERENCES `Product`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `Inventory` (
  `id` VARCHAR(191) NOT NULL,
  `variantId` VARCHAR(191) NOT NULL,
  `quantityOnHand` INTEGER NOT NULL DEFAULT 0,
  `reservedQuantity` INTEGER NOT NULL DEFAULT 0,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  UNIQUE INDEX `Inventory_variantId_key`(`variantId`),
  PRIMARY KEY (`id`),
  CONSTRAINT `Inventory_variantId_fkey` FOREIGN KEY (`variantId`) REFERENCES `ProductVariant`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `StockMovement` (
  `id` VARCHAR(191) NOT NULL,
  `inventoryId` VARCHAR(191) NOT NULL,
  `actorId` VARCHAR(191) NOT NULL,
  `type` ENUM('OPENING', 'RECEIPT', 'ADJUSTMENT', 'SALE', 'RETURN') NOT NULL,
  `quantityDelta` INTEGER NOT NULL,
  `reason` VARCHAR(500) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `StockMovement_inventoryId_createdAt_id_idx`(`inventoryId`, `createdAt`, `id`),
  INDEX `StockMovement_actorId_createdAt_idx`(`actorId`, `createdAt`),
  PRIMARY KEY (`id`),
  CONSTRAINT `StockMovement_inventoryId_fkey` FOREIGN KEY (`inventoryId`) REFERENCES `Inventory`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `StockMovement_actorId_fkey` FOREIGN KEY (`actorId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
