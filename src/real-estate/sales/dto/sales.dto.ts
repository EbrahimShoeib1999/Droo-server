import { Type } from "class-transformer";
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsDefined,
  IsEmail,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from "class-validator";
import { FREQUENCIES } from "../installments.js";
import { LEAD_STAGES, PAYMENT_METHODS, VIEWING_OUTCOMES } from "../states.js";

/* ------------------------------------------------------------------ lists */

export class ListQuery {
  @IsOptional() @IsString() page?: string;
  @IsOptional() @IsString() limit?: string;
  @IsOptional() @IsString() q?: string;
  @IsOptional() @IsString() sort?: string;
}

export class LeadListQuery extends ListQuery {
  @IsOptional() @IsString() stage?: string;
  @IsOptional() @IsString() status?: string;
  @IsOptional() @IsString() source?: string;
  @IsOptional() @IsString() assignedToId?: string;
  @IsOptional() @IsString() projectId?: string;
  @IsOptional() @IsString() unitId?: string;
  @IsOptional() @IsString() from?: string;
  @IsOptional() @IsString() to?: string;
}

export class ViewingListQuery extends ListQuery {
  @IsOptional() @IsString() leadId?: string;
  @IsOptional() @IsString() unitId?: string;
  @IsOptional() @IsString() outcome?: string;
  @IsOptional() @IsString() from?: string;
  @IsOptional() @IsString() to?: string;
}

export class OfferListQuery extends ListQuery {
  @IsOptional() @IsString() leadId?: string;
  @IsOptional() @IsString() unitId?: string;
  @IsOptional() @IsString() status?: string;
}

export class ReservationListQuery extends ListQuery {
  @IsOptional() @IsString() unitId?: string;
  @IsOptional() @IsString() leadId?: string;
  @IsOptional() @IsString() status?: string;
}

export class SaleContractListQuery extends ListQuery {
  @IsOptional() @IsString() status?: string;
  @IsOptional() @IsString() propertyId?: string;
  @IsOptional() @IsString() unitId?: string;
  @IsOptional() @IsString() buyerId?: string;
  @IsOptional() @IsString() from?: string;
  @IsOptional() @IsString() to?: string;
}

export class SaleInstallmentListQuery extends ListQuery {
  @IsOptional() @IsString() contractId?: string;
  @IsOptional() @IsString() status?: string;
  @IsOptional() @IsString() dueFrom?: string;
  @IsOptional() @IsString() dueTo?: string;
  @IsOptional() @IsString() overdueOnly?: string;
}

export class CommissionListQuery extends ListQuery {
  @IsOptional() @IsString() agentId?: string;
  @IsOptional() @IsString() contractId?: string;
  @IsOptional() @IsString() status?: string;
  @IsOptional() @IsString() from?: string;
  @IsOptional() @IsString() to?: string;
}

export class PaymentListQuery extends ListQuery {
  @IsOptional() @IsString() method?: string;
  @IsOptional() @IsString() status?: string;
  @IsOptional() @IsString() from?: string;
  @IsOptional() @IsString() to?: string;
}

/* ------------------------------------------------------------------ leads */

export class CreateLeadBody {
  @IsOptional() @IsString() code?: string;
  @IsString() @IsNotEmpty() name!: string;
  @IsOptional() @IsString() nameAr?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsString() source?: string;
  @IsOptional() @IsIn(LEAD_STAGES) stage?: string;
  @IsOptional() @IsString() assignedToId?: string;
  @IsOptional() budgetMin?: string | number;
  @IsOptional() budgetMax?: string | number;
  @IsOptional() @IsString() currency?: string;
  @IsOptional() @IsString() projectId?: string;
  @IsOptional() @IsString() unitId?: string;
  @IsOptional() @IsString() notes?: string;
  @IsOptional() @IsString() customerId?: string;
}

export class UpdateLeadBody {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() nameAr?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsString() source?: string;
  @IsOptional() @IsString() assignedToId?: string;
  @IsOptional() budgetMin?: string | number;
  @IsOptional() budgetMax?: string | number;
  @IsOptional() @IsString() currency?: string;
  @IsOptional() @IsString() projectId?: string;
  @IsOptional() @IsString() unitId?: string;
  @IsOptional() @IsString() notes?: string;
  @IsOptional() @IsString() customerId?: string;
}

export class LeadStatusBody {
  @IsIn(LEAD_STAGES) status!: string;
  @IsOptional() @IsString() note?: string;
  @IsOptional() @IsString() lostReason?: string;
}

/* --------------------------------------------------------------- viewings */

export class CreateViewingBody {
  @IsString() @IsNotEmpty() leadId!: string;
  @IsString() @IsNotEmpty() unitId!: string;
  @IsOptional() @IsString() agentId?: string;
  @IsDateString() scheduledAt!: string;
  @IsOptional() @IsString() notes?: string;
}

