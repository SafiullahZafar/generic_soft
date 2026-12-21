-- AlterTable
ALTER TABLE `customers` ADD COLUMN `openingBalance` DECIMAL(10, 2) NOT NULL DEFAULT 0,
    ADD COLUMN `voiceDraftId` CHAR(36) NULL;

-- AlterTable
ALTER TABLE `products` ADD COLUMN `isSystem` BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE `orders` ADD COLUMN `voiceDraftId` CHAR(36) NULL,
    MODIFY `status` ENUM('COMPLETED', 'REFUNDED', 'VOIDED') NOT NULL DEFAULT 'COMPLETED';

-- AlterTable
ALTER TABLE `stock_movements` ADD COLUMN `source` VARCHAR(16) NOT NULL DEFAULT 'pos',
    ADD COLUMN `voiceDraftId` CHAR(36) NULL;

-- AlterTable
ALTER TABLE `customer_payments` ADD COLUMN `voiceDraftId` CHAR(36) NULL,
    ADD COLUMN `voidedAt` DATETIME(3) NULL,
    ADD COLUMN `voidedById` VARCHAR(191) NULL;

-- AlterTable
ALTER TABLE `ledger_entries` ADD COLUMN `voiceDraftId` CHAR(36) NULL;

-- AlterTable
ALTER TABLE `expenses` ADD COLUMN `voiceDraftId` CHAR(36) NULL,
    ADD COLUMN `voidedAt` DATETIME(3) NULL,
    ADD COLUMN `voidedById` VARCHAR(191) NULL;

-- CreateTable
CREATE TABLE `voice_drafts` (
    `id` CHAR(36) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `action` VARCHAR(32) NOT NULL,
    `payload` LONGTEXT NULL,
    `auditData` LONGTEXT NULL,
    `status` ENUM('PENDING', 'CONFIRMED', 'CANCELLED', 'EXPIRED', 'UNDONE') NOT NULL DEFAULT 'PENDING',
    `expiresAt` DATETIME(3) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `confirmedAt` DATETIME(3) NULL,
    `resultRef` VARCHAR(191) NULL,
    `undoneAt` DATETIME(3) NULL,
    `undoneById` VARCHAR(191) NULL,

    INDEX `voice_drafts_userId_status_createdAt_idx`(`userId`, `status`, `createdAt`),
    INDEX `voice_drafts_expiresAt_idx`(`expiresAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `voice_request_logs` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `userId` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `voice_request_logs_userId_createdAt_idx`(`userId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE UNIQUE INDEX `customers_voiceDraftId_key` ON `customers`(`voiceDraftId`);

-- CreateIndex
CREATE UNIQUE INDEX `orders_voiceDraftId_key` ON `orders`(`voiceDraftId`);

-- CreateIndex
CREATE UNIQUE INDEX `customer_payments_voiceDraftId_key` ON `customer_payments`(`voiceDraftId`);

-- CreateIndex
CREATE UNIQUE INDEX `expenses_voiceDraftId_key` ON `expenses`(`voiceDraftId`);

-- AddForeignKey
ALTER TABLE `voice_drafts` ADD CONSTRAINT `voice_drafts_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `voice_drafts` ADD CONSTRAINT `voice_drafts_undoneById_fkey` FOREIGN KEY (`undoneById`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `voice_request_logs` ADD CONSTRAINT `voice_request_logs_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
