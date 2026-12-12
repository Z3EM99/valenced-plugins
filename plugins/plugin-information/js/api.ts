/// <reference types="@valenced/types/plugins/settings.plugins" />

import type { PluginApi } from '@valenced/plugins/types'

/** What `start` hands the pages, so they do not each have to ask for it. */
export const api: { pluginSettings?: PluginApi['pluginSettings'] } = {}
