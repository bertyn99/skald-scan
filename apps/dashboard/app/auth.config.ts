import { adminClient } from 'better-auth/client/plugins'
import { defineClientAuth } from '@nuxtjs/better-auth/config'

import { dashboardAdminClientOptions } from '../auth/permissions'

export default defineClientAuth({
  plugins: [adminClient(dashboardAdminClientOptions)]
})
