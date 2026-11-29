/** Body for the Admin "Mark as Paid" endpoints (expense payment, material confirm-payment, labour disburse). */
export const paymentBody = (amount: number, extra: Record<string, unknown> = {}) => ({
  confirmed: true,
  amountPaid: amount,
  paymentDate: new Date().toISOString().slice(0, 10),
  paymentMethod: 'CASH',
  ...extra,
});
