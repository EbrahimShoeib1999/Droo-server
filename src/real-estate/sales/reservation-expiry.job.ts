import { Injectable, Logger } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import { SalesReservationsService } from "./reservations.service.js";

/**
 * The unit has to come back by itself when a hold runs out. Reads sweep too,
 * but a unit nobody is looking at would otherwise stay reserved forever, so
 * this runs once a minute. It only touches holds that are still active and
 * past their expiry, which makes it safe to run while anything else is going on.
 */
@Injectable()
export class ReservationExpiryJob {
  private readonly logger = new Logger("ReservationExpiryJob");

  constructor(private readonly reservations: SalesReservationsService) {}

  @Cron(CronExpression.EVERY_MINUTE, { name: "sales-reservation-expiry" })
  async sweep(): Promise<void> {
    try {
      await this.reservations.expireDue();
    } catch (error) {
      // A failed sweep must not kill the scheduler; the next minute tries again
      // and every read path still expires what it sees.
      this.logger.error("reservation expiry sweep failed", error instanceof Error ? error.stack : String(error));
    }
  }
}
