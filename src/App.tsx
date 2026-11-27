/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect } from 'react';
import { BrowserRouter } from 'react-router-dom';
import AppRoutes from './routes/AppRoutes';
import { initAuth, isAuthenticated } from './lib/auth';
import { hydrateContentFromSupabase } from './lib/contentStorage';
import { hydrateInventoryFromSupabase } from './lib/inventoryStorage';
import { hydrateDocumentsFromSupabase, clearDocumentsCache } from './lib/documentStorage';

export default function App() {
  useEffect(() => {
    // Immediately hydrate public site content & inventory in parallel with auth check
    void hydrateContentFromSupabase();
    void hydrateInventoryFromSupabase();

    void initAuth().then((user) => {
      if (user) {
        void hydrateContentFromSupabase();
        void hydrateInventoryFromSupabase();
        void hydrateDocumentsFromSupabase();
      }
    });

    const handleAuthChanged = () => {
      void hydrateContentFromSupabase();
      void hydrateInventoryFromSupabase();
      if (isAuthenticated()) {
        void hydrateDocumentsFromSupabase();
      } else {
        clearDocumentsCache();
      }
    };

    window.addEventListener('santa_admin_auth_changed', handleAuthChanged);
    return () => {
      window.removeEventListener('santa_admin_auth_changed', handleAuthChanged);
    };
  }, []);

  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}
