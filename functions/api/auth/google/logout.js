import { clearSessionCookie, jsonResponse } from '../../../_shared/googleOAuth.js';

export async function onRequestPost({ request }) {
  const response = jsonResponse({ success: true });
  clearSessionCookie(response, request);
  return response;
}
