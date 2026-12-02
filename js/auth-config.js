(function (global) {
  'use strict';

  /**
   * Clerk Production Access Configuration
   * Set `publishableKey` to your Clerk Publishable Key (pk_test_... or pk_live_...)
   * from https://dashboard.clerk.com -> API Keys to enforce login across all browsers.
   */
  global.SOLARI_CLERK_CONFIG = {
    publishableKey: 'pk_test_YWJvdmUtbG91c2UtNzgxOS5jbGVyay5hY2NvdW50cy5kZXYk',
    /**
     * Cloudflare Worker sync endpoint for cross-browser shared ERP workforce state.
     */
    apiBaseUrl: 'https://api.solaristaffing.net',
    /**
     * Optional email domain allowlist (e.g. ['fairtradeoutsourcing.com']).
     * Leave empty [] to allow any user provisioned in your Clerk instance.
     */
    allowedDomains: []
  };
})(window);
