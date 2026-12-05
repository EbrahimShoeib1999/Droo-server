import { Module } from "@nestjs/common";
import { STORAGE_ADAPTER } from "./storage.interface.js";
import { LocalStorageAdapter } from "./local-storage.adapter.js";
import { StorageService } from "./storage.service.js";

@Module({
  providers: [
    {
      provide: STORAGE_ADAPTER,
      useClass: LocalStorageAdapter,
    },
    StorageService,
  ],
  exports: [StorageService, STORAGE_ADAPTER],
})
export class StorageModule {}