export class CompleteViewingBody {
  @IsIn(VIEWING_OUTCOMES) outcome!: string;
  @IsOptional() @IsString() note?: string;
}

/* ----------------------------------------------------------------- offers */

export class CreateOfferBody {
  @IsString() @IsNotEmpty() leadId!: string;
  @IsString() @IsNotEmpty() unitId!: string;
  @IsDefined() amount!: string | number;
  @IsOptional() @IsString() currency?: string;
  @IsOptional() @IsDateString() validUntil?: string;
  @IsOptional() @IsString() terms?: string;
}

export class OfferDecisionBody {
  @IsOptional() @IsString() note?: string;
}

/* ----------------------------------------------------------- reservations */

export class CreateReservationBody {
  @IsString() @IsNotEmpty() unitId!: string;
  @IsOptional() @IsString() leadId?: string;
  @IsString() @IsNotEmpty() customerName!: string;
  @IsOptional() @IsString() customerPhone?: string;
  @IsOptional() depositAmount?: string | number;
  @IsOptional() @IsString() currency?: string;
  @IsDateString() expiresAt!: string;
}

export class CancelReservationBody {
  @IsString() @IsNotEmpty() reason!: string;
}

export class InstallmentPlanBody {
  @IsIn(FREQUENCIES) frequency!: string;
  @IsOptional() @IsInt() @Min(1) installmentsCount?: number;
  @IsDateString() startDate!: string;
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => CustomInstallmentBody)
  installments?: CustomInstallmentBody[];
}

export class CustomInstallmentBody {
  @IsDateString() dueDate!: string;
  @IsDefined() amount!: string | number;
}

export class ConvertReservationBody {
  @IsDefined() totalAmount!: string | number;
  @IsOptional() downPayment?: string | number;
  @IsOptional() @IsString() buyerName?: string;
  @IsOptional() @IsString() buyerPhone?: string;
  @IsOptional() @IsEmail() buyerEmail?: string;
  @IsOptional() @IsString() buyerNationalId?: string;
  @IsOptional() commissionAmount?: string | number;
  @IsOptional() @IsString() commissionAgentId?: string;
  @IsOptional() @IsString() notes?: string;
  @IsOptional()
  @ValidateNested()
  @Type(() => InstallmentPlanBody)
  plan?: InstallmentPlanBody;
}

/* ----------------------------------------------------------- sale contracts */

export class CreateSaleContractBody {
  @IsString() @IsNotEmpty() unitId!: string;
  @IsOptional() @IsString() reservationId?: string;
  @IsOptional() @IsString() code?: string;
  @IsString() @IsNotEmpty() buyerName!: string;
  @IsOptional() @IsString() buyerPhone?: string;
  @IsOptional() @IsEmail() buyerEmail?: string;
  @IsOptional() @IsString() buyerNationalId?: string;
  @IsOptional() @IsString() customerId?: string;
  @IsDefined() totalAmount!: string | number;
  @IsOptional() downPayment?: string | number;
  @IsOptional() @IsString() currency?: string;
  @IsOptional() commissionAmount?: string | number;
  @IsOptional() @IsString() commissionAgentId?: string;
  @IsOptional() @IsDateString() signedAt?: string;
  @IsOptional() @IsString() notes?: string;
  @IsOptional()
  @ValidateNested()
  @Type(() => InstallmentPlanBody)
  plan?: InstallmentPlanBody;
}

export class UpdateSaleContractBody {
  @IsOptional() @IsString() buyerName?: string;
  @IsOptional() @IsString() buyerPhone?: string;
  @IsOptional() @IsEmail() buyerEmail?: string;
  @IsOptional() @IsString() buyerNationalId?: string;
  @IsOptional() @IsString() customerId?: string;
  @IsOptional() totalAmount?: string | number;
  @IsOptional() downPayment?: string | number;
  @IsOptional() commissionAmount?: string | number;
  @IsOptional() @IsString() commissionAgentId?: string;
  @IsOptional() @IsDateString() signedAt?: string;
  @IsOptional() @IsString() notes?: string;
  @IsOptional()
  @ValidateNested()
  @Type(() => InstallmentPlanBody)
  plan?: InstallmentPlanBody;
}

export class CancelSaleContractBody {
  @IsString() @IsNotEmpty() reason!: string;
  @IsOptional() @IsBoolean() refund?: boolean;
}

/* --------------------------------------------------------------- payments */

export class CollectSalePaymentBody {
  @IsDefined() amount!: string | number;
  @IsOptional() @IsIn(PAYMENT_METHODS) method?: string;
  @IsOptional() @IsString() reference?: string;
  @IsOptional() @IsDateString() paidAt?: string;
  @IsString() @IsNotEmpty() idempotencyKey!: string;
}

export class ReversePaymentBody {
  @IsString() @IsNotEmpty() reason!: string;
}

/* ------------------------------------------------------------- commissions */

export class CommissionDecisionBody {
  @IsOptional() @IsString() note?: string;
}
