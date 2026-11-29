import { Response } from 'express';
import { z } from 'zod';

/**
 * Shared rules for the Admin "Mark as Paid" action on expenses, material deliveries and labour wages.
 *
 * Approval and payment are two independent stages:
 *   - approval  (expense APPROVED / material VERIFIED / labour APPROVED)  never touches payment fields
 *   - payment   (Mark as Paid) never touches approval fields
 * and payment may only be recorded once, for an approved record.
 */

export const PAYMENT_METHODS = ['CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'NEFT', 'RTGS', 'OTHER'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

const MAX_TEXT = 500;

export const markPaidSchema = z.object({
  /** Explicit confirmation that the money has actually been paid out. */
  confirmed: z.literal(true, {
    errorMap: () => ({ message: 'You must explicitly confirm that the payment has actually been made.' }),
  }),
  amountPaid: z.coerce.number({ invalid_type_error: 'Amount paid must be a number.' }).positive('Amount paid must be greater than zero.'),
  paymentDate: z.string().min(1, 'Payment date is required.'),
  paymentMethod: z.string().transform((v) => v.trim().toUpperCase().replace(/[\s-]+/g, '_')).pipe(z.enum(PAYMENT_METHODS, {
    errorMap: () => ({ message: `Payment method must be one of: ${PAYMENT_METHODS.join(', ')}.` }),
  })),
  referenceNumber: z.string().max(MAX_TEXT).nullish(),
  remarks: z.string().max(MAX_TEXT).nullish(),
});

export interface ParsedPayment {
  amountPaid: number;
  paymentDate: Date;
  paymentMethod: PaymentMethod;
  referenceNumber: string | null;
  remarks: string | null;
}

/** Rounds to 2 decimals so Float amounts compare safely (e.g. 15000.1 vs 15000.10000001). */
export const roundMoney = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * Validates a Mark-as-Paid request body against the record's approved amount.
 * Business rule: a payment confirmation settles the whole approved amount (the status model is
 * UNPAID / PAID only, there are no part-payments), so `amountPaid` must equal the record amount.
 *
 * Returns the parsed payment, or sends a 400 and returns null.
 */
export function parseMarkPaidRequest(body: any, expectedAmount: number, res: Response): ParsedPayment | null {
  const parsed = markPaidSchema.safeParse(body ?? {});
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    res.status(400).json({
      success: false,
      error: 'BadRequest',
      message: first?.message || 'Invalid payment confirmation.',
      details: parsed.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message })),
    });
    return null;
  }
  const data = parsed.data;

  const when = new Date(data.paymentDate);
  if (isNaN(when.getTime())) {
    res.status(400).json({ success: false, error: 'BadRequest', message: 'Payment date is not a valid date.' });
    return null;
  }
  // Allow "today" in any timezone: reject only dates more than a day in the future.
  if (when.getTime() > Date.now() + 24 * 60 * 60 * 1000) {
    res.status(400).json({ success: false, error: 'BadRequest', message: 'Payment date cannot be in the future.' });
    return null;
  }

  if (roundMoney(data.amountPaid) !== roundMoney(expectedAmount)) {
    res.status(400).json({
      success: false,
      error: 'BadRequest',
      message: `Amount paid (₹${roundMoney(data.amountPaid)}) must equal the approved amount (₹${roundMoney(expectedAmount)}).`,
    });
    return null;
  }

  return {
    amountPaid: roundMoney(data.amountPaid),
    paymentDate: when,
    paymentMethod: data.paymentMethod,
    referenceNumber: data.referenceNumber?.trim() || null,
    remarks: data.remarks?.trim() || null,
  };
}

/** Sends a 409 for a rejected state transition. */
export function stateConflict(res: Response, message: string): void {
  res.status(409).json({ success: false, error: 'InvalidStateTransition', message });
}
