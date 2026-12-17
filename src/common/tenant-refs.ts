import { BadRequestException } from "@nestjs/common";

/**
 * A reference column on a row (projectId, customerId, accountId, ...) is a
 * foreign key to another row, and the database only checks that the other row
 * exists - not that it belongs to the same company. A client that sends another
 * tenant's id would otherwise store a task hanging off a project it cannot even
 * see: clean-looking data that poisons every report grouping on that column.
 *
 * Every write that accepts an id from the request passes it through here first.
 */
export interface TenantRef {
  /** the id the client sent, if any */
  value: string | null | undefined;
  /** the prisma delegate to check against, e.g. prisma.project */
  model: any;
  /** what the reference is called in a message, e.g. "project" */
  label: string;
  /** soft-deleted rows are not valid references either */
  softDelete?: boolean;
}

export async function assertTenantRefs(companyId: string, refs: TenantRef[]): Promise<void> {
  const checks = refs.filter((r) => r.value);
  if (checks.length === 0) return;

  await Promise.all(
    checks.map(async (ref) => {
      const where: any = { id: ref.value, companyId };
      if (ref.softDelete) where.deletedAt = null;
      const found = await ref.model.findFirst({ where, select: { id: true } });
      if (!found) {
        throw new BadRequestException({
          code: "INVALID_REFERENCE",
          message: `${ref.label} ${ref.value} does not exist in your company`,
          field: ref.label,
        });
      }
    }),
  );
}
