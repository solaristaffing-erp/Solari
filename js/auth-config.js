(function (global) {
  'use strict';

  /**
   * Clerk Production Access Configuration
   * Set `publishableKey` to your Clerk Publishable Key (pk_test_... or pk_live_...)
   * from https://dashboard.clerk.com -> API Keys to enforce login across all browsers.
   */
  global.SOLARI_CLERK_CONFIG = {
    publishableKey: '',
    /**
     * Optional email domain allowlist (e.g. ['fairtradeoutsourcing.com']).
     * Leave empty [] to allow any user provisioned in your Clerk instance.
     */
    allowedDomains: []
  };
})(window);
