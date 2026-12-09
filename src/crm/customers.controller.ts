import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  UseGuards,
  Query,
} from "@nestjs/common";
import { IsString, IsOptional } from "class-validator";
import { CustomersService } from "./customers.service.js";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";

export class CreateCustomerBody {
  @IsOptional()
  @IsString()
  companyId?: string;

  @IsOptional()
  @IsString()
  type?: string;

  @IsOptional()
  @IsString()
  entityType?: string;

  @IsOptional()
  @IsString()
  firstName?: string;

  @IsOptional()
  @IsString()
  lastName?: string;

  @IsOptional()
  @IsString()
  fullName?: string;

  @IsOptional()
  @IsString()
  accountName?: string;

  @IsOptional()
  @IsString()
  legalName?: string;

  @IsOptional()
  @IsString()
  email?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  whatsappPhone?: string;

  @IsOptional()
  @IsString()
  website?: string;

  @IsOptional()
  @IsString()
  commercialRegister?: string;

  @IsOptional()
  @IsString()
  taxNumber?: string;

  @IsOptional()
  @IsString()
  city?: string;

  @IsOptional()
  @IsString()
  country?: string;

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsString()
  assignedToId?: string;

  @IsOptional()
  @IsString()
  assignedTo?: string;

  @IsOptional()
  fatherName?: string;

  @IsOptional()
  secondaryPhone?: string;

  @IsOptional()
  landlinePhone?: string;

  @IsOptional()
  establishmentType?: string;

  @IsOptional()
  unifiedNumber?: string;

  @IsOptional()
  crExpiryDate?: string;

  @IsOptional()
  mainActivity?: string;

  @IsOptional()
  companySize?: string;

  @IsOptional()
  region?: string;

  @IsOptional()
  branchesCount?: number;

  @IsOptional()
  govSector?: string;

  @IsOptional()
  administration?: string;

  @IsOptional()
  department?: string;

  @IsOptional()
  tenderNumber?: string;

  @IsOptional()
  contractNumber?: string;

  @IsOptional()
  licenseNumber?: string;

  @IsOptional()
  nonProfitType?: string;

  @IsOptional()
  financialInstitutionType?: string;

  @IsOptional()
  mediaPlatformType?: string;

  @IsOptional()
  audienceSize?: string;

  @IsOptional()
  contentNiche?: string;

  @IsOptional()
  collaborationAreas?: string;

  @IsOptional()
  managerName?: string;

  @IsOptional()
  nationalId?: string;

  @IsOptional()
  nationality?: string;

  @IsOptional()
  jobTitle?: string;

  @IsOptional()
  relationships?: any;

  @IsOptional()
  relationshipStatuses?: any;

  @IsOptional()
  classification?: string;

  @IsOptional()
  source?: string;

  @IsOptional()
  satisfaction?: string;

  @IsOptional()
  satisfactionNotes?: string;

  @IsOptional()
  interests?: any;

  @IsOptional()
  tags?: any;

  @IsOptional()
  notes?: string;

  @IsOptional()
  associatedContacts?: any;

  @IsOptional()
  socialAccounts?: any;

  @IsOptional()
  addresses?: any;

  @IsOptional()
  financialInfo?: any;

  @IsOptional()
  crmSalesInfo?: any;

  @IsOptional()
  billingAddress?: string;

  @IsOptional()
  ownerId?: string | null;

  @IsOptional()
  leadId?: string | null;
}

export class UpdateCustomerBody {
  @IsOptional()
  @IsString()
  type?: string;

  @IsOptional()
  @IsString()
  entityType?: string;

  @IsOptional()
  @IsString()
  firstName?: string;

  @IsOptional()
  @IsString()
  lastName?: string;

  @IsOptional()
  @IsString()
  fullName?: string;

  @IsOptional()
  @IsString()
  accountName?: string;

  @IsOptional()
  @IsString()
  legalName?: string;

  @IsOptional()
  @IsString()
  email?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  whatsappPhone?: string;

