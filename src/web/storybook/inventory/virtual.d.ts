declare module "virtual:bakaui-inventory" {
  export interface Entry {
    name: string;
    directory: string;
    file: string;
    kind: "direct" | "light" | "deep" | "custom" | "external";
    risk: "low" | "medium" | "high";
    provider: string;
    bindings: string[];
    imports: string[];
    consumers: number;
    heroConsumers: number;
    note: [string, string];
  }
  export interface Area {
    path: string;
    files: number;
    legacy: number;
    next: number;
    hero: number;
  }
  export interface InventoryReport {
    components: Entry[];
    modules: number;
    bakauiFiles: number;
    nextFiles: number;
    nextComponentFiles: number;
    nextContextOnly: number;
    nextExports: { name: string; files: number }[];
    distinctFiles: number;
    areas: Area[];
    heroFiles: number;
    antFiles: number;
    overlap: number;
  }
  const report: InventoryReport;
  export default report;
}
