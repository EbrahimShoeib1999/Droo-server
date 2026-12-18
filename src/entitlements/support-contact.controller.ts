import { Controller, Get } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { PrismaService } from "../common/prisma.service.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";

/**
 * How a blocked tenant reaches a human.
 *
 * The suspended/trial screen needs one real channel: a dead route or an invented
 * phone number is worse than no button. The contact is read from the platform
 * settings the operator already maintains (`supportEmail`, `supportWhatsapp`),
 * and when neither is set the app is told so instead of guessing.
 *
 * The route lives under `/subscription`, which the subscription-blocked gate
 * leaves open on purpose: the person who has to pay must be able to ask how.
 */
@ApiTags("subscription")
@Controller("subscription")
export class SupportContactController {
  constructor(private readonly prisma: PrismaService) {}

  @Get("support")
  @ApiOperation({ summary: "Support contact for a blocked tenant (platform settings)" })
  @ResponseMessage("OK")
  async support() {
    const rows = await this.prisma.platformSetting.findMany({
      where: { key: { in: ["supportEmail", "supportWhatsapp", "supportPhone"] } },
    });
    const value = (key: string) => rows.find((row) => row.key === key)?.value?.trim() || null;

    const email = value("supportEmail");
    const whatsapp = value("supportWhatsapp");
    const phone = value("supportPhone");

    return {
      email,
      whatsapp,
      phone,
      // Nothing configured is a real answer: the screen says "ask your company
      // administrator" instead of showing a button that goes nowhere.
      configured: Boolean(email || whatsapp || phone),
    };
  }
}
