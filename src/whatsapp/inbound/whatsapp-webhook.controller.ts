import {
  Controller,
  Get,
  Headers,
  HttpCode,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
  type RawBodyRequest,
} from "@nestjs/common";
import { ApiExcludeController } from "@nestjs/swagger";
import type { Request, Response } from "express";
import { Public } from "../../auth/decorators/public.decorator.js";
import { WhatsAppWebhookService } from "./whatsapp-webhook.service.js";

/**
 * Public callback for the WhatsApp Cloud API.
 *
 * - GET  is the one-time subscription handshake (`hub.challenge` echoed back).
 * - POST is every message and delivery receipt, authenticated by the
 *   `X-Hub-Signature-256` HMAC over the raw request body.
 *
 * The handshake writes the response directly because the API's global envelope
 * interceptor would otherwise wrap the plain-text challenge.
 */
@ApiExcludeController()
@Controller("whatsapp/webhook")
export class WhatsAppWebhookController {
  constructor(private readonly webhook: WhatsAppWebhookService) {}

  @Public()
  @Get()
  verify(@Query() query: Record<string, unknown>, @Res() response: Response): void {
    const result = this.webhook.verifyChallenge(query);
    if (!result.ok) {
      response.status(403).send("forbidden");
      return;
    }
    response.status(200).type("text/plain").send(result.challenge ?? "");
  }

  @Public()
  @Post()
  @HttpCode(200)
  async receive(
    @Req() request: RawBodyRequest<Request>,
    @Headers("x-hub-signature-256") signature: string | undefined,
  ): Promise<Record<string, unknown>> {
    const outcome = await this.webhook.handle(request.body, {
      rawBody: request.rawBody,
      signatureHeader: signature,
    });
    if (outcome.status !== 200) {
      throw new UnauthorizedException(outcome.body);
    }
    return outcome.body;
  }
}
