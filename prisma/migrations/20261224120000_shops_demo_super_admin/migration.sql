-- DropIndex
DROP INDEX `categories_name_key` ON `categories`;

-- DropIndex
DROP INDEX `products_sku_key` ON `products`;

-- DropIndex
DROP INDEX `suppliers_email_key` ON `suppliers`;

-- DropIndex
DROP INDEX `purchases_invoiceNumber_key` ON `purchases`;

-- DropIndex
DROP INDEX `expense_categories_name_key` ON `expense_categories`;

-- AlterTable
ALTER TABLE `users` ADD COLUMN `demoOrigin` CHAR(64) NULL,
    ADD COLUMN `features` VARCHAR(500) NULL,
    ADD COLUMN `isActive` BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN `isDemo` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `isSuperAdmin` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `lastSeenAt` DATETIME(3) NULL,
    ADD COLUMN `sessionVersion` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `shopId` VARCHAR(40) NOT NULL DEFAULT 'main',
    ADD COLUMN `textLimit` INTEGER NULL,
    ADD COLUMN `voiceLimit` INTEGER NULL;

-- AlterTable
ALTER TABLE `customers` ADD COLUMN `shopId` VARCHAR(40) NOT NULL DEFAULT 'main';

-- AlterTable
ALTER TABLE `categories` ADD COLUMN `shopId` VARCHAR(40) NOT NULL DEFAULT 'main';

-- AlterTable
ALTER TABLE `products` ADD COLUMN `shopId` VARCHAR(40) NOT NULL DEFAULT 'main';

-- AlterTable
ALTER TABLE `orders` ADD COLUMN `shopId` VARCHAR(40) NOT NULL DEFAULT 'main';

-- AlterTable
ALTER TABLE `suppliers` ADD COLUMN `shopId` VARCHAR(40) NOT NULL DEFAULT 'main';

-- AlterTable
ALTER TABLE `purchases` ADD COLUMN `shopId` VARCHAR(40) NOT NULL DEFAULT 'main';

-- AlterTable
ALTER TABLE `stock_movements` ADD COLUMN `shopId` VARCHAR(40) NOT NULL DEFAULT 'main';

-- AlterTable
ALTER TABLE `expense_categories` ADD COLUMN `shopId` VARCHAR(40) NOT NULL DEFAULT 'main';

-- AlterTable
ALTER TABLE `customer_payments` ADD COLUMN `shopId` VARCHAR(40) NOT NULL DEFAULT 'main';

-- AlterTable
ALTER TABLE `ledger_entries` ADD COLUMN `shopId` VARCHAR(40) NOT NULL DEFAULT 'main';

-- AlterTable
ALTER TABLE `expenses` ADD COLUMN `shopId` VARCHAR(40) NOT NULL DEFAULT 'main';

-- AlterTable
ALTER TABLE `voice_request_logs` ADD COLUMN `kind` VARCHAR(8) NOT NULL DEFAULT 'text';

-- AlterTable
ALTER TABLE `recurring_expenses` ADD COLUMN `shopId` VARCHAR(40) NOT NULL DEFAULT 'main';

-- AlterTable
ALTER TABLE `settings` ADD COLUMN `shopId` VARCHAR(40) NOT NULL DEFAULT 'main',
    MODIFY `id` INTEGER NOT NULL AUTO_INCREMENT;

-- CreateTable
CREATE TABLE `system_settings` (
    `id` INTEGER NOT NULL DEFAULT 1,
    `demoEnabled` BOOLEAN NOT NULL DEFAULT true,
    `demoVoiceLimit` INTEGER NOT NULL DEFAULT 4,
    `demoTextLimit` INTEGER NOT NULL DEFAULT 4,
    `demoCounter` INTEGER NOT NULL DEFAULT 0,
    `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `usage_sessions` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `userId` VARCHAR(191) NOT NULL,
    `device` VARCHAR(80) NOT NULL,
    `startedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `lastSeenAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `usage_sessions_userId_lastSeenAt_idx`(`userId`, `lastSeenAt`),
    INDEX `usage_sessions_startedAt_idx`(`startedAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `user_messages` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `userId` VARCHAR(191) NOT NULL,
    `sentById` VARCHAR(191) NULL,
    `message` VARCHAR(500) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `readAt` DATETIME(3) NULL,

    INDEX `user_messages_userId_readAt_idx`(`userId`, `readAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `users_shopId_idx` ON `users`(`shopId`);

-- CreateIndex
CREATE INDEX `users_isDemo_createdAt_idx` ON `users`(`isDemo`, `createdAt`);

-- CreateIndex
CREATE INDEX `users_demoOrigin_createdAt_idx` ON `users`(`demoOrigin`, `createdAt`);

-- CreateIndex
CREATE INDEX `customers_shopId_idx` ON `customers`(`shopId`);

-- CreateIndex
CREATE UNIQUE INDEX `categories_shopId_name_key` ON `categories`(`shopId`, `name`);

-- CreateIndex
CREATE UNIQUE INDEX `products_shopId_sku_key` ON `products`(`shopId`, `sku`);

-- CreateIndex
CREATE INDEX `orders_shopId_createdAt_idx` ON `orders`(`shopId`, `createdAt`);

-- CreateIndex
CREATE UNIQUE INDEX `suppliers_shopId_email_key` ON `suppliers`(`shopId`, `email`);

-- CreateIndex
CREATE UNIQUE INDEX `purchases_shopId_invoiceNumber_key` ON `purchases`(`shopId`, `invoiceNumber`);

-- CreateIndex
CREATE INDEX `stock_movements_shopId_createdAt_idx` ON `stock_movements`(`shopId`, `createdAt`);

-- CreateIndex
CREATE UNIQUE INDEX `expense_categories_shopId_name_key` ON `expense_categories`(`shopId`, `name`);

-- CreateIndex
CREATE INDEX `customer_payments_shopId_idx` ON `customer_payments`(`shopId`);

-- CreateIndex
CREATE INDEX `ledger_entries_shopId_idx` ON `ledger_entries`(`shopId`);

-- CreateIndex
CREATE INDEX `expenses_shopId_date_idx` ON `expenses`(`shopId`, `date`);

-- CreateIndex
CREATE INDEX `recurring_expenses_shopId_idx` ON `recurring_expenses`(`shopId`);

-- CreateIndex
CREATE UNIQUE INDEX `settings_shopId_key` ON `settings`(`shopId`);

-- AddForeignKey
ALTER TABLE `usage_sessions` ADD CONSTRAINT `usage_sessions_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `user_messages` ADD CONSTRAINT `user_messages_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `user_messages` ADD CONSTRAINT `user_messages_sentById_fkey` FOREIGN KEY (`sentById`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

