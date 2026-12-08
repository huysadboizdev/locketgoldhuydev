import {apiClient} from '../../api/client';
import type {LoginNoticeConfig, LoginNoticeResponse, LoginNoticeScene} from './types';

export function fetchLoginNotice() {
  return apiClient<LoginNoticeResponse>('/api/me/login-notice', {cache:'no-store'});
}
export function getAdminLoginNotice() {
  return apiClient<{success:boolean; config:LoginNoticeConfig}>('/api/admin/login-notice', {cache:'no-store'});
}
export function updateAdminLoginNotice(config:LoginNoticeConfig) {
  return apiClient<{success:boolean; config:LoginNoticeConfig}>('/api/admin/login-notice', {method:'PUT',body:JSON.stringify(config)});
}
export function previewAdminLoginNotice(payload:{config:LoginNoticeConfig;scene:LoginNoticeScene;coupon_scenario:'eligible'|'unavailable'}) {
  return apiClient<LoginNoticeResponse>('/api/admin/login-notice/preview', {method:'POST',body:JSON.stringify(payload)});
}
