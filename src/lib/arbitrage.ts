import type { ArbLeg, DutchingResult } from "../types.ts";

export function calculateDutching(
  legs: Array<{ outcome: string; book: string; odds: number }>,
  totalStake = 1000
): DutchingResult {
  const validLegs = legs.filter((l) => Number.isFinite(l.odds) && l.odds > 1.0);
  if (validLegs.length < 2 || !Number.isFinite(totalStake) || totalStake <= 0) {
    return {
      booksumPct: 0,
      arbPct: 0,
      isArb: false,
      totalStake: Number.isFinite(totalStake) ? totalStake : 0,
      guaranteedPayout: 0,
      guaranteedProfit: 0,
      legs: [],
    };
  }

  const invSum = validLegs.reduce((acc, l) => acc + 1 / l.odds, 0);
  const booksumPct = Math.round(invSum * 10000) / 100;
  const arbPct = Math.round((1 / invSum - 1) * 10000) / 100;

  let assignedStake = 0;
  const computedLegs = validLegs.map((l, idx) => {
    const implied = 1 / l.odds;
    const weight = implied / invSum;
    const stake =
      idx === validLegs.length - 1
        ? Math.max(0, Math.round((totalStake - assignedStake) * 100) / 100)
        : Math.round(totalStake * weight * 100) / 100;
    assignedStake += stake;
    const payout = Math.round(stake * l.odds * 100) / 100;
    return {
      outcome: l.outcome,
      book: l.book,
      odds: l.odds,
      impliedPct: Math.round(implied * 10000) / 100,
      stake,
      payout,
    };
  });

  const actualTotalStake = Math.round(computedLegs.reduce((acc, l) => acc + l.stake, 0) * 100) / 100;
  const guaranteedPayout = Math.round(Math.min(...computedLegs.map((l) => l.payout)) * 100) / 100;
  const guaranteedProfit = Math.round((guaranteedPayout - actualTotalStake) * 100) / 100;

  return {
    booksumPct,
    arbPct,
    isArb: arbPct > 0 && guaranteedProfit > 0,
    totalStake: actualTotalStake,
    guaranteedPayout,
    guaranteedProfit,
    legs: computedLegs,
  };
}

export function enrichLegsWithDutching(legs: ArbLeg[], totalStake: number) {
  if (legs.some((l) => !Number.isFinite(l.odds) || l.odds <= 1.0)) {
    return {
      legs: legs.map((l) => ({ ...l })),
      guaranteedPayout: 0,
      guaranteedProfit: 0,
    };
  }
  const res = calculateDutching(
    legs.map((l) => ({ outcome: l.outcome, book: l.book, odds: l.odds })),
    totalStake
  );
  if (res.legs.length !== legs.length) {
    return {
      legs: legs.map((l) => ({ ...l })),
      guaranteedPayout: 0,
      guaranteedProfit: 0,
    };
  }
  return {
    legs: legs.map((leg, idx) => ({
      ...leg,
      stake: res.legs[idx].stake,
      payout: res.legs[idx].payout,
      impliedPct: res.legs[idx].impliedPct,
    })),
    guaranteedPayout: res.guaranteedPayout,
    guaranteedProfit: res.guaranteedProfit,
  };
}
