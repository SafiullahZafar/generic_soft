export type AppRole = "ADMIN" | "MANAGER" | "CASHIER";

/** Parts of the software the super admin can switch on or off for each user. */
export const FEATURES = [
  "Sales", "Orders", "Products", "Customers", "Categories", "Inventory", "Purchases",
  "Suppliers", "Expenses", "Reports", "Settings", "Voice",
] as const;
export type Feature = (typeof FEATURES)[number];

export const UNLIMITED = -1;

const roleFeatures: Record<AppRole, readonly Feature[]> = {
  ADMIN: FEATURES,
  MANAGER: ["Sales", "Orders", "Products", "Customers", "Categories", "Inventory", "Purchases", "Suppliers", "Expenses", "Reports", "Voice"],
  CASHIER: ["Sales", "Orders", "Products", "Customers", "Voice"],
};

export function parseFeatures(stored: string | null): Feature[] | null {
  if (stored === null) return null;
  const names = new Set(stored.split(","));
  return FEATURES.filter((feature) => names.has(feature));
}

/** What a user may open: the role decides the most, the super admin may take parts away. */
export function allowedFeatures(user: { role: AppRole; isSuperAdmin: boolean; features: string | null }): Feature[] {
  if (user.isSuperAdmin) return [...FEATURES];
  const chosen = parseFeatures(user.features);
  return roleFeatures[user.role].filter((feature) => !chosen || chosen.includes(feature));
}

export const PAGE_NAMES = [
  "Dashboard", "Sales", "Products", "Customers", "Orders", "Inventory", "Purchases", "Suppliers", "Expenses", "Reports",
  "Settings", "Categories", "Raw materials", "Recipes", "Profit", "Accounts", "Demo users", "Activity log",
] as const;
export type PageName = (typeof PAGE_NAMES)[number];
