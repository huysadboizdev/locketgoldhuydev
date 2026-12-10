import type {ProTrialStatus} from '../features/proTrial/useProTrial';

export const trialPromotion: ProTrialStatus = {
  day:'2026-12-10',free_remaining:2,daily_limit:2,resets_at:Date.now()/1000+3600,
  server_time:Date.now()/1000,used:false,pending:false,eligible:true,
  message:'Hôm nay còn 2/2 suất dùng thử miễn phí.',price_vnd:0,available_plan_ids:[9],
};
