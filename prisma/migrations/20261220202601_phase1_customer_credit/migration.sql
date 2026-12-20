-- AlterTable
ALTER TABLE `orders` ADD COLUMN `customerId` VARCHAR(191) NULL,
    ADD COLUMN `paidAmount` DECIMAL(10, 2) NOT NULL DEFAULT 0,
    ADD COLUMN `source` VARCHAR(16) NOT NULL DEFAULT 'pos',
    MODIFY `paymentMethod` ENUM('CASH', 'CARD', 'CREDIT', 'BANK_TRANSFER', 'OTHER') NOT NULL;

-- AlterTable
ALTER TABLE `products` ADD COLUMN `trackStock` BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE `expenses` ADD COLUMN `source` VARCHAR(16) NOT NULL DEFAULT 'pos';

-- CreateTable
CREATE TABLE `customers` (
    `id` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `phone` VARCHAR(191) NULL,
    `archived` BOOLEAN NOT NULL DEFAULT false,
    `source` VARCHAR(16) NOT NULL DEFAULT 'pos',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `customers_name_archived_idx`(`name`, `archived`),
    INDEX `customers_phone_archived_idx`(`phone`, `archived`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `customer_aliases` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `customerId` VARCHAR(191) NOT NULL,
    `alias` VARCHAR(160) NOT NULL,
    `normalizedAlias` VARCHAR(160) NOT NULL,

    INDEX `customer_aliases_normalizedAlias_idx`(`normalizedAlias`),
    UNIQUE INDEX `customer_aliases_customerId_normalizedAlias_key`(`customerId`, `normalizedAlias`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `product_aliases` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `productId` INTEGER NOT NULL,
    `alias` VARCHAR(160) NOT NULL,
    `normalizedAlias` VARCHAR(160) NOT NULL,

    INDEX `product_aliases_normalizedAlias_idx`(`normalizedAlias`),
    UNIQUE INDEX `product_aliases_productId_normalizedAlias_key`(`productId`, `normalizedAlias`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `expense_category_aliases` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `categoryId` INTEGER NOT NULL,
    `alias` VARCHAR(160) NOT NULL,
    `normalizedAlias` VARCHAR(160) NOT NULL,

    INDEX `expense_category_aliases_normalizedAlias_idx`(`normalizedAlias`),
    UNIQUE INDEX `expense_category_aliases_categoryId_normalizedAlias_key`(`categoryId`, `normalizedAlias`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `customer_payments` (
    `id` VARCHAR(191) NOT NULL,
    `customerId` VARCHAR(191) NOT NULL,
    `amount` DECIMAL(10, 2) NOT NULL,
    `method` ENUM('CASH', 'CARD', 'BANK_TRANSFER', 'OTHER') NOT NULL,
    `note` VARCHAR(500) NULL,
    `createdById` VARCHAR(191) NOT NULL,
    `source` VARCHAR(16) NOT NULL DEFAULT 'pos',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `customer_payments_customerId_createdAt_idx`(`customerId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ledger_entries` (
    `id` VARCHAR(191) NOT NULL,
    `customerId` VARCHAR(191) NOT NULL,
    `type` ENUM('OPENING', 'CREDIT_SALE', 'PAYMENT', 'REFUND', 'ADJUSTMENT', 'VOID') NOT NULL,
    `amount` DECIMAL(10, 2) NOT NULL,
    `orderId` VARCHAR(191) NULL,
    `paymentId` VARCHAR(191) NULL,
    `source` VARCHAR(16) NOT NULL DEFAULT 'pos',
    `createdById` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `ledger_entries_paymentId_key`(`paymentId`),
    INDEX `ledger_entries_customerId_createdAt_idx`(`customerId`, `createdAt`),
    INDEX `ledger_entries_orderId_idx`(`orderId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `orders_customerId_createdAt_idx` ON `orders`(`customerId`, `createdAt`);

-- AddForeignKey
ALTER TABLE `customer_aliases` ADD CONSTRAINT `customer_aliases_customerId_fkey` FOREIGN KEY (`customerId`) REFERENCES `customers`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `product_aliases` ADD CONSTRAINT `product_aliases_productId_fkey` FOREIGN KEY (`productId`) REFERENCES `products`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `orders` ADD CONSTRAINT `orders_customerId_fkey` FOREIGN KEY (`customerId`) REFERENCES `customers`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `expense_category_aliases` ADD CONSTRAINT `expense_category_aliases_categoryId_fkey` FOREIGN KEY (`categoryId`) REFERENCES `expense_categories`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `customer_payments` ADD CONSTRAINT `customer_payments_customerId_fkey` FOREIGN KEY (`customerId`) REFERENCES `customers`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `customer_payments` ADD CONSTRAINT `customer_payments_createdById_fkey` FOREIGN KEY (`createdById`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ledger_entries` ADD CONSTRAINT `ledger_entries_customerId_fkey` FOREIGN KEY (`customerId`) REFERENCES `customers`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ledger_entries` ADD CONSTRAINT `ledger_entries_orderId_fkey` FOREIGN KEY (`orderId`) REFERENCES `orders`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ledger_entries` ADD CONSTRAINT `ledger_entries_paymentId_fkey` FOREIGN KEY (`paymentId`) REFERENCES `customer_payments`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ledger_entries` ADD CONSTRAINT `ledger_entries_createdById_fkey` FOREIGN KEY (`createdById`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

UPDATE `orders` SET `source` = 'pos';
UPDATE `orders` SET `paidAmount` = `total` WHERE `paymentMethod` IN ('CASH', 'CARD');
INSERT INTO `expense_categories` (`name`, `isSystem`, `createdAt`, `updatedAt`)
SELECT 'General', true, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)
WHERE NOT EXISTS (SELECT 1 FROM `expense_categories` WHERE `name` = 'General');
