-- AlterTable
ALTER TABLE `products` ADD COLUMN `madeToOrder` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `recipeYield` DECIMAL(12, 3) NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE `order_items` ADD COLUMN `madeToOrder` BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE `stock_movements` ADD COLUMN `unitCost` DECIMAL(10, 2) NULL;

-- AlterTable
ALTER TABLE `settings` ADD COLUMN `businessType` ENUM('MART', 'KITCHEN') NOT NULL DEFAULT 'MART';

-- CreateTable
CREATE TABLE `materials` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `shopId` VARCHAR(40) NOT NULL DEFAULT 'main',
    `name` VARCHAR(160) NOT NULL,
    `unit` ENUM('KG', 'PIECE', 'LITER') NOT NULL DEFAULT 'KG',
    `stock` DECIMAL(14, 4) NOT NULL DEFAULT 0,
    `reorderLevel` DECIMAL(14, 4) NOT NULL DEFAULT 0,
    `averageCost` DECIMAL(14, 4) NOT NULL DEFAULT 0,
    `lastCost` DECIMAL(14, 4) NULL,
    `previousCost` DECIMAL(14, 4) NULL,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `materials_shopId_isActive_idx`(`shopId`, `isActive`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `material_entries` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `shopId` VARCHAR(40) NOT NULL DEFAULT 'main',
    `materialId` INTEGER NOT NULL,
    `type` ENUM('BUY', 'WASTE', 'COUNT', 'SALE', 'RETURN') NOT NULL,
    `quantity` DECIMAL(14, 4) NOT NULL,
    `unitCost` DECIMAL(14, 4) NOT NULL,
    `total` DECIMAL(12, 2) NULL,
    `note` VARCHAR(300) NULL,
    `date` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `orderId` VARCHAR(191) NULL,
    `userId` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `material_entries_materialId_type_date_idx`(`materialId`, `type`, `date`),
    INDEX `material_entries_shopId_type_date_idx`(`shopId`, `type`, `date`),
    INDEX `material_entries_orderId_idx`(`orderId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `recipe_items` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `productId` INTEGER NOT NULL,
    `materialId` INTEGER NOT NULL,
    `quantity` DECIMAL(14, 4) NOT NULL,

    INDEX `recipe_items_materialId_idx`(`materialId`),
    UNIQUE INDEX `recipe_items_productId_materialId_key`(`productId`, `materialId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `product_photos` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `productId` INTEGER NOT NULL,
    `data` MEDIUMTEXT NOT NULL,

    UNIQUE INDEX `product_photos_productId_key`(`productId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `material_entries` ADD CONSTRAINT `material_entries_materialId_fkey` FOREIGN KEY (`materialId`) REFERENCES `materials`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `recipe_items` ADD CONSTRAINT `recipe_items_productId_fkey` FOREIGN KEY (`productId`) REFERENCES `products`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `recipe_items` ADD CONSTRAINT `recipe_items_materialId_fkey` FOREIGN KEY (`materialId`) REFERENCES `materials`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `product_photos` ADD CONSTRAINT `product_photos_productId_fkey` FOREIGN KEY (`productId`) REFERENCES `products`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

