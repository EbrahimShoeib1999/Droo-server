import { Global, Module } from "@nestjs/common";
import { MembershipChangesService } from "./membership-changes.service.js";
import { RoleAssignmentPolicy } from "./role-assignment.policy.js";

/** Global, like PrismaModule: every feature that writes a membership needs it. */
@Global()
@Module({
  providers: [RoleAssignmentPolicy, MembershipChangesService],
  exports: [RoleAssignmentPolicy, MembershipChangesService],
})
export class AuthorizationModule {}
