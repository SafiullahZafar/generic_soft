-- AlterTable
ALTER TABLE `settings` ADD COLUMN `recipeMode` ENUM('EXACT', 'AVERAGE') NOT NULL DEFAULT 'EXACT';

-- AlterTable
ALTER TABLE `recipe_items` MODIFY `quantity` DECIMAL(18, 8) NOT NULL,
    ADD COLUMN `typedQuantity` DECIMAL(14, 4) NULL,
    ADD COLUMN `share` DECIMAL(6, 2) NOT NULL DEFAULT 1;

-- Every amount so far was typed by a person.
UPDATE `recipe_items` SET `typedQuantity` = `quantity`;

-- AlterTable
ALTER TABLE `material_entries` MODIFY `type` ENUM('BUY', 'WASTE', 'COUNT', 'SALE', 'RETURN', 'USED') NOT NULL,
    ADD COLUMN `periodStart` DATETIME(3) NULL,
    ADD COLUMN `periodUsed` DECIMAL(14, 4) NULL;

-- CreateTable
CREATE TABLE `material_uses` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `entryId` INTEGER NOT NULL,
    `productId` INTEGER NOT NULL,
    `sold` DECIMAL(14, 3) NOT NULL,
    `share` DECIMAL(6, 2) NOT NULL,

    INDEX `material_uses_productId_idx`(`productId`),
    UNIQUE INDEX `material_uses_entryId_productId_key`(`entryId`, `productId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `material_uses` ADD CONSTRAINT `material_uses_entryId_fkey` FOREIGN KEY (`entryId`) REFERENCES `material_entries`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `material_uses` ADD CONSTRAINT `material_uses_productId_fkey` FOREIGN KEY (`productId`) REFERENCES `products`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
