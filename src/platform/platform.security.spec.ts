import { PlatformAdminGuard } from "./platform-admin.guard";

describe("PlatformAdminGuard", () => {
  it("denies when user is not platform admin", () => {
    const guard = new PlatformAdminGuard();
    const ctx: any = { switchToHttp: () => ({ getRequest: () => ({ user: { isPlatformAdmin: false } }) }) };
    expect(guard.canActivate(ctx)).toBe(false);
  });

  it("allows platform admin", () => {
    const guard = new PlatformAdminGuard();
    const ctx: any = { switchToHttp: () => ({ getRequest: () => ({ user: { isPlatformAdmin: true } }) }) };
    expect(guard.canActivate(ctx)).toBe(true);
  });
});
