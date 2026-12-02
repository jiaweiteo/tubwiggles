import type { OfflineStore } from "@/lib/pwa/offlineStore";
import type { DemoStore } from "./demoStore";

export type DemoPersonaHandle = "weilin" | "marcus" | "priya" | "guest";

export class DemoController {
  constructor(
    private readonly demoStore: DemoStore,
    private readonly offlineStore: OfflineStore
  ) {}

  async switchDemoPersona(handleOrGuest: DemoPersonaHandle): Promise<void> {
    await this.offlineStore.clearOfflineCache();
    await this.demoStore.setActivePersona(handleOrGuest === "guest" ? null : handleOrGuest);
  }

  async resetDemoData(): Promise<void> {
    await this.offlineStore.clearOfflineCache();
    await this.demoStore.reset();
  }
}
