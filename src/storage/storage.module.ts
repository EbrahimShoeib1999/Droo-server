import { Module } from "@nestjs/common";
import { STORAGE_ADAPTER } from "./storage.interface.js";
import { LocalStorageAdapter } from "./local-storage.adapter.js";
import { S3StorageAdapter } from "./s3-storage.adapter.js";
import { StorageService } from "./storage.service.js";
import { StorageController } from "./storage.controller.js";
import { loadEnv } from "../config/env.js";
import { EntitlementsModule } from "../entitlements/entitlements.module.js";

@Module({
  imports: [EntitlementsModule],
  controllers: [StorageController],
  providers: [
    LocalStorageAdapter,
    S3StorageAdapter,
    {
      provide: STORAGE_ADAPTER,
      useFactory: (local: LocalStorageAdapter, s3: S3StorageAdapter) => {
        const env = loadEnv();
        return env.STORAGE_PROVIDER === "s3" ? s3 : local;
      },
      inject: [LocalStorageAdapter, S3StorageAdapter],
    },
    StorageService,
  ],
  exports: [StorageService, STORAGE_ADAPTER],
})
export class StorageModule {}