  @IsOptional()
  @IsString()
  website?: string;

  @IsOptional()
  @IsString()
  commercialRegister?: string;

  @IsOptional()
  @IsString()
  taxNumber?: string;

  @IsOptional()
  @IsString()
  city?: string;

  @IsOptional()
  @IsString()
  country?: string;

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsString()
  assignedToId?: string;

  @IsOptional()
  @IsString()
  assignedTo?: string;

  @IsOptional()
  fatherName?: string;

  @IsOptional()
  secondaryPhone?: string;

  @IsOptional()
  landlinePhone?: string;

  @IsOptional()
  establishmentType?: string;

  @IsOptional()
  unifiedNumber?: string;

  @IsOptional()
  crExpiryDate?: string;

  @IsOptional()
  mainActivity?: string;

  @IsOptional()
  companySize?: string;

  @IsOptional()
  region?: string;

  @IsOptional()
  branchesCount?: number;

  @IsOptional()
  govSector?: string;

  @IsOptional()
  administration?: string;

  @IsOptional()
  department?: string;

  @IsOptional()
  tenderNumber?: string;

  @IsOptional()
  contractNumber?: string;

  @IsOptional()
  licenseNumber?: string;

  @IsOptional()
  nonProfitType?: string;

  @IsOptional()
  financialInstitutionType?: string;

  @IsOptional()
  mediaPlatformType?: string;

  @IsOptional()
  audienceSize?: string;

  @IsOptional()
  contentNiche?: string;

  @IsOptional()
  collaborationAreas?: string;

  @IsOptional()
  managerName?: string;

  @IsOptional()
  nationalId?: string;

  @IsOptional()
  nationality?: string;

  @IsOptional()
  jobTitle?: string;

  @IsOptional()
  relationships?: any;

  @IsOptional()
  relationshipStatuses?: any;

  @IsOptional()
  classification?: string;

  @IsOptional()
  source?: string;

  @IsOptional()
  satisfaction?: string;

  @IsOptional()
  satisfactionNotes?: string;

  @IsOptional()
  interests?: any;

  @IsOptional()
  tags?: any;

  @IsOptional()
  notes?: string;

  @IsOptional()
  associatedContacts?: any;

  @IsOptional()
  socialAccounts?: any;

  @IsOptional()
  addresses?: any;

  @IsOptional()
  financialInfo?: any;

  @IsOptional()
  crmSalesInfo?: any;

  @IsOptional()
  billingAddress?: string;

  @IsOptional()
  ownerId?: string | null;

  @IsOptional()
  leadId?: string | null;
}

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("crm")
@Controller("crm/customers")
export class CustomersController {
  constructor(private readonly customersService: CustomersService) {}

  @Post()
  @RequirePermission("crm.manage_contacts")
  @ResponseMessage("Customer created")
  async create(@Body() body: CreateCustomerBody, @CurrentUser() user: any) {
    return this.customersService.create(
      { ...body, companyId: user.companyId },
      user.companyId,
    );
  }

  @Get()
  @RequirePermission("crm.view")
  @ResponseMessage("Customers listed")
  async findAll(@CurrentUser() user: any) {
    return this.customersService.findAll(user.companyId);
  }

  @Get(":id")
  @RequirePermission("crm.view")
  @ResponseMessage("Customer retrieved")
  async findOne(@Param("id") id: string, @CurrentUser() user: any) {
    return this.customersService.findOne(id, user.companyId);
  }

  @Put(":id")
  @RequirePermission("crm.manage_contacts")
  @ResponseMessage("Customer updated")
  async update(@Param("id") id: string, @Body() body: UpdateCustomerBody, @CurrentUser() user: any) {
    return this.customersService.update(id, body, user.companyId);
  }

  @Delete(":id")
  @RequirePermission("crm.delete")
  @ResponseMessage("Customer deleted")
  async remove(@Param("id") id: string, @CurrentUser() user: any) {
    await this.customersService.remove(id, user.companyId);
    return { removed: true };
  }
}
