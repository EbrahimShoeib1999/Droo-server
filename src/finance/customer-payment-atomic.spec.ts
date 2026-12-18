import { PaymentsService } from './payments.service.js';

const input = { companyId: 'c1', invoiceId: 'i1', type: 'RECEIPT', paymentMethod: 'CASH', amount: 11500 } as const;
const build = (status: 'DRAFT' | 'POSTED') => {
  const tx = {
    $queryRaw: jest.fn().mockResolvedValue([{ id: 'i1' }]),
    invoice: {
      findFirst: jest.fn().mockResolvedValue({ id: 'i1', status, journalEntryId: status === 'POSTED' ? 'journal1' : null, currency: 'EGP', grandTotal: 11500 }),
      update: jest.fn().mockResolvedValue({}),
    },
    invoicePayment: { aggregate: jest.fn().mockResolvedValue({ _sum: { amount: 0 } }) },
    payment: { aggregate: jest.fn().mockResolvedValue({ _sum: { amount: 0 } }), create: jest.fn().mockResolvedValue({ id: 'p1', currency: 'EGP', amount: 11500 }) },
  };
  const prisma = { $transaction: jest.fn((work) => work(tx)) };
  const postPayment = jest.fn();
  const record = jest.fn();
  const svc = new PaymentsService(prisma as any, { record } as any, {} as any, { postPayment } as any);
  return { svc, tx, postPayment, record, prisma };
};

describe('Atomic customer payment', () => {
  it('rejects draft invoices before creating a payment or posting a journal', async () => {
    const { svc, tx, postPayment } = build('DRAFT');
    await expect(svc.createCustomerPayment(input, 'c1', 'u1')).rejects.toMatchObject({ status: 400 });
    expect(tx.payment.create).not.toHaveBeenCalled();
    expect(postPayment).not.toHaveBeenCalled();
  });

  it('uses the invoice currency and passes the same transaction to the journal, propagating a posting error', async () => {
    const { svc, tx, postPayment, record, prisma } = build('POSTED');
    postPayment.mockRejectedValue(new Error('No open period'));
    await expect(svc.createCustomerPayment(input, 'c1', 'u1')).rejects.toThrow('No open period');
    expect(tx.payment.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ currency: 'EGP' }) }));
    expect(postPayment).toHaveBeenCalledWith('c1', 'u1', 'p1', undefined, tx);
    expect(record).not.toHaveBeenCalled();
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });
});
