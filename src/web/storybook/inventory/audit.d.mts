import type { Plugin } from "vite";
import type { InventoryReport } from "virtual:bakaui-inventory";

export function inventory(root?: string): InventoryReport;
export function inventoryPlugin(): Plugin;
