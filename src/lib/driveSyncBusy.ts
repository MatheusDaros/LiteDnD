import { createSharedStore } from "./sharedStore";

export const driveSyncBusyStore = createSharedStore<boolean>(() => false);
