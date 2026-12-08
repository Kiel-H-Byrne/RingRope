/**
 * Admin & Developer mode flags backed by Vite environment variables.
 *
 * Production builds default to `isAdmin = false` and `isDevMode = false`.
 * Set `VITE_ADMIN_MODE=true` or `VITE_DEV_MODE=true` in `.env` / deployment env
 * to enable privileged controls such as "Unlock all levels".
 */
const env = (import.meta as unknown as { env?: Record<string, string | boolean | undefined> }).env ?? {};

export const isProd: boolean = env.PROD === true;

export const isDevMode: boolean =
  env.VITE_DEV_MODE === 'true' || (env.DEV === true && env.VITE_DEV_MODE !== 'false');

export const isAdmin: boolean = env.VITE_ADMIN_MODE === 'true' || isDevMode;
