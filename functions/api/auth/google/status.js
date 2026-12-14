import { jsonResponse, oauthReady } from '../../../_shared/googleOAuth.js';

export async function onRequestGet({ env }) {
  return jsonResponse({ persistentSessionEnabled: oauthReady(env) });
}
