import { ACTS, CAMPAIGN_LEVELS, CAMPAIGN_LEVELS_PER_ACT, campaignActEncounters, DAILY_LEVELS, LEVELS_PER_ACT, TRAIL, trailPosition } from './data.mjs';

export const soloProgressKey = 'crittercards.solo-progress.v1';
export const dailyBestKey = 'crittercards.daily-best.v1';

export function dailyLevelsCleared(state) {
  if (state.phase === 'victory') return DAILY_LEVELS;
  return Math.min(DAILY_LEVELS, state.encounter + Number(state.phase === 'reward'));
}

export function updateDailyBest(best, state) {
  if (best?.levels > DAILY_LEVELS) best = { ...best, levels: DAILY_LEVELS };
  if (!state?.daily) return best;
  const levels = dailyLevelsCleared(state);
  if (levels === 0 && state.phase !== 'defeat') return best;
  return best && best.levels >= levels ? best : { levels, date: state.daily };
}

export function updateSoloProgress(previous, state) {
  const cleared = state?.players?.length === 1
    ? state.encounter + Number(state.phase === 'victory' ||
      (state.phase === 'reward' && !(state.mysteryReward && trailPosition(state.encounter).bossLevel)))
    : 0;
  const wonTrials = cleared ? state.path.slice(0, cleared).filter((id, encounter) =>
    TRAIL[encounter]?.some((route) => route.id === id && route.trialReward)).length : 0;
  return {
    bestLevel: Math.max(previous?.bestLevel ?? 0, cleared),
    bestTrials: Math.max(previous?.bestTrials ?? 0, wonTrials),
  };
}

export function campaignBestLevel(progress) {
  return ACTS.flatMap((_, act) => campaignActEncounters(act, true))
    .filter((encounter) => encounter < progress.bestLevel).length;
}

export function soloGoals(progress, shortCampaign = false) {
  const bestLevel = shortCampaign ? campaignBestLevel(progress) : progress.bestLevel;
  return [
    { label: 'Clear Act I', complete: bestLevel >= (shortCampaign ? CAMPAIGN_LEVELS_PER_ACT : LEVELS_PER_ACT) },
    { label: 'Win three optional trials in one run', complete: progress.bestTrials >= 3 },
    { label: 'Clear all three acts', complete: bestLevel >= (shortCampaign ? CAMPAIGN_LEVELS : TRAIL.length) },
  ];
}
