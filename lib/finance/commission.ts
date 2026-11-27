export type CommissionAgreementSnapshot = {
  agreementId: string
  version: number
  platformPercent: number
  tutorPercent: number
}

export type CommissionSplit = {
  grossMinor: number
  feesMinor: number
  netMinor: number
  platformShareMinor: number
  tutorShareMinor: number
  agreement: CommissionAgreementSnapshot
}

/**
 * Splits a verified payment using the agreement in force at payment time.
 * Amounts are integer minor units (cents) to avoid floating-point drift; any
 * rounding remainder goes to the platform so the two shares always sum to net.
 */
export function calculateCommission(
  grossMinor: number,
  agreement: CommissionAgreementSnapshot,
  feesMinor = 0,
): CommissionSplit {
  if (!Number.isInteger(grossMinor) || grossMinor <= 0) {
    throw new Error('Gross amount must be a positive integer in minor units')
  }
  if (!Number.isInteger(feesMinor) || feesMinor < 0 || feesMinor > grossMinor) {
    throw new Error('Fees must be a non-negative integer no greater than gross')
  }
  if (Math.abs(agreement.platformPercent + agreement.tutorPercent - 100) > 1e-9) {
    throw new Error('Agreement percentages must sum to 100')
  }

  const netMinor = grossMinor - feesMinor
  const tutorShareMinor = Math.floor((netMinor * agreement.tutorPercent) / 100)
  const platformShareMinor = netMinor - tutorShareMinor

  return {
    grossMinor,
    feesMinor,
    netMinor,
    platformShareMinor,
    tutorShareMinor,
    agreement: { ...agreement },
  }
}
