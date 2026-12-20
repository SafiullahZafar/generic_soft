import { Prisma, type Prisma as PrismaTypes } from "@prisma/client";
import type { customerCreateInput, customerPaymentInput, customerUpdateInput } from "@/lib/validation";
import { normalizeText } from "@/server/services/normalize-text";
import type { RecordSource } from "@/server/services/order-service";
import type { z } from "zod";

type CustomerCreateInput = z.infer<typeof customerCreateInput>;
type CustomerUpdateInput = z.infer<typeof customerUpdateInput>;
type CustomerPaymentInput = z.infer<typeof customerPaymentInput>;
type LedgerReader = Pick<PrismaTypes.TransactionClient, "ledgerEntry">;

function aliasRows(aliases: string[]) {
  const rows = new Map<string, { alias: string; normalizedAlias: string }>();
  for (const alias of aliases) {
    const normalizedAlias = normalizeText(alias);
    if (normalizedAlias) rows.set(normalizedAlias, { alias: alias.trim(), normalizedAlias });
  }
  return Array.from(rows.values());
}

export async function getCustomerBalance(client: LedgerReader, customerId: string) {
  const result = await client.ledgerEntry.aggregate({
    where: { customerId },
    _sum: { amount: true },
  });
  return new Prisma.Decimal(result._sum.amount ?? 0);
}

export async function createCustomer(
  transaction: PrismaTypes.TransactionClient,
  input: CustomerCreateInput,
  createdById: string,
  source: RecordSource = "pos",
) {
  const customer = await transaction.customer.create({
    data: {
      name: input.name,
      phone: input.phone?.trim() || null,
      source,
      aliases: { create: aliasRows(input.aliases) },
    },
  });
  if (input.openingBalance.isPositive()) {
    await transaction.ledgerEntry.create({
      data: {
        customerId: customer.id,
        type: "OPENING",
        amount: input.openingBalance,
        source,
        createdById,
      },
    });
  }
  return customer;
}

export async function updateCustomer(
  transaction: PrismaTypes.TransactionClient,
  customerId: string,
  input: CustomerUpdateInput,
) {
  return transaction.customer.update({
    where: { id: customerId },
    data: {
      name: input.name,
      phone: input.phone?.trim() || null,
      aliases: {
        deleteMany: {},
        create: aliasRows(input.aliases),
      },
    },
    include: { aliases: true },
  });
}

export async function setCustomerArchived(
  transaction: PrismaTypes.TransactionClient,
  customerId: string,
  archived: boolean,
) {
  const customer = await transaction.customer.findUnique({ where: { id: customerId } });
  if (!customer) throw new Error("Customer not found.");
  if (archived) {
    const balance = await getCustomerBalance(transaction, customerId);
    if (!balance.isZero()) throw new Error("Customers with a non-zero balance cannot be archived.");
  }
  return transaction.customer.update({ where: { id: customerId }, data: { archived } });
}

export async function createCustomerPayment(
  transaction: PrismaTypes.TransactionClient,
  customerId: string,
  input: CustomerPaymentInput,
  createdById: string,
  source: RecordSource = "pos",
) {
  const customer = await transaction.customer.findUnique({ where: { id: customerId } });
  if (!customer) throw new Error("Customer not found.");
  if (customer.archived) throw new Error("Archived customers cannot receive payments.");

  const payment = await transaction.customerPayment.create({
    data: {
      customerId,
      amount: input.amount,
      method: input.method,
      note: input.note || null,
      createdById,
      source,
    },
  });
  await transaction.ledgerEntry.create({
    data: {
      customerId,
      type: "PAYMENT",
      amount: input.amount.negated(),
      paymentId: payment.id,
      source,
      createdById,
    },
  });
  return payment;
}
