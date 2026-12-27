import { Global, Module } from "@nestjs/common";
import { AuthorizationService } from "./authorization.service.js";
import { MembershipChangesService } from "./membership-changes.service.js";
import { RoleAssignmentPolicy } from "./role-assignment.policy.js";
import { ScopeService } from "./scope.service.js";

/** Global, like PrismaModule: every feature that reads access or writes a
 *  membership needs it. AuthorizationService is request-scoped through its use of
 *  the injected PrismaService (one membership query per request, no cache). */
@Global()
@Module({
  providers: [AuthorizationService, RoleAssignmentPolicy, MembershipChangesService, ScopeService],
  exports: [AuthorizationService, RoleAssignmentPolicy, MembershipChangesService, ScopeService],
})
export class AuthorizationModule {}
