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
  export interface InventoryReport {
    components: Entry[];
    modules: number;
    bakauiFiles: number;
    heroFiles: number;
    antFiles: number;
    overlap: number;
  }
  const report: InventoryReport;
  export default report;
}
